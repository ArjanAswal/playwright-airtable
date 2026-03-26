import { Router } from 'express';
import { issueAuthToken, setAuthCookie } from './auth-context.js';
import { env } from '../config/env.js';
import {
  buildAuthorizationUrl,
  exchangeCodeForToken,
} from './airtable-oauth.service.js';

export const airtableAuthRouter = Router();

airtableAuthRouter.post('/dev-login', (req, res) => {
  if (!env.AUTH_ALLOW_DEV_FALLBACK) {
    res.status(403).json({ error: 'Dev login is disabled.' });
    return;
  }

  const bodyUserId =
    typeof req.body?.userId === 'string' && req.body.userId.trim().length > 0
      ? req.body.userId.trim()
      : env.AUTH_DEFAULT_USER_ID;

  setAuthCookie(res, bodyUserId);
  res.json({ userId: bodyUserId, token: issueAuthToken(bodyUserId) });
});

airtableAuthRouter.get('/start', (req, res) => {
  const userId = req.auth?.userId;
  if (!userId) {
    res
      .status(401)
      .json({
        error: 'Unauthenticated request. Provide a valid JWT bearer token.',
      });
    return;
  }

  const authUrl = buildAuthorizationUrl(userId);
  res.redirect(authUrl);
});

airtableAuthRouter.get('/me', (req, res) => {
  const userId = req.auth?.userId;
  if (!userId) {
    res
      .status(401)
      .json({
        error: 'Unauthenticated request. Provide a valid JWT bearer token.',
      });
    return;
  }

  res.json({ userId });
});

airtableAuthRouter.get('/callback', async (req, res) => {
  try {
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
