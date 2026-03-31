import { AirtableIntegrationModel } from '../db/models/airtable-integration.model.js';
import { decrypt, encrypt } from './crypto.js';

export async function clearBrowserLoginData(userId: string): Promise<void> {
  await AirtableIntegrationModel.updateOne(
    { userId },
    {
      $unset: { revisionCookieHeader: '' },
      $set: { revisionCookieIsValid: false },
    },
  );
}

export async function saveRevisionCookieHeader(
  userId: string,
  cookieHeader: string,
): Promise<void> {
  await AirtableIntegrationModel.updateOne(
    { userId },
    {
      $set: {
        userId,
        revisionCookieHeader: encrypt(cookieHeader),
        revisionCookieValidatedAt: new Date(),
        revisionCookieIsValid: true,
      },
    },
    { upsert: true },
  );
}

export async function markRevisionCookiesInvalid(
  userId: string,
): Promise<void> {
  await AirtableIntegrationModel.updateOne(
    { userId },
    {
      $set: {
        revisionCookieValidatedAt: new Date(),
        revisionCookieIsValid: false,
      },
    },
  );
}

export async function getRevisionCookieHeader(
  userId: string,
): Promise<string | null> {
  const doc = await AirtableIntegrationModel.findOne({ userId })
    .select('revisionCookieHeader')
    .lean<{ revisionCookieHeader?: string }>();

  if (!doc?.revisionCookieHeader) {
    return null;
  }

  return decrypt(doc.revisionCookieHeader);
}

export async function markMfaVerified(userId: string): Promise<void> {
  await AirtableIntegrationModel.updateOne(
    { userId },
    {
      $set: {
        userId,
        lastMfaVerifiedAt: new Date(),
      },
    },
    { upsert: true },
  );
}
