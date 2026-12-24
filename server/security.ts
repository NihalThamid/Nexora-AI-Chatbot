import crypto from 'crypto';
import path from 'path';
import { z } from 'zod';

const BLOCKED_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  'metadata.google.internal',
  '169.254.169.254',
]);

function isPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split('.');
  if (parts.length !== 4 || !parts.every((p) => /^\d+$/.test(p))) return false;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => n < 0 || n > 255)) return true;
  const [a, b] = nums;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

export function validateExternalUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// URLs are permitted.' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    BLOCKED_HOSTS.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    isPrivateIpv4(host) ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80')
  ) {
    return { ok: false, error: 'Private, loopback, and link-local addresses are blocked.' };
  }

  return { ok: true, url: parsed };
}

export function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const trimmed = raw.replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function sanitizePromptInput(text: string): string {
  return text
    .replace(/\u0000/g, '')
    .trim()
    .slice(0, 4000);
}

export function resolveSafeSubpath(baseDir: string, userPath: string): string | null {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, userPath);
  if (resolvedTarget === resolvedBase || resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return resolvedTarget;
  }
  return null;
}

const HMAC_SECRET = process.env.NEXORA_WEBHOOK_SECRET || crypto.randomBytes(32).toString('hex');

export function signWebhookPayload(payload: string, secretOverride?: string): { signature: string; timestamp: string } {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = secretOverride || HMAC_SECRET;
  const sig = crypto.createHmac('sha256', key).update(`${timestamp}.${payload}`).digest('hex');
  return { signature: `sha256=${sig}`, timestamp };
}

export function hashContent(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
}

export function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

export function checkRateLimit(key: string, maxRequests: number, windowMs = 60_000): boolean {
  const now = Date.now();
  if (rateBuckets.size > 1000) {
    for (const [k, b] of rateBuckets.entries()) {
      if (now > b.resetAt) rateBuckets.delete(k);
    }
  }
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) {
    return false;
  }
  bucket.count += 1;
  return true;
}

export const BotCreateSchema = z.object({
  name: z.string().min(2).max(80),
  role: z.string().min(2).max(80).default('Sales & Support Assistant'),
  description: z.string().max(400).default(''),
  provider: z.enum(['gemini', 'openai', 'anthropic', 'openai_compatible']).default('gemini'),
  model: z.string().min(2).max(80).default('gemini-helium'),
  thinkingLevel: z.enum(['minimal', 'low', 'medium', 'high']).default('low'),
  maxLengthStyle: z.enum(['concise', 'balanced', 'detailed']).default('balanced'),
  systemPrompt: z.string().min(10).max(4000),
  greeting: z.string().min(2).max(300),
  language: z.string().min(2).max(20).default('en'),
  autoDetectLanguage: z.boolean().default(true),
  enabledTools: z.array(z.string()).default([]),
  enableCommerce: z.boolean().default(true),
  enableLeadCapture: z.boolean().default(true),
  enableBooking: z.boolean().default(true),
  requireKnowledgeGrounding: z.boolean().default(true),
  status: z.enum(['active', 'paused']).default('active'),
});

export const KnowledgeCreateSchema = z.object({
  title: z.string().min(2).max(160),
  type: z.enum(['page', 'post', 'product', 'pdf', 'docx', 'txt', 'url', 'sitemap', 'faq']).default('txt'),
  url: z.string().max(500).optional(),
  fileName: z.string().max(200).optional(),
  schedule: z.enum(['manual', 'daily', 'weekly']).default('manual'),
  content: z.string().min(10).max(100_000),
});

export const LeadCreateSchema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().email().max(180),
  company: z.string().max(120).optional(),
  serviceInterest: z.string().min(1).max(160),
  budgetRange: z.string().max(80).default('Not specified'),
  consentGranted: z.boolean().default(true),
  notes: z.string().max(1000).default(''),
  source: z.string().max(100).default('dashboard'),
});

export const BookingCreateSchema = z.object({
  customerName: z.string().min(1).max(120),
  customerEmail: z.string().email().max(180),
  serviceName: z.string().min(1).max(160),
  requestedDate: z.string().min(4).max(30),
  requestedTime: z.string().min(3).max(30),
  timezone: z.string().max(60).default('UTC'),
  notes: z.string().max(1000).default(''),
});

export const ChatRequestSchema = z.object({
  conversationId: z.string().max(80).optional(),
  botId: z.string().max(80).optional(),
  message: z.string().min(1).max(4000),
  visitorName: z.string().max(80).optional(),
  visitorPage: z.string().max(300).optional(),
  sessionId: z.string().max(80).default('default_session'),
  confirmAction: z.boolean().optional(),
});

export const OrderLookupSchema = z.object({
  orderNumber: z.string().min(2).max(40),
  email: z.string().email().max(180),
});

export function validateSafeCss(css: string): string {
  return css
    .replace(/<\/style/gi, '')
    .replace(/javascript:/gi, '')
    .replace(/expression\s*\(/gi, '')
    .replace(/@import/gi, '')
    .slice(0, 8000);
}
