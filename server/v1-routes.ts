import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { isPostgresConfigured } from '../src/db/index.ts';
import {
  appendPgMessage,
  checkDistributedRateLimit,
  checkPgHealth,
  countPgUsers,
  createPgKnowledgeSourceWithChunks,
  createPgUser,
  createPgWebsiteWithCredential,
  deletePgConversationForOrg,
  deletePgKnowledgeSourceForOrg,
  findPgUserByEmail,
  findPgUserById,
  findPgWebsiteByKeyOrId,
  getOrCreatePgConversation,
  getPgAnalyticsOverview,
  getPgConversationAnalytics,
  getPgConversationForOrg,
  getPgTableCounts,
  getPgUsageAnalytics,
  isRefreshJtiRevoked,
  listPgConversationsForOrg,
  listPgKnowledgeSourcesForOrg,
  markPgSiteVerified,
  recordPgAudit,
  recordPgSiteUsage,
  recordPgUsage,
  revokeRefreshJti,
  syncPgKnowledgeSourceChunks,
  touchPgUserLogin,
} from '../src/db/repository.ts';
import { WP_DEFAULT_GEMINI_MODEL, runChatTurn } from './ai-engine.ts';
import {
  type AuthedRequest,
  extractBearer,
  generateSiteCredentials,
  hashPassword,
  issueTokenPair,
  requireAuth,
  requireWordPressAuth,
  sha256Hex,
  verifyBearerOrFirebase,
  verifyPassword,
  verifyRefreshToken,
} from './auth.ts';
import { chunkContent, loadDatabase, saveDatabase } from './db.ts';
import { sendError, sendSuccess, structuredLog } from './middleware.ts';
import {
  ChatRequestSchema,
  KnowledgeCreateSchema,
  checkRateLimit,
  hashContent,
  makeId,
  sanitizePromptInput,
  validateExternalUrl,
} from './security.ts';
import {
  findSiteById,
  findUserByEmail,
  findUserById,
  loadCloudStore,
  recordAudit,
  saveCloudStore,
} from './store.ts';
import type { ConversationRecord, KnowledgeSource } from './types.ts';

export const v1Router = Router();

const API_VERSION = 'v1';
const BACKEND_VERSION = '1.0.0';

const RegisterSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(180),
  password: z.string().min(8).max(128),
  orgName: z.string().trim().min(2).max(120).optional(),
});

const LoginSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(1).max(128),
});

const RefreshSchema = z.object({
  refreshToken: z.string().min(10).max(2048),
});

const VerifyTokenSchema = z.object({
  token: z.string().min(10).max(2048).optional(),
});

const ConversationCreateSchema = z.object({
  botId: z.string().max(80).optional(),
  visitorName: z.string().trim().min(1).max(80).default('Website Visitor'),
  visitorEmail: z.string().trim().email().max(180).optional(),
  visitorPage: z.string().max(300).default('/'),
  language: z.string().min(2).max(20).default('en'),
});

const KnowledgeSyncSchema = z.object({
  sourceId: z.string().max(80).optional(),
});

const WordPressConnectSchema = z.object({
  siteUrl: z.string().trim().url().max(300),
  siteName: z.string().trim().min(2).max(120),
  wpVersion: z.string().trim().max(40).optional(),
  pluginVersion: z.string().trim().max(40).optional(),
  woocommerceActive: z.boolean().default(false),
});

const WordPressUsageSchema = z.object({
  tokensIn: z.number().int().min(0).max(2_000_000),
  tokensOut: z.number().int().min(0).max(2_000_000),
  latencyMs: z.number().int().min(0).max(300_000).default(0),
  model: z.string().max(80).default('gemini-3.5-flash-lite'),
  operation: z.enum(['chat', 'connection_test', 'embedding', 'workflow']).default('chat'),
});

type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<void> | void;

function wrap(fn: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function getClientIp(req: Request): string {
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 80);
}

function formatZodIssues(err: z.ZodError): string {
  return err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
}

function pickActiveBot(db: ReturnType<typeof loadDatabase>, botId?: string) {
  if (botId) {
    const exact = db.bots.find((b) => b.id === botId);
    if (exact) return exact;
  }
  return db.bots.find((b) => b.status === 'active') || db.bots[0];
}

async function enforceRateLimit(bucketKey: string, maxRequests: number): Promise<boolean> {
  if (isPostgresConfigured()) {
    const res = await checkDistributedRateLimit(bucketKey, maxRequests, 60);
    return res.allowed;
  }
  return checkRateLimit(bucketKey, maxRequests);
}

async function writeAudit(entry: {
  orgId?: string;
  siteId?: string;
  actor: string;
  action: string;
  detail: string;
}): Promise<void> {
  if (isPostgresConfigured()) {
    await recordPgAudit({
      orgId: entry.orgId,
      websiteId: entry.siteId,
      actor: entry.actor,
      action: entry.action,
      detail: entry.detail,
    });
    return;
  }
  recordAudit(entry);
}

function sanitizeUser(u: { id: string; orgId: string; name: string; email: string; role: string; createdAt: string }) {
  return {
    id: u.id,
    orgId: u.orgId,
    name: u.name,
    email: u.email,
    role: u.role,
    createdAt: u.createdAt,
  };
}

