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

export type BrowserLoginStartResult =
  | {
      requiresMfa: true;
      sessionId: string;
      cookieCount: 0;
      message: string;
    }
  | {
      requiresMfa: false;
      sessionId: null;
      cookieCount: number;
      message: string;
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

async function captureAndPersistCookies(
  userId: string,
  context: BrowserContext,
): Promise<number> {
  const cookies = await context.cookies('https://airtable.com');
  if (!cookies.length) {
    throw new Error('No Airtable cookies were captured from browser session.');
  }

  const cookieHeader = cookies
    .map(cookie => `${cookie.name}=${cookie.value}`)
    .join('; ');
  await saveRevisionCookieHeader(userId, cookieHeader);
  return cookies.length;
}

export async function startBrowserLogin(
  userId: string,
  email: string,
  password: string,
): Promise<BrowserLoginStartResult> {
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

  const mfaSelectors = [
    'input[name="otp"]',
    'input[autocomplete="one-time-code"]',
    'input[inputmode="numeric"]',
  ];
  const authenticatedSelectors = [
    '[data-testid="workspace-home"]',
    'div[role="main"]',
    'a[href*="airtable.com/app"]',
  ];

  const outcome = await Promise.race([
    waitForAnySelector(page, mfaSelectors).then(() => 'mfa' as const),
    waitForAnySelector(page, authenticatedSelectors).then(
      () => 'authenticated' as const,
    ),
    page
      .waitForURL(url => !url.href.includes('/login'), {
        timeout: env.AIRTABLE_BROWSER_TIMEOUT_MS,
      })
      .then(() => 'authenticated' as const),
  ]).catch(() => 'unknown' as const);

  if (outcome === 'authenticated') {
    try {
      const cookieCount = await captureAndPersistCookies(userId, context);
      await markMfaVerified(userId);
      return {
        requiresMfa: false,
        sessionId: null,
        cookieCount,
        message: 'Login completed without MFA challenge. Cookies captured.',
      };
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  if (outcome === 'mfa') {
    const sessionId = crypto.randomUUID();
    pendingSessions.set(sessionId, {
      userId,
      context,
      page,
      createdAt: Date.now(),
    });

    return {
      requiresMfa: true,
      sessionId,
      cookieCount: 0,
      message: 'MFA challenge detected. Submit OTP to continue.',
    };
  }

  await context.close().catch(() => undefined);
  throw new Error(
    `Unable to determine Airtable login state. Current URL: ${page.url()}`,
  );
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

    const cookieCount = await captureAndPersistCookies(userId, session.context);
    await markMfaVerified(userId);

    return { cookieCount };
  } finally {
    pendingSessions.delete(sessionId);
    await session.context.close().catch(() => undefined);
  }
}
