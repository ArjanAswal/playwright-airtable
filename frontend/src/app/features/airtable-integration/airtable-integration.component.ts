import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { finalize, Subject, takeUntil } from 'rxjs';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AgGridAngular } from 'ag-grid-angular';
import {
  ColDef,
  GridApi,
  GridReadyEvent,
  RowClickedEvent,
  ValueFormatterParams,
} from 'ag-grid-community';
import {
  AirtableBase,
  CommentEntry,
  RevisionHistoryEntry,
  AirtableSyncApi,
  AirtableTable,
} from '../../core/api/airtable-sync.api';

@Component({
  selector: 'app-airtable-integration',
  standalone: true,
  imports: [CommonModule, FormsModule, MatSnackBarModule, AgGridAngular],
  templateUrl: './airtable-integration.component.html',
  styleUrl: './airtable-integration.component.scss',
})
export class AirtableIntegrationComponent implements OnDestroy {
  private static readonly preferredFieldOrder = [
    'recordId',
    'Name',
    'Status',
    'Assignee',
    'Notes',
    'createdTime',
    'syncedAt',
  ];

  protected readonly activeIntegration = signal('airtable');
  protected readonly isConnected = signal(false);
  protected readonly bases = signal<AirtableBase[]>([]);
  protected readonly tables = signal<AirtableTable[]>([]);
  protected readonly selectedBaseId = signal('');
  protected readonly baseFilter = signal('');
  protected readonly selectedEntityId = signal('');
  protected readonly selectedEntityName = signal('');
  protected readonly searchKeyword = signal('');
  protected readonly loginEmail = signal('');
  protected readonly loginPassword = signal('');
  protected readonly mfaCode = signal('');
  protected readonly browserSessionId = signal('');
  protected readonly automationLogs = signal<string[]>([]);
  protected readonly cookieStatus = signal<'unknown' | 'valid' | 'invalid'>(
    'unknown',
  );
  protected readonly cookieMessage = signal('Cookies not validated yet.');
  protected readonly loadingBases = signal(false);
  protected readonly loadingAuthCheck = signal(false);
  protected readonly loadingTables = signal(false);
  protected readonly syncingEntity = signal(false);
  protected readonly loadingEntityData = signal(false);
  protected readonly loadingRowDetails = signal(false);
  protected readonly startingBrowserLogin = signal(false);
  protected readonly submittingMfa = signal(false);
  protected readonly validatingCookies = signal(false);
  protected readonly syncingRevisions = signal(false);
  protected readonly rowData = signal<Array<Record<string, unknown>>>([]);
  protected readonly rowDetailsOpen = signal(false);
  protected readonly selectedRowData = signal<Record<string, unknown> | null>(
    null,
  );
  protected readonly selectedRowRevisions = signal<RevisionHistoryEntry[]>([]);
  protected readonly selectedRowComments = signal<CommentEntry[]>([]);
  protected readonly displayedRowCount = signal(0);
  protected readonly gridColumnDefs = signal<ColDef[]>([
    { field: 'recordId', headerName: 'Record ID', pinned: 'left' },
    { field: 'createdTime', headerName: 'Created' },
    { field: 'syncedAt', headerName: 'Synced' },
  ]);

  protected readonly canSyncEntity = computed(
    () => Boolean(this.selectedBaseId()) && Boolean(this.selectedEntityId()),
  );

  protected readonly filteredBases = computed(() => {
    const filter = this.baseFilter().trim().toLowerCase();
    if (!filter) {
      return this.bases();
    }
    return this.bases().filter(base =>
      base.name.toLowerCase().includes(filter),
    );
  });

  protected readonly isBusy = computed(
    () =>
      this.loadingAuthCheck() ||
      this.loadingBases() ||
      this.loadingTables() ||
      this.syncingEntity() ||
      this.loadingEntityData() ||
      this.startingBrowserLogin() ||
      this.submittingMfa() ||
      this.validatingCookies() ||
      this.syncingRevisions(),
  );

  protected readonly defaultColDef: ColDef = {
    sortable: true,
    filter: true,
    floatingFilter: true,
    resizable: true,
    flex: 1,
    minWidth: 140,
  };

  private gridApi?: GridApi;
  private initialBasesLoadTriggered = false;
  private pendingConnectedToast = false;
  private readonly destroy$ = new Subject<void>();
  private readonly revisionHistoryCache = new Map<
    string,
    RevisionHistoryEntry[]
  >();

