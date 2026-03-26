import { Router } from 'express';
import { clearAuthCookie, setAuthCookie } from './auth-context.js';
import { env } from '../config/env.js';
import {
  buildAuthorizationUrl,
  exchangeCodeForToken,
} from './airtable-oauth.service.js';

export const airtableAuthRouter = Router();

airtableAuthRouter.post('/disconnect', (_req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

airtableAuthRouter.get('/start', (req, res) => {
  const userId = req.auth?.userId;
  if (!userId) {
    res.status(401).json({ error: 'Unauthenticated request.' });
    return;
  }

  const authUrl = buildAuthorizationUrl(userId);
  res.redirect(authUrl);
});

airtableAuthRouter.get('/me', (req, res) => {
  const userId = req.auth?.userId;
  if (!userId) {
    res.status(401).json({ error: 'Unauthenticated request.' });
    return;
  }

  res.json({ userId });
});

airtableAuthRouter.get('/callback', async (req, res) => {
  try {
    const oauthError = req.query.error;
    const oauthErrorDescription = req.query.error_description;

    if (typeof oauthError === 'string') {
      res.status(400).json({
        error: oauthError,
        errorDescription:
          typeof oauthErrorDescription === 'string'
            ? oauthErrorDescription
            : 'OAuth authorization failed.',
      });
      return;
    }

    const code = req.query.code;
    const state = req.query.state;

    if (typeof code !== 'string' || typeof state !== 'string') {
      res
        .status(400)
        .json({ error: 'Missing code or state in callback query params.' });
      return;
    }

    const userId = await exchangeCodeForToken(code, state);
    setAuthCookie(res, userId);
    const redirectUrl = new URL('/airtable-integration', env.FRONTEND_URL);
    redirectUrl.searchParams.set('connected', 'true');
    res.redirect(redirectUrl.toString());
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to complete Airtable OAuth flow.' });
  }
});
