import { airtableClient } from '../airtable/airtable.client.js';
import {
  AirtableActivityEntry,
  AirtableComment,
  AirtableUserInfo,
  RevisionChange,
  RevisionSyncSummary,
  RowActivitiesResult,
  SyncSummary,
} from '../airtable/types.js';
import { env } from '../config/env.js';
import { AirtableCommentModel } from '../db/models/airtable-comment.model.js';
import { AirtablePageModel } from '../db/models/airtable-page.model.js';
import { AirtableRevisionModel } from '../db/models/airtable-revision.model.js';
import { markRevisionCookiesInvalid } from '../auth/revision-cookie.store.js';
import { load } from 'cheerio';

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

function emptyRevisionSummary(): RevisionSyncSummary {
  return {
    fetched: 0,
    inserted: 0,
    updated: 0,
    skipped: 0,
    errors: [],
    recordsProcessed: 0,
  };
}

function parseAllFieldChangesFromHtml(
  html: string,
): Array<{ fieldName: string; oldValue: string; newValue: string }> {
  const $ = load(html);
  const results: Array<{
    fieldName: string;
    oldValue: string;
    newValue: string;
  }> = [];

  $('.historicalCellContainer').each((_, container) => {
    const fieldLabel = $(container).children('div').first().text().trim();
    if (!fieldLabel) {
      return;
    }

    const valueContainer = $(container).find('.historicalCellValueContainer');
    if (!valueContainer.length) {
      return;
    }

    // Old value: strikethrough text
    const oldValue = valueContainer
      .find('span[style*="line-through"]')
      .first()
      .text()
      .trim();

    // New value: text with success background, or non-strikethrough content
    let newValue = valueContainer
      .find('[class*="colors-background-success"]')
      .first()
      .text()
      .trim();

    if (!newValue) {
      // Fallback: find span without line-through that contains a truncate div
      newValue = valueContainer
        .find('span:not([style*="line-through"]) div.truncate-pre')
        .first()
        .text()
        .trim();
    }

    if (!newValue) {
      // Broader fallback: any non-strikethrough .truncate text
      newValue = valueContainer
        .find('.truncate')
        .filter((_, el) => !$(el).closest('span[style*="line-through"]').length)
        .first()
        .text()
        .trim();
    }

    if (!oldValue && !newValue) {
      return;
    }

    results.push({ fieldName: fieldLabel, oldValue, newValue });
  });

  return results;
}

function extractRelevantChanges(
  issueId: string,
  activity: AirtableActivityEntry,
): RevisionChange[] {
  const activityId =
    (typeof activity.activityId === 'string' && activity.activityId) ||
    (typeof activity.id === 'string' && activity.id);
  const createdTime =
    typeof activity.createdTime === 'string' ? activity.createdTime : undefined;
  const authoredBy =
    typeof activity.originatingUserId === 'string'
      ? activity.originatingUserId
      : '';
  const diffRowHtml =
    typeof activity.diffRowHtml === 'string' ? activity.diffRowHtml : '';
  const groupType =
    typeof activity.groupType === 'string' ? activity.groupType : 'cellUpdate';

  if (!activityId || !createdTime) {
    return [];
  }

  const createdDate = new Date(createdTime);
  if (Number.isNaN(createdDate.getTime())) {
    return [];
  }

  if (!diffRowHtml) {
    // Still record the activity even if no HTML diff (e.g. row creation with no visible field changes)
    return [];
  }

  const fieldChanges = parseAllFieldChangesFromHtml(diffRowHtml);

  return fieldChanges.map(change => ({
    uuid: activityId,
    issueId,
    columnType: change.fieldName,
    groupType,
    oldValue: change.oldValue,
    newValue: change.newValue,
    createdDate,
    authoredBy,
    rawActivity: activity,
  }));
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
): Promise<
  SyncSummary & {
    count: number;
    fields: string[];
    rows: Array<Record<string, unknown>>;
  }
