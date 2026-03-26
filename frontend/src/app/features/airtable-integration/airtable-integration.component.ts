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
  protected readonly activeIntegration = signal('airtable');
  protected readonly authenticatedUserId = signal('');
  protected readonly bases = signal<AirtableBase[]>([]);
  protected readonly tables = signal<AirtableTable[]>([]);
  protected readonly selectedBaseId = signal('');
  protected readonly selectedEntity = signal('');
  protected readonly searchKeyword = signal('');
  protected readonly rowData = signal<Array<Record<string, unknown>>>([]);
  protected readonly gridColumnDefs = signal<ColDef[]>([
    { field: 'recordId', headerName: 'Record ID' },
    { field: 'createdTime', headerName: 'Created' },
    { field: 'syncedAt', headerName: 'Synced' },
  ]);

  protected readonly canSyncEntity = computed(
    () => Boolean(this.selectedBaseId()) && Boolean(this.selectedEntity()),
  );

  protected readonly defaultColDef: ColDef = {
    sortable: true,
    filter: true,
    floatingFilter: true,
    resizable: true,
    flex: 1,
    minWidth: 140,
  };

  constructor(
    private readonly api: AirtableSyncApi,
    private readonly route: ActivatedRoute,
    private readonly snackBar: MatSnackBar,
  ) {
    this.loadAuthenticatedUser();

    this.route.queryParamMap.subscribe(params => {
      if (params.get('connected') === 'true') {
        this.showMessage('Airtable connected. Load bases to continue.');
      }
    });
  }

  private loadAuthenticatedUser(): void {
    this.api.getAuthenticatedUser().subscribe({
      next: user => this.authenticatedUserId.set(user.userId),
      error: () =>
        this.showMessage(
          'No Airtable session found yet. Click Connect Airtable to authenticate.',
        ),
    });
  }

  protected connectAirtable(): void {
    this.api.startOAuth();
  }

  protected loadBases(): void {
    this.api.syncBases().subscribe({
      next: result => {
        this.bases.set(result.bases);
        this.tables.set([]);
        this.selectedBaseId.set('');
        this.selectedEntity.set('');
        this.rowData.set([]);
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

    this.api.syncTables(baseId).subscribe({
      next: result => {
        this.tables.set(result.tables);
        this.selectedEntity.set('');
        this.showMessage(`Loaded ${result.count} collections.`);
      },
      error: () => this.showMessage('Failed to load tables.'),
    });
  }

  protected syncSelectedEntity(): void {
    const baseId = this.selectedBaseId();
    const tableIdOrName = this.selectedEntity();

    if (!baseId || !tableIdOrName) {
      this.showMessage('Select both base and entity.');
      return;
    }

    const selected = this.tables().find(table => table.id === tableIdOrName);
    const isUsersEntity = selected?.name.toLowerCase() === 'users';
    const syncRequest = isUsersEntity
      ? this.api.syncUsers(baseId)
      : this.api.syncTickets(baseId, tableIdOrName);

    syncRequest.subscribe({
      next: result => {
        this.showMessage(
          `Sync complete. Fetched ${result.fetched}, inserted ${result.inserted}, updated ${result.updated}.`,
        );
        this.loadEntityData();
      },
      error: () => this.showMessage('Entity sync failed.'),
    });
  }

  protected loadEntityData(): void {
    const baseId = this.selectedBaseId();
    const tableIdOrName = this.selectedEntity();
    if (!baseId || !tableIdOrName) {
      this.showMessage('Select a base and entity first.');
      return;
    }

    this.api.getCollectionData(baseId, tableIdOrName).subscribe({
      next: result => {
        this.rowData.set(result.rows);
        this.gridColumnDefs.set(
          result.fields.map(field => ({
            field,
            headerName: this.toTitleCase(field),
          })),
        );
        this.showMessage(`Loaded ${result.count} rows.`);
      },
      error: () => this.showMessage('Failed to load collection data.'),
    });
  }

  protected onBaseChanged(): void {
    this.tables.set([]);
    this.selectedEntity.set('');
    this.rowData.set([]);
    this.loadTables();
  }

  protected onEntityChanged(): void {
    this.rowData.set([]);
  }

  private toTitleCase(value: string): string {
    return value
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, char => char.toUpperCase());
  }

  private showMessage(message: string): void {
    this.snackBar.open(message, 'Close', { duration: 3000 });
  }
}
