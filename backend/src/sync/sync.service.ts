import { airtableClient } from '../airtable/airtable.client.js';
import { SyncSummary } from '../airtable/types.js';
import { AirtablePageModel } from '../db/models/airtable-page.model.js';

function normalizeValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return '';
  }

  if (Array.isArray(value)) {
    return value.map(normalizeValue).join(', ');
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value === 'object') {
    return JSON.stringify(value);
  }

  return value;
}

function normalizeFields(
  fields: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, normalizeValue(value)]),
  );
}

function emptySummary(): SyncSummary {
  return { fetched: 0, inserted: 0, updated: 0, skipped: 0, errors: [] };
}

export async function syncBases(userId: string) {
  const bases = await airtableClient.fetchBases(userId);
  return { count: bases.length, bases };
}

export async function syncTables(userId: string, baseId: string) {
  const tables = await airtableClient.fetchTables(userId, baseId);
  return { count: tables.length, tables };
}

export async function syncTableRecords(
  userId: string,
  baseId: string,
  tableIdOrName: string,
  endpointType: 'tickets' | 'users',
): Promise<SyncSummary> {
  const summary = emptySummary();
  const records = await airtableClient.fetchRecords(
    userId,
    baseId,
    tableIdOrName,
  );
  summary.fetched = records.length;

  for (const record of records) {
    try {
      const result = await AirtablePageModel.updateOne(
        {
          userId,
          baseId,
          tableIdOrName,
          airtableRecordId: record.id,
        },
        {
          $set: {
            endpointType,
            createdTime: record.createdTime
              ? new Date(record.createdTime)
              : undefined,
            fields: record.fields,
            rawRecord: record,
            syncedAt: new Date(),
          },
        },
        { upsert: true },
      );

      if (result.upsertedCount > 0) {
        summary.inserted += 1;
      } else if (result.modifiedCount > 0) {
        summary.updated += 1;
      } else {
        summary.skipped += 1;
      }
    } catch (error) {
      summary.errors.push(
        error instanceof Error ? error.message : 'Unknown Mongo upsert error',
      );
    }
  }

  return summary;
}

export async function getSyncedCollectionData(
  userId: string,
  baseId: string,
  tableIdOrName: string,
  tableAliases: string[] = [],
) {
  const tableKeys = Array.from(
    new Set([tableIdOrName, ...tableAliases].filter(Boolean)),
  );

  const docs = await AirtablePageModel.find({
    userId,
    baseId,
    tableIdOrName: { $in: tableKeys },
  })
    .sort({ createdTime: -1 })
    .lean();

  const rows = docs.map(doc => ({
    recordId: doc.airtableRecordId,
    createdTime: doc.createdTime ? new Date(doc.createdTime).toISOString() : '',
    syncedAt: doc.syncedAt ? new Date(doc.syncedAt).toISOString() : '',
    ...normalizeFields((doc.fields ?? {}) as Record<string, unknown>),
  }));

  const dynamicFields = Array.from(
    new Set(
      rows.flatMap(row =>
        Object.keys(row).filter(
          key => !['recordId', 'createdTime', 'syncedAt'].includes(key),
        ),
      ),
    ),
  ).sort((a, b) => a.localeCompare(b));

  return {
    count: rows.length,
    fields: ['recordId', 'createdTime', 'syncedAt', ...dynamicFields],
    rows,
  };
}
