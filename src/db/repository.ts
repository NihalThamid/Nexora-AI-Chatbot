import { and, count, desc, eq, gt, isNotNull, lt, sql } from 'drizzle-orm';
import crypto from 'crypto';
import { db } from './index.ts';
import { generateEmbedding768 } from './embeddings.ts';
import {
  apiCredentials,
  auditLogs,
  chatbots,
  conversations,
  integrations,
  knowledgeChunks,
  knowledgeSources,
  leads,
  messages,
  organizations,
  rateLimits,
  revokedTokens,
  usageRecords,
  usedNonces,
  users,
  websites,
} from './schema.ts';
import type {
  ChatMessage,
  ChatMessageCard,
  ConversationRecord,
  KnowledgeSource,
} from '../../server/types.ts';

function dbError(context: string, err: unknown): Error {
  console.error(`[pg-repository] ${context}:`, err);
  return new Error(`Database operation failed (${context}).`, { cause: err });
}

function makeDbId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export interface PgUserRecord {
  id: string;
  firebaseUid: string | null;
  orgId: string;
  name: string;
  email: string;
  passwordHash: string | null;
  role: 'owner' | 'admin' | 'member';
  createdAt: string;
}

export interface PgSiteRecord {
  id: string;
  orgId: string;
  siteKey: string;
  secretHash: string;
  siteName: string;
  siteUrl: string;
  wpVersion: string | null;
  pluginVersion: string | null;
  woocommerceActive: boolean;
  status: 'active' | 'revoked';
  totalRequests: number;
  totalTokens: number;
  lastVerifiedAt: string | null;
  createdAt: string;
}

export interface VectorSearchHit {
  id: string;
  sourceId: string;
  sourceTitle: string;
  sourceUrl: string | null;
  content: string;
  tokenEstimate: number;
  similarity: number;
}

// ---------------------------------------------------------------------------
// Health Check (ONLY invoked by explicit /health or /status requests)
// ---------------------------------------------------------------------------

export async function checkPgHealth(): Promise<{
  ok: boolean;
  latencyMs: number;
  pgvectorVersion: string | null;
  tableCount: number;
}> {
  const started = Date.now();
  try {
    const extRes = await db.execute(
      sql`SELECT extversion FROM pg_extension WHERE extname = 'vector' LIMIT 1`
    );
    const tblRes = await db.execute(
      sql`SELECT COUNT(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public'`
    );
    const extRow = extRes.rows[0] as { extversion?: string } | undefined;
    const tblRow = tblRes.rows[0] as { cnt?: number } | undefined;
    return {
      ok: true,
      latencyMs: Date.now() - started,
      pgvectorVersion: extRow?.extversion ?? null,
      tableCount: Number(tblRow?.cnt ?? 0),
    };
  } catch (err) {
    console.error('[pg-repository] checkPgHealth failed:', err);
    return {
      ok: false,
      latencyMs: Date.now() - started,
      pgvectorVersion: null,
      tableCount: 0,
    };
  }
}

export async function getPgTableCounts(): Promise<{
  organizations: number;
  users: number;
  websites: number;
  chatbots: number;
  knowledgeSources: number;
  knowledgeChunks: number;
  conversations: number;
  messages: number;
  leads: number;
  usageRecords: number;
}> {
  try {
    const [o, u, w, cb, ks, kc, conv, msg, ld, ur] = await Promise.all([
      db.select({ v: count() }).from(organizations),
      db.select({ v: count() }).from(users),
      db.select({ v: count() }).from(websites),
      db.select({ v: count() }).from(chatbots),
      db.select({ v: count() }).from(knowledgeSources),
      db.select({ v: count() }).from(knowledgeChunks),
      db.select({ v: count() }).from(conversations),
      db.select({ v: count() }).from(messages),
      db.select({ v: count() }).from(leads),
      db.select({ v: count() }).from(usageRecords),
    ]);
    return {
      organizations: Number(o[0]?.v ?? 0),
      users: Number(u[0]?.v ?? 0),
      websites: Number(w[0]?.v ?? 0),
      chatbots: Number(cb[0]?.v ?? 0),
      knowledgeSources: Number(ks[0]?.v ?? 0),
      knowledgeChunks: Number(kc[0]?.v ?? 0),
      conversations: Number(conv[0]?.v ?? 0),
      messages: Number(msg[0]?.v ?? 0),
      leads: Number(ld[0]?.v ?? 0),
      usageRecords: Number(ur[0]?.v ?? 0),
    };
  } catch (err) {
    throw dbError('getPgTableCounts', err);
  }
}

// ---------------------------------------------------------------------------
// Organizations & Users
// ---------------------------------------------------------------------------

export async function ensureOrganization(params: {
  id: string;
  name: string;
  slug?: string;
  planCode?: string;
}): Promise<void> {
  try {
    const safeSlug = (params.slug || params.id)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || params.id;
    await db
      .insert(organizations)
      .values({
        id: params.id,
        name: params.name,
        slug: safeSlug,
        planCode: params.planCode || 'growth',
        status: 'active',
      })
      .onConflictDoNothing();
  } catch (err) {
    throw dbError('ensureOrganization', err);
  }
}