function getOrCreateConversation(
  db: ReturnType<typeof loadDatabase>,
  params: {
    conversationId?: string;
    botId: string;
    orgId: string;
    siteKey?: string;
    visitorName?: string;
    visitorPage?: string;
  }
): { conversation: ConversationRecord | null; forbidden: boolean } {
  if (params.conversationId) {
    const existing = db.conversations.find((c) => c.id === params.conversationId);
    if (existing) {
      const orgMismatch = existing.orgId && existing.orgId !== params.orgId;
      const siteMismatch = params.siteKey && existing.siteKey && existing.siteKey !== params.siteKey;
      const unownedByOtherSite = params.siteKey && existing.orgId !== params.orgId;
      if (orgMismatch || siteMismatch || unownedByOtherSite) {
        return { conversation: null, forbidden: true };
      }
      if (!existing.orgId) return { conversation: null, forbidden: true };
      return { conversation: existing, forbidden: false };
    }
  }
  const now = new Date().toISOString();
  const created: ConversationRecord = {
    id: params.conversationId || makeId('conv'),
    botId: params.botId,
    orgId: params.orgId,
    siteKey: params.siteKey,
    visitorName: params.visitorName || 'Website Visitor',
    visitorPage: params.visitorPage || '/',
    language: 'en',
    sentiment: 'neutral',
    intent: 'general_inquiry',
    status: 'open',
    humanTakeover: false,
    internalNotes: [],
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
  db.conversations.unshift(created);
  return { conversation: created, forbidden: false };
}

// ---------------------------------------------------------------------------
// 1. System Endpoints
// ---------------------------------------------------------------------------

v1Router.get('/health', (_req, res) => {
  sendSuccess(res, 200, 'Nexora AI backend is healthy.', {
    status: 'ok',
    service: 'nexora-ai-backend',
    uptimeSec: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

v1Router.get(
  '/status',
  wrap(async (_req, res) => {
    const memory = process.memoryUsage();
    const usePg = isPostgresConfigured();
    if (usePg) {
      const [health, counts] = await Promise.all([checkPgHealth(), getPgTableCounts()]);
      const localDb = loadDatabase();
      sendSuccess(res, 200, 'System status retrieved.', {
        environment: process.env.NODE_ENV || 'development',
        storageMode: 'postgresql',
        database: {
          connected: health.ok,
          latencyMs: health.latencyMs,
          pgvectorVersion: health.pgvectorVersion,
          tableCount: health.tableCount,
        },
        aiProviders: {
          geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
          openaiConfigured: Boolean(process.env.OPENAI_API_KEY),
          anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
        },
        counts: {
          bots: counts.chatbots || localDb.bots.length,
          activeBots: localDb.bots.filter((b) => b.status === 'active').length,
          knowledgeSources: counts.knowledgeSources,
          knowledgeChunks: counts.knowledgeChunks,
          conversations: counts.conversations,
          messages: counts.messages,
          connectedSites: counts.websites,
          registeredUsers: counts.users,
          organizations: counts.organizations,
          leads: counts.leads,
        },
        memoryMb: Math.round((memory.rss / (1024 * 1024)) * 10) / 10,
        uptimeSec: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const db = loadDatabase();
    const cloud = loadCloudStore();
    sendSuccess(res, 200, 'System status retrieved.', {
      environment: process.env.NODE_ENV || 'development',
      storageMode: 'local_json',
      aiProviders: {
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        openaiConfigured: Boolean(process.env.OPENAI_API_KEY),
        anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
      },
      counts: {
        bots: db.bots.length,
        activeBots: db.bots.filter((b) => b.status === 'active').length,
        knowledgeSources: db.knowledgeSources.length,
        knowledgeChunks: db.knowledgeChunks.length,
        conversations: db.conversations.length,
        connectedSites: cloud.sites.filter((s) => s.status === 'active').length,
        registeredUsers: cloud.users.length,
      },
      memoryMb: Math.round((memory.rss / (1024 * 1024)) * 10) / 10,
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  })
);

v1Router.get('/version', (_req, res) => {
  sendSuccess(res, 200, 'Version metadata retrieved.', {
    product: 'Nexora AI Chatbot',
    developer: 'Nihal Thamid',
    apiVersion: API_VERSION,
    backendVersion: BACKEND_VERSION,
    pluginCompatible: '>=1.0.0',
    nodeVersion: process.version,
  });
});

// ---------------------------------------------------------------------------
// 2. Authentication Endpoints
// ---------------------------------------------------------------------------

v1Router.post(
  '/auth/register',
  wrap(async (req, res) => {
    if (!(await enforceRateLimit(`auth:register:${getClientIp(req)}`, 20))) {
      sendError(res, 429, 'Too many registration attempts. Please try again later.', 'RATE_LIMITED');
      return;
    }
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, formatZodIssues(parsed.error), 'VALIDATION_ERROR');
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const usePg = isPostgresConfigured();
    const existing = usePg ? await findPgUserByEmail(email) : findUserByEmail(email);
    if (existing) {
      sendError(res, 409, 'An account with this email address already exists.', 'EMAIL_EXISTS');
      return;
    }

    const orgId = makeId('org');
    const passwordHash = hashPassword(parsed.data.password);

    let user: { id: string; orgId: string; name: string; email: string; role: 'owner' | 'admin' | 'member'; createdAt: string };
    if (usePg) {
      const isFirstUser = (await countPgUsers()) === 0;
      const role: 'owner' | 'admin' | 'member' = isFirstUser || parsed.data.orgName ? 'owner' : 'member';
      user = await createPgUser({
        id: makeId('usr'),
        orgId,
        orgName: parsed.data.orgName || `${parsed.data.name} Workspace`,
        name: parsed.data.name,
        email,
        passwordHash,
        role,
      });
    } else {
      const store = loadCloudStore();
      const isFirstUser = store.users.length === 0;
      const localUser = {
        id: makeId('usr'),
        orgId,
        name: parsed.data.name,
        email,
        passwordHash,
        role: (isFirstUser || parsed.data.orgName ? 'owner' : 'member') as 'owner' | 'admin' | 'member',
        createdAt: new Date().toISOString(),
      };
      store.users.push(localUser);
      saveCloudStore(store);
      user = localUser;
    }

    await writeAudit({
      orgId,
      actor: email,
      action: 'auth.register',
      detail: `Registered account (${user.role})`,
    });

    const tokens = issueTokenPair(user);
    sendSuccess(res, 201, 'Account registered successfully.', {
      user: sanitizeUser(user),
      ...tokens,
    });
  })
);

v1Router.post(
  '/auth/login',
  wrap(async (req, res) => {
    if (!(await enforceRateLimit(`auth:login:${getClientIp(req)}`, 30))) {
      sendError(res, 429, 'Too many login attempts. Please wait a minute.', 'RATE_LIMITED');
      return;
    }
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, formatZodIssues(parsed.error), 'VALIDATION_ERROR');
      return;
    }

    const usePg = isPostgresConfigured();
    const user = usePg
      ? await findPgUserByEmail(parsed.data.email)
      : findUserByEmail(parsed.data.email);
    if (!user || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) {
      sendError(res, 401, 'Invalid email or password.', 'INVALID_CREDENTIALS');
      return;
    }

    if (usePg) {
      await touchPgUserLogin(user.id);
    }

    await writeAudit({
      orgId: user.orgId,
      actor: user.email,
      action: 'auth.login',
      detail: 'Issued new access and refresh token pair',
    });

    const tokens = issueTokenPair(user);
    sendSuccess(res, 200, 'Login successful.', {
      user: sanitizeUser(user),
      ...tokens,
    });
  })
);

v1Router.post(
  '/auth/verify',
  wrap(async (req, res) => {
    const parsed = VerifyTokenSchema.safeParse(req.body ?? {});
    const token = extractBearer(req) || (parsed.success ? parsed.data.token : undefined);
    if (!token) {
      sendError(res, 401, 'Authentication token is required.', 'AUTH_REQUIRED');
      return;
    }
    const verified = await verifyBearerOrFirebase(token);
    if (!verified) {
      sendError(res, 401, 'Token is invalid or expired.', 'AUTH_INVALID');
      return;
    }
    const user = isPostgresConfigured()
      ? await findPgUserById(verified.payload.sub)
      : findUserById(verified.payload.sub);
    if (!user) {
      sendError(res, 401, 'Account associated with this token was not found.', 'AUTH_INVALID');
      return;
    }
    sendSuccess(res, 200, 'Token is valid.', {
      valid: true,
      authSource: verified.source,
      user: sanitizeUser(user),
      expiresAt: new Date(verified.payload.exp * 1000).toISOString(),
    });
  })
);

v1Router.post(
  '/auth/refresh',
  wrap(async (req, res) => {
    const parsed = RefreshSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, formatZodIssues(parsed.error), 'VALIDATION_ERROR');
      return;
    }
    const payload = verifyRefreshToken(parsed.data.refreshToken);
    if (!payload) {
      sendError(res, 401, 'Invalid or expired refresh token.', 'REFRESH_INVALID');
      return;
    }

    const usePg = isPostgresConfigured();
    if (usePg) {
      if (await isRefreshJtiRevoked(payload.jti)) {
        sendError(res, 401, 'Refresh token has already been rotated or revoked.', 'REFRESH_REVOKED');
        return;
      }
      const user = await findPgUserById(payload.sub);
      if (!user) {
        sendError(res, 401, 'Account no longer exists.', 'AUTH_INVALID');
        return;
      }
      await revokeRefreshJti(payload.jti);
      const tokens = issueTokenPair(user);
      sendSuccess(res, 200, 'Token refreshed successfully.', {
        user: sanitizeUser(user),
        ...tokens,
      });
      return;
    }

    const tokenDigest = sha256Hex(parsed.data.refreshToken);
    const store = loadCloudStore();
    if (store.revokedRefreshTokens.includes(payload.jti) || store.revokedRefreshTokens.includes(tokenDigest)) {
      sendError(res, 401, 'Refresh token has already been rotated or revoked.', 'REFRESH_REVOKED');
      return;
    }

    const user = findUserById(payload.sub);
    if (!user) {
      sendError(res, 401, 'Account no longer exists.', 'AUTH_INVALID');
      return;
    }

    store.revokedRefreshTokens.unshift(payload.jti);
    if (store.revokedRefreshTokens.length > 1000) {
      store.revokedRefreshTokens = store.revokedRefreshTokens.slice(0, 1000);
    }
    saveCloudStore(store);

    const tokens = issueTokenPair(user);
    sendSuccess(res, 200, 'Token refreshed successfully.', {
      user: sanitizeUser(user),
      ...tokens,
    });
  })
);

// ---------------------------------------------------------------------------
// 3. AI Chatbot Endpoints (Authenticated)
// ---------------------------------------------------------------------------

v1Router.post(
  '/chat',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const db = loadDatabase();
    const rateKey = `v1:chat:${req.auth!.sub}`;
    if (!(await enforceRateLimit(rateKey, db.settings.rateLimitPerMinute || 30))) {
      sendError(res, 429, 'Rate limit exceeded. Please wait before sending more messages.', 'RATE_LIMITED');
      return;
    }

    const parsed = ChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, formatZodIssues(parsed.error), 'VALIDATION_ERROR');
      return;
    }

    const bot = pickActiveBot(db, parsed.data.botId);
    if (!bot) {
      sendError(res, 404, 'No active assistant is configured.', 'BOT_NOT_FOUND');
      return;
    }

    const cleanMsg = sanitizePromptInput(parsed.data.message);
    if (!cleanMsg) {
      sendError(res, 400, 'Message cannot be empty.', 'VALIDATION_ERROR');
      return;
    }

    const usePg = isPostgresConfigured();
    const convResult = usePg
      ? await getOrCreatePgConversation({
          conversationId: parsed.data.conversationId,
          botId: bot.id,
          orgId: req.auth!.orgId,
          visitorName: parsed.data.visitorName || req.auth!.email,
          visitorPage: parsed.data.visitorPage,
        })
      : getOrCreateConversation(db, {
          conversationId: parsed.data.conversationId,
          botId: bot.id,
          orgId: req.auth!.orgId,
          visitorName: parsed.data.visitorName || req.auth!.email,
          visitorPage: parsed.data.visitorPage,
        });
    if (convResult.forbidden || !convResult.conversation) {
      sendError(res, 404, 'Conversation not found.', 'CONVERSATION_NOT_FOUND');
      return;
    }
    const conv = convResult.conversation;

    const userMsg = {
      id: makeId('msg'),
      conversationId: conv.id,
      role: 'user' as const,
      content: cleanMsg,
      createdAt: new Date().toISOString(),
    };
    if (usePg) {
      await appendPgMessage({
        id: userMsg.id,
        orgId: req.auth!.orgId,
        conversationId: conv.id,
        role: 'user',
        content: cleanMsg,
      });
    } else {
      conv.messages.push(userMsg);
      conv.updatedAt = userMsg.createdAt;
      saveDatabase(db);
    }

    try {
      const turn = await runChatTurn(db, bot, {
        conversationId: conv.id,
        sessionId: `${req.auth!.orgId}:${parsed.data.sessionId}`,
        userMessage: cleanMsg,
        visitorPage: parsed.data.visitorPage,
        confirmAction: parsed.data.confirmAction,
        orgId: req.auth!.orgId,
        history: [...conv.messages, userMsg],
      });

      const assistantMsg = {
        id: makeId('msg'),
        conversationId: conv.id,
        role: 'assistant' as const,
        content: turn.replyText,
        citations: turn.citations,
        cards: turn.cards,
        toolCalls: turn.toolCalls,
        createdAt: new Date().toISOString(),
        tokensUsed: turn.tokensIn + turn.tokensOut,
        responseTimeMs: turn.latencyMs,
      };
      if (usePg) {
        await appendPgMessage({
          id: assistantMsg.id,
          orgId: req.auth!.orgId,
          conversationId: conv.id,
          role: 'assistant',
          content: turn.replyText,
          citations: turn.citations,
          cards: turn.cards,
          toolCalls: turn.toolCalls,
          tokensUsed: assistantMsg.tokensUsed,
          responseTimeMs: turn.latencyMs,
        });
        await recordPgUsage({
          orgId: req.auth!.orgId,
          conversationId: conv.id,
          model: turn.modelUsed,
          operation: 'chat',
          tokensIn: turn.tokensIn,
          tokensOut: turn.tokensOut,
          latencyMs: turn.latencyMs,
        });
      } else {
        conv.messages.push(assistantMsg);
        conv.updatedAt = assistantMsg.createdAt;
        saveDatabase(db);
      }

      sendSuccess(res, 200, 'Chat response generated.', {
        conversationId: conv.id,
        message: assistantMsg,
        usage: {
          model: turn.modelUsed,
          tokensIn: turn.tokensIn,
          tokensOut: turn.tokensOut,
          latencyMs: turn.latencyMs,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI provider is temporarily unavailable.';
      structuredLog('ERROR', 'v1_chat_error', { conversationId: conv.id, error: msg });
      sendError(res, 503, 'AI provider is temporarily unavailable. Please try again.', 'AI_PROVIDER_UNAVAILABLE', msg);
    }
  })
);

v1Router.post(
  '/chat/stream',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const db = loadDatabase();
    const rateKey = `v1:chat:${req.auth!.sub}`;
    if (!(await enforceRateLimit(rateKey, db.settings.rateLimitPerMinute || 30))) {
      sendError(res, 429, 'Rate limit exceeded. Please wait before sending more messages.', 'RATE_LIMITED');
      return;
    }

    const parsed = ChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, formatZodIssues(parsed.error), 'VALIDATION_ERROR');
      return;
    }

    const bot = pickActiveBot(db, parsed.data.botId);
    if (!bot) {
      sendError(res, 404, 'No active assistant is configured.', 'BOT_NOT_FOUND');
      return;
    }

    const cleanMsg = sanitizePromptInput(parsed.data.message);
    if (!cleanMsg) {
      sendError(res, 400, 'Message cannot be empty.', 'VALIDATION_ERROR');
      return;
    }

    const usePg = isPostgresConfigured();
    const convResult = usePg
      ? await getOrCreatePgConversation({
          conversationId: parsed.data.conversationId,
          botId: bot.id,
          orgId: req.auth!.orgId,
          visitorName: parsed.data.visitorName || req.auth!.email,
          visitorPage: parsed.data.visitorPage,
        })
      : getOrCreateConversation(db, {
          conversationId: parsed.data.conversationId,
          botId: bot.id,
          orgId: req.auth!.orgId,
          visitorName: parsed.data.visitorName || req.auth!.email,
          visitorPage: parsed.data.visitorPage,
        });
    if (convResult.forbidden || !convResult.conversation) {
      sendError(res, 404, 'Conversation not found.', 'CONVERSATION_NOT_FOUND');
      return;
    }
    const conv = convResult.conversation;

    const userMsg = {
      id: makeId('msg'),
      conversationId: conv.id,
      role: 'user' as const,
      content: cleanMsg,
      createdAt: new Date().toISOString(),
    };
    if (usePg) {
      await appendPgMessage({
        id: userMsg.id,
        orgId: req.auth!.orgId,
        conversationId: conv.id,
        role: 'user',
        content: cleanMsg,
      });
    } else {
      conv.messages.push(userMsg);
      conv.updatedAt = userMsg.createdAt;
      saveDatabase(db);
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    const emit = (event: string, data: unknown) => {
      if (closed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const turn = await runChatTurn(db, bot, {
        conversationId: conv.id,
        sessionId: `${req.auth!.orgId}:${parsed.data.sessionId}`,
        userMessage: cleanMsg,
        visitorPage: parsed.data.visitorPage,
        confirmAction: parsed.data.confirmAction,
        orgId: req.auth!.orgId,
        history: [...conv.messages, userMsg],
        onDelta: (chunk) => emit('delta', { text: chunk }),
        onTool: (info) => emit('tool', info),
      });

      const assistantMsg = {
        id: makeId('msg'),
        conversationId: conv.id,
        role: 'assistant' as const,
        content: turn.replyText,
        citations: turn.citations,
        cards: turn.cards,
        toolCalls: turn.toolCalls,
        createdAt: new Date().toISOString(),
        tokensUsed: turn.tokensIn + turn.tokensOut,
        responseTimeMs: turn.latencyMs,
      };
      if (usePg) {
        await appendPgMessage({
          id: assistantMsg.id,
          orgId: req.auth!.orgId,
          conversationId: conv.id,
          role: 'assistant',
          content: turn.replyText,
          citations: turn.citations,
          cards: turn.cards,
          toolCalls: turn.toolCalls,
          tokensUsed: assistantMsg.tokensUsed,
          responseTimeMs: turn.latencyMs,
        });
        await recordPgUsage({
          orgId: req.auth!.orgId,
          conversationId: conv.id,
          model: turn.modelUsed,
          operation: 'chat',
          tokensIn: turn.tokensIn,
          tokensOut: turn.tokensOut,
          latencyMs: turn.latencyMs,
        });
      } else {
        conv.messages.push(assistantMsg);
        conv.updatedAt = assistantMsg.createdAt;
        saveDatabase(db);
      }

      emit('done', {
        conversationId: conv.id,
        message: assistantMsg,
        usage: {
          model: turn.modelUsed,
          tokensIn: turn.tokensIn,
          tokensOut: turn.tokensOut,
          latencyMs: turn.latencyMs,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Streaming failed.';
      structuredLog('ERROR', 'v1_chat_stream_error', { conversationId: conv.id, error: msg });
      emit('error', { code: 'AI_PROVIDER_UNAVAILABLE', message: 'AI provider is temporarily unavailable.' });
    } finally {
      if (!res.writableEnded) res.end();
    }
  })
);

v1Router.get(
  '/conversations',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const orgId = req.auth!.orgId;
    const limit = Math.max(1, Math.min(200, Number(req.query.limit || 50) || 50));
    const botId = typeof req.query.botId === 'string' ? req.query.botId : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;

    if (isPostgresConfigured()) {
      const result = await listPgConversationsForOrg(orgId, { limit, botId, status });
      sendSuccess(res, 200, 'Conversations retrieved.', result);
      return;
    }

    const db = loadDatabase();
    let items = db.conversations.filter((c) => c.orgId === orgId);
    if (botId) items = items.filter((c) => c.botId === botId);
    if (status) items = items.filter((c) => c.status === status);

    sendSuccess(res, 200, 'Conversations retrieved.', {
      total: items.length,
      conversations: items.slice(0, limit).map((c) => ({
        id: c.id,
        botId: c.botId,
        visitorName: c.visitorName,
        visitorEmail: c.visitorEmail,
        visitorPage: c.visitorPage,
        language: c.language,
        sentiment: c.sentiment,
        intent: c.intent,
        status: c.status,
        messageCount: c.messages.length,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      })),
    });
  })
);

v1Router.get(
  '/conversations/:id',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const convId = String(req.params.id);
    if (isPostgresConfigured()) {
      const conv = await getPgConversationForOrg(req.auth!.orgId, convId);
      if (!conv) {
        sendError(res, 404, 'Conversation not found.', 'CONVERSATION_NOT_FOUND');
        return;
      }
      sendSuccess(res, 200, 'Conversation retrieved.', { conversation: conv });
      return;
    }

    const db = loadDatabase();
    const conv = db.conversations.find((c) => c.id === convId && c.orgId === req.auth!.orgId);
    if (!conv) {
      sendError(res, 404, 'Conversation not found.', 'CONVERSATION_NOT_FOUND');
      return;
    }
    sendSuccess(res, 200, 'Conversation retrieved.', { conversation: conv });
  })
);

v1Router.post(
  '/conversations',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const parsed = ConversationCreateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendError(res, 400, formatZodIssues(parsed.error), 'VALIDATION_ERROR');
      return;
    }
    const db = loadDatabase();
    const bot = pickActiveBot(db, parsed.data.botId);
    if (!bot) {
      sendError(res, 404, 'No active assistant available.', 'BOT_NOT_FOUND');
      return;
    }

    if (isPostgresConfigured()) {
      const result = await getOrCreatePgConversation({
        orgId: req.auth!.orgId,
        botId: bot.id,
        visitorName: parsed.data.visitorName,
        visitorEmail: parsed.data.visitorEmail,
        visitorPage: parsed.data.visitorPage,
        language: parsed.data.language,
      });
      sendSuccess(res, 201, 'Conversation created.', { conversation: result.conversation });
      return;
    }

    const now = new Date().toISOString();
    const conv: ConversationRecord = {
      id: makeId('conv'),
      botId: bot.id,
      orgId: req.auth!.orgId,
      visitorName: parsed.data.visitorName,
      visitorEmail: parsed.data.visitorEmail,
      visitorPage: parsed.data.visitorPage,
      language: parsed.data.language,
      sentiment: 'neutral',
      intent: 'general_inquiry',
      status: 'open',
      humanTakeover: false,
      internalNotes: [],
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
    db.conversations.unshift(conv);
    saveDatabase(db);
    sendSuccess(res, 201, 'Conversation created.', { conversation: conv });
  })
);

