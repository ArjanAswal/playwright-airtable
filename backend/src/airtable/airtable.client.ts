import axios, { AxiosError, AxiosInstance } from 'axios';
import { ensureFreshAccessToken } from '../auth/airtable-oauth.service.js';
import { fetchAllPages } from './pagination.js';
import {
  AirtableBase,
  AirtableListResponse,
  AirtableRecord,
  AirtableTable,
} from './types.js';

const API_BASE_URL = 'https://api.airtable.com/v0';

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class AirtableClient {
  private readonly http: AxiosInstance;

  constructor() {
    this.http = axios.create({
      baseURL: API_BASE_URL,
      timeout: 20000,
    });
  }

  private async requestWithRetry<T>(
    userId: string,
    path: string,
    params?: Record<string, string | number | boolean | undefined>,
  ): Promise<T> {
    let attempts = 0;

    while (attempts < 5) {
      try {
        const token = await ensureFreshAccessToken(userId);
        const response = await this.http.get<T>(path, {
          headers: { Authorization: `Bearer ${token}` },
          params,
        });
        return response.data;
      } catch (error) {
        attempts += 1;
        const status = (error as AxiosError).response?.status;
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
    const result = await this.requestWithRetry<{ bases: AirtableBase[] }>(
      userId,
      '/meta/bases',
    );
    return result.bases;
  }

  async fetchTables(userId: string, baseId: string): Promise<AirtableTable[]> {
    const result = await this.requestWithRetry<{ tables: AirtableTable[] }>(
      userId,
      `/meta/bases/${baseId}/tables`,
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
      this.requestWithRetry<AirtableListResponse<AirtableRecord>>(
        userId,
        `/${baseId}/${encodedTable}`,
        {
          offset,
        },
      ),
    );

    return items;
  }
}

export const airtableClient = new AirtableClient();