function mapUser(row: typeof users.$inferSelect): PgUserRecord {
  const role =
    row.role === 'owner' || row.role === 'admin' ? row.role : 'member';
  return {
    id: row.id,
    firebaseUid: row.firebaseUid,
    orgId: row.orgId,
    name: row.name,
    email: row.email,
    passwordHash: row.passwordHash,
    role,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function findPgUserByEmail(email: string): Promise<PgUserRecord | null> {
  try {
    const normalized = email.trim().toLowerCase();
    const rows = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
    return rows[0] ? mapUser(rows[0]) : null;
  } catch (err) {
    throw dbError('findPgUserByEmail', err);
  }
}

export async function findPgUserById(id: string): Promise<PgUserRecord | null> {
  try {
    const rows = await db.select().from(users).where(eq(users.id, id)).limit(1);
    return rows[0] ? mapUser(rows[0]) : null;
  } catch (err) {
    throw dbError('findPgUserById', err);
  }
}

export async function createPgUser(params: {
  id: string;
  orgId: string;
  orgName: string;
  name: string;
  email: string;
  passwordHash: string;
  role: 'owner' | 'admin' | 'member';
}): Promise<PgUserRecord> {
  try {
    const normalizedEmail = params.email.trim().toLowerCase();
    return await db.transaction(async (tx) => {
      const slug = `${params.orgName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${params.orgId.slice(-6)}`;
      await tx
        .insert(organizations)
        .values({
          id: params.orgId,
          name: params.orgName,
          slug,
          planCode: 'growth',
          status: 'active',
        })
        .onConflictDoNothing();

      const [inserted] = await tx
        .insert(users)
        .values({
          id: params.id,
          orgId: params.orgId,
          name: params.name,
          email: normalizedEmail,
          passwordHash: params.passwordHash,
          role: params.role,
          lastLoginAt: new Date(),
        })
        .returning();

      return mapUser(inserted);
    });
  } catch (err) {
    throw dbError('createPgUser', err);
  }
}

export async function upsertUserByFirebaseUid(params: {
  firebaseUid: string;
  email: string;
  name?: string;
}): Promise<PgUserRecord> {
  try {
    const normalizedEmail = params.email.trim().toLowerCase();
    const displayName = params.name?.trim() || normalizedEmail.split('@')[0] || 'Nexora User';

    return await db.transaction(async (tx) => {
      const byUid = await tx
        .select()
        .from(users)
        .where(eq(users.firebaseUid, params.firebaseUid))
        .limit(1);

      if (byUid[0]) {
        const [updated] = await tx
          .update(users)
          .set({ lastLoginAt: new Date(), updatedAt: new Date() })
          .where(eq(users.id, byUid[0].id))
          .returning();
        return mapUser(updated);
      }

      const byEmail = await tx
        .select()
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

      if (byEmail[0]) {
        const [linked] = await tx
          .update(users)
          .set({
            firebaseUid: params.firebaseUid,
            lastLoginAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(users.id, byEmail[0].id))
          .returning();
        return mapUser(linked);
      }

      const orgId = makeDbId('org');
      const userId = makeDbId('usr');
      await tx.insert(organizations).values({
        id: orgId,
        name: `${displayName} Workspace`,
        slug: `ws-${orgId.slice(-8)}`,
        planCode: 'growth',
        status: 'active',
      });

      const [created] = await tx
        .insert(users)
        .values({
          id: userId,
          firebaseUid: params.firebaseUid,
          orgId,
          name: displayName,
          email: normalizedEmail,
          role: 'owner',
          lastLoginAt: new Date(),
        })
        .returning();

      return mapUser(created);
    });
  } catch (err) {
    throw dbError('upsertUserByFirebaseUid', err);
  }
}

export async function countPgUsers(): Promise<number> {
  try {
    const res = await db.select({ v: count() }).from(users);
    return Number(res[0]?.v ?? 0);
  } catch (err) {
    throw dbError('countPgUsers', err);
  }
}

export async function touchPgUserLogin(userId: string): Promise<void> {
  try {
    await db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, userId));
  } catch (err) {
    console.error('[pg-repository] touchPgUserLogin:', err);
  }
}

// ---------------------------------------------------------------------------
// Websites & WordPress API Credentials (Transactional)
// ---------------------------------------------------------------------------

export async function createPgWebsiteWithCredential(params: {
  id: string;
  orgId: string;
  siteKey: string;
  secretHash: string;
  siteName: string;
  siteUrl: string;
  wpVersion?: string;
  pluginVersion?: string;
  woocommerceActive: boolean;
}): Promise<PgSiteRecord> {
  try {
    return await db.transaction(async (tx) => {
      await tx
        .insert(organizations)
        .values({
          id: params.orgId,
          name: `Organization ${params.orgId.slice(-6)}`,
          slug: params.orgId.toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
          planCode: 'growth',
          status: 'active',
        })
        .onConflictDoNothing();

      const [site] = await tx
        .insert(websites)
        .values({
          id: params.id,
          orgId: params.orgId,
          siteKey: params.siteKey,
          siteName: params.siteName,
          siteUrl: params.siteUrl,
          platform: 'wordpress',
          wpVersion: params.wpVersion || null,
          pluginVersion: params.pluginVersion || null,
          woocommerceActive: params.woocommerceActive,
          status: 'active',
        })
        .returning();

      await tx.insert(apiCredentials).values({
        id: makeDbId('cred'),
        orgId: params.orgId,
        websiteId: site.id,
        keyPrefix: params.siteKey.slice(0, 14),
        secretHash: params.secretHash,
        scopes: ['chat', 'config', 'usage'],
        status: 'active',
      });

      return {
        id: site.id,
        orgId: site.orgId,
        siteKey: site.siteKey,
        secretHash: params.secretHash,
        siteName: site.siteName,
        siteUrl: site.siteUrl,
        wpVersion: site.wpVersion,
        pluginVersion: site.pluginVersion,
        woocommerceActive: site.woocommerceActive,
        status: site.status === 'revoked' ? 'revoked' : 'active',
        totalRequests: site.totalRequests,
        totalTokens: site.totalTokens,
        lastVerifiedAt: site.lastVerifiedAt?.toISOString() ?? null,
        createdAt: site.createdAt.toISOString(),
      };
    });
  } catch (err) {
    throw dbError('createPgWebsiteWithCredential', err);
  }
}

export async function findPgWebsiteByKeyOrId(siteKeyOrId: string): Promise<PgSiteRecord | null> {
  try {
    const rows = await db
      .select({
        site: websites,
        cred: apiCredentials,
      })
      .from(websites)
      .leftJoin(
        apiCredentials,
        and(eq(apiCredentials.websiteId, websites.id), eq(apiCredentials.status, 'active'))
      )
      .where(sql`${websites.id} = ${siteKeyOrId} OR ${websites.siteKey} = ${siteKeyOrId}`)
      .limit(1);

    const row = rows[0];
    if (!row || !row.cred) return null;
    return {
      id: row.site.id,
      orgId: row.site.orgId,
      siteKey: row.site.siteKey,
      secretHash: row.cred.secretHash,
      siteName: row.site.siteName,
      siteUrl: row.site.siteUrl,
      wpVersion: row.site.wpVersion,
      pluginVersion: row.site.pluginVersion,
      woocommerceActive: row.site.woocommerceActive,
      status: row.site.status === 'revoked' ? 'revoked' : 'active',
      totalRequests: row.site.totalRequests,
      totalTokens: row.site.totalTokens,
      lastVerifiedAt: row.site.lastVerifiedAt?.toISOString() ?? null,
      createdAt: row.site.createdAt.toISOString(),
    };
  } catch (err) {
    throw dbError('findPgWebsiteByKeyOrId', err);
  }
}

export async function markPgSiteVerified(siteId: string): Promise<string> {
  try {
    const now = new Date();
    await db
      .update(websites)
      .set({ lastVerifiedAt: now, updatedAt: now })
      .where(eq(websites.id, siteId));
    return now.toISOString();
  } catch (err) {
    throw dbError('markPgSiteVerified', err);
  }
}

export async function recordPgSiteUsage(params: {
  siteId: string;
  orgId: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  model: string;
  operation: string;
  conversationId?: string;
}): Promise<{ totalRequests: number; totalTokens: number }> {
  try {
    const deltaTokens = params.tokensIn + params.tokensOut;
    const costUsd = ((params.tokensIn * 0.1 + params.tokensOut * 0.4) / 1_000_000).toFixed(6);

    return await db.transaction(async (tx) => {
      const [updatedSite] = await tx
        .update(websites)
        .set({
          totalRequests: sql`${websites.totalRequests} + 1`,
          totalTokens: sql`${websites.totalTokens} + ${deltaTokens}`,
          lastVerifiedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(websites.id, params.siteId))
        .returning({
          totalRequests: websites.totalRequests,
          totalTokens: websites.totalTokens,
        });

      await tx.insert(usageRecords).values({
        id: makeDbId('use'),
        orgId: params.orgId,
        websiteId: params.siteId,
        conversationId: params.conversationId ?? null,
        provider: 'gemini',
        model: params.model,
        operation: params.operation,
        tokensIn: params.tokensIn,
        tokensOut: params.tokensOut,
        latencyMs: params.latencyMs,
        estimatedCostUsd: costUsd,
      });

      return {
        totalRequests: updatedSite?.totalRequests ?? 0,
        totalTokens: updatedSite?.totalTokens ?? 0,
      };
    });
  } catch (err) {
    throw dbError('recordPgSiteUsage', err);
  }
}

export async function listPgWebsitesForOrg(orgId: string) {
  try {
    const rows = await db
      .select()
      .from(websites)
      .where(eq(websites.orgId, orgId))
      .orderBy(desc(websites.createdAt));
    return rows.map((s) => ({
      id: s.id,
      siteKey: s.siteKey,
      siteName: s.siteName,
      siteUrl: s.siteUrl,
      status: s.status,
      woocommerceActive: s.woocommerceActive,
      totalRequests: s.totalRequests,
      totalTokens: s.totalTokens,
      lastVerifiedAt: s.lastVerifiedAt?.toISOString() ?? null,
      createdAt: s.createdAt.toISOString(),
    }));
  } catch (err) {
    throw dbError('listPgWebsitesForOrg', err);
  }
}

// ---------------------------------------------------------------------------
// Conversations & Messages (Strictly Tenant-Scoped)
// ---------------------------------------------------------------------------

function mapMessage(row: typeof messages.$inferSelect): ChatMessage {
  return {
    id: row.id,
    conversationId: row.conversationId,
    role:
      row.role === 'user' || row.role === 'assistant' || row.role === 'agent'
        ? row.role
        : 'system',
    content: row.content,
    citations: Array.isArray(row.citations) ? row.citations : [],
    cards: Array.isArray(row.cards) ? (row.cards as ChatMessageCard[]) : [],
    toolCalls: Array.isArray(row.toolCalls)
      ? (row.toolCalls as Array<{ name: string; status: 'success' | 'error' | 'awaiting_confirmation'; summary: string }>)
      : [],
    tokensUsed: row.tokensUsed,
    responseTimeMs: row.responseTimeMs ?? undefined,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getOrCreatePgConversation(params: {
  conversationId?: string;
  orgId: string;
  websiteId?: string;
  siteKey?: string;
  botId?: string;
  visitorName?: string;
  visitorEmail?: string;
  visitorPage?: string;
  language?: string;
}): Promise<{ conversation: ConversationRecord | null; forbidden: boolean }> {
  try {
    if (params.conversationId) {
      const existingRows = await db
        .select()
        .from(conversations)
        .where(eq(conversations.id, params.conversationId))
        .limit(1);

      const existing = existingRows[0];
      if (existing) {
        const orgMismatch = existing.orgId !== params.orgId;
        const siteMismatch = Boolean(params.siteKey && existing.siteKey && existing.siteKey !== params.siteKey);
        if (orgMismatch || siteMismatch) {
          return { conversation: null, forbidden: true };
        }
        const msgRows = await db
          .select()
          .from(messages)
          .where(and(eq(messages.conversationId, existing.id), eq(messages.orgId, params.orgId)))
          .orderBy(messages.createdAt);

        return {
          forbidden: false,
          conversation: {
            id: existing.id,
            orgId: existing.orgId,
            siteKey: existing.siteKey ?? undefined,
            botId: existing.chatbotId || params.botId || 'bot_default',
            visitorName: existing.visitorName,
            visitorEmail: existing.visitorEmail ?? undefined,
            visitorPage: existing.visitorPage,
            language: existing.language,
            sentiment: (existing.sentiment as ConversationRecord['sentiment']) || 'neutral',
            intent: existing.intent,
            status: (existing.status as ConversationRecord['status']) || 'open',
            humanTakeover: existing.humanTakeover,
            aiAttributedCartValue: Number(existing.aiAttributedCartValue ?? 0),
            internalNotes: [],
            messages: msgRows.map(mapMessage),
            createdAt: existing.createdAt.toISOString(),
            updatedAt: existing.updatedAt.toISOString(),
          },
        };
      }
    }

    const newId = params.conversationId || makeDbId('conv');
    const [created] = await db
      .insert(conversations)
      .values({
        id: newId,
        orgId: params.orgId,
        websiteId: params.websiteId ?? null,
        chatbotId: null,
        siteKey: params.siteKey ?? null,
        visitorName: params.visitorName || 'Website Visitor',
        visitorEmail: params.visitorEmail ?? null,
        visitorPage: params.visitorPage || '/',
        language: params.language || 'en',
        sentiment: 'neutral',
        intent: 'general_inquiry',
        status: 'open',
        humanTakeover: false,
      })
      .returning();

    return {
      forbidden: false,
      conversation: {
        id: created.id,
        orgId: created.orgId,
        siteKey: created.siteKey ?? undefined,
        botId: params.botId || 'bot_default',
        visitorName: created.visitorName,
        visitorEmail: created.visitorEmail ?? undefined,
        visitorPage: created.visitorPage,
        language: created.language,
        sentiment: 'neutral',
        intent: created.intent,
        status: 'open',
        humanTakeover: false,
        internalNotes: [],
        messages: [],
        createdAt: created.createdAt.toISOString(),
        updatedAt: created.updatedAt.toISOString(),
      },
    };
  } catch (err) {
    throw dbError('getOrCreatePgConversation', err);
  }
}

export async function appendPgMessage(params: {
  id?: string;
  orgId: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'agent' | 'system';
  content: string;
  citations?: Array<{ sourceTitle: string; sourceUrl?: string }>;
  cards?: ChatMessageCard[];
  toolCalls?: Array<{ name: string; status: 'success' | 'error' | 'awaiting_confirmation'; summary: string }>;
  tokensUsed?: number;
  responseTimeMs?: number;
}): Promise<ChatMessage> {
  try {
    return await db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(messages)
        .values({
          id: params.id || makeDbId('msg'),
          orgId: params.orgId,
          conversationId: params.conversationId,
          role: params.role,
          content: params.content,
          citations: params.citations ?? [],
          cards: params.cards ?? [],
          toolCalls: params.toolCalls ?? [],
          tokensUsed: params.tokensUsed ?? 0,
          responseTimeMs: params.responseTimeMs ?? null,
        })
        .returning();

      await tx
        .update(conversations)
        .set({ updatedAt: new Date() })
        .where(and(eq(conversations.id, params.conversationId), eq(conversations.orgId, params.orgId)));

      return mapMessage(inserted);
    });
  } catch (err) {
    throw dbError('appendPgMessage', err);
  }
}

export async function listPgConversationsForOrg(
  orgId: string,
  filters: { limit?: number; botId?: string; status?: string } = {}
) {
  try {
    const conditions = [eq(conversations.orgId, orgId)];
    if (filters.botId) conditions.push(eq(conversations.chatbotId, filters.botId));
    if (filters.status) conditions.push(eq(conversations.status, filters.status));

    const limit = Math.max(1, Math.min(200, filters.limit ?? 50));
    const rows = await db
      .select({
        conv: conversations,
        msgCount: sql<number>`(SELECT COUNT(*)::int FROM messages m WHERE m.conversation_id = ${conversations.id})`,
      })
      .from(conversations)
      .where(and(...conditions))
      .orderBy(desc(conversations.updatedAt))
      .limit(limit);

    const totalRes = await db
      .select({ v: count() })
      .from(conversations)
      .where(and(...conditions));

    return {
      total: Number(totalRes[0]?.v ?? 0),
      conversations: rows.map(({ conv, msgCount }) => ({
        id: conv.id,
        botId: conv.chatbotId || 'bot_default',
        visitorName: conv.visitorName,
        visitorEmail: conv.visitorEmail ?? undefined,
        visitorPage: conv.visitorPage,
        language: conv.language,
        sentiment: conv.sentiment,
        intent: conv.intent,
        status: conv.status,
        messageCount: Number(msgCount ?? 0),
        createdAt: conv.createdAt.toISOString(),
        updatedAt: conv.updatedAt.toISOString(),
      })),
    };
  } catch (err) {
    throw dbError('listPgConversationsForOrg', err);
  }
}

export async function getPgConversationForOrg(
  orgId: string,
  conversationId: string
): Promise<ConversationRecord | null> {
  try {
    const rows = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.orgId, orgId)))
      .limit(1);
    const conv = rows[0];
    if (!conv) return null;

    const msgRows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, conv.id), eq(messages.orgId, orgId)))
      .orderBy(messages.createdAt);

    return {
      id: conv.id,
      orgId: conv.orgId,
      siteKey: conv.siteKey ?? undefined,
      botId: conv.chatbotId || 'bot_default',
      visitorName: conv.visitorName,
      visitorEmail: conv.visitorEmail ?? undefined,
      visitorPage: conv.visitorPage,
      language: conv.language,
      sentiment: (conv.sentiment as ConversationRecord['sentiment']) || 'neutral',
      intent: conv.intent,
      status: (conv.status as ConversationRecord['status']) || 'open',
      humanTakeover: conv.humanTakeover,
      aiAttributedCartValue: Number(conv.aiAttributedCartValue ?? 0),
      internalNotes: [],
      messages: msgRows.map(mapMessage),
      createdAt: conv.createdAt.toISOString(),
      updatedAt: conv.updatedAt.toISOString(),
    };
  } catch (err) {
    throw dbError('getPgConversationForOrg', err);
  }
}

