import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../environments/environment';

export type AirtableBase = { id: string; name: string };
export type AirtableTable = { id: string; name: string };
export type SyncSummary = {
  fetched: number;
  inserted: number;
  updated: number;
  skipped: number;
  errors: string[];
};

export type CollectionDataResponse = {
  count: number;
  fields: string[];
  rows: Array<Record<string, unknown>>;
};

export type SyncWithRowsResponse = SyncSummary & CollectionDataResponse;

export type AuthUser = {
  userId: string;
};

export type BrowserLoginStartResponse = {
  sessionId: string | null;
  requiresMfa: boolean;
  cookieCount: number;
  message: string;
  progress: string[];
};

export type BrowserMfaSubmitResponse = {
  ok: true;
  cookieCount: number;
  progress: string[];
};

export type CookieValidationResponse = {
  valid: boolean;
  message: string;
};

export type RevisionHistoryEntry = {
  issueId: string;
  uuid: string;
  columnType: string;
  groupType: string;
  oldValue: string;
  newValue: string;
  createdDate: string;
  authoredBy: string;
  rawActivity: unknown;
  syncedAt: string;
};

export type CommentEntry = {
  commentId: string;
  authorUserId: string;
  authorName: string;
  authorEmail: string;
  text: string;
  createdTime: string;
  lastUpdatedTime: string | null;
  syncedAt: string;
};

export type RevisionHistoryResponse = {
  record: Record<string, unknown> | null;
  revisions: RevisionHistoryEntry[];
  comments: CommentEntry[];
  syncSummary: SyncSummary;
};

@Injectable({ providedIn: 'root' })
export class AirtableSyncApi {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = environment.apiUrl;
  private readonly withCredentials = { withCredentials: true };

  startOAuth(): void {
    const url = `${this.apiUrl}/auth/airtable/start`;
    window.location.href = url;
  }

  getAuthenticatedUser() {
    return this.http.get<AuthUser>(
      `${this.apiUrl}/auth/airtable/me`,
      this.withCredentials,
    );
  }

  disconnect() {
    return this.http.post<{ ok: true }>(
      `${this.apiUrl}/auth/airtable/disconnect`,
      {},
      this.withCredentials,
    );
  }

  startBrowserLogin(email: string, password: string) {
    return this.http.post<BrowserLoginStartResponse>(
      `${this.apiUrl}/auth/airtable/browser/start`,
      {
        email,
        password,
      },
      this.withCredentials,
    );
  }

  submitBrowserMfa(sessionId: string, mfaCode: string) {
    return this.http.post<BrowserMfaSubmitResponse>(
      `${this.apiUrl}/auth/airtable/browser/mfa`,
      {
        sessionId,
        mfaCode,
      },
      this.withCredentials,
    );
  }

  syncBases() {
    return this.http.post<{ count: number; bases: AirtableBase[] }>(
      `${this.apiUrl}/sync/bases`,
      {},
      this.withCredentials,
    );
  }

  syncTables(baseId: string) {
    return this.http.post<{ count: number; tables: AirtableTable[] }>(
      `${this.apiUrl}/sync/tables`,
      {
        baseId,
      },
      this.withCredentials,
    );
  }

  syncTickets(baseId: string, tableIdOrName: string) {
    return this.http.post<SyncWithRowsResponse>(
      `${this.apiUrl}/sync/tickets`,
      {
        baseId,
        tableIdOrName,
      },
      this.withCredentials,
    );
  }

  syncUsers(baseId: string) {
    return this.http.post<SyncWithRowsResponse>(
      `${this.apiUrl}/sync/users`,
      {
        baseId,
      },
      this.withCredentials,
    );
  }

  getCollectionData(
    baseId: string,
    tableIdOrName: string,
    tableAliases: string[] = [],
  ) {
    return this.http.post<CollectionDataResponse>(
      `${this.apiUrl}/sync/collection-data`,
      {
        baseId,
        tableIdOrName,
        tableAliases,
      },
      this.withCredentials,
    );
  }

  validateRevisionCookies(recordId?: string) {
    return this.http.post<CookieValidationResponse>(
      `${this.apiUrl}/sync/revision-cookies/validate`,
      {
        recordId,
      },
      this.withCredentials,
    );
  }

  syncRevisions(
    baseId: string,
    tableIdOrName: string,
    tableAliases: string[] = [],
  ) {
    return this.http.post<SyncSummary & { recordsProcessed: number }>(
      `${this.apiUrl}/sync/revisions`,
      {
        baseId,
        tableIdOrName,
        tableAliases,
      },
      this.withCredentials,
    );
  }

  getRevisionHistory(
    baseId: string,
    tableIdOrName: string,
    recordId: string,
    tableAliases: string[] = [],
  ) {
    return this.http.post<RevisionHistoryResponse>(
      `${this.apiUrl}/sync/revisions/history`,
      {
        baseId,
        tableIdOrName,
        tableAliases,
        recordId,
      },
      this.withCredentials,
    );
  }
}
