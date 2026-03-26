import { CommonModule } from '@angular/common';
import { Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AgGridAngular } from 'ag-grid-angular';
import { ColDef } from 'ag-grid-community';
import {
  AirtableBase,
  AirtableSyncApi,
  AirtableTable,
  SyncSummary,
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
    MatSelectModule,
    MatSnackBarModule,
    AgGridAngular,
  ],
  templateUrl: './airtable-integration.component.html',
  styleUrl: './airtable-integration.component.scss',
})
export class AirtableIntegrationComponent {
  protected readonly userId = signal('default');
  protected readonly bases = signal<AirtableBase[]>([]);
  protected readonly tables = signal<AirtableTable[]>([]);
  protected readonly selectedBaseId = signal('');
  protected readonly selectedTable = signal('');
  protected readonly summaryRows = signal<
    Array<{ target: string } & SyncSummary>
  >([]);

  protected readonly canSyncTickets = computed(
    () => Boolean(this.selectedBaseId()) && Boolean(this.selectedTable()),
  );

  protected readonly columnDefs: ColDef[] = [
    { field: 'target', headerName: 'Target', flex: 1 },
    { field: 'fetched', headerName: 'Fetched', width: 110 },
    { field: 'inserted', headerName: 'Inserted', width: 110 },
    { field: 'updated', headerName: 'Updated', width: 110 },
    { field: 'skipped', headerName: 'Skipped', width: 110 },
    {
      field: 'errors',
      headerName: 'Errors',
      flex: 2,
      valueGetter: ({ data }) =>
        Array.isArray(data?.errors) ? data.errors.join(' | ') : '',
    },
  ];
  protected readonly defaultColDef: ColDef = {
    sortable: true,
    resizable: true,
  };

  constructor(
    private readonly api: AirtableSyncApi,
    private readonly route: ActivatedRoute,
    private readonly snackBar: MatSnackBar,
  ) {
    this.route.queryParamMap.subscribe(params => {
      const userId = params.get('userId');
      if (userId) {
        this.userId.set(userId);
      }

      if (params.get('connected') === 'true') {
        this.showMessage('Airtable connected. Load bases to continue.');
      }
    });
  }

  protected connectAirtable(): void {
    this.api.startOAuth(this.userId());
  }

  protected loadBases(): void {
    this.api.syncBases(this.userId()).subscribe({
      next: result => {
        this.bases.set(result.bases);
        this.tables.set([]);
        this.selectedBaseId.set('');
        this.selectedTable.set('');
        this.showMessage(`Loaded ${result.count} bases.`);
      },
      error: () => this.showMessage('Failed to load bases.'),
    });
  }

  protected loadTables(): void {
    const baseId = this.selectedBaseId();
    if (!baseId) {
      this.showMessage('Pick a base first.');
      return;
    }

    this.api.syncTables(this.userId(), baseId).subscribe({
      next: result => {
        this.tables.set(result.tables);
        this.selectedTable.set('');
        this.showMessage(`Loaded ${result.count} tables.`);
      },
      error: () => this.showMessage('Failed to load tables.'),
    });
  }

  protected syncTickets(): void {
    const baseId = this.selectedBaseId();
    const tableIdOrName = this.selectedTable();

    if (!baseId || !tableIdOrName) {
      this.showMessage('Select both base and table.');
      return;
    }

    this.api.syncTickets(this.userId(), baseId, tableIdOrName).subscribe({
      next: result => {
        this.pushSummaryRow(`Tickets: ${tableIdOrName}`, result);
        this.showMessage('Tickets sync complete.');
      },
      error: () => this.showMessage('Tickets sync failed.'),
    });
  }

  protected syncUsers(): void {
    const baseId = this.selectedBaseId();
    if (!baseId) {
      this.showMessage('Select a base first.');
      return;
    }

    this.api.syncUsers(this.userId(), baseId).subscribe({
      next: result => {
        this.pushSummaryRow('Users', result);
        this.showMessage('Users sync complete.');
      },
      error: () => this.showMessage('Users sync failed.'),
    });
  }

  private pushSummaryRow(target: string, result: SyncSummary): void {
    this.summaryRows.set([{ target, ...result }, ...this.summaryRows()]);
  }

  private showMessage(message: string): void {
    this.snackBar.open(message, 'Close', { duration: 3000 });
  }
}
