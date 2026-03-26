import Airtable from 'airtable';
import { ensureFreshAccessToken } from '../auth/airtable-oauth.service.js';
import { fetchAllPages } from './pagination.js';
import {
  AirtableBase,
  AirtableListResponse,
  AirtableRecord,
  AirtableTable,
} from './types.js';

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class AirtableClient {
  constructor() {}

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
}

export const airtableClient = new AirtableClient();
