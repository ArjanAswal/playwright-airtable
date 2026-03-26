import mongoose, { InferSchemaType } from 'mongoose';

const airtablePageSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    baseId: { type: String, required: true, index: true },
    tableIdOrName: { type: String, required: true, index: true },
    airtableRecordId: { type: String, required: true, index: true },
    endpointType: { type: String, enum: ['tickets', 'users'], required: true },
    createdTime: { type: Date },
    fields: { type: mongoose.Schema.Types.Mixed, required: true },
    rawRecord: { type: mongoose.Schema.Types.Mixed, required: true },
    syncedAt: { type: Date, required: true },
  },
  {
    timestamps: true,
    collection: 'airtable_pages',
  },
);

airtablePageSchema.index(
  { userId: 1, baseId: 1, tableIdOrName: 1, airtableRecordId: 1 },
  { unique: true },
);

export type AirtablePageDocument = InferSchemaType<typeof airtablePageSchema>;

export const AirtablePageModel =
  mongoose.models.AirtablePage ||
  mongoose.model('AirtablePage', airtablePageSchema);
