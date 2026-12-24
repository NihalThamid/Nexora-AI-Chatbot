import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

export interface ApiEnvelope<T = unknown> {
  success: boolean;
  message: string;
  data: T | null;
  error: { code: string; details?: string } | null;
}

export function sendSuccess<T>(res: Response, status: number, message: string, data: T): Response {
  const payload: ApiEnvelope<T> = { success: true, message, data, error: null };
  return res.status(status).json(payload);
}

export function sendError(
  res: Response,
  status: number,
  message: string,
  code: string,
  details?: string
): Response {
  const safeDetails = process.env.NODE_ENV === 'production' ? undefined : details;
  const payload: ApiEnvelope<null> = {
    success: false,
    message,
    data: null,
    error: safeDetails ? { code, details: safeDetails } : { code },
  };
  return res.status(status).json(payload);
}

export function structuredLog(
  severity: 'INFO' | 'WARNING' | 'ERROR',
  message: string,
  fields: Record<string, unknown> = {}
): void {
  const entry = {
    severity,
    message,
    timestamp: new Date().toISOString(),
    service: 'nexora-ai-backend',
    ...fields,
  };
  if (process.env.NODE_ENV === 'test') return;
  const line = JSON.stringify(entry);
  if (severity === 'ERROR') console.error(line);
  else console.log(line);
}

export function requestContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  const requestId = (req.headers['x-request-id'] as string | undefined)?.slice(0, 80) || crypto.randomUUID();
  const started = Date.now();
  res.setHeader('X-Request-Id', requestId);
  (req as Request & { requestId?: string }).requestId = requestId;

  res.on('finish', () => {
    if (req.path === '/api/health' || req.path === '/api/v1/health') return;
    if (req.path.startsWith('/api')) {
      structuredLog(res.statusCode >= 500 ? 'ERROR' : res.statusCode >= 400 ? 'WARNING' : 'INFO', 'http_request', {
        requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - started,
      });
    }
  });
  next();
}

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
  res.setHeader('X-XSS-Protection', '0');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

function getAllowedOrigins(): Set<string> {
  const raw = process.env.ALLOWED_ORIGINS || '';
  const origins = raw
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);
  if (process.env.APP_URL) {
    origins.push(process.env.APP_URL.trim().replace(/\/$/, ''));
  }
  return new Set(origins);
}

export function corsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (origin) {
    const normalized = origin.replace(/\/$/, '');
    const allowed = getAllowedOrigins();
    let isLocalOrSameHost = false;
    try {
      const parsedOrigin = new URL(normalized);
      const validScheme = parsedOrigin.protocol === 'http:' || parsedOrigin.protocol === 'https:';
      const isLocalhost =
        parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1';
      const isSameHost = Boolean(req.headers.host && parsedOrigin.host === req.headers.host);
      isLocalOrSameHost = validScheme && (isLocalhost || isSameHost);
    } catch {
      isLocalOrSameHost = false;
    }

    if (allowed.has(normalized) || isLocalOrSameHost) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Request-Id, X-Nexora-Site-Id, X-Nexora-Timestamp, X-Nexora-Nonce, X-Nexora-Signature'
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    } else if (req.path.startsWith('/api/v1/')) {
      res.setHeader('Vary', 'Origin');
      if (req.method === 'OPTIONS') {
        sendError(res, 403, 'Origin is not permitted by CORS policy.', 'CORS_FORBIDDEN');
        return;
      }
    }
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

export function globalErrorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId = (req as Request & { requestId?: string }).requestId;
  const errObj = err as { status?: number; type?: string; message?: string };
  if (errObj?.type === 'entity.parse.failed') {
    sendError(res, 400, 'Malformed JSON request body.', 'INVALID_JSON');
    return;
  }
  if (errObj?.type === 'entity.too.large') {
    sendError(res, 413, 'Request payload exceeds allowed size limit.', 'PAYLOAD_TOO_LARGE');
    return;
  }
  structuredLog('ERROR', 'unhandled_error', {
    requestId,
    method: req.method,
    path: req.path,
    error: errObj?.message || 'Unknown error',
  });
  sendError(res, errObj?.status || 500, 'An unexpected server error occurred.', 'INTERNAL_ERROR', errObj?.message);
}
