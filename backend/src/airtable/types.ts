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