v1Router.delete(
  '/conversations/:id',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const convId = String(req.params.id);
    if (isPostgresConfigured()) {
      const deleted = await deletePgConversationForOrg(req.auth!.orgId, convId);
      if (!deleted) {
        sendError(res, 404, 'Conversation not found.', 'CONVERSATION_NOT_FOUND');
        return;
      }
      await writeAudit({
        orgId: req.auth?.orgId,
        actor: req.auth?.email || 'unknown',
        action: 'conversation.delete',
        detail: `Deleted conversation ${convId}`,
      });
      sendSuccess(res, 200, 'Conversation deleted.', { id: convId, deleted: true });
      return;
    }

    const db = loadDatabase();
    const before = db.conversations.length;
    db.conversations = db.conversations.filter(
      (c) => !(c.id === convId && c.orgId === req.auth!.orgId)
    );
    if (db.conversations.length === before) {
      sendError(res, 404, 'Conversation not found.', 'CONVERSATION_NOT_FOUND');
      return;
    }
    saveDatabase(db);
    await writeAudit({
      orgId: req.auth?.orgId,
      actor: req.auth?.email || 'unknown',
      action: 'conversation.delete',
      detail: `Deleted conversation ${convId}`,
    });
    sendSuccess(res, 200, 'Conversation deleted.', { id: convId, deleted: true });
  })
);