  constructor(
    private readonly api: AirtableSyncApi,
    private readonly route: ActivatedRoute,
    private readonly snackBar: MatSnackBar,
  ) {
    this.refreshConnectionStatus();

    this.route.queryParamMap
      .pipe(takeUntil(this.destroy$))
      .subscribe(params => {
        if (params.get('connected') === 'true') {
          this.pendingConnectedToast = true;
        }
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private refreshConnectionStatus(): void {
    this.loadingAuthCheck.set(true);
    this.api
      .getAuthenticatedUser()
      .pipe(finalize(() => this.loadingAuthCheck.set(false)))
      .subscribe({
        next: () => {
          this.isConnected.set(true);

          if (this.pendingConnectedToast) {
            this.showMessage('Airtable connected. Load bases to continue.');
            this.pendingConnectedToast = false;
          }

          this.triggerInitialBasesLoad();
        },
        error: error => {
          this.isConnected.set(false);
          this.pendingConnectedToast = false;
          this.showApiErrorMessage(error, 'Unable to check Airtable session.');
        },
      });
  }

  private triggerInitialBasesLoad(): void {
    if (this.initialBasesLoadTriggered) {
      return;
    }

    this.initialBasesLoadTriggered = true;
    this.loadBases();
  }

  protected disconnectAirtable(): void {
    this.api.disconnect().subscribe({
      next: () => {
        this.isConnected.set(false);
        this.bases.set([]);
        this.tables.set([]);
        this.selectedBaseId.set('');
        this.selectedEntityId.set('');
        this.selectedEntityName.set('');
        this.searchKeyword.set('');
        this.browserSessionId.set('');
        this.mfaCode.set('');
        this.initialBasesLoadTriggered = false;
        this.automationLogs.set([]);
        this.cookieStatus.set('unknown');
        this.cookieMessage.set('Cookies not validated yet.');
        this.revisionHistoryCache.clear();
        this.rowDetailsOpen.set(false);
        this.selectedRowData.set(null);
        this.selectedRowRevisions.set([]);
        this.selectedRowComments.set([]);
        this.updateGridData([], this.gridColumnDefs());
        this.showMessage('Disconnected from Airtable session.');
      },
      error: error =>
        this.showApiErrorMessage(
          error,
          'Failed to disconnect Airtable session.',
        ),
    });
  }

  protected toggleConnection(): void {
    if (this.isConnected()) {
      this.disconnectAirtable();
      return;
    }

    this.connectAirtable();
  }

  protected onGridReady(event: GridReadyEvent): void {
    this.gridApi = event.api;
    this.updateGridData(this.rowData(), this.gridColumnDefs());
  }

  protected onRowClicked(event: RowClickedEvent): void {
    const row = (event.data ?? null) as Record<string, unknown> | null;
    const recordIdValue = row?.['recordId'];
    const recordId =
      typeof recordIdValue === 'string' ? recordIdValue.trim() : '';

    if (!row || !recordId) {
      this.showMessage('Selected row has no recordId.');
      return;
    }

    this.selectedRowData.set(row);
    this.rowDetailsOpen.set(true);

    const baseId = this.selectedBaseId();
    const tableId = this.selectedEntityId();
    const tableName = this.selectedEntityName();
    if (!baseId || !tableId || !tableName) {
      this.showMessage('Select base and entity before loading row revisions.');
      return;
    }

    const aliases = tableId === tableName ? [] : [tableName];

    this.loadingRowDetails.set(true);
    this.selectedRowRevisions.set([]);
    this.selectedRowComments.set([]);
    this.api.getRevisionHistory(baseId, tableId, recordId, aliases).subscribe({
      next: result => {
        if (result.record) {
          this.selectedRowData.set(result.record);
        }

        this.selectedRowRevisions.set(result.revisions);
        this.selectedRowComments.set(result.comments ?? []);
        this.revisionHistoryCache.set(recordId, result.revisions);
      },
      error: error => {
        this.selectedRowRevisions.set([]);
        this.selectedRowComments.set([]);
        this.showApiErrorMessage(
          error,
          'Failed to load revision history for this row.',
        );
      },
      complete: () => this.loadingRowDetails.set(false),
    });
  }

  protected closeRowDetails(): void {
    this.rowDetailsOpen.set(false);
  }

  protected getRowDetailEntries(): Array<{ key: string; lines: string[] }> {
    const row = this.selectedRowData();
    if (!row) {
      return [];
    }

    const orderedKeys = this.orderFields(Object.keys(row));

    return orderedKeys
      .map(key => [key, row[key]] as const)
      .map(([key, value]) => ({ key, lines: this.toDetailLines(value) }));
  }

  protected connectAirtable(): void {
    this.api.startOAuth();
  }

  protected startBrowserLogin(): void {
    this.resetAutomationLogs('Start browser login');

    const email = this.loginEmail().trim();
    const password = this.loginPassword();

    if (!email || !password) {
      this.showMessage('Email and password are required for browser login.');
      return;
    }

    this.startingBrowserLogin.set(true);
    this.api.startBrowserLogin(email, password).subscribe({
      next: result => {
        this.appendAutomationLogs(result.progress ?? []);
        this.browserSessionId.set(result.sessionId ?? '');
        this.cookieStatus.set('unknown');

        if (result.requiresMfa) {
          this.cookieMessage.set(
            result.message || 'MFA required. Enter code to capture cookies.',
          );
          this.showMessage('MFA challenge detected. Submit MFA code next.');
          return;
        }

        this.cookieMessage.set(
          result.message ||
            `Cookies captured (${result.cookieCount}). Validate before revision sync.`,
        );
        this.appendAutomationLog(
          `Cookies captured without MFA: ${result.cookieCount}.`,
        );
        this.showMessage('Login completed and cookies captured.');
      },
      error: error => {
        const details = this.extractErrorDetails(error);
        this.appendAutomationLogs(details.progress);
        this.appendAutomationLog(`Error: ${details.message}`);
        this.showApiErrorMessage(error, details.message);
      },
      complete: () => this.startingBrowserLogin.set(false),
    });
  }

  protected submitMfaCode(): void {
    this.resetAutomationLogs('Submit MFA code');

    const sessionId = this.browserSessionId();
    const mfaCode = this.mfaCode().trim();
    if (!sessionId) {
      this.showMessage(
        'No pending MFA challenge. Start browser login only if Airtable asks for OTP.',
      );
      return;
    }
    if (!mfaCode) {
      this.showMessage('Enter MFA code.');
      return;
    }

    this.submittingMfa.set(true);
    this.api.submitBrowserMfa(sessionId, mfaCode).subscribe({
      next: result => {
        this.appendAutomationLogs(result.progress ?? []);
        this.cookieStatus.set('unknown');
        this.cookieMessage.set(
          `Captured ${result.cookieCount} cookies. Validate before revision sync.`,
        );
        this.appendAutomationLog(
          `Cookies captured after MFA: ${result.cookieCount}.`,
        );
        this.showMessage('MFA accepted and cookies captured.');
      },
      error: error => {
        const details = this.extractErrorDetails(error);
        this.appendAutomationLogs(details.progress);
        this.appendAutomationLog(`Error: ${details.message}`);
        this.showApiErrorMessage(error, details.message);
      },
      complete: () => this.submittingMfa.set(false),
    });
  }

  protected validateRevisionCookies(): void {
    this.resetAutomationLogs('Validate revision cookies');

    const recordId = this.rowData()?.[0]?.['recordId'];
    const targetRecordId = typeof recordId === 'string' ? recordId : undefined;

    this.appendAutomationLog(
      `Validating cookies using ${targetRecordId ? `record ${targetRecordId}` : 'auto-selected synced record'}.`,
    );

    this.validatingCookies.set(true);
    this.api.validateRevisionCookies(targetRecordId).subscribe({
      next: result => {
        this.cookieStatus.set(result.valid ? 'valid' : 'invalid');
        this.cookieMessage.set(result.message);
        this.appendAutomationLog(`Validate cookies result: ${result.message}`);
        this.showMessage(result.message);
      },
      error: error => {
        const details = this.extractErrorDetails(error);
        this.cookieStatus.set('invalid');
        this.cookieMessage.set(details.message);
        this.appendAutomationLogs(details.progress);
        this.appendAutomationLog(`Validate cookies error: ${details.message}`);
        this.showApiErrorMessage(error, details.message);
      },
      complete: () => this.validatingCookies.set(false),
    });
  }

  protected syncRevisionHistory(): void {
    this.resetAutomationLogs('Sync revisions');

    const baseId = this.selectedBaseId();
    const tableId = this.selectedEntityId();
    const tableName = this.selectedEntityName();
    if (!baseId || !tableId || !tableName) {
      this.showMessage('Select a base and entity before syncing revisions.');
      return;
    }

    const aliases = tableId === tableName ? [] : [tableName];
    this.appendAutomationLog(
      `Running revision sync for base=${baseId}, entity=${tableName} (${tableId}).`,
    );

    this.syncingRevisions.set(true);
    this.api.syncRevisions(baseId, tableId, aliases).subscribe({
      next: result => {
        this.appendAutomationLog(
          `Revision sync finished: records=${result.recordsProcessed}, fetched=${result.fetched}, inserted=${result.inserted}, updated=${result.updated}, skipped=${result.skipped}.`,
        );
        if (Array.isArray(result.errors) && result.errors.length > 0) {
          this.appendAutomationLog(
            `Revision sync errors: ${result.errors.slice(0, 3).join(' | ')}`,
          );
        }

        this.showMessage(
          `Revision sync complete. Records ${result.recordsProcessed}, fetched ${result.fetched}, inserted ${result.inserted}, updated ${result.updated}.`,
        );

        // Refresh grid data since entity records were auto-synced
        this.loadEntityData();
      },
      error: error => {
        this.appendAutomationLog(
          'Revision sync failed. Validate cookies and retry.',
        );
        this.showApiErrorMessage(
          error,
          'Revision sync failed. Validate cookies and retry.',
        );
      },
      complete: () => this.syncingRevisions.set(false),
    });
  }

  protected loadBases(): void {
    if (this.loadingBases()) {
      return;
    }

    this.loadingBases.set(true);
    this.api
      .syncBases()
      .pipe(finalize(() => this.loadingBases.set(false)))
      .subscribe({
        next: result => {
          this.bases.set(result.bases);
          this.tables.set([]);
          this.selectedBaseId.set('');
          this.selectedEntityId.set('');
          this.selectedEntityName.set('');
          this.revisionHistoryCache.clear();
          this.rowDetailsOpen.set(false);
          this.selectedRowData.set(null);
          this.selectedRowRevisions.set([]);
          this.selectedRowComments.set([]);
          this.updateGridData([], this.gridColumnDefs());

          const firstBase = result.bases[0];
          if (firstBase) {
            this.selectedBaseId.set(firstBase.id);
            this.loadTables();
          }

          this.showMessage(
            firstBase
              ? `Loaded ${result.count} bases. Selected ${firstBase.name}.`
              : 'No bases available for this Airtable account.',
          );
        },
        error: error =>
          this.showApiErrorMessage(error, 'Failed to load bases.'),
      });
  }

  protected loadTables(): void {
    const baseId = this.selectedBaseId();
    if (!baseId) {
      this.showMessage('Pick a base first.');
      return;
    }

    this.loadingTables.set(true);
    this.api.syncTables(baseId).subscribe({
      next: result => {
        this.tables.set(result.tables);
        const firstEntity = result.tables[0];
        if (firstEntity) {
          this.onEntityChanged(firstEntity.id);
        } else {
          this.selectedEntityId.set('');
          this.selectedEntityName.set('');
          this.updateGridData([], this.gridColumnDefs());
        }

        this.showMessage(
          firstEntity
            ? `Loaded ${result.count} collections. Selected ${firstEntity.name}.`
            : 'No entities found in selected base.',
        );
      },
      error: error => this.showApiErrorMessage(error, 'Failed to load tables.'),
      complete: () => this.loadingTables.set(false),
    });
  }

  protected syncSelectedEntity(): void {
    const baseId = this.selectedBaseId();
    const tableId = this.selectedEntityId();
    const tableName = this.selectedEntityName();

    if (!baseId || !tableId || !tableName) {
      this.showMessage('Select both base and entity.');
      return;
    }

    const isUsersEntity = tableName.toLowerCase() === 'users';
    const syncRequest = isUsersEntity
      ? this.api.syncUsers(baseId)
      : this.api.syncTickets(baseId, tableId);

    this.syncingEntity.set(true);
    syncRequest.subscribe({
      next: result => {
        this.showMessage(
          `Sync complete. Fetched ${result.fetched}, inserted ${result.inserted}, updated ${result.updated}.`,
        );

        if (Array.isArray(result.rows) && Array.isArray(result.fields)) {
          this.applyCollectionData(result.fields, result.rows, result.count);
          return;
        }

        this.loadEntityData();
      },
      error: error => this.showApiErrorMessage(error, 'Entity sync failed.'),
      complete: () => this.syncingEntity.set(false),
    });
  }

  protected loadEntityData(): void {
    const baseId = this.selectedBaseId();
    const tableId = this.selectedEntityId();
    const tableName = this.selectedEntityName();
    if (!baseId || !tableId || !tableName) {
      this.showMessage('Select a base and entity first.');
      return;
    }

    const aliases = tableId === tableName ? [] : [tableName];

    this.loadingEntityData.set(true);
    this.api.getCollectionData(baseId, tableId, aliases).subscribe({
      next: result => {
        this.applyCollectionData(result.fields, result.rows, result.count);
      },
      error: error =>
        this.showApiErrorMessage(error, 'Failed to load collection data.'),
      complete: () => this.loadingEntityData.set(false),
    });
  }

  protected onBaseChanged(): void {
    this.tables.set([]);
    this.selectedEntityId.set('');
    this.selectedEntityName.set('');
    this.revisionHistoryCache.clear();
    this.rowDetailsOpen.set(false);
    this.selectedRowData.set(null);
    this.selectedRowRevisions.set([]);
    this.selectedRowComments.set([]);
    this.updateGridData([], this.gridColumnDefs());
    this.loadTables();
  }

  protected onEntityChanged(entityId: string): void {
    const table = this.tables().find(item => item.id === entityId);
    this.selectedEntityId.set(entityId);
    this.selectedEntityName.set(table?.name ?? '');
    this.revisionHistoryCache.clear();
    this.rowDetailsOpen.set(false);
    this.selectedRowData.set(null);
    this.selectedRowRevisions.set([]);
    this.selectedRowComments.set([]);
    this.updateGridData([], this.gridColumnDefs());

    if (entityId && table?.name) {
      this.loadEntityData();
    }
  }

  private updateGridData(
    rows: Array<Record<string, unknown>>,
    columns: ColDef[],
  ): void {
    this.rowData.set(rows);
    this.displayedRowCount.set(rows.length);

    if (!this.gridApi) {
      return;
    }

    this.gridApi.setGridOption('columnDefs', columns);
    this.gridApi.setGridOption('rowData', rows);
    this.gridApi.onFilterChanged();
  }

  private applyCollectionData(
    fields: string[],
    rows: Array<Record<string, unknown>>,
    count?: number,
  ): void {
    const orderedFields = this.orderFields(fields);

    const columns: ColDef[] = orderedFields.map(field => ({
      field,
      headerName: this.toTitleCase(field),
      pinned: field === 'recordId' ? ('left' as const) : undefined,
      valueFormatter: params => this.formatCellValue(params),
    }));

    this.gridColumnDefs.set(columns);
    this.updateGridData(rows, columns);
    this.showMessage(
      `Loaded ${typeof count === 'number' ? count : rows.length} rows.`,
    );
  }

  private orderFields(fields: string[]): string[] {
    const uniqueFields = Array.from(new Set(fields));

    return uniqueFields.sort((left, right) => {
      const leftIndex =
        AirtableIntegrationComponent.preferredFieldOrder.indexOf(left);
      const rightIndex =
        AirtableIntegrationComponent.preferredFieldOrder.indexOf(right);

      const leftRank = leftIndex === -1 ? Number.MAX_SAFE_INTEGER : leftIndex;
      const rightRank =
        rightIndex === -1 ? Number.MAX_SAFE_INTEGER : rightIndex;

      if (leftRank !== rightRank) {
        return leftRank - rightRank;
      }

      return left.localeCompare(right);
    });
  }

  private toTitleCase(value: string): string {
    return value
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, char => char.toUpperCase());
  }

  private formatCellValue(params: ValueFormatterParams): string {
    const { value } = params;
    const fieldName =
      typeof params.colDef?.field === 'string'
        ? params.colDef.field.toLowerCase()
        : '';

    if (fieldName === 'assignee') {
      return this.formatAssigneeValue(value);
    }

    if (value === null || value === undefined) {
      return '';
    }

    if (typeof value === 'object') {
      return JSON.stringify(value);
    }

    if (typeof value !== 'string') {
      return String(value);
    }

    const trimmed = value.trim();
    if (!(trimmed.startsWith('{') || trimmed.startsWith('['))) {
      return value;
    }

    try {
      const parsed = JSON.parse(trimmed);
      return JSON.stringify(parsed);
    } catch {
      return value;
    }
  }

  private formatAssigneeValue(value: unknown): string {
    const parsed = this.parsePotentialJson(value);

    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const assignee = parsed as {
        id?: unknown;
        email?: unknown;
        name?: unknown;
      };

      if (typeof assignee.name === 'string' && assignee.name.trim()) {
        return assignee.name.trim();
      }

      if (typeof assignee.email === 'string' && assignee.email.trim()) {
        return assignee.email.trim();
      }

      if (typeof assignee.id === 'string' && assignee.id.trim()) {
        return assignee.id.trim();
      }
    }

    return typeof value === 'string' ? value : String(value ?? '');
  }

  private parsePotentialJson(value: unknown): unknown {
    if (typeof value !== 'string') {
      return value;
    }

    const trimmed = value.trim();
    if (!(trimmed.startsWith('{') || trimmed.startsWith('['))) {
      return value;
    }

    try {
      return JSON.parse(trimmed);
    } catch {
      return value;
    }
  }

  private toDetailLines(value: unknown): string[] {
    if (value === null || value === undefined || value === '') {
      return [''];
    }

    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          return this.toDetailLines(JSON.parse(trimmed));
        } catch {
          return [value];
        }
      }