export async function deletePgConversationForOrg(
  orgId: string,
  conversationId: string
): Promise<boolean> {
  try {
    const deleted = await db
      .delete(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.orgId, orgId)))
      .returning({ id: conversations.id });
    return deleted.length > 0;
  } catch (err) {
    throw dbError('deletePgConversationForOrg', err);
  }
}

// ---------------------------------------------------------------------------
// Knowledge Sources, Chunks & pgvector Semantic Similarity Search
// ---------------------------------------------------------------------------

export async function createPgKnowledgeSourceWithChunks(
  orgId: string,
  source: KnowledgeSource,
  rawChunks: Array<{ id: string; content: string; tokenEstimate: number; keywords: string[] }>
): Promise<{ duplicate: boolean; embeddedCount: number }> {
  try {
    const existing = await db
      .select({ id: knowledgeSources.id })
      .from(knowledgeSources)
      .where(
        and(eq(knowledgeSources.orgId, orgId), eq(knowledgeSources.contentHash, source.contentHash))
      )
      .limit(1);
    if (existing[0]) return { duplicate: true, embeddedCount: 0 };

    // Generate 768-dim embeddings outside the DB transaction so we don't hold locks during API calls
    const embeddings = await Promise.all(
      rawChunks.map((chunk) => generateEmbedding768(`${source.title}\n${chunk.content}`))
    );
    const embeddedCount = embeddings.filter((e): e is number[] => Array.isArray(e)).length;

    await db.transaction(async (tx) => {
      await tx.insert(knowledgeSources).values({
        id: source.id,
        orgId,
        title: source.title,
        sourceType: source.type,
        sourceUrl: source.url ?? null,
        fileName: source.fileName ?? null,
        contentHash: source.contentHash,
        chunkCount: rawChunks.length,
        schedule: source.schedule,
        status: 'indexed',
        content: source.content,
        lastSyncedAt: new Date(source.lastSyncedAt),
      });

      if (rawChunks.length > 0) {
        await tx.insert(knowledgeChunks).values(
          rawChunks.map((c, idx) => ({
            id: c.id,
            orgId,
            sourceId: source.id,
            sourceTitle: source.title,
            sourceUrl: source.url ?? null,
            chunkIndex: idx,
            content: c.content,
            tokenEstimate: c.tokenEstimate,
            keywords: c.keywords,
            embedding: embeddings[idx] ?? null,
          }))
        );
      }
    });

    return { duplicate: false, embeddedCount };
  } catch (err) {
    throw dbError('createPgKnowledgeSourceWithChunks', err);
  }
}