// ---------------------------------------------------------------------------
// 4. Knowledge Base Endpoints (Authenticated)
// ---------------------------------------------------------------------------

v1Router.post(
  '/knowledge/sources',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const parsed = KnowledgeCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, formatZodIssues(parsed.error), 'VALIDATION_ERROR');
      return;
    }

    if (parsed.data.url) {
      const checked = validateExternalUrl(parsed.data.url);
      if (!checked.ok) {
        sendError(res, 400, checked.error, 'INVALID_URL');
        return;
      }
    }

    const orgId = req.auth!.orgId;
    const contentHash = hashContent(parsed.data.content);
    const source: KnowledgeSource = {
      id: makeId('ks'),
      orgId,
      title: parsed.data.title,
      type: parsed.data.type,
      url: parsed.data.url,
      fileName: parsed.data.fileName,
      contentHash,
      chunkCount: 0,
      status: 'indexed',
      lastSyncedAt: new Date().toISOString(),
      schedule: parsed.data.schedule,
      content: parsed.data.content,
    };
    const chunks = chunkContent(source);
    source.chunkCount = chunks.length;

    if (isPostgresConfigured()) {
      const created = await createPgKnowledgeSourceWithChunks(orgId, source, chunks);
      if (created.duplicate) {
        sendError(res, 409, 'A knowledge source with identical content is already indexed.', 'DUPLICATE_SOURCE');
        return;
      }
      await writeAudit({
        orgId,
        actor: req.auth?.email || 'unknown',
        action: 'knowledge.create',
        detail: `Indexed "${source.title}" (${chunks.length} chunks, ${created.embeddedCount} vectors)`,
      });
      sendSuccess(res, 201, 'Knowledge source indexed.', {
        source: {
          id: source.id,
          title: source.title,
          type: source.type,
          url: source.url,
          fileName: source.fileName,
          contentHash: source.contentHash,
          chunkCount: source.chunkCount,
          embeddedChunks: created.embeddedCount,
          status: source.status,
          schedule: source.schedule,
          lastSyncedAt: source.lastSyncedAt,
        },
      });
      return;
    }

    const db = loadDatabase();
    if (db.knowledgeSources.some((s) => s.orgId === orgId && s.contentHash === contentHash)) {
      sendError(res, 409, 'A knowledge source with identical content is already indexed.', 'DUPLICATE_SOURCE');
      return;
    }
    db.knowledgeSources.unshift(source);
    db.knowledgeChunks.push(...chunks);
    saveDatabase(db);

    await writeAudit({
      orgId,
      actor: req.auth?.email || 'unknown',
      action: 'knowledge.create',
      detail: `Indexed "${source.title}" (${chunks.length} chunks)`,
    });

    sendSuccess(res, 201, 'Knowledge source indexed.', {
      source: {
        id: source.id,
        title: source.title,
        type: source.type,
        url: source.url,
        fileName: source.fileName,
        contentHash: source.contentHash,
        chunkCount: source.chunkCount,
        status: source.status,
        schedule: source.schedule,
        lastSyncedAt: source.lastSyncedAt,
      },
    });
  })
);