      return [value];
    }

    if (Array.isArray(value)) {
      if (!value.length) {
        return ['[]'];
      }

      return value.flatMap((item, index) => {
        const rendered = this.toDetailLines(item);
        return rendered.map(line => `[${index}] ${line}`);
      });
    }

    if (typeof value === 'object') {
      const entries = Object.entries(value as Record<string, unknown>);
      if (!entries.length) {
        return ['{}'];
      }

      return entries.map(
        ([key, fieldValue]) =>
          `${key}: ${this.toInlineDetailValue(fieldValue)}`,
      );
    }

    return [String(value)];
  }

  private toInlineDetailValue(value: unknown): string {
    if (value === null || value === undefined) {
      return '';
    }

    if (Array.isArray(value)) {
      return value.map(item => this.toInlineDetailValue(item)).join(', ');
    }

    if (typeof value === 'object') {
      try {
        return JSON.stringify(value);
      } catch {
        return '[object]';
      }
    }

    return String(value);
  }

  private showMessage(message: string): void {
    this.snackBar.open(message, 'Close', { duration: 3000 });
  }

  private showApiErrorMessage(error: unknown, fallback: string): void {
    if (this.isUnauthenticatedError(error)) {
      this.showMessage('Please connect to Airtable.');
      return;
    }

    this.showMessage(fallback);
  }

  private isUnauthenticatedError(error: unknown): boolean {
    return (
      error instanceof HttpErrorResponse &&
      (error.status === 401 || error.status === 403)
    );
  }

  private appendAutomationLog(message: string): void {
    const now = new Date().toISOString();
    this.automationLogs.update(logs =>
      [...logs, `${now} ${message}`].slice(-40),
    );
  }

  private resetAutomationLogs(action: string): void {
    this.automationLogs.set([]);
    this.appendAutomationLog(`Started action: ${action}`);
  }

  private appendAutomationLogs(messages: string[]): void {
    if (!messages.length) {
      return;
    }

    const now = new Date().toISOString();
    this.automationLogs.update(logs =>
      [...logs, ...messages.map(message => `${now} ${message}`)].slice(-40),
    );
  }

  private extractErrorDetails(error: unknown): {
    message: string;
    progress: string[];
  } {
    const defaultMessage = 'Browser automation request failed.';
    const payload =
      typeof error === 'object' && error !== null
        ? (error as { error?: { error?: string; progress?: unknown } }).error
        : undefined;

    const message =
      typeof payload?.error === 'string' ? payload.error : defaultMessage;
    const progress = Array.isArray(payload?.progress)
      ? payload.progress.filter(item => typeof item === 'string')
      : [];

    return { message, progress };
  }
}