export async function listPgKnowledgeSourcesForOrg(orgId: string) {
  try {
    const sources = await db
      .select()
      .from(knowledgeSources)
      .where(eq(knowledgeSources.orgId, orgId))
      .orderBy(desc(knowledgeSources.lastSyncedAt));

    const chunkCountRes = await db
      .select({ v: count() })
      .from(knowledgeChunks)
      .where(eq(knowledgeChunks.orgId, orgId));

    const embeddedRes = await db
      .select({ v: count() })
      .from(knowledgeChunks)
      .where(and(eq(knowledgeChunks.orgId, orgId), isNotNull(knowledgeChunks.embedding)));

    return {
      total: sources.length,
      totalChunks: Number(chunkCountRes[0]?.v ?? 0),
      embeddedChunks: Number(embeddedRes[0]?.v ?? 0),
      sources: sources.map((s) => ({
        id: s.id,
        title: s.title,
        type: s.sourceType,
        url: s.sourceUrl ?? undefined,
        fileName: s.fileName ?? undefined,
        contentHash: s.contentHash,
        chunkCount: s.chunkCount,
        status: s.status,
        schedule: s.schedule,
        lastSyncedAt: s.lastSyncedAt.toISOString(),
        contentPreview: s.content.slice(0, 180),
        contentLength: s.content.length,
      })),
    };
  } catch (err) {
    throw dbError('listPgKnowledgeSourcesForOrg', err);
  }
}

