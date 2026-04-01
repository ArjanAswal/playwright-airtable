import crypto from 'node:crypto';
import { BrowserContext, chromium, Frame, Locator, Page } from 'playwright';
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

export class BrowserAutomationError extends Error {
  constructor(
    message: string,
    public readonly progress: string[],
  ) {
    super(message);
  }
}

export type BrowserLoginStartResult =
  | {
      requiresMfa: true;
      sessionId: string;
      cookieCount: 0;
      message: string;
      progress: string[];
    }
  | {
      requiresMfa: false;
      sessionId: null;
      cookieCount: number;
      message: string;
      progress: string[];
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

// Proactively clean up expired Playwright contexts every 30 seconds
// instead of only cleaning on the next login call.
const CLEANUP_INTERVAL_MS = 30_000;
setInterval(() => cleanupExpiredSessions(), CLEANUP_INTERVAL_MS).unref();

async function waitForAnySelector(
  page: Page,
  selectors: string[],
): Promise<void> {
  const deadline = Date.now() + env.AIRTABLE_BROWSER_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const scopes = [page.mainFrame(), ...page.frames()];

    for (const scope of scopes) {
      for (const selector of selectors) {
        const visible = await scope
          .locator(selector)
          .first()
          .isVisible()
          .catch(() => false);
        if (visible) {
          return;
        }
      }
    }

    await page.waitForTimeout(250);
  }

  throw new Error(
    `Timed out waiting for selectors: ${selectors.join(', ')}. Current URL: ${page.url()}`,
  );
}

function getScopes(page: Page): Array<Page | Frame> {
  return [page, ...page.frames()];
}

async function formatPageDiagnostics(page: Page): Promise<string> {
  const title = await page.title().catch(() => 'unknown-title');
  const frames = page
    .frames()
    .map(frame => frame.url())
    .filter(Boolean)
    .slice(0, 5)
    .join(' | ');

  return `URL=${page.url()} title=${title} frames=${page.frames().length} sampleFrames=${frames}`;
}

async function formatSelectorDiagnostics(
  page: Page,
  selectors: string[],
): Promise<string> {
  const scopes = [page.mainFrame(), ...page.frames()];
  const lines: string[] = [];

  for (const scope of scopes.slice(0, 6)) {
    const scopeUrl = scope.url() || 'about:blank';
    const selectorParts: string[] = [];

    for (const selector of selectors) {
      const count = await scope
        .locator(selector)
        .count()
        .catch(() => 0);
      selectorParts.push(`${selector}=${count}`);
    }

    lines.push(`[${scopeUrl}] ${selectorParts.join(' ; ')}`);
  }

  return lines.join(' || ');
}

async function htmlSnapshot(page: Page, maxLength = 6000): Promise<string> {
  const raw = await page.content().catch(() => '');
  if (!raw) {
    return '[empty-html]';
  }

  const compact = raw
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (compact.length <= maxLength) {
    return compact;
  }

  return `${compact.slice(0, maxLength)}... [truncated ${compact.length - maxLength} chars]`;
}

async function isVerificationGate(page: Page): Promise<boolean> {
  const title = (await page.title().catch(() => '')).toLowerCase();
  const html = (await page.content().catch(() => '')).toLowerCase();

  if (title.includes('verify') || title.includes('security check')) {
    return true;
  }

  return (
    html.includes('verify it') ||
    html.includes('are you human') ||
    html.includes('security check') ||
    html.includes('captcha') ||
    html.includes('challenge')
  );
}

async function waitForFirstVisibleLocator(
  page: Page,
  selectors: string[],
  timeoutMs: number,
): Promise<{ locator: Locator; scope: Page | Frame; selector: string }> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    for (const scope of getScopes(page)) {
      for (const selector of selectors) {
        const locator = scope.locator(selector).first();
        if (await locator.isVisible().catch(() => false)) {
          return { locator, scope, selector };
        }
      }
    }

    await page.waitForTimeout(250);
  }

  const diagnostics = await formatPageDiagnostics(page);

  throw new Error(
    `Unable to find a visible element for selectors: ${selectors.join(', ')}. ${diagnostics}`,
  );
}

async function clickFirstVisible(
  page: Page,
  selectors: string[],
): Promise<void> {
  for (const scope of getScopes(page)) {
    for (const selector of selectors) {
      const locator = scope.locator(selector).first();
      if (await locator.isVisible().catch(() => false)) {
        await locator.click();
        return;
      }
    }
  }
}

