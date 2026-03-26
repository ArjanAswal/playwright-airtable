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

export type AuthUser = {
  userId: string;
};

export type DevLoginResponse = {
  userId: string;
  token: string;
};

const AUTH_TOKEN_KEY = 'sredio_auth_token';

@Injectable({ providedIn: 'root' })
export class AirtableSyncApi {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = environment.apiUrl;
  private readonly withCredentials = { withCredentials: true };

  setAuthToken(token: string): void {
    localStorage.setItem(AUTH_TOKEN_KEY, token);
  }

  clearAuthToken(): void {
    localStorage.removeItem(AUTH_TOKEN_KEY);
  }

  devLogin(userId?: string) {
    return this.http.post<DevLoginResponse>(
      `${this.apiUrl}/auth/airtable/dev-login`,
      userId ? { userId } : {},
      this.withCredentials,
    );
  }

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
    return this.http.post<SyncSummary>(
      `${this.apiUrl}/sync/tickets`,
      {
        baseId,
        tableIdOrName,
      },
      this.withCredentials,
    );
  }

  syncUsers(baseId: string) {
    return this.http.post<SyncSummary>(
      `${this.apiUrl}/sync/users`,
      {
        baseId,
      },
      this.withCredentials,
    );
  }
}
