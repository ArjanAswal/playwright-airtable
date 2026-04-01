import mongoose, { InferSchemaType } from 'mongoose';

const airtableCommentSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    baseId: { type: String, required: true, index: true },
    tableIdOrName: { type: String, required: true, index: true },
    recordId: { type: String, required: true, index: true },
    commentId: { type: String, required: true },
    authorUserId: { type: String, default: '' },
    authorName: { type: String, default: '' },
    authorEmail: { type: String, default: '' },
    text: { type: String, default: '' },
    createdTime: { type: Date, required: true },
    lastUpdatedTime: { type: Date },
    syncedAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'airtable_comments' },
);

airtableCommentSchema.index(
  { userId: 1, baseId: 1, tableIdOrName: 1, recordId: 1, commentId: 1 },
  { unique: true },
);

export type AirtableCommentDocument = InferSchemaType<
  typeof airtableCommentSchema
>;

export const AirtableCommentModel =
  mongoose.models.AirtableComment ||
  mongoose.model('AirtableComment', airtableCommentSchema);
