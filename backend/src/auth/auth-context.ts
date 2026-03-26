import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';

const AUTH_COOKIE = 'sredio_user_id';

declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
      };
    }
  }
}

function readAuthCookie(req: Request): string | null {
  const value = req.cookies?.[AUTH_COOKIE];
  return typeof value === 'string' && value.length > 0 ? value : null;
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
  if (!userId) {
    throw new Error(
      "Unauthenticated request: missing auth cookie. Ensure you've completed the Airtable OAuth flow.",
    );
  }
  req.auth = { userId };
  next();
}
