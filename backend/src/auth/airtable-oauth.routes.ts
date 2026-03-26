import { Router } from 'express';
import { env } from '../config/env.js';
import {
  buildAuthorizationUrl,
  exchangeCodeForToken,
} from './airtable-oauth.service.js';

export const airtableAuthRouter = Router();

airtableAuthRouter.get('/start', (req, res) => {
  const userId =
    typeof req.query.userId === 'string' ? req.query.userId : 'default';
  const authUrl = buildAuthorizationUrl(userId);
  res.redirect(authUrl);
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
    const redirectUrl = new URL('/airtable-integration', env.FRONTEND_URL);
    redirectUrl.searchParams.set('connected', 'true');
    redirectUrl.searchParams.set('userId', userId);
    res.redirect(redirectUrl.toString());
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to complete Airtable OAuth flow.' });
  }
});
