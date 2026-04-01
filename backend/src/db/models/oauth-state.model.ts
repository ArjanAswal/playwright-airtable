import mongoose, { InferSchemaType } from 'mongoose';

const oauthStateSchema = new mongoose.Schema(
  {
    state: { type: String, required: true },
    userId: { type: String, required: true },
    codeVerifier: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'oauth_states' },
);

oauthStateSchema.index({ state: 1 }, { unique: true });
oauthStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type OAuthStateDocument = InferSchemaType<typeof oauthStateSchema>;

export const OAuthStateModel =
  mongoose.models.OAuthState || mongoose.model('OAuthState', oauthStateSchema);
