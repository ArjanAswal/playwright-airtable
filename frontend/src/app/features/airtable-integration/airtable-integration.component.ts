import { CommonModule } from '@angular/common';
import { Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AgGridAngular } from 'ag-grid-angular';
import {
  ColDef,
  GridApi,
  GridReadyEvent,
  ValueFormatterParams,
} from 'ag-grid-community';
import {
  AirtableBase,
  AirtableSyncApi,
  AirtableTable,
} from '../../core/api/airtable-sync.api';

@Component({
  selector: 'app-airtable-integration',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    MatSnackBarModule,
    AgGridAngular,
  ],
  templateUrl: './airtable-integration.component.html',
  styleUrl: './airtable-integration.component.scss',
})
export class AirtableIntegrationComponent {
  protected readonly activeIntegration = signal('airtable');
  protected readonly isConnected = signal(false);
  protected readonly bases = signal<AirtableBase[]>([]);
  protected readonly tables = signal<AirtableTable[]>([]);
  protected readonly selectedBaseId = signal('');
  protected readonly selectedEntityId = signal('');
  protected readonly selectedEntityName = signal('');
  protected readonly searchKeyword = signal('');
  protected readonly loadingBases = signal(false);
  protected readonly loadingTables = signal(false);
  protected readonly syncingEntity = signal(false);
  protected readonly loadingEntityData = signal(false);
  protected readonly rowData = signal<Array<Record<string, unknown>>>([]);
  protected readonly displayedRowCount = signal(0);
  protected readonly gridColumnDefs = signal<ColDef[]>([
    { field: 'recordId', headerName: 'Record ID', pinned: 'left' },
    { field: 'createdTime', headerName: 'Created' },
    { field: 'syncedAt', headerName: 'Synced' },
  ]);

  protected readonly canSyncEntity = computed(
    () => Boolean(this.selectedBaseId()) && Boolean(this.selectedEntityId()),
  );

  protected readonly isBusy = computed(
    () =>
      this.loadingBases() ||
      this.loadingTables() ||
      this.syncingEntity() ||
      this.loadingEntityData(),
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

  constructor(
    private readonly api: AirtableSyncApi,
    private readonly route: ActivatedRoute,
    private readonly snackBar: MatSnackBar,
  ) {
    this.refreshConnectionStatus();

    this.route.queryParamMap.subscribe(params => {
      if (params.get('connected') === 'true') {
        this.isConnected.set(true);
        this.showMessage('Airtable connected. Load bases to continue.');
      }
    });
  }

  private refreshConnectionStatus(): void {
    this.api.getAuthenticatedUser().subscribe({
      next: () => this.isConnected.set(true),
      error: () => this.isConnected.set(false),
    });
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
        this.updateGridData([], this.gridColumnDefs());
        this.showMessage('Disconnected from Airtable session.');
      },
      error: () => this.showMessage('Failed to disconnect Airtable session.'),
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

  protected connectAirtable(): void {
    this.api.startOAuth();
  }

  protected loadBases(): void {
    this.loadingBases.set(true);
    this.api.syncBases().subscribe({
      next: result => {
        this.bases.set(result.bases);
        this.tables.set([]);
        this.selectedBaseId.set('');
        this.selectedEntityId.set('');
        this.selectedEntityName.set('');
        this.updateGridData([], this.gridColumnDefs());
        this.showMessage(`Loaded ${result.count} bases.`);
      },
      error: () => this.showMessage('Failed to load bases.'),
      complete: () => this.loadingBases.set(false),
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
        this.selectedEntityId.set('');
        this.selectedEntityName.set('');
        this.showMessage(`Loaded ${result.count} collections.`);
      },
      error: () => this.showMessage('Failed to load tables.'),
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
        this.loadEntityData();
      },
      error: () => this.showMessage('Entity sync failed.'),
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
        const columns: ColDef[] = result.fields.map(field => ({
          field,
          headerName: this.toTitleCase(field),
          pinned: field === 'recordId' ? ('left' as const) : undefined,
          valueFormatter: params => this.formatCellValue(params),
        }));

        this.gridColumnDefs.set(columns);
        this.showMessage(`Loaded ${result.count} rows.`);
        this.updateGridData(result.rows, columns);
      },
      error: () => this.showMessage('Failed to load collection data.'),
      complete: () => this.loadingEntityData.set(false),
    });
  }

  protected onBaseChanged(): void {
    this.tables.set([]);
    this.selectedEntityId.set('');
    this.selectedEntityName.set('');
    this.updateGridData([], this.gridColumnDefs());
    this.loadTables();
  }

  protected onEntityChanged(entityId: string): void {
    const table = this.tables().find(item => item.id === entityId);
    this.selectedEntityId.set(entityId);
    this.selectedEntityName.set(table?.name ?? '');
    this.updateGridData([], this.gridColumnDefs());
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

  private toTitleCase(value: string): string {
    return value
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, char => char.toUpperCase());
  }

  private formatCellValue(params: ValueFormatterParams): string {
    const { value } = params;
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

  private showMessage(message: string): void {
    this.snackBar.open(message, 'Close', { duration: 3000 });
  }
}