export async function deletePgKnowledgeSourceForOrg(
  orgId: string,
  sourceId: string
): Promise<boolean> {
  try {
    const deleted = await db
      .delete(knowledgeSources)
      .where(and(eq(knowledgeSources.id, sourceId), eq(knowledgeSources.orgId, orgId)))
      .returning({ id: knowledgeSources.id });
    return deleted.length > 0;
  } catch (err) {
    throw dbError('deletePgKnowledgeSourceForOrg', err);
  }
}

export async function syncPgKnowledgeSourceChunks(
  orgId: string,
  sourceId: string | undefined,
  chunker: (src: { id: string; title: string; url?: string; content: string; orgId: string }) => Array<{
    id: string;
    content: string;
    tokenEstimate: number;
    keywords: string[];
  }>
): Promise<{ syncedSources: number; chunksRebuilt: number; totalChunks: number; syncedAt: string }> {
  try {
    const conditions = [eq(knowledgeSources.orgId, orgId)];
    if (sourceId) conditions.push(eq(knowledgeSources.id, sourceId));

    const targets = await db
      .select()
      .from(knowledgeSources)
      .where(and(...conditions));

    if (sourceId && targets.length === 0) {
      return { syncedSources: 0, chunksRebuilt: 0, totalChunks: 0, syncedAt: new Date().toISOString() };
    }

    let chunksRebuilt = 0;
    const syncedAt = new Date();

    for (const target of targets) {
      const rebuilt = chunker({
        id: target.id,
        title: target.title,
        url: target.sourceUrl ?? undefined,
        content: target.content,
        orgId,
      });
      const embeddings = await Promise.all(
        rebuilt.map((c) => generateEmbedding768(`${target.title}\n${c.content}`))
      );

      await db.transaction(async (tx) => {
        await tx
          .delete(knowledgeChunks)
          .where(and(eq(knowledgeChunks.sourceId, target.id), eq(knowledgeChunks.orgId, orgId)));

        if (rebuilt.length > 0) {
          await tx.insert(knowledgeChunks).values(
            rebuilt.map((c, idx) => ({
              id: c.id,
              orgId,
              sourceId: target.id,
              sourceTitle: target.title,
              sourceUrl: target.sourceUrl ?? null,
              chunkIndex: idx,
              content: c.content,
              tokenEstimate: c.tokenEstimate,
              keywords: c.keywords,
              embedding: embeddings[idx] ?? null,
            }))
          );
        }

        await tx
          .update(knowledgeSources)
          .set({
            chunkCount: rebuilt.length,
            status: 'indexed',
            lastSyncedAt: syncedAt,
          })
          .where(and(eq(knowledgeSources.id, target.id), eq(knowledgeSources.orgId, orgId)));
      });

      chunksRebuilt += rebuilt.length;
    }

    const totalRes = await db
      .select({ v: count() })
      .from(knowledgeChunks)
      .where(eq(knowledgeChunks.orgId, orgId));

    return {
      syncedSources: targets.length,
      chunksRebuilt,
      totalChunks: Number(totalRes[0]?.v ?? 0),
      syncedAt: syncedAt.toISOString(),
    };
  } catch (err) {
    throw dbError('syncPgKnowledgeSourceChunks', err);
  }
}

