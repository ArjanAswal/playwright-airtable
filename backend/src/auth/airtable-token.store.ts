import { decrypt, encrypt } from './crypto.js';
import { AirtableIntegrationModel } from '../db/models/airtable-integration.model.js';

export type TokenSet = {
  accessToken: string;
  refreshToken: string;
  scope: string;
  tokenType: string;
  expiresIn: number;
  airtableUserId?: string;
  raw: unknown;
};

export type StoredToken = {
  userId: string;
  accessToken: string;
  refreshToken: string;
  scope: string;
  tokenType: string;
  expiresAt: Date;
};

export async function upsertTokenSet(
  userId: string,
  tokenSet: TokenSet,
): Promise<void> {
  const expiresAt = new Date(Date.now() + tokenSet.expiresIn * 1000);

  await AirtableIntegrationModel.updateOne(
    { userId },
    {
      $set: {
        userId,
        accessToken: encrypt(tokenSet.accessToken),
        refreshToken: encrypt(tokenSet.refreshToken),
        scope: tokenSet.scope,
        tokenType: tokenSet.tokenType,
        expiresAt,
        airtableUserId: tokenSet.airtableUserId,
        rawTokenResponse: tokenSet.raw,
      },
    },
    { upsert: true },
  );
}

export async function getTokenSet(userId: string): Promise<StoredToken | null> {
  const token = await AirtableIntegrationModel.findOne({ userId })
    .select('accessToken refreshToken scope tokenType expiresAt')
    .lean<{
      accessToken: string;
      refreshToken: string;
      scope: string;
      tokenType: string;
      expiresAt: Date;
    }>();
  if (!token) {
    return null;
  }

  return {
    userId,
    accessToken: decrypt(token.accessToken),
    refreshToken: decrypt(token.refreshToken),
    scope: token.scope,
    tokenType: token.tokenType,
    expiresAt: token.expiresAt,
  };
}
