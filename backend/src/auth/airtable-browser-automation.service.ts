import crypto from 'node:crypto';
import { BrowserContext, chromium, Page } from 'playwright';
import { env } from '../config/env.js';
import {
  markMfaVerified,
  saveRevisionCookieHeader,
} from './revision-cookie.store.js';

type PendingSession = {
  userId: string;
  context: BrowserContext;
  page: Page;
  createdAt: number;
};

const pendingSessions = new Map<string, PendingSession>();

function cleanupExpiredSessions(): void {
  const now = Date.now();
  for (const [sessionId, session] of pendingSessions.entries()) {
    if (now - session.createdAt > env.AIRTABLE_BROWSER_TIMEOUT_MS) {
      session.context.close().catch(() => undefined);
      pendingSessions.delete(sessionId);
    }
  }
}

async function waitForAnySelector(
  page: Page,
  selectors: string[],
): Promise<void> {
  await Promise.race(
    selectors.map(selector =>
      page.waitForSelector(selector, {
        timeout: env.AIRTABLE_BROWSER_TIMEOUT_MS,
      }),
    ),
  );
}

export async function startBrowserLogin(
  userId: string,
  email: string,
  password: string,
): Promise<{ sessionId: string; requiresMfa: true }> {
  cleanupExpiredSessions();

  const browser = await chromium.launch({
    headless: env.AIRTABLE_BROWSER_HEADLESS,
  });
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto('https://airtable.com/login', {
    waitUntil: 'domcontentloaded',
    timeout: env.AIRTABLE_BROWSER_TIMEOUT_MS,
  });

  const emailInput = page.locator('input[type="email"]').first();
  await emailInput.fill(email);

  const continueButton = page.locator('button:has-text("Continue")').first();
  if (await continueButton.isVisible().catch(() => false)) {
    await continueButton.click();
  }

  const passwordInput = page.locator('input[type="password"]').first();
  await passwordInput.waitFor({ timeout: env.AIRTABLE_BROWSER_TIMEOUT_MS });
  await passwordInput.fill(password);

  const submitButton = page
    .locator(
      'button:has-text("Sign in"), button:has-text("Log in"), button[type="submit"]',
    )
    .first();
  await submitButton.click();

  await waitForAnySelector(page, [
    'input[name="otp"]',
    'input[autocomplete="one-time-code"]',
    'input[inputmode="numeric"]',
  ]);

  const sessionId = crypto.randomUUID();
  pendingSessions.set(sessionId, {
    userId,
    context,
    page,
    createdAt: Date.now(),
  });

  return { sessionId, requiresMfa: true };
}

export async function submitMfaCodeAndCaptureCookies(
  userId: string,
  sessionId: string,
  mfaCode: string,
): Promise<{ cookieCount: number }> {
  cleanupExpiredSessions();

  const session = pendingSessions.get(sessionId);
  if (!session || session.userId !== userId) {
    throw new Error('Browser login session not found or expired.');
  }

  try {
    const codeInput = session.page
      .locator(
        'input[name="otp"], input[autocomplete="one-time-code"], input[inputmode="numeric"]',
      )
      .first();

    await codeInput.fill(mfaCode);

    const verifyButton = session.page
      .locator(
        'button:has-text("Verify"), button:has-text("Continue"), button[type="submit"]',
      )
      .first();
    await verifyButton.click();

    await waitForAnySelector(session.page, [
      'a[href*="airtable.com"]',
      '[data-testid="workspace-home"]',
      'div[role="main"]',
    ]);

    const cookies = await session.context.cookies('https://airtable.com');
    if (!cookies.length) {
      throw new Error(
        'No Airtable cookies were captured from browser session.',
      );
    }

    const cookieHeader = cookies
      .map(cookie => `${cookie.name}=${cookie.value}`)
      .join('; ');
    await saveRevisionCookieHeader(userId, cookieHeader);
    await markMfaVerified(userId);

    return { cookieCount: cookies.length };
  } finally {
    pendingSessions.delete(sessionId);
    await session.context.close().catch(() => undefined);
  }
}