v1Router.get(
  '/knowledge/sources',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const orgId = req.auth!.orgId;
    if (isPostgresConfigured()) {
      const result = await listPgKnowledgeSourcesForOrg(orgId);
      sendSuccess(res, 200, 'Knowledge sources retrieved.', result);
      return;
    }

    const db = loadDatabase();
    const scopedSources = db.knowledgeSources.filter((s) => s.orgId === orgId);
    const scopedChunks = db.knowledgeChunks.filter((c) => c.orgId === orgId);
    sendSuccess(res, 200, 'Knowledge sources retrieved.', {
      total: scopedSources.length,
      totalChunks: scopedChunks.length,
      sources: scopedSources.map((s) => ({
        id: s.id,
        title: s.title,
        type: s.type,
        url: s.url,
        fileName: s.fileName,
        contentHash: s.contentHash,
        chunkCount: s.chunkCount,
        status: s.status,
        schedule: s.schedule,
        lastSyncedAt: s.lastSyncedAt,
        contentPreview: s.content.slice(0, 180),
        contentLength: s.content.length,
      })),
    });
  })
);

v1Router.delete(
  '/knowledge/sources/:id',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const orgId = req.auth!.orgId;
    const sourceId = String(req.params.id);
    if (isPostgresConfigured()) {
      const deleted = await deletePgKnowledgeSourceForOrg(orgId, sourceId);
      if (!deleted) {
        sendError(res, 404, 'Knowledge source not found.', 'SOURCE_NOT_FOUND');
        return;
      }
      await writeAudit({
        orgId,
        actor: req.auth?.email || 'unknown',
        action: 'knowledge.delete',
        detail: `Deleted knowledge source ${sourceId}`,
      });
      sendSuccess(res, 200, 'Knowledge source deleted.', { id: sourceId, deleted: true });
      return;
    }

    const db = loadDatabase();
    const before = db.knowledgeSources.length;
    db.knowledgeSources = db.knowledgeSources.filter(
      (s) => !(s.id === sourceId && s.orgId === orgId)
    );
    if (db.knowledgeSources.length === before) {
      sendError(res, 404, 'Knowledge source not found.', 'SOURCE_NOT_FOUND');
      return;
    }
    db.knowledgeChunks = db.knowledgeChunks.filter(
      (c) => !(c.sourceId === sourceId && c.orgId === orgId)
    );
    saveDatabase(db);
    await writeAudit({
      orgId,
      actor: req.auth?.email || 'unknown',
      action: 'knowledge.delete',
      detail: `Deleted knowledge source ${sourceId}`,
    });
    sendSuccess(res, 200, 'Knowledge source deleted.', { id: sourceId, deleted: true });
  })
);

