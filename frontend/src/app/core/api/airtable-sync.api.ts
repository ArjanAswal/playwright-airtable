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

@Injectable({ providedIn: 'root' })
export class AirtableSyncApi {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = environment.apiUrl;

  startOAuth(userId: string): void {
    const url = `${this.apiUrl}/auth/airtable/start?userId=${encodeURIComponent(userId)}`;
    window.location.href = url;
  }

  syncBases(userId: string) {
    return this.http.post<{ count: number; bases: AirtableBase[] }>(
      `${this.apiUrl}/sync/bases`,
      { userId },
    );
  }

  syncTables(userId: string, baseId: string) {
    return this.http.post<{ count: number; tables: AirtableTable[] }>(
      `${this.apiUrl}/sync/tables`,
      {
        userId,
        baseId,
      },
    );
  }

  syncTickets(userId: string, baseId: string, tableIdOrName: string) {
    return this.http.post<SyncSummary>(`${this.apiUrl}/sync/tickets`, {
      userId,
      baseId,
      tableIdOrName,
    });
  }

  syncUsers(userId: string, baseId: string) {
    return this.http.post<SyncSummary>(`${this.apiUrl}/sync/users`, {
      userId,
      baseId,
    });
  }
}
