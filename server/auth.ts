import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { isPostgresConfigured } from '../src/db/index.ts';
import {
  claimNonceAtomic,
  findPgUserById,
  findPgWebsiteByKeyOrId,
  upsertUserByFirebaseUid,
} from '../src/db/repository.ts';
import { sendError, structuredLog } from './middleware.ts';
import { findSiteById, findUserById } from './store.ts';

if (process.env.NODE_ENV === 'production' && (!process.env.NEXORA_JWT_SECRET || !process.env.NEXORA_REFRESH_SECRET)) {
  structuredLog('ERROR', 'ephemeral_jwt_secret_in_production', {
    message: 'NEXORA_JWT_SECRET and NEXORA_REFRESH_SECRET should be configured via Secret Manager; tokens will invalidate on restart.',
  });
}

const JWT_SECRET = process.env.NEXORA_JWT_SECRET || crypto.randomBytes(32).toString('hex');
const REFRESH_SECRET = process.env.NEXORA_REFRESH_SECRET || crypto.randomBytes(32).toString('hex');
const ACCESS_TTL_SEC = 60 * 15; // 15 minutes
const REFRESH_TTL_SEC = 60 * 60 * 24 * 7; // 7 days

export interface TokenPayload {
  sub: string;
  email: string;
  role: 'owner' | 'admin' | 'member';
  orgId: string;
  type: 'access' | 'refresh';
  iat: number;
  exp: number;
  jti: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  const expected = Buffer.from(hexHash, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padLen = (4 - (input.length % 4)) % 4;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function signToken(payload: Omit<TokenPayload, 'iat' | 'exp' | 'jti'>, ttlSec: number, secret: string): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: TokenPayload = {
    ...payload,
    iat: now,
    exp: now + ttlSec,
    jti: crypto.randomBytes(8).toString('hex'),
  };
  const body = base64UrlEncode(JSON.stringify(fullPayload));
  const sig = base64UrlEncode(crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest());
  return `${header}.${body}.${sig}`;
}

function verifyToken(token: string, expectedType: 'access' | 'refresh', secret: string): TokenPayload | null {
  const segments = token.split('.');
  if (segments.length !== 3) return null;
  const [header, body, sig] = segments;
  const expectedSig = base64UrlEncode(crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(base64UrlDecode(body)) as TokenPayload;
    if (parsed.type !== expectedType) return null;
    if (typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function issueTokenPair(user: { id: string; email: string; role: 'owner' | 'admin' | 'member'; orgId: string }) {
  const accessToken = signToken(
    { sub: user.id, email: user.email, role: user.role, orgId: user.orgId, type: 'access' },
    ACCESS_TTL_SEC,
    JWT_SECRET
  );
  const refreshToken = signToken(
    { sub: user.id, email: user.email, role: user.role, orgId: user.orgId, type: 'refresh' },
    REFRESH_TTL_SEC,
    REFRESH_SECRET
  );
  return { accessToken, refreshToken, expiresIn: ACCESS_TTL_SEC, tokenType: 'Bearer' as const };
}

export function verifyAccessToken(token: string): TokenPayload | null {
  return verifyToken(token, 'access', JWT_SECRET);
}

export function verifyRefreshToken(token: string): TokenPayload | null {
  return verifyToken(token, 'refresh', REFRESH_SECRET);
}

export interface AuthedRequest extends Request {
  auth?: TokenPayload;
  wpSiteId?: string;
}

export function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

export async function verifyBearerOrFirebase(token: string): Promise<{
  payload: TokenPayload;
  source: 'jwt' | 'firebase';
} | null> {
  const jwtPayload = verifyAccessToken(token);
  if (jwtPayload) {
    if (isPostgresConfigured()) {
      const pgUser = await findPgUserById(jwtPayload.sub);
      if (pgUser) {
        return {
          payload: {
            ...jwtPayload,
            orgId: pgUser.orgId,
            role: pgUser.role,
          },
          source: 'jwt',
        };
      }
      return null;
    }
    const localUser = findUserById(jwtPayload.sub);
    if (!localUser) return null;
    return { payload: jwtPayload, source: 'jwt' };
  }

  // Fallback: verify Firebase Auth ID token if PostgreSQL is configured
  if (isPostgresConfigured()) {
    try {
      const { adminAuth } = await import('../src/lib/firebase-admin.ts');
      const decoded = await adminAuth.verifyIdToken(token);
      if (!decoded.email || decoded.email_verified !== true) return null;
      const syncedUser = await upsertUserByFirebaseUid({
        firebaseUid: decoded.uid,
        email: decoded.email,
        name: typeof decoded.name === 'string' ? decoded.name : undefined,
      });
      const now = Math.floor(Date.now() / 1000);
      return {
        source: 'firebase',
        payload: {
          sub: syncedUser.id,
          email: syncedUser.email,
          role: syncedUser.role,
          orgId: syncedUser.orgId,
          type: 'access',
          iat: decoded.iat || now,
          exp: decoded.exp || now + ACCESS_TTL_SEC,
          jti: decoded.uid,
        },
      };
    } catch {
      return null;
    }
  }

  return null;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    sendError(res, 401, 'Authentication token is required.', 'AUTH_REQUIRED');
    return;
  }

  verifyBearerOrFirebase(token)
    .then((verified) => {
      if (!verified) {
        sendError(res, 401, 'Invalid or expired authentication token.', 'AUTH_INVALID');
        return;
      }
      req.auth = verified.payload;
      next();
    })
    .catch((err) => {
      structuredLog('ERROR', 'require_auth_error', {
        error: err instanceof Error ? err.message : String(err),
      });
      sendError(res, 503, 'Authentication verification is temporarily unavailable.', 'AUTH_SERVICE_UNAVAILABLE');
    });
}

// Per-site WordPress HMAC credential verification with replay protection
export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateSiteCredentials(): { siteKey: string; siteSecret: string; secretHash: string } {
  const siteKey = `nx_site_${crypto.randomBytes(8).toString('hex')}`;
  const siteSecret = `nx_sec_${crypto.randomBytes(24).toString('hex')}`;
  return { siteKey, siteSecret, secretHash: sha256Hex(siteSecret) };
}

export function computeWordPressSignature(
  timestamp: string,
  nonce: string,
  rawBody: string,
  secretHashOrSecret: string
): string {
  return `sha256=${crypto
    .createHmac('sha256', secretHashOrSecret)
    .update(`${timestamp}.${nonce}.${rawBody}`)
    .digest('hex')}`;
}

const usedNonces = new Map<string, number>();

function pruneNonces() {
  const now = Date.now();
  for (const [k, exp] of usedNonces.entries()) {
    if (now > exp) usedNonces.delete(k);
  }
}

export function requireWordPressAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const siteId = String(req.headers['x-nexora-site-id'] || '').trim();
  const timestamp = String(req.headers['x-nexora-timestamp'] || '').trim();
  const nonce = String(req.headers['x-nexora-nonce'] || '').trim();
  const signature = String(req.headers['x-nexora-signature'] || '').trim();

  if (!siteId || !timestamp || !nonce || !signature) {
    sendError(
      res,
      401,
      'Missing WordPress signature headers (X-Nexora-Site-Id, X-Nexora-Timestamp, X-Nexora-Nonce, X-Nexora-Signature).',
      'WP_AUTH_MISSING'
    );
    return;
  }

  const tsNum = Number(timestamp);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > 300) {
    sendError(res, 401, 'Request timestamp expired or invalid (must be within ±300 seconds).', 'WP_TIMESTAMP_EXPIRED');
    return;
  }

  const verifyAsync = async () => {
    const usePg = isPostgresConfigured();
    const site = usePg ? await findPgWebsiteByKeyOrId(siteId) : findSiteById(siteId);
    if (!site || site.status !== 'active') {
      sendError(res, 401, 'Unknown or inactive WordPress site ID.', 'WP_SITE_INVALID');
      return;
    }

    const reqWithRaw = req as AuthedRequest & { rawBody?: string };
    const rawBody =
      req.method === 'GET'
        ? ''
        : typeof reqWithRaw.rawBody === 'string'
          ? reqWithRaw.rawBody
          : JSON.stringify(req.body ?? {});

    // Verify HMAC signature BEFORE claiming the nonce so invalid requests cannot pollute nonce storage.
    const expected = computeWordPressSignature(timestamp, nonce, rawBody, site.secretHash);
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      sendError(res, 401, 'Invalid WordPress HMAC signature.', 'WP_SIGNATURE_INVALID');
      return;
    }

    if (usePg) {
      const claimed = await claimNonceAtomic(site.siteKey, nonce, 310);
      if (!claimed) {
        sendError(res, 409, 'Duplicate request nonce detected (replay blocked).', 'WP_NONCE_REPLAY');
        return;
      }
    } else {
      pruneNonces();
      const replayKey = `${siteId}:${nonce}`;
      if (usedNonces.has(replayKey)) {
        sendError(res, 409, 'Duplicate request nonce detected (replay blocked).', 'WP_NONCE_REPLAY');
        return;
      }
      usedNonces.set(replayKey, Date.now() + 310_000);
    }

    req.wpSiteId = site.id;
    next();
  };

  verifyAsync().catch((err) => {
    structuredLog('ERROR', 'wp_auth_error', {
      error: err instanceof Error ? err.message : String(err),
    });
    sendError(res, 503, 'WordPress verification is temporarily unavailable.', 'WP_AUTH_UNAVAILABLE');
  });
}