v1Router.post(
  '/knowledge/sync',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const parsed = KnowledgeSyncSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendError(res, 400, formatZodIssues(parsed.error), 'VALIDATION_ERROR');
      return;
    }

    const orgId = req.auth!.orgId;
    if (isPostgresConfigured()) {
      const result = await syncPgKnowledgeSourceChunks(orgId, parsed.data.sourceId, (src) =>
        chunkContent({
          id: src.id,
          orgId: src.orgId,
          title: src.title,
          url: src.url,
          content: src.content,
        })
      );
      if (parsed.data.sourceId && result.syncedSources === 0) {
        sendError(res, 404, 'Knowledge source not found.', 'SOURCE_NOT_FOUND');
        return;
      }
      sendSuccess(res, 200, 'Knowledge base synchronized.', result);
      return;
    }

    const db = loadDatabase();
    const targets = parsed.data.sourceId
      ? db.knowledgeSources.filter((s) => s.id === parsed.data.sourceId && s.orgId === orgId)
      : db.knowledgeSources.filter((s) => s.orgId === orgId);

    if (parsed.data.sourceId && targets.length === 0) {
      sendError(res, 404, 'Knowledge source not found.', 'SOURCE_NOT_FOUND');
      return;
    }

    const targetIds = new Set(targets.map((s) => s.id));
    db.knowledgeChunks = db.knowledgeChunks.filter((c) => !targetIds.has(c.sourceId));

    let chunksBuilt = 0;
    const syncedAt = new Date().toISOString();
    for (const source of targets) {
      const rebuilt = chunkContent(source);
      source.chunkCount = rebuilt.length;
      source.status = 'indexed';
      source.lastSyncedAt = syncedAt;
      db.knowledgeChunks.push(...rebuilt);
      chunksBuilt += rebuilt.length;
    }
    saveDatabase(db);

    sendSuccess(res, 200, 'Knowledge base synchronized.', {
      syncedSources: targets.length,
      chunksRebuilt: chunksBuilt,
      totalChunks: db.knowledgeChunks.filter((c) => c.orgId === orgId).length,
      syncedAt,
    });
  })
);

// ---------------------------------------------------------------------------
// 5. WordPress Integration Endpoints
// ---------------------------------------------------------------------------

v1Router.post(
  '/wordpress/connect',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const parsed = WordPressConnectSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, formatZodIssues(parsed.error), 'VALIDATION_ERROR');
      return;
    }

    const urlCheck = validateExternalUrl(parsed.data.siteUrl);
    if (!urlCheck.ok) {
      sendError(res, 400, urlCheck.error, 'INVALID_URL');
      return;
    }

    const creds = generateSiteCredentials();
    const cleanUrl = urlCheck.url.toString().replace(/\/$/, '');
    const siteId = makeId('wps');

    if (isPostgresConfigured()) {
      await createPgWebsiteWithCredential({
        id: siteId,
        orgId: req.auth!.orgId,
        siteKey: creds.siteKey,
        secretHash: creds.secretHash,
        siteUrl: cleanUrl,
        siteName: parsed.data.siteName,
        wpVersion: parsed.data.wpVersion,
        pluginVersion: parsed.data.pluginVersion,
        woocommerceActive: parsed.data.woocommerceActive,
      });
    } else {
      const store = loadCloudStore();
      store.sites.unshift({
        id: siteId,
        orgId: req.auth!.orgId,
        siteKey: creds.siteKey,
        secretHash: creds.secretHash,
        siteUrl: cleanUrl,
        siteName: parsed.data.siteName,
        wpVersion: parsed.data.wpVersion,
        pluginVersion: parsed.data.pluginVersion,
        woocommerceActive: parsed.data.woocommerceActive,
        status: 'active' as const,
        createdAt: new Date().toISOString(),
        totalRequests: 0,
        totalTokens: 0,
      });
      saveCloudStore(store);
    }

    await writeAudit({
      orgId: req.auth!.orgId,
      siteId,
      actor: req.auth!.email,
      action: 'wordpress.connect',
      detail: `Connected WordPress site ${cleanUrl}`,
    });

    sendSuccess(res, 201, 'WordPress site connected. Store siteSecret securely — it will not be shown again.', {
      siteId,
      siteKey: creds.siteKey,
      siteSecret: creds.siteSecret,
      siteUrl: cleanUrl,
      siteName: parsed.data.siteName,
      signatureSpec: {
        algorithm: 'HMAC-SHA256',
        keyDerivation: 'hex(sha256(siteSecret))',
        messageFormat: '<timestamp>.<nonce>.<rawJsonBody>',
        requiredHeaders: ['X-Nexora-Site-Id', 'X-Nexora-Timestamp', 'X-Nexora-Nonce', 'X-Nexora-Signature'],
        maxClockSkewSec: 300,
      },
    });
  })
);

v1Router.post(
  '/wordpress/verify',
  requireWordPressAuth,
  wrap(async (req: AuthedRequest, res) => {
    const usePg = isPostgresConfigured();
    if (usePg) {
      const site = await findPgWebsiteByKeyOrId(req.wpSiteId || '');
      if (!site) {
        sendError(res, 404, 'Connected site record not found.', 'WP_SITE_INVALID');
        return;
      }
      const lastVerifiedAt = await markPgSiteVerified(site.id);
      sendSuccess(res, 200, 'WordPress site credentials verified.', {
        verified: true,
        site: {
          id: site.id,
          siteKey: site.siteKey,
          siteName: site.siteName,
          siteUrl: site.siteUrl,
          status: site.status,
          woocommerceActive: site.woocommerceActive,
          lastVerifiedAt,
        },
      });
      return;
    }

    const store = loadCloudStore();
    const site = findSiteById(req.wpSiteId || '');
    if (!site) {
      sendError(res, 404, 'Connected site record not found.', 'WP_SITE_INVALID');
      return;
    }
    site.lastVerifiedAt = new Date().toISOString();
    saveCloudStore(store);

    sendSuccess(res, 200, 'WordPress site credentials verified.', {
      verified: true,
      site: {
        id: site.id,
        siteKey: site.siteKey,
        siteName: site.siteName,
        siteUrl: site.siteUrl,
        status: site.status,
        woocommerceActive: site.woocommerceActive,
        lastVerifiedAt: site.lastVerifiedAt,
      },
    });
  })
);