/**
 * Performs tenant-isolated pgvector cosine similarity search using gemini-embedding-2 (768-dim).
 * Returns [] if GEMINI_API_KEY is absent, embedding fails, or no embedded chunks exist for orgId.
 */
export async function searchKnowledgeByVector(
  orgId: string,
  queryText: string,
  topK = 4,
  queryEmbeddingOverride?: number[]
): Promise<VectorSearchHit[]> {
  try {
    const embedding = queryEmbeddingOverride ?? (await generateEmbedding768(queryText));
    if (!embedding || embedding.length !== 768) return [];

    const vectorLiteral = `[${embedding.join(',')}]`;
    const safeLimit = Math.max(1, Math.min(20, Math.floor(topK)));

    const result = await db.execute(sql`
      SELECT
        id,
        source_id,
        source_title,
        source_url,
        content,
        token_estimate,
        1 - (embedding <=> ${vectorLiteral}::vector) AS similarity
      FROM knowledge_chunks
      WHERE org_id = ${orgId}
        AND embedding IS NOT NULL
      ORDER BY embedding <=> ${vectorLiteral}::vector ASC
      LIMIT ${safeLimit}
    `);

    return result.rows.map((r) => {
      const row = r as {
        id: string;
        source_id: string;
        source_title: string;
        source_url: string | null;
        content: string;
        token_estimate: number;
        similarity: number;
      };
      return {
        id: row.id,
        sourceId: row.source_id,
        sourceTitle: row.source_title,
        sourceUrl: row.source_url,
        content: row.content,
        tokenEstimate: Number(row.token_estimate ?? 0),
        similarity: Number(row.similarity ?? 0),
      };
    });
  } catch (err) {
    console.error('[pg-repository] searchKnowledgeByVector failed:', err);
    return [];
  }
}

