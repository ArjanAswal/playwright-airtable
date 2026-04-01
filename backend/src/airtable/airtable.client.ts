import Airtable from 'airtable';
import axios from 'axios';
import crypto from 'node:crypto';
import { ensureFreshAccessToken } from '../auth/airtable-oauth.service.js';
import { getRevisionCookieHeader } from '../auth/revision-cookie.store.js';
import { env } from '../config/env.js';
import { fetchAllPages } from './pagination.js';
import {
  AirtableActivityEntry,
  AirtableBase,
  AirtableComment,
  AirtableListResponse,
  AirtableRecord,
  AirtableRowActivityResponse,
  AirtableTable,
  AirtableUserInfo,
  RowActivitiesResult,
} from './types.js';

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class AirtableClient {
  constructor() {}

  private rowActivityResponsePreview(payload: unknown): string {
    if (payload === null || payload === undefined) {
      return '[empty-body]';
    }

    const raw =
      typeof payload === 'string' ? payload : JSON.stringify(payload, null, 0);
    return raw.length > 800 ? `${raw.slice(0, 800)}... [truncated]` : raw;
  }

  private readonly scrapeClient = axios.create({
    baseURL: 'https://airtable.com',
    timeout: 20000,
  });

  private async runGetAction<T>(
    userId: string,
    baseId: string,
    path: string,
    params?: Record<string, string | number | boolean | undefined>,
  ): Promise<T> {
    const token = await ensureFreshAccessToken(userId);
    const sdk = new Airtable({ apiKey: token, requestTimeout: 20000 });
    const base = sdk.base(baseId);

    const response = await base.makeRequest({
      method: 'GET',
      path,
      qs: params,
    });

    return response.body as T;
  }

  private async requestWithRetry<T>(runner: () => Promise<T>): Promise<T> {
    let attempts = 0;

    while (attempts < 5) {
      try {
        return await runner();
      } catch (error) {
        attempts += 1;
        const errorWithStatus = error as { statusCode?: number };
        const status = errorWithStatus.statusCode;
        const retryable =
          status === 429 || (status !== undefined && status >= 500);

        if (!retryable || attempts >= 5) {
          throw error;
        }

        await sleep(250 * 2 ** attempts);
      }
    }

    throw new Error('Unexpected Airtable retry exhaustion.');
  }

  async fetchBases(userId: string): Promise<AirtableBase[]> {
    const result = await this.requestWithRetry(() =>
      this.runGetAction<{ bases: AirtableBase[] }>(userId, 'meta', '/bases'),
    );
    return result.bases;
  }

  async fetchTables(userId: string, baseId: string): Promise<AirtableTable[]> {
    const result = await this.requestWithRetry(() =>
      this.runGetAction<{ tables: AirtableTable[] }>(
        userId,
        'meta',
        `/bases/${encodeURIComponent(baseId)}/tables`,
      ),
    );
    return result.tables;
  }

  async fetchRecords(
    userId: string,
    baseId: string,
    tableIdOrName: string,
  ): Promise<AirtableRecord[]> {
    const encodedTable = encodeURIComponent(tableIdOrName);
    const { items } = await fetchAllPages(offset =>
      this.requestWithRetry(() =>
        this.runGetAction<AirtableListResponse<AirtableRecord>>(
          userId,
          baseId,
          `/${encodedTable}`,
          {
            offset,
          },
        ),
      ),
    );

    return items;
  }

  async fetchRowActivities(
    userId: string,
    recordId: string,
    options?: {
      baseId?: string;
      tableIdOrName?: string;
    },
  ): Promise<RowActivitiesResult> {
    const cookieHeader = await getRevisionCookieHeader(userId);
    if (!cookieHeader) {
      throw new Error(
        'Missing Airtable revision cookies. Complete browser login and MFA first.',
      );
    }

    const baseId = options?.baseId;
    const tableIdOrName = options?.tableIdOrName;
    const referer = baseId
      ? `https://airtable.com/${baseId}${
          tableIdOrName ? `/${encodeURIComponent(tableIdOrName)}` : ''
        }`
      : 'https://airtable.com/';

    const allActivities: AirtableActivityEntry[] = [];
    const allComments: AirtableComment[] = [];
    const allUsers: Record<string, AirtableUserInfo> = {};
    let offsetV2: string | null = null;
    const maxPages = 50;

    for (let page = 0; page < maxPages; page++) {
      const response = await this.requestWithRetry(() =>
        this.scrapeClient.get<AirtableRowActivityResponse>(
          `/v0.3/row/${encodeURIComponent(recordId)}/readRowActivitiesAndComments`,
          {
            params: {
              stringifiedObjectParams: JSON.stringify({
                limit: 100,
                offsetV2,
                shouldReturnDeserializedActivityItems: true,
                shouldIncludeRowActivityOrCommentUserObjById: true,
              }),
              requestId: `req${crypto.randomBytes(8).toString('hex')}`,
              ...(env.AIRTABLE_SECRET_SOCKET_ID
                ? { secretSocketId: env.AIRTABLE_SECRET_SOCKET_ID }
                : {}),
            },
            headers: {
              Accept: 'application/json, text/javascript, */*; q=0.01',
              Cookie: cookieHeader,
              Referer: referer,
              'X-Requested-With': 'XMLHttpRequest',
              'x-time-zone': 'Asia/Calcutta',
              'x-user-locale': 'en',
              ...(baseId ? { 'x-airtable-application-id': baseId } : {}),
              'x-airtable-inter-service-client': 'webClient',
            },
            maxRedirects: 0,
            validateStatus: status => status >= 200 && status < 500,
          },
        ),
      );

      const locationHeader = String(response.headers?.location ?? '');
      const contentType = String(
        response.headers?.['content-type'] ?? 'unknown',
      );
      const bodyPreview = this.rowActivityResponsePreview(response.data);
      const responseKeys =
        response.data && typeof response.data === 'object'
          ? Object.keys(response.data as Record<string, unknown>).join(',')
          : 'non-object-response';
      const redirectToAuth =
        response.status >= 300 &&
        response.status < 400 &&
        /login|verify|challenge/i.test(locationHeader);

      console.info(
        `[row-activities][${userId}] record=${recordId} baseId=${baseId ?? 'unknown'} page=${page} status=${response.status} contentType=${contentType} location=${locationHeader || 'none'}`,
      );
      console.info(
        `[row-activities][${userId}] responseKeys=${responseKeys} preview=${bodyPreview}`,
      );

      if (
        response.status === 401 ||
        response.status === 403 ||
        redirectToAuth
      ) {
        throw new Error(
          `Stored Airtable cookies are invalid or expired. status=${response.status} location=${locationHeader || 'none'} contentType=${contentType} preview=${bodyPreview}`,
        );
      }

      if (response.status >= 300 && response.status < 400) {
        throw new Error(
          `Unexpected redirect while fetching row activities (status ${response.status}, location: ${locationHeader || 'none'}, contentType: ${contentType}, preview: ${bodyPreview}).`,
        );
      }

      if (response.status >= 400) {
        throw new Error(
          `Failed to fetch row activities for record ${recordId}. Status: ${response.status}, contentType: ${contentType}, preview: ${bodyPreview}`,
        );
      }

      const body = response.data?.data;

      try {
        const infoById = body?.rowActivityInfoById ?? {};
        const pageActivities = Object.entries(infoById).map(
          ([activityId, activity]) => ({
            ...activity,
            activityId,
          }),
        );
        allActivities.push(...pageActivities);
      } catch (err) {
        console.warn(
          `[row-activities][${userId}] Failed to parse activities on page ${page}: ${err instanceof Error ? err.message : err}`,
        );
      }

      try {
        const commentsById = body?.commentsById ?? {};
        for (const comment of Object.values(commentsById)) {
          allComments.push(comment);
        }
      } catch (err) {
        console.warn(
          `[row-activities][${userId}] Failed to parse comments on page ${page}: ${err instanceof Error ? err.message : err}`,
        );
      }

      try {
        const usersById = body?.rowActivityOrCommentUserObjById ?? {};
        Object.assign(allUsers, usersById);
      } catch (err) {
        console.warn(
          `[row-activities][${userId}] Failed to parse users on page ${page}: ${err instanceof Error ? err.message : err}`,
        );
      }

      // Check for next page offset
      const nextOffset = body?.offsetV2 ?? null;

      const pageActivityCount = Object.keys(
        body?.rowActivityInfoById ?? {},
      ).length;

      if (!nextOffset || pageActivityCount < 100) {
        break;
      }

      offsetV2 = nextOffset;
    }

    return {
      activities: allActivities,
      comments: allComments,
      users: allUsers,
    };
  }
}

export const airtableClient = new AirtableClient();