v1Router.post(
  '/wordpress/chat',
  requireWordPressAuth,
  wrap(async (req: AuthedRequest, res) => {
    const db = loadDatabase();
    const usePg = isPostgresConfigured();
    const site = usePg
      ? await findPgWebsiteByKeyOrId(req.wpSiteId || '')
      : findSiteById(req.wpSiteId || '');
    if (!site) {
      sendError(res, 401, 'Unknown WordPress site.', 'WP_SITE_INVALID');
      return;
    }

    if (!(await enforceRateLimit(`wp:chat:${site.siteKey}`, db.settings.rateLimitPerMinute || 30))) {
      sendError(res, 429, 'Site rate limit exceeded.', 'RATE_LIMITED');
      return;
    }

    const parsed = ChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, formatZodIssues(parsed.error), 'VALIDATION_ERROR');
      return;
    }

    const bot = pickActiveBot(db, parsed.data.botId);
    if (!bot) {
      sendError(res, 404, 'No active assistant is configured.', 'BOT_NOT_FOUND');
      return;
    }

    const cleanMsg = sanitizePromptInput(parsed.data.message);
    if (!cleanMsg) {
      sendError(res, 400, 'Message cannot be empty.', 'VALIDATION_ERROR');
      return;
    }

    const convResult = usePg
      ? await getOrCreatePgConversation({
          conversationId: parsed.data.conversationId,
          botId: bot.id,
          orgId: site.orgId,
          websiteId: site.id,
          siteKey: site.siteKey,
          visitorName: parsed.data.visitorName || `${site.siteName} Visitor`,
          visitorPage: parsed.data.visitorPage || site.siteUrl,
        })
      : getOrCreateConversation(db, {
          conversationId: parsed.data.conversationId,
          botId: bot.id,
          orgId: site.orgId,
          siteKey: site.siteKey,
          visitorName: parsed.data.visitorName || `${site.siteName} Visitor`,
          visitorPage: parsed.data.visitorPage || site.siteUrl,
        });
    if (convResult.forbidden || !convResult.conversation) {
      sendError(res, 404, 'Conversation not found for this site.', 'CONVERSATION_NOT_FOUND');
      return;
    }
    const conv = convResult.conversation;

    const userMsg = {
      id: makeId('msg'),
      conversationId: conv.id,
      role: 'user' as const,
      content: cleanMsg,
      createdAt: new Date().toISOString(),
    };
    if (usePg) {
      await appendPgMessage({
        id: userMsg.id,
        orgId: site.orgId,
        conversationId: conv.id,
        role: 'user',
        content: cleanMsg,
      });
    } else {
      conv.messages.push(userMsg);
      conv.updatedAt = userMsg.createdAt;
      saveDatabase(db);
    }

    try {
      const turn = await runChatTurn(db, bot, {
        conversationId: conv.id,
        sessionId: `${site.siteKey}:${parsed.data.sessionId}`,
        userMessage: cleanMsg,
        visitorPage: parsed.data.visitorPage,
        confirmAction: parsed.data.confirmAction,
        orgId: site.orgId,
        modelOverride: WP_DEFAULT_GEMINI_MODEL,
        totalTimeoutMs: 24_000,
        history: [...conv.messages, userMsg],
      });

      const assistantMsg = {
        id: makeId('msg'),
        conversationId: conv.id,
        role: 'assistant' as const,
        content: turn.replyText,
        citations: turn.citations,
        cards: turn.cards,
        toolCalls: turn.toolCalls,
        createdAt: new Date().toISOString(),
        tokensUsed: turn.tokensIn + turn.tokensOut,
        responseTimeMs: turn.latencyMs,
      };
      if (usePg) {
        await appendPgMessage({
          id: assistantMsg.id,
          orgId: site.orgId,
          conversationId: conv.id,
          role: 'assistant',
          content: turn.replyText,
          citations: turn.citations,
          cards: turn.cards,
          toolCalls: turn.toolCalls,
          tokensUsed: assistantMsg.tokensUsed,
          responseTimeMs: turn.latencyMs,
        });
        await recordPgSiteUsage({
          siteId: site.id,
          orgId: site.orgId,
          conversationId: conv.id,
          tokensIn: turn.tokensIn,
          tokensOut: turn.tokensOut,
          latencyMs: turn.latencyMs,
          model: turn.modelUsed,
          operation: 'chat',
        });
      } else {
        conv.messages.push(assistantMsg);
        conv.updatedAt = assistantMsg.createdAt;
        saveDatabase(db);

        const store = loadCloudStore();
        const targetSite = store.sites.find((s) => s.id === site.id);
        if (targetSite) {
          targetSite.totalRequests += 1;
          targetSite.totalTokens += turn.tokensIn + turn.tokensOut;
          targetSite.lastVerifiedAt = new Date().toISOString();
          saveCloudStore(store);
        }
      }

      sendSuccess(res, 200, 'WordPress chat response generated.', {
        conversationId: conv.id,
        reply: turn.replyText,
        citations: turn.citations,
        cards: turn.cards,
        toolCalls: turn.toolCalls,
        usage: {
          model: turn.modelUsed,
          tokensIn: turn.tokensIn,
          tokensOut: turn.tokensOut,
          latencyMs: turn.latencyMs,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI provider unavailable.';
      structuredLog('ERROR', 'wp_chat_error', { siteKey: site.siteKey, error: msg });
      sendError(res, 503, 'AI provider is temporarily unavailable.', 'AI_PROVIDER_UNAVAILABLE', msg);
    }
  })
);

v1Router.post(
  '/wordpress/usage',
  requireWordPressAuth,
  wrap(async (req: AuthedRequest, res) => {
    const parsed = WordPressUsageSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, formatZodIssues(parsed.error), 'VALIDATION_ERROR');
      return;
    }

    if (isPostgresConfigured()) {
      const site = await findPgWebsiteByKeyOrId(req.wpSiteId || '');
      if (!site) {
        sendError(res, 401, 'Unknown WordPress site.', 'WP_SITE_INVALID');
        return;
      }
      const updated = await recordPgSiteUsage({
        siteId: site.id,
        orgId: site.orgId,
        tokensIn: parsed.data.tokensIn,
        tokensOut: parsed.data.tokensOut,
        latencyMs: parsed.data.latencyMs,
        model: parsed.data.model,
        operation: parsed.data.operation,
      });
      sendSuccess(res, 201, 'Usage recorded.', {
        siteKey: site.siteKey,
        totalRequests: updated.totalRequests,
        totalTokens: updated.totalTokens,
      });
      return;
    }

    const store = loadCloudStore();
    const site = store.sites.find((s) => s.id === req.wpSiteId);
    if (!site) {
      sendError(res, 401, 'Unknown WordPress site.', 'WP_SITE_INVALID');
      return;
    }

    site.totalRequests += 1;
    site.totalTokens += parsed.data.tokensIn + parsed.data.tokensOut;
    saveCloudStore(store);

    const db = loadDatabase();
    db.usageLogs.unshift({
      id: makeId('use'),
      provider: 'gemini',
      model: parsed.data.model,
      operation: parsed.data.operation,
      tokensIn: parsed.data.tokensIn,
      tokensOut: parsed.data.tokensOut,
      latencyMs: parsed.data.latencyMs,
      estimatedCostUsd: Number(((parsed.data.tokensIn * 0.1 + parsed.data.tokensOut * 0.4) / 1_000_000).toFixed(6)),
      createdAt: new Date().toISOString(),
    });
    if (db.usageLogs.length > 500) db.usageLogs = db.usageLogs.slice(0, 500);
    saveDatabase(db);

    sendSuccess(res, 201, 'Usage recorded.', {
      siteKey: site.siteKey,
      totalRequests: site.totalRequests,
      totalTokens: site.totalTokens,
    });
  })
);

