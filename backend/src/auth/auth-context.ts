import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const AUTH_COOKIE = 'sredio_auth_token';
const AUTH_BEARER_PREFIX = 'Bearer ';

type JwtPayload = {
  sub: string;
};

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

function signUserToken(userId: string): string {
  return jwt.sign({ sub: userId }, env.AUTH_JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '7d',
  });
}

function verifyUserToken(token: string): string {
  const payload = jwt.verify(token, env.AUTH_JWT_SECRET) as JwtPayload;
  if (!payload?.sub || typeof payload.sub !== 'string') {
    throw new Error('JWT is missing a valid subject claim.');
  }

  return payload.sub;
}

function readBearerToken(req: Request): string | null {
  const header = req.header('authorization');
  if (!header || !header.startsWith(AUTH_BEARER_PREFIX)) {
    return null;
  }

  const token = header.slice(AUTH_BEARER_PREFIX.length).trim();
  return token.length > 0 ? token : null;
}

export function issueAuthToken(userId: string): string {
  return signUserToken(userId);
}

export function setAuthCookie(res: Response, userId: string): void {
  res.cookie(AUTH_COOKIE, signUserToken(userId), {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    maxAge: 1000 * 60 * 60 * 24 * 7,
  });
}

export function attachAuthContext(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  try {
    const bearerToken = readBearerToken(req);
    const cookieToken = readAuthCookie(req);
    const token = bearerToken ?? cookieToken;

    if (token) {
      req.auth = { userId: verifyUserToken(token) };
      next();
      return;
    }

    if (env.AUTH_ALLOW_DEV_FALLBACK) {
      req.auth = { userId: env.AUTH_DEFAULT_USER_ID };
      next();
      return;
    }

    req.auth = undefined;
    next();
  } catch {
    req.auth = undefined;
    next();
  }
}
