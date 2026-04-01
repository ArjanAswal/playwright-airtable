export type AirtableBase = {
  id: string;
  name: string;
  permissionLevel?: string;
};

export type AirtableTable = {
  id: string;
  name: string;
  primaryFieldId?: string;
};

export type AirtableRecord = {
  id: string;
  createdTime: string;
  fields: Record<string, unknown>;
};

export type AirtableListResponse<T> = {
  records: T[];
  offset?: string;
};

export type SyncSummary = {
  fetched: number;
  inserted: number;
  updated: number;
  skipped: number;
  errors: string[];
};

export type RevisionChange = {
  uuid: string;
  issueId: string;
  columnType: 'Assignee' | 'Status';
  oldValue: string;
  newValue: string;
  createdDate: Date;
  authoredBy: string;
  rawActivity: unknown;
};

export type RevisionSyncSummary = SyncSummary & {
  recordsProcessed: number;
};

export type AirtableActivityEntry = {
  id?: string;
  activityId?: string;
  createdTime?: string;
  originatingUserId?: string;
  diffRowHtml?: string;
  [key: string]: unknown;
};

export type AirtableRowActivityResponse = {
  data?: {
    rowActivityInfoById?: Record<string, AirtableActivityEntry>;
    cursor?: string;
  };
};