async function clickFirstEnabled(
  page: Page,
  selectors: string[],
  timeoutMs: number,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    for (const scope of getScopes(page)) {
      for (const selector of selectors) {
        const locator = scope.locator(selector).first();
        const visible = await locator.isVisible().catch(() => false);
        const enabled = visible
          ? await locator.isEnabled().catch(() => false)
          : false;

        if (visible && enabled) {
          await locator.click();
          return true;
        }
      }
    }

    await page.waitForTimeout(200);
  }

  return false;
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
  const progress: string[] = [];
  const logStep = (message: string): void => {
    progress.push(message);
    console.info(`[browser-login][${userId}] ${message}`);
  };

  logStep('Launching Chromium browser context.');
  const browser = await chromium.launch({
    headless: env.AIRTABLE_BROWSER_HEADLESS,
  });
  const context = await browser.newContext();
  const page = await context.newPage();

  logStep('Opening Airtable login page.');
  await page.goto('https://airtable.com/login', {
    waitUntil: 'domcontentloaded',
    timeout: env.AIRTABLE_BROWSER_TIMEOUT_MS,
  });

  if (await isVerificationGate(page)) {
    const diagnostics = await formatPageDiagnostics(page);
    logStep(`Verification gate detected before login form. ${diagnostics}`);
    logStep(`Verification HTML snapshot: ${await htmlSnapshot(page)}`);

    await context.close().catch(() => undefined);
    throw new BrowserAutomationError(
      env.AIRTABLE_BROWSER_HEADLESS
        ? 'Airtable blocked headless automation with a verification gate. Set AIRTABLE_BROWSER_HEADLESS=false, restart backend, complete the verification in the opened browser window, then retry.'
        : 'Airtable is showing a verification gate before login fields. Complete the verification challenge in the opened browser window, then retry.',
      progress,
    );
  }

  // If a previous Airtable session is already active, reuse it.
  if (!page.url().includes('/login')) {
    logStep('Existing Airtable session detected; skipping credentials form.');
    try {
      const cookieCount = await captureAndPersistCookies(userId, context);
      logStep(`Captured ${cookieCount} cookies from existing session.`);
      await markMfaVerified(userId);
      return {
        requiresMfa: false,
        sessionId: null,
        cookieCount,
        message: 'Existing Airtable session detected. Cookies captured.',
        progress,
      };
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  logStep('Resolving login method controls.');
  await clickFirstVisible(page, [
    'button:has-text("Continue with email")',
    'button:has-text("Use email")',
    'button:has-text("Email")',
  ]);

  const emailSelectors = [
    'input#emailLogin',
    'input[data-testid="emailInput"]',
    'input[type="email"]',
    'input[name="email"]',
    'input[autocomplete="username"]',
    'input#email',
  ];

  try {
    logStep('Waiting for email input field.');
    const emailInputResult = await waitForFirstVisibleLocator(
      page,
      emailSelectors,
      env.AIRTABLE_BROWSER_TIMEOUT_MS,
    );
    await emailInputResult.locator.fill(email);
    logStep(`Email entered using selector ${emailInputResult.selector}.`);
  } catch (error) {
    const diagnostics = await formatPageDiagnostics(page);
    const selectorDiagnostics = await formatSelectorDiagnostics(
      page,
      emailSelectors,
    );
    logStep(`Email discovery failed. ${diagnostics}`);
    logStep(`Email selector counts: ${selectorDiagnostics}`);
    logStep(`Email failure HTML snapshot: ${await htmlSnapshot(page)}`);

    if (await isVerificationGate(page)) {
      logStep('Detected verification gate while waiting for email input.');
    }

    await context.close().catch(() => undefined);
    throw new BrowserAutomationError(
      (await isVerificationGate(page))
        ? env.AIRTABLE_BROWSER_HEADLESS
          ? 'Airtable verification gate blocked login fields in headless mode. Set AIRTABLE_BROWSER_HEADLESS=false and retry.'
          : 'Airtable verification gate is active. Complete the challenge in the opened browser and retry.'
        : error instanceof Error
          ? error.message
          : 'Failed locating email input.',
      progress,
    );
  }

  const passwordAlreadyVisible = await getScopes(page).reduce(
    async (accPromise, scope) => {
      const acc = await accPromise;
      if (acc) {
        return true;
      }

      return scope
        .locator(
          'input#passwordLogin, input[type="password"], input[name="password"]',
        )
        .first()
        .isVisible()
        .catch(() => false);
    },
    Promise.resolve(false),
  );

  if (!passwordAlreadyVisible) {
    logStep('Waiting for enabled continue button after email entry.');
    const clickedContinue = await clickFirstEnabled(
      page,
      [
        '#sign-in-form-fields-root button[type="submit"]',
        'button:has-text("Continue")',
        'button:has-text("Next")',
        'button[type="submit"]',
      ],
      env.AIRTABLE_BROWSER_TIMEOUT_MS,
    );

    if (!clickedContinue) {
      const selectorDiagnostics = await formatSelectorDiagnostics(page, [
        '#sign-in-form-fields-root button[type="submit"]',
        'button:has-text("Continue")',
        'button:has-text("Next")',
        'button[type="submit"]',
      ]);
      logStep(`Continue button diagnostics: ${selectorDiagnostics}`);
      await context.close().catch(() => undefined);
      throw new BrowserAutomationError(
        `Email step did not advance (Continue button not enabled/clickable). URL: ${page.url()}`,
        progress,
      );
    }
    logStep('Continue clicked.');
  } else {
    logStep('Password input already visible; continue click skipped.');
  }

  logStep('Waiting for password input field.');
  const passwordInputResult = await waitForFirstVisibleLocator(
    page,
    ['input#passwordLogin', 'input[type="password"]', 'input[name="password"]'],
    env.AIRTABLE_BROWSER_TIMEOUT_MS,
  );
  await passwordInputResult.locator.fill(password);
  logStep(`Password entered using selector ${passwordInputResult.selector}.`);

  logStep('Submitting sign-in form.');
  const clickedSignIn = await clickFirstEnabled(
    page,
    [
      '#sign-in-form-fields-root button[type="submit"]',
      'button:has-text("Sign in")',
      'button:has-text("Log in")',
      'button:has-text("Continue")',
      'button[type="submit"]',
    ],
    env.AIRTABLE_BROWSER_TIMEOUT_MS,
  );

  if (!clickedSignIn) {
    const selectorDiagnostics = await formatSelectorDiagnostics(page, [
      '#sign-in-form-fields-root button[type="submit"]',
      'button:has-text("Sign in")',
      'button:has-text("Log in")',
      'button:has-text("Continue")',
      'button[type="submit"]',
    ]);
    logStep(`Sign-in button diagnostics: ${selectorDiagnostics}`);
    await context.close().catch(() => undefined);
    throw new BrowserAutomationError(
      `Sign-in submit button was not enabled/clickable. URL: ${page.url()}`,
      progress,
    );
  }
  logStep('Sign-in submitted; awaiting next auth state.');

  const mfaSelectors = [
    'input[name="otp"]',
    'input[name="code"]',
    'form#twoFactorAuthInputCode input[type="tel"]',
    'form[action="/auth/verify2faCode"] input[type="tel"]',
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
    logStep('Authentication completed without MFA challenge.');
    try {
      const cookieCount = await captureAndPersistCookies(userId, context);
      logStep(`Captured ${cookieCount} cookies after sign-in.`);
      await markMfaVerified(userId);
      return {
        requiresMfa: false,
        sessionId: null,
        cookieCount,
        message: 'Login completed without MFA challenge. Cookies captured.',
        progress,
      };
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  if (outcome === 'mfa') {
    logStep('MFA challenge detected; waiting for OTP submission.');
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
      progress,
    };
  }

  logStep('Login flow ended in unknown state.');
  await context.close().catch(() => undefined);
  throw new BrowserAutomationError(
    `Unable to determine Airtable login state. Current URL: ${page.url()}`,
    progress,
  );
}

export async function submitMfaCodeAndCaptureCookies(
  userId: string,
  sessionId: string,
  mfaCode: string,
): Promise<{ cookieCount: number; progress: string[] }> {
  cleanupExpiredSessions();
  const progress: string[] = [];
  const logStep = (message: string): void => {
    progress.push(message);
    console.info(`[browser-mfa][${userId}] ${message}`);
  };

  const session = pendingSessions.get(sessionId);
  if (!session || session.userId !== userId) {
    throw new Error('Browser login session not found or expired.');
  }

  try {
    logStep('Found pending browser session, locating OTP input.');
    const codeInput = session.page
      .locator(
        'input[name="otp"], input[name="code"], form#twoFactorAuthInputCode input[type="tel"], form[action="/auth/verify2faCode"] input[type="tel"], input[autocomplete="one-time-code"], input[inputmode="numeric"]',
      )
      .first();

    await codeInput.fill(mfaCode);
    logStep('OTP entered.');

    // Airtable sometimes renders a hidden submit input behind a styled label;
    // submit the form directly when present to avoid clickability issues.
    const twoFactorForm = session.page
      .locator('form#twoFactorAuthInputCode')
      .first();
    const hasTwoFactorForm = await twoFactorForm.isVisible().catch(() => false);

    if (hasTwoFactorForm) {
      await twoFactorForm.evaluate(form => {
        const typedForm = form as HTMLFormElement;
        if (typeof typedForm.requestSubmit === 'function') {
          typedForm.requestSubmit();
          return;
        }
        typedForm.submit();
      });
      logStep('Submitted Airtable 2FA form.');
    } else {
      const verifyButton = session.page
        .locator(
          'button:has-text("Verify"), button:has-text("Continue"), button[type="submit"], input[type="submit"]',
        )
        .first();
      await verifyButton.click();
      logStep('OTP submitted via verify button.');
    }

    logStep('Waiting for authenticated page after MFA submit.');

    await waitForAnySelector(session.page, [
      'a[href*="airtable.com"]',
      '[data-testid="workspace-home"]',
      'div[role="main"]',
    ]);

    const cookieCount = await captureAndPersistCookies(userId, session.context);
    logStep(`Captured ${cookieCount} cookies after MFA.`);
    await markMfaVerified(userId);

    return { cookieCount, progress };
  } finally {
    pendingSessions.delete(sessionId);
    await session.context.close().catch(() => undefined);
  }
}
