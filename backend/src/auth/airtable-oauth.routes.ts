import { Router } from 'express';
import crypto from 'node:crypto';
import { clearAuthCookie, setAuthCookie } from './auth-context.js';
import { env } from '../config/env.js';
import {
  buildAuthorizationUrl,
  exchangeCodeForToken,
} from './airtable-oauth.service.js';
import { getTokenSet } from './airtable-token.store.js';
import {
  BrowserAutomationError,
  startBrowserLogin,
  submitMfaCodeAndCaptureCookies,
} from './airtable-browser-automation.service.js';
import { clearBrowserLoginData } from './revision-cookie.store.js';

export const airtableAuthRouter = Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MFA_CODE_RE = /^\d{4,8}$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

airtableAuthRouter.post('/browser/start', async (req, res) => {
  try {
    const userId = req.auth?.userId ?? crypto.randomUUID();
    setAuthCookie(res, userId);

    const email =
      typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    if (!EMAIL_RE.test(email)) {
      res.status(400).json({ error: 'Invalid email address format.' });
      return;
    }

    const result = await startBrowserLogin(userId, email, password);
    res.json(result);
  } catch (error) {
    const progress =
      error instanceof BrowserAutomationError ? error.progress : undefined;
    res.status(400).json({
      error:
        error instanceof Error
          ? error.message
          : 'Failed to start browser login session.',
      progress,
    });
  }
});

airtableAuthRouter.post('/browser/mfa', async (req, res) => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ error: 'Unauthenticated request.' });
      return;
    }

    const sessionId =
      typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
    const mfaCode =
      typeof req.body?.mfaCode === 'string' ? req.body.mfaCode.trim() : '';
    if (!sessionId || !mfaCode) {
      res.status(400).json({ error: 'sessionId and mfaCode are required.' });
      return;
    }

    if (!UUID_RE.test(sessionId)) {
      res.status(400).json({ error: 'Invalid sessionId format.' });
      return;
    }

    if (!MFA_CODE_RE.test(mfaCode)) {
      res.status(400).json({ error: 'MFA code must be 4-8 digits.' });
      return;
    }

    const result = await submitMfaCodeAndCaptureCookies(
      userId,
      sessionId,
      mfaCode,
    );
    res.json({ ok: true, ...result });
  } catch (error) {
    const progress =
      error instanceof BrowserAutomationError ? error.progress : undefined;
    res.status(400).json({
      error:
        error instanceof Error ? error.message : 'Failed to submit MFA code.',
      progress,
    });
  }
});

airtableAuthRouter.post('/disconnect', async (req, res) => {
  const userId = req.auth?.userId;
  if (userId) {
    await clearBrowserLoginData(userId);
  }
  clearAuthCookie(res);
  res.json({ ok: true });
});

airtableAuthRouter.get('/start', async (req, res) => {
  const userId = req.auth?.userId ?? crypto.randomUUID();
  setAuthCookie(res, userId);

  const authUrl = await buildAuthorizationUrl(userId);
  res.redirect(authUrl);
});

airtableAuthRouter.get('/me', async (req, res) => {
  const userId = req.auth?.userId;
  if (!userId) {
    res.status(401).json({ error: 'Unauthenticated request.' });
    return;
  }

  const tokenSet = await getTokenSet(userId);
  if (!tokenSet) {
    res.status(401).json({ error: 'No active Airtable connection.' });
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
