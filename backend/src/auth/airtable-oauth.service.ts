import axios from 'axios';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { consumeState, saveState } from './oauth-state.store.js';
import {
  getTokenSet,
  TokenSet,
  upsertTokenSet,
} from './airtable-token.store.js';

type TokenEndpointResponse = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
  scope: string;
};

const tokenClient = axios.create({
  baseURL: 'https://airtable.com/oauth2/v1',
  timeout: 20000,
});

function toBase64Url(value: Buffer): string {
  return value.toString('base64url');
}

function generateCodeVerifier(): string {
  return toBase64Url(crypto.randomBytes(32));
}

function generateCodeChallenge(codeVerifier: string): string {
  return toBase64Url(crypto.createHash('sha256').update(codeVerifier).digest());
}

function basicAuthHeader(): string {
  const credentials = Buffer.from(
    `${env.AIRTABLE_CLIENT_ID}:${env.AIRTABLE_CLIENT_SECRET}`,
  ).toString('base64');
  return `Basic ${credentials}`;
}

export async function buildAuthorizationUrl(userId: string): Promise<string> {
  const state = crypto.randomBytes(16).toString('hex');
  const codeVerifier = generateCodeVerifier();
  const codeChallenge = generateCodeChallenge(codeVerifier);

  await saveState(state, userId, codeVerifier);

  const url = new URL('https://airtable.com/oauth2/v1/authorize');
  url.searchParams.set('client_id', env.AIRTABLE_CLIENT_ID);
  url.searchParams.set('redirect_uri', env.AIRTABLE_REDIRECT_URI);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', env.AIRTABLE_SCOPES);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');

  return url.toString();
}

export async function exchangeCodeForToken(
  code: string,
  state: string,
): Promise<string> {
  const stateEntry = await consumeState(state);
  if (!stateEntry) {
    throw new Error('Invalid or expired OAuth state.');
  }

  const response = await tokenClient.post<TokenEndpointResponse>(
    '/token',
    new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: env.AIRTABLE_REDIRECT_URI,
      code_verifier: stateEntry.codeVerifier,
    }),
    {
      headers: {
        Authorization: basicAuthHeader(),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    },
  );

  const tokenSet: TokenSet = {
    accessToken: response.data.access_token,
    refreshToken: response.data.refresh_token,
    expiresIn: response.data.expires_in,
    tokenType: response.data.token_type,
    scope: response.data.scope,
    raw: response.data,
  };

  await upsertTokenSet(stateEntry.userId, tokenSet);
  return stateEntry.userId;
}

export async function ensureFreshAccessToken(userId: string): Promise<string> {
  const tokenSet = await getTokenSet(userId);
  if (!tokenSet) {
    throw new Error('No Airtable integration found for user.');
  }

  const expiresSoon = tokenSet.expiresAt.getTime() - Date.now() <= 60_000;
  if (!expiresSoon) {
    return tokenSet.accessToken;
  }

  const response = await tokenClient.post<TokenEndpointResponse>(
    '/token',
    new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tokenSet.refreshToken,
    }),
    {
      headers: {
        Authorization: basicAuthHeader(),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    },
  );

  await upsertTokenSet(userId, {
    accessToken: response.data.access_token,
    refreshToken: response.data.refresh_token ?? tokenSet.refreshToken,
    expiresIn: response.data.expires_in,
    tokenType: response.data.token_type,
    scope: response.data.scope,
    raw: response.data,
  });

  const refreshed = await getTokenSet(userId);
  if (!refreshed) {
    throw new Error('Failed to refresh Airtable token.');
  }

  return refreshed.accessToken;
}