// ---------------------------------------------------------------------------
// Usage & Analytics (Strictly Tenant-Scoped)
// ---------------------------------------------------------------------------

export async function recordPgUsage(params: {
  orgId: string;
  websiteId?: string;
  conversationId?: string;
  provider?: string;
  model: string;
  operation: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
}): Promise<void> {
  try {
    const costUsd = ((params.tokensIn * 0.1 + params.tokensOut * 0.4) / 1_000_000).toFixed(6);
    await db.insert(usageRecords).values({
      id: makeDbId('use'),
      orgId: params.orgId,
      websiteId: params.websiteId ?? null,
      conversationId: params.conversationId ?? null,
      provider: params.provider || 'gemini',
      model: params.model,
      operation: params.operation,
      tokensIn: params.tokensIn,
      tokensOut: params.tokensOut,
      latencyMs: params.latencyMs,
      estimatedCostUsd: costUsd,
    });
  } catch (err) {
    console.error('[pg-repository] recordPgUsage failed:', err);
  }
}

export async function getPgAnalyticsOverview(orgId: string) {
  try {
    const [convRows, msgCount, leadCount, ksCount, kcCount, siteRows, avgLat] = await Promise.all([
      db
        .select({ status: conversations.status, cnt: count() })
        .from(conversations)
        .where(eq(conversations.orgId, orgId))
        .groupBy(conversations.status),
      db.select({ v: count() }).from(messages).where(eq(messages.orgId, orgId)),
      db.select({ v: count() }).from(leads).where(eq(leads.orgId, orgId)),
      db.select({ v: count() }).from(knowledgeSources).where(eq(knowledgeSources.orgId, orgId)),
      db.select({ v: count() }).from(knowledgeChunks).where(eq(knowledgeChunks.orgId, orgId)),
      db
        .select({
          totalRequests: websites.totalRequests,
          totalTokens: websites.totalTokens,
        })
        .from(websites)
        .where(and(eq(websites.orgId, orgId), eq(websites.status, 'active'))),
      db
        .select({ avg: sql<number>`COALESCE(ROUND(AVG(${usageRecords.latencyMs})), 0)::int` })
        .from(usageRecords)
        .where(eq(usageRecords.orgId, orgId)),
    ]);

    const totalConversations = convRows.reduce((acc, r) => acc + Number(r.cnt), 0);
    const openConversations = Number(convRows.find((r) => r.status === 'open')?.cnt ?? 0);
    const resolvedConversations = Number(convRows.find((r) => r.status === 'resolved')?.cnt ?? 0);

    return {
      totalConversations,
      openConversations,
      resolvedConversations,
      totalMessages: Number(msgCount[0]?.v ?? 0),
      totalLeads: Number(leadCount[0]?.v ?? 0),
      totalBookings: 0,
      totalKnowledgeSources: Number(ksCount[0]?.v ?? 0),
      totalKnowledgeChunks: Number(kcCount[0]?.v ?? 0),
      connectedSites: siteRows.length,
      siteTotalRequests: siteRows.reduce((acc, s) => acc + s.totalRequests, 0),
      siteTotalTokens: siteRows.reduce((acc, s) => acc + s.totalTokens, 0),
      avgLatencyMs: Number(avgLat[0]?.avg ?? 0),
    };
  } catch (err) {
    throw dbError('getPgAnalyticsOverview', err);
  }
}

export async function getPgConversationAnalytics(orgId: string) {
  try {
    const rows = await db
      .select({
        status: conversations.status,
        sentiment: conversations.sentiment,
        intent: conversations.intent,
        createdAt: conversations.createdAt,
      })
      .from(conversations)
      .where(eq(conversations.orgId, orgId));

    const byStatus: Record<string, number> = {};
    const bySentiment: Record<string, number> = {};
    const byIntent: Record<string, number> = {};
    const byDay: Record<string, number> = {};

    for (const c of rows) {
      byStatus[c.status] = (byStatus[c.status] || 0) + 1;
      bySentiment[c.sentiment] = (bySentiment[c.sentiment] || 0) + 1;
      byIntent[c.intent] = (byIntent[c.intent] || 0) + 1;
      const day = c.createdAt.toISOString().slice(0, 10);
      byDay[day] = (byDay[day] || 0) + 1;
    }

    return { total: rows.length, byStatus, bySentiment, byIntent, byDay };
  } catch (err) {
    throw dbError('getPgConversationAnalytics', err);
  }
}

