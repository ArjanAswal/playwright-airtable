import mongoose, { InferSchemaType } from 'mongoose';

const airtableRevisionSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    baseId: { type: String, required: true, index: true },
    tableIdOrName: { type: String, required: true, index: true },
    issueId: { type: String, required: true, index: true },
    uuid: { type: String, required: true, index: true },
    columnType: { type: String, required: true },
    groupType: { type: String, default: 'cellUpdate' },
    oldValue: { type: String, default: '' },
    newValue: { type: String, default: '' },
    createdDate: { type: Date, required: true, index: true },
    authoredBy: { type: String, default: '' },
    rawActivity: { type: mongoose.Schema.Types.Mixed },
    syncedAt: { type: Date, required: true },
  },
  {
    timestamps: true,
    collection: 'airtable_revisions',
  },
);

airtableRevisionSchema.index(
  {
    userId: 1,
    baseId: 1,
    tableIdOrName: 1,
    issueId: 1,
    uuid: 1,
    columnType: 1,
  },
  { unique: true },
);

export type AirtableRevisionDocument = InferSchemaType<
  typeof airtableRevisionSchema
>;

export const AirtableRevisionModel =
  mongoose.models.AirtableRevision ||
  mongoose.model('AirtableRevision', airtableRevisionSchema);
