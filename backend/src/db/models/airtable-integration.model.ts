import mongoose, { InferSchemaType } from 'mongoose';

const airtableIntegrationSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    accessToken: { type: String, required: true },
    refreshToken: { type: String, required: true },
    scope: { type: String, required: true },
    tokenType: { type: String, required: true, default: 'Bearer' },
    expiresAt: { type: Date, required: true },
    airtableUserId: { type: String },
    rawTokenResponse: { type: mongoose.Schema.Types.Mixed, required: true },
    browserLoginEmail: { type: String },
    browserLoginPassword: { type: String },
    revisionCookieHeader: { type: String },
    revisionCookieValidatedAt: { type: Date },
    revisionCookieIsValid: { type: Boolean, default: false },
    lastMfaVerifiedAt: { type: Date },
  },
  { timestamps: true, collection: 'airtable_integrations' },
);

airtableIntegrationSchema.index({ userId: 1 }, { unique: true });

export type AirtableIntegrationDocument = InferSchemaType<
  typeof airtableIntegrationSchema
>;

export const AirtableIntegrationModel =
  mongoose.models.AirtableIntegration ||
  mongoose.model('AirtableIntegration', airtableIntegrationSchema);