> {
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

  const collectionData = await getSyncedCollectionData(
    userId,
    baseId,
    tableIdOrName,
  );

  return {
    ...summary,
    ...collectionData,
  };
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

export async function validateRevisionCookies(
  userId: string,
  recordId?: string,
): Promise<{ valid: boolean; message: string }> {
  const fallbackDoc = await AirtablePageModel.findOne({
    userId,
    endpointType: 'tickets',
  })
    .sort({ syncedAt: -1 })
    .select('airtableRecordId baseId tableIdOrName')
    .lean<{
      airtableRecordId?: string;
      baseId?: string;
      tableIdOrName?: string;
    }>();

  const targetRecordId =
    typeof recordId === 'string' && recordId.trim().length > 0
      ? recordId.trim()
      : fallbackDoc?.airtableRecordId;

  const targetBaseId = fallbackDoc?.baseId;
  const targetTableIdOrName = fallbackDoc?.tableIdOrName;

  if (!targetRecordId) {
    return {
      valid: false,
      message:
        'No synced ticket record found to validate cookies. Sync tickets or load data first.',
    };
  }

  try {
    await airtableClient.fetchRowActivities(userId, targetRecordId, {
      baseId: targetBaseId,
      tableIdOrName: targetTableIdOrName,
    });
    return { valid: true, message: 'Revision cookies are valid.' };
  } catch (error) {
    await markRevisionCookiesInvalid(userId);
    return {
      valid: false,
      message:
        error instanceof Error
          ? error.message
          : 'Unable to validate revision cookies.',
    };
  }
}

export async function syncRevisionHistory(
  userId: string,
  baseId: string,
  tableIdOrName: string,
  tableAliases: string[] = [],
): Promise<RevisionSyncSummary> {
  // Auto-sync entity records first so revision sync operates on fresh data
  try {
    await syncTableRecords(userId, baseId, tableIdOrName, 'tickets');
  } catch (error) {
    console.warn(
      `[revision-sync] Pre-sync of entity records failed: ${
        error instanceof Error ? error.message : error
      }`,
    );
  }

  const summary = emptyRevisionSummary();

  const tableKeys = Array.from(
    new Set([tableIdOrName, ...tableAliases].filter(Boolean)),
  );

  const pages = await AirtablePageModel.find({
    userId,
    baseId,
    tableIdOrName: { $in: tableKeys },
    endpointType: 'tickets',
  })
    .select('airtableRecordId tableIdOrName')
    .limit(env.REVISION_SYNC_MAX_RECORDS)
    .lean<{ airtableRecordId: string; tableIdOrName: string }[]>();

  summary.recordsProcessed = pages.length;

  for (const page of pages) {
    const recordSummary = await syncRevisionHistoryForRecord(
      userId,
      baseId,
      page.tableIdOrName,
      page.airtableRecordId,
    );

    summary.fetched += recordSummary.fetched;
    summary.inserted += recordSummary.inserted;
    summary.updated += recordSummary.updated;
    summary.skipped += recordSummary.skipped;
    summary.errors.push(
      ...recordSummary.errors.map(
        message => `record=${page.airtableRecordId}: ${message}`,
      ),
    );
  }

  return summary;
}

async function syncRevisionHistoryForRecord(
  userId: string,
  baseId: string,
  tableIdOrName: string,
  recordId: string,
): Promise<SyncSummary> {
  const summary = emptySummary();

  try {
    const result = await airtableClient.fetchRowActivities(userId, recordId, {
      baseId,
      tableIdOrName,
    });

    const relevantChanges = result.activities.flatMap(activity => {
      try {
        return extractRelevantChanges(recordId, activity);
      } catch (err) {
        console.warn(
          `[revision-sync] Failed to extract changes from activity ${activity.activityId ?? activity.id}: ${
            err instanceof Error ? err.message : err
          }`,
        );
        return [];
      }
    });
    summary.fetched = relevantChanges.length;

    for (const change of relevantChanges) {
      const upsertResult = await AirtableRevisionModel.updateOne(
        {
          userId,
          baseId,
          tableIdOrName,
          issueId: change.issueId,
          uuid: change.uuid,
          columnType: change.columnType,
        },
        {
          $set: {
            groupType: change.groupType,
            oldValue: change.oldValue,
            newValue: change.newValue,
            createdDate: change.createdDate,
            authoredBy: change.authoredBy,
            rawActivity: change.rawActivity,
            syncedAt: new Date(),
          },
        },
        { upsert: true },
      );

      if (upsertResult.upsertedCount > 0) {
        summary.inserted += 1;
      } else if (upsertResult.modifiedCount > 0) {
        summary.updated += 1;
      } else {
        summary.skipped += 1;
      }
    }

    // Persist comments
    for (const comment of result.comments) {
      const authorUser = result.users[comment.userId];
      await AirtableCommentModel.updateOne(
        {
          userId,
          baseId,
          tableIdOrName,
          recordId,
          commentId: comment.id,
        },
        {
          $set: {
            authorUserId: comment.userId,
            authorName: authorUser?.name ?? '',
            authorEmail: authorUser?.email ?? '',
            text: comment.text,
            createdTime: new Date(comment.createdTime),
            lastUpdatedTime: comment.lastUpdatedTime
              ? new Date(comment.lastUpdatedTime)
              : undefined,
            syncedAt: new Date(),
          },
        },
        { upsert: true },
      );
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown revision sync error';
    summary.errors.push(message);

    if (message.toLowerCase().includes('cookie')) {
      await markRevisionCookiesInvalid(userId);
    }
  }

  return summary;
}

export async function getSingleRecordRevisionHistory(
  userId: string,
  baseId: string,
  tableIdOrName: string,
  recordId: string,
  tableAliases: string[] = [],
) {
  const tableKeys = Array.from(
    new Set([tableIdOrName, ...tableAliases].filter(Boolean)),
  );

  const page = await AirtablePageModel.findOne({
    userId,
    baseId,
    tableIdOrName: { $in: tableKeys },
    airtableRecordId: recordId,
  }).lean<{
    airtableRecordId: string;
    createdTime?: Date;
    syncedAt?: Date;
    fields?: Record<string, unknown>;
    tableIdOrName: string;
  }>();

  const syncTableId = page?.tableIdOrName ?? tableIdOrName;
  const syncSummary = await syncRevisionHistoryForRecord(
    userId,
    baseId,
    syncTableId,
    recordId,
  );

  const revisionTableKeys = Array.from(new Set([...tableKeys, syncTableId]));

  const revisions = await AirtableRevisionModel.find({
    userId,
    baseId,
    tableIdOrName: { $in: revisionTableKeys },
    issueId: recordId,
  })
    .sort({ createdDate: -1 })
    .select(
      'issueId uuid columnType groupType oldValue newValue createdDate authoredBy rawActivity syncedAt',
    )
    .lean<
      {
        issueId: string;
        uuid: string;
        columnType: string;
        groupType?: string;
        oldValue: string;
        newValue: string;
        createdDate: Date;
        authoredBy: string;
        rawActivity: unknown;
        syncedAt: Date;
      }[]
    >();

  const comments = await AirtableCommentModel.find({
    userId,
    baseId,
    tableIdOrName: { $in: revisionTableKeys },
    recordId,
  })
    .sort({ createdTime: -1 })
    .select(
      'commentId authorUserId authorName authorEmail text createdTime lastUpdatedTime syncedAt',
    )
    .lean<
      {
        commentId: string;
        authorUserId: string;
        authorName: string;
        authorEmail: string;
        text: string;
        createdTime: Date;
        lastUpdatedTime?: Date;
        syncedAt: Date;
      }[]
    >();

  return {
    record: page
      ? {
          recordId: page.airtableRecordId,
          createdTime: page.createdTime
            ? new Date(page.createdTime).toISOString()
            : '',
          syncedAt: page.syncedAt ? new Date(page.syncedAt).toISOString() : '',
          ...normalizeFields(page.fields ?? {}),
        }
      : null,
    revisions: revisions.map(item => ({
      issueId: item.issueId,
      uuid: item.uuid,
      columnType: item.columnType,
      groupType: item.groupType ?? 'cellUpdate',
      oldValue: item.oldValue,
      newValue: item.newValue,
      createdDate: new Date(item.createdDate).toISOString(),
      authoredBy: item.authoredBy,
      rawActivity: item.rawActivity,
      syncedAt: new Date(item.syncedAt).toISOString(),
    })),
    comments: comments.map(item => ({
      commentId: item.commentId,
      authorUserId: item.authorUserId,
      authorName: item.authorName,
      authorEmail: item.authorEmail,
      text: item.text,
      createdTime: new Date(item.createdTime).toISOString(),
      lastUpdatedTime: item.lastUpdatedTime
        ? new Date(item.lastUpdatedTime).toISOString()
        : null,
      syncedAt: new Date(item.syncedAt).toISOString(),
    })),
    syncSummary,
  };
}
