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
  columnType: string;
  groupType: string;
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
  groupType?: string;
  [key: string]: unknown;
};

export type AirtableComment = {
  id: string;
  rowId: string;
  userId: string;
  text: string;
  createdTime: string;
  lastUpdatedTime?: string | null;
};

export type AirtableUserInfo = {
  id: string;
  email?: string;
  name?: string;
  profilePicUrl?: string;
};

export type AirtableRowActivityData = {
  orderedActivityAndCommentIds?: string[];
  rowActivityInfoById?: Record<string, AirtableActivityEntry>;
  commentsById?: Record<string, AirtableComment>;
  rowActivityOrCommentUserObjById?: Record<string, AirtableUserInfo>;
  offset?: string | null;
  offsetV2?: string | null;
};

export type AirtableRowActivityResponse = {
  msg?: string;
  data?: AirtableRowActivityData;
};

export type RowActivitiesResult = {
  activities: AirtableActivityEntry[];
  comments: AirtableComment[];
  users: Record<string, AirtableUserInfo>;
};
