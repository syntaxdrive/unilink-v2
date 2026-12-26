import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '../../shared/types.ts';
import { verifyAccessToken, type AccessTokenPayload } from '../security/crypto.ts';
import type { DatabaseStore } from '../db/store.ts';

export interface AuthenticatedRequest extends Request {
  auth?: AccessTokenPayload;
}

const RATE_BUCKETS = new Map<string, { count: number; resetAt: number }>();

const RATE_PRUNE_INTERVAL_MS = 5 * 60_000;
let lastRatePruneAt = 0;

function maybePruneRateBuckets(now: number): void {
  if (now - lastRatePruneAt < RATE_PRUNE_INTERVAL_MS && RATE_BUCKETS.size < 500) {
    return;
  }
  lastRatePruneAt = now;
  for (const [key, bucket] of RATE_BUCKETS) {
    if (bucket.resetAt <= now) {
      RATE_BUCKETS.delete(key);
    }
  }
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
  next();
}

export function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    maybePruneRateBuckets(now);
    const key = `${req.ip ?? 'local'}:${req.baseUrl}${req.path}`;
    const bucket = RATE_BUCKETS.get(key);
    if (!bucket || bucket.resetAt <= now) {
      RATE_BUCKETS.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

export function createAuthMiddleware(store: DatabaseStore) {
  const resolveAuth = (req: AuthenticatedRequest): AccessTokenPayload | null => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) return null;
    const payload = verifyAccessToken(token);
    if (!payload) return null;

    const session = store.data.sessions.find((s) => s.id === payload.sid && s.userId === payload.sub);
    if (!session || session.isRevoked || new Date(session.expiresAt).getTime() <= Date.now()) {
      return null;
    }

    const user = store.data.users.find((u) => u.id === payload.sub);
    if (!user || user.isSuspended) {
      return null;
    }

    return {
      ...payload,
      role: user.role,
      universityId: user.universityId,
    };
  };

  const optionalAuth = (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    const payload = resolveAuth(req);
    if (payload) req.auth = payload;
    next();
  };

  const requireAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const payload = resolveAuth(req);
    if (!payload) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    req.auth = payload;
    next();
  };

  const requireRole = (allowedRoles: UserRole[]) => {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      if (!req.auth) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (!allowedRoles.includes(req.auth.role)) {
        res.status(403).json({ error: 'Insufficient permissions for this action.' });
        return;
      }
      next();
    };
  };

  return { optionalAuth, requireAuth, requireRole };
}

export function isSafeHttpOrAssetUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/src/assets/') || trimmed.startsWith('/uploads/')) return true;
  if (trimmed.startsWith('data:image/png;base64,') || trimmed.startsWith('data:image/jpeg;base64,') || trimmed.startsWith('data:image/webp;base64,')) {
    return trimmed.length <= 2_500_000;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeString(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.trim().slice(0, maxLen);
}

export const REFRESH_COOKIE_NAME = 'unilink_rt';

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function isRequestHttps(req: Request): boolean {
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  return Boolean(req.secure || forwardedProto === 'https' || process.env.NODE_ENV === 'production');
}

export function setRefreshCookie(req: Request, res: Response, refreshToken: string, maxAgeSeconds: number): void {
  const secureAttrs = isRequestHttps(req)
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.append(
    'Set-Cookie',
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(refreshToken)}; Max-Age=${maxAgeSeconds}; Path=/api/auth; ${secureAttrs}`,
  );
}

export function clearRefreshCookie(req: Request, res: Response): void {
  const secureAttrs = isRequestHttps(req)
    ? 'HttpOnly; Secure; SameSite=None; Partitioned'
    : 'HttpOnly; SameSite=Lax';
  res.append(
    'Set-Cookie',
    `${REFRESH_COOKIE_NAME}=; Max-Age=0; Path=/api/auth; ${secureAttrs}`,
  );
}

function collectAllowedHosts(req: Request): Set<string> {
  const hosts = new Set<string>();
  const forwardedHost = req.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
  const host = req.get('host')?.trim().toLowerCase();
  if (forwardedHost) hosts.add(forwardedHost);
  if (host) hosts.add(host);

  for (const rawEntry of [process.env.ALLOWED_ORIGIN, process.env.APP_URL]) {
    if (!rawEntry) continue;
    for (const envUrl of rawEntry.split(',')) {
      const cleaned = envUrl.trim();
      if (!cleaned) continue;
      try {
        const parsed = new URL(cleaned);
        if (parsed.host) hosts.add(parsed.host.toLowerCase());
      } catch {
        // Ignore malformed optional env URL
      }
    }
  }
  return hosts;
}

export function verifyCookieCsrf(req: Request): boolean {
  const allowedHosts = collectAllowedHosts(req);
  const originHeader = req.get('origin')?.trim();
  const hasCustomHeader = Boolean(req.get('x-requested-with')?.trim());

  if (originHeader) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      return allowedHosts.has(originHost);
    } catch {
      return false;
    }
  }

  const refererHeader = req.get('referer')?.trim();
  if (refererHeader) {
    try {
      const refHost = new URL(refererHeader).host.toLowerCase();
      if (!allowedHosts.has(refHost)) return false;
      return true;
    } catch {
      return false;
    }
  }

  return hasCustomHeader;
}