export async function getPgUsageAnalytics(orgId: string) {
  try {
    const [logs, siteRows] = await Promise.all([
      db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.orgId, orgId))
        .orderBy(desc(usageRecords.createdAt))
        .limit(500),
      listPgWebsitesForOrg(orgId),
    ]);

    const byModel: Record<string, { requests: number; tokensIn: number; tokensOut: number; costUsd: number }> = {};
    const byOperation: Record<string, number> = {};

    for (const u of logs) {
      if (!byModel[u.model]) byModel[u.model] = { requests: 0, tokensIn: 0, tokensOut: 0, costUsd: 0 };
      byModel[u.model].requests += 1;
      byModel[u.model].tokensIn += u.tokensIn;
      byModel[u.model].tokensOut += u.tokensOut;
      byModel[u.model].costUsd = Number((byModel[u.model].costUsd + Number(u.estimatedCostUsd)).toFixed(6));
      byOperation[u.operation] = (byOperation[u.operation] || 0) + 1;
    }

    return {
      totalEntries: logs.length,
      byModel,
      byOperation,
      sites: siteRows.map((s) => ({
        siteKey: s.siteKey,
        siteName: s.siteName,
        status: s.status,
        totalRequests: s.totalRequests,
        totalTokens: s.totalTokens,
        lastVerifiedAt: s.lastVerifiedAt,
      })),
      recent: logs.slice(0, 50).map((u) => ({
        id: u.id,
        provider: u.provider,
        model: u.model,
        operation: u.operation,
        tokensIn: u.tokensIn,
        tokensOut: u.tokensOut,
        latencyMs: u.latencyMs,
        estimatedCostUsd: Number(u.estimatedCostUsd),
        createdAt: u.createdAt.toISOString(),
      })),
    };
  } catch (err) {
    throw dbError('getPgUsageAnalytics', err);
  }
}

// ---------------------------------------------------------------------------
// Distributed Security Primitives (Safe across multiple Cloud Run instances)
// ---------------------------------------------------------------------------

/**
 * Atomically claims a WordPress nonce. Returns true on first claim, false on replay.
 */
export async function claimNonceAtomic(
  siteKey: string,
  nonce: string,
  ttlSeconds = 310
): Promise<boolean> {
  try {
    const nonceKey = `${siteKey}:${nonce}`;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    // Opportunistic cleanup of expired nonces (~5% of calls)
    if (Math.random() < 0.05) {
      await db.delete(usedNonces).where(lt(usedNonces.expiresAt, new Date()));
    }

    const inserted = await db
      .insert(usedNonces)
      .values({ nonceKey, siteKey, expiresAt })
      .onConflictDoNothing({ target: usedNonces.nonceKey })
      .returning({ nonceKey: usedNonces.nonceKey });

    return inserted.length > 0;
  } catch (err) {
    throw dbError('claimNonceAtomic', err);
  }
}

/**
 * Atomic fixed-window distributed rate limiter backed by PostgreSQL.
 */
export async function checkDistributedRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowSeconds = 60
): Promise<{ allowed: boolean; count: number; remaining: number }> {
  try {
    const nextReset = new Date(Date.now() + windowSeconds * 1000);
    const res = await db.execute(sql`
      INSERT INTO rate_limits (bucket_key, count, window_reset_at)
      VALUES (${bucketKey}, 1, ${nextReset})
      ON CONFLICT (bucket_key) DO UPDATE SET
        count = CASE
          WHEN rate_limits.window_reset_at <= NOW() THEN 1
          ELSE rate_limits.count + 1
        END,
        window_reset_at = CASE
          WHEN rate_limits.window_reset_at <= NOW() THEN ${nextReset}
          ELSE rate_limits.window_reset_at
        END
      RETURNING count
    `);
    const currentCount = Number((res.rows[0] as { count?: number } | undefined)?.count ?? 1);
    return {
      allowed: currentCount <= maxRequests,
      count: currentCount,
      remaining: Math.max(0, maxRequests - currentCount),
    };
  } catch (err) {
    throw dbError('checkDistributedRateLimit', err);
  }
}

export async function revokeRefreshJti(jti: string, ttlSeconds = 7 * 24 * 3600): Promise<void> {
  try {
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    await db
      .insert(revokedTokens)
      .values({ jti, expiresAt })
      .onConflictDoNothing();
    if (Math.random() < 0.05) {
      await db.delete(revokedTokens).where(lt(revokedTokens.expiresAt, new Date()));
    }
  } catch (err) {
    throw dbError('revokeRefreshJti', err);
  }
}

export async function isRefreshJtiRevoked(jti: string): Promise<boolean> {
  try {
    const rows = await db
      .select({ jti: revokedTokens.jti })
      .from(revokedTokens)
      .where(and(eq(revokedTokens.jti, jti), gt(revokedTokens.expiresAt, new Date())))
      .limit(1);
    return rows.length > 0;
  } catch (err) {
    throw dbError('isRefreshJtiRevoked', err);
  }
}

// ---------------------------------------------------------------------------
// Audit Logs
// ---------------------------------------------------------------------------

export async function recordPgAudit(entry: {
  orgId?: string;
  websiteId?: string;
  actor: string;
  action: string;
  detail: string;
  requestId?: string;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      id: makeDbId('aud'),
      orgId: entry.orgId ?? null,
      websiteId: entry.websiteId ?? null,
      actor: entry.actor,
      action: entry.action,
      detail: entry.detail,
      requestId: entry.requestId ?? null,
    });
  } catch (err) {
    console.error('[pg-repository] recordPgAudit failed:', err);
  }
}

// Re-export table refs for migration & integration tests
export {
  organizations,
  users,
  websites,
  apiCredentials,
  chatbots,
  conversations,
  messages,
  knowledgeSources,
  knowledgeChunks,
  leads,
  usageRecords,
  integrations,
  auditLogs,
  usedNonces,
  rateLimits,
  revokedTokens,
};
