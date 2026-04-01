import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';

const AUTH_COOKIE = 'playwright-airtable_user_id';

declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
      };
    }
  }
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readAuthCookie(req: Request): string | null {
  const value = req.cookies?.[AUTH_COOKIE];
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    return null;
  }
  return value;
}

export function setAuthCookie(res: Response, userId: string): void {
  res.cookie(AUTH_COOKIE, userId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    maxAge: 1000 * 60 * 60 * 24 * 7,
  });
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(AUTH_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
  });
}

export function attachAuthContext(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const userId = readAuthCookie(req);
  if (userId) {
    req.auth = { userId };
  }
  next();
}