v1Router.get(
  '/wordpress/config',
  requireWordPressAuth,
  wrap(async (req: AuthedRequest, res) => {
    const db = loadDatabase();
    const site = isPostgresConfigured()
      ? await findPgWebsiteByKeyOrId(req.wpSiteId || '')
      : findSiteById(req.wpSiteId || '');
    const bot = pickActiveBot(db);
    sendSuccess(res, 200, 'WordPress widget configuration retrieved.', {
      site: site
        ? {
            siteKey: site.siteKey,
            siteName: site.siteName,
            siteUrl: site.siteUrl,
            woocommerceActive: site.woocommerceActive,
          }
        : null,
      assistant: bot
        ? {
            id: bot.id,
            name: bot.name,
            role: bot.role,
            greeting: bot.greeting,
            language: bot.language,
            autoDetectLanguage: bot.autoDetectLanguage,
            enableCommerce: bot.enableCommerce,
            enableLeadCapture: bot.enableLeadCapture,
            enableBooking: bot.enableBooking,
          }
        : null,
      widget: {
        brandName: db.widgetSettings.brandName,
        primaryColor: db.widgetSettings.primaryColor,
        secondaryColor: db.widgetSettings.secondaryColor,
        fontSize: db.widgetSettings.fontSize,
        borderRadius: db.widgetSettings.borderRadius,
        launcherPosition: db.widgetSettings.launcherPosition,
        headerStyle: db.widgetSettings.headerStyle,
        bubbleStyle: db.widgetSettings.bubbleStyle,
        themeMode: db.widgetSettings.themeMode,
        welcomeTitle: db.widgetSettings.welcomeTitle,
        welcomeSubtitle: db.widgetSettings.welcomeSubtitle,
        suggestedPrompts: db.widgetSettings.suggestedPrompts,
      },
    });
  })
);

// ---------------------------------------------------------------------------
// 6. Analytics Endpoints (Authenticated)
// ---------------------------------------------------------------------------

v1Router.get(
  '/analytics/overview',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const orgId = req.auth!.orgId;
    if (isPostgresConfigured()) {
      const overview = await getPgAnalyticsOverview(orgId);
      sendSuccess(res, 200, 'Analytics overview retrieved.', overview);
      return;
    }

    const db = loadDatabase();
    const store = loadCloudStore();
    const scopedConvs = db.conversations.filter((c) => c.orgId === orgId);
    const scopedSources = db.knowledgeSources.filter((s) => s.orgId === orgId);
    const scopedChunks = db.knowledgeChunks.filter((c) => c.orgId === orgId);
    const scopedSites = store.sites.filter((s) => s.orgId === orgId && s.status === 'active');
    const totalMessages = scopedConvs.reduce((acc, c) => acc + c.messages.length, 0);
    const totalTokensSite = scopedSites.reduce((acc, s) => acc + s.totalTokens, 0);
    const totalRequestsSite = scopedSites.reduce((acc, s) => acc + s.totalRequests, 0);
    const avgLatencyMs = db.usageLogs.length
      ? Math.round(db.usageLogs.reduce((acc, u) => acc + u.latencyMs, 0) / db.usageLogs.length)
      : 0;

    sendSuccess(res, 200, 'Analytics overview retrieved.', {
      totalConversations: scopedConvs.length,
      openConversations: scopedConvs.filter((c) => c.status === 'open').length,
      resolvedConversations: scopedConvs.filter((c) => c.status === 'resolved').length,
      totalMessages,
      totalLeads: db.leads.length,
      totalBookings: db.bookings.length,
      totalKnowledgeSources: scopedSources.length,
      totalKnowledgeChunks: scopedChunks.length,
      connectedSites: scopedSites.length,
      siteTotalRequests: totalRequestsSite,
      siteTotalTokens: totalTokensSite,
      avgLatencyMs,
    });
  })
);

v1Router.get(
  '/analytics/conversations',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const orgId = req.auth!.orgId;
    if (isPostgresConfigured()) {
      const stats = await getPgConversationAnalytics(orgId);
      sendSuccess(res, 200, 'Conversation analytics retrieved.', stats);
      return;
    }

    const db = loadDatabase();
    const scopedConvs = db.conversations.filter((c) => c.orgId === orgId);
    const byStatus: Record<string, number> = {};
    const bySentiment: Record<string, number> = {};
    const byIntent: Record<string, number> = {};
    const byDay: Record<string, number> = {};

    for (const c of scopedConvs) {
      byStatus[c.status] = (byStatus[c.status] || 0) + 1;
      bySentiment[c.sentiment] = (bySentiment[c.sentiment] || 0) + 1;
      byIntent[c.intent] = (byIntent[c.intent] || 0) + 1;
      const day = c.createdAt.slice(0, 10);
      byDay[day] = (byDay[day] || 0) + 1;
    }

    sendSuccess(res, 200, 'Conversation analytics retrieved.', {
      total: scopedConvs.length,
      byStatus,
      bySentiment,
      byIntent,
      byDay,
    });
  })
);

v1Router.get(
  '/analytics/usage',
  requireAuth,
  wrap(async (req: AuthedRequest, res) => {
    const orgId = req.auth!.orgId;
    if (isPostgresConfigured()) {
      const usage = await getPgUsageAnalytics(orgId);
      sendSuccess(res, 200, 'Usage analytics retrieved.', usage);
      return;
    }

    const db = loadDatabase();
    const store = loadCloudStore();
    const orgSites = store.sites.filter((s) => s.orgId === orgId);
    const byModel: Record<string, { requests: number; tokensIn: number; tokensOut: number; costUsd: number }> = {};
    const byOperation: Record<string, number> = {};

    for (const u of db.usageLogs) {
      if (!byModel[u.model]) byModel[u.model] = { requests: 0, tokensIn: 0, tokensOut: 0, costUsd: 0 };
      byModel[u.model].requests += 1;
      byModel[u.model].tokensIn += u.tokensIn;
      byModel[u.model].tokensOut += u.tokensOut;
      byModel[u.model].costUsd = Number((byModel[u.model].costUsd + u.estimatedCostUsd).toFixed(6));
      byOperation[u.operation] = (byOperation[u.operation] || 0) + 1;
    }

    sendSuccess(res, 200, 'Usage analytics retrieved.', {
      totalEntries: db.usageLogs.length,
      byModel,
      byOperation,
      sites: orgSites.map((s) => ({
        siteKey: s.siteKey,
        siteName: s.siteName,
        status: s.status,
        totalRequests: s.totalRequests,
        totalTokens: s.totalTokens,
        lastVerifiedAt: s.lastVerifiedAt,
      })),
      recent: db.usageLogs.slice(0, 50),
    });
  })
);

// Catch-all 404 inside /api/v1
v1Router.use((_req, res) => {
  sendError(res, 404, 'API endpoint not found.', 'NOT_FOUND');
});
