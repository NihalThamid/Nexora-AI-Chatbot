import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { eq } from 'drizzle-orm';
import { db, isPostgresConfigured, pool } from './index.ts';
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
  usageRecords,
  users,
  websites,
} from './schema.ts';
import type { CloudStoreData } from '../../server/store.ts';
import type { NexoraDatabase } from '../../server/types.ts';

const DEFAULT_ORG_ID = 'org_nexora_default';

export interface MigrationSummary {
  organizations: number;
  users: number;
  websites: number;
  apiCredentials: number;
  chatbots: number;
  conversations: number;
  messages: number;
  knowledgeSources: number;
  knowledgeChunks: number;
  embeddingsGenerated: number;
  leads: number;
  usageRecords: number;
  integrations: number;
  auditLogs: number;
  sourceFilesFound: string[];
}

function readJsonSafe<T>(filePath: string): T | null {
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw) as T;
}

function safeDate(value?: string): Date {
  if (!value) return new Date();
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

/**
 * Safe, repeatable, idempotent JSON -> Cloud SQL PostgreSQL migration.
 * NEVER modifies or deletes existing JSON files.
 */
export async function migrateJsonToPostgres(options?: {
  dataDir?: string;
  generateEmbeddings?: boolean;
}): Promise<MigrationSummary> {
  if (!isPostgresConfigured()) {
    throw new Error('SQL_HOST, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME must be configured before migrating.');
  }

  const dataDir = options?.dataDir || path.resolve(process.cwd(), 'data');
  const shouldEmbed = options?.generateEmbeddings ?? Boolean(process.env['GEMINI_API_KEY']);
  const cloudPath = path.join(dataDir, 'nexora-cloud.json');
  const mainDbPath = path.join(dataDir, 'nexora-db.json');

  const cloudData = readJsonSafe<CloudStoreData>(cloudPath);
  const mainData = readJsonSafe<NexoraDatabase>(mainDbPath);

  const summary: MigrationSummary = {
    organizations: 0,
    users: 0,
    websites: 0,
    apiCredentials: 0,
    chatbots: 0,
    conversations: 0,
    messages: 0,
    knowledgeSources: 0,
    knowledgeChunks: 0,
    embeddingsGenerated: 0,
    leads: 0,
    usageRecords: 0,
    integrations: 0,
    auditLogs: 0,
    sourceFilesFound: [
      ...(cloudData ? [cloudPath] : []),
      ...(mainData ? [mainDbPath] : []),
    ],
  };

  // 1. Collect all referenced organization IDs so FK constraints always succeed
  const orgIds = new Set<string>([DEFAULT_ORG_ID]);
  if (cloudData) {
    for (const u of cloudData.users || []) orgIds.add(u.orgId || DEFAULT_ORG_ID);
    for (const s of cloudData.sites || []) orgIds.add(s.orgId || DEFAULT_ORG_ID);
  }
  if (mainData) {
    for (const c of mainData.conversations || []) {
      if (c.orgId) orgIds.add(c.orgId);
    }
    for (const k of mainData.knowledgeSources || []) {
      if (k.orgId) orgIds.add(k.orgId);
    }
  }

  for (const orgId of orgIds) {
    const slug = orgId.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 80);
    const ins = await db
      .insert(organizations)
      .values({
        id: orgId,
        name: orgId === DEFAULT_ORG_ID ? 'Nexora Default Workspace' : `Workspace ${orgId.slice(-6)}`,
        slug,
        planCode: mainData?.settings?.activePlan || 'growth',
        retentionDays: mainData?.settings?.retentionDays || 90,
        status: 'active',
      })
      .onConflictDoNothing()
      .returning({ id: organizations.id });
    summary.organizations += ins.length;
  }

  // 2. Migrate cloud store: users, websites, api_credentials, audit_logs
  const validSiteIds = new Set<string>();
  if (cloudData) {
    for (const u of cloudData.users || []) {
      const ins = await db
        .insert(users)
        .values({
          id: u.id,
          orgId: u.orgId || DEFAULT_ORG_ID,
          name: u.name,
          email: u.email.trim().toLowerCase(),
          passwordHash: u.passwordHash,
          role: u.role || 'member',
          createdAt: safeDate(u.createdAt),
          updatedAt: safeDate(u.createdAt),
        })
        .onConflictDoNothing()
        .returning({ id: users.id });
      summary.users += ins.length;
    }

    for (const s of cloudData.sites || []) {
      validSiteIds.add(s.id);
      const insSite = await db
        .insert(websites)
        .values({
          id: s.id,
          orgId: s.orgId || DEFAULT_ORG_ID,
          siteKey: s.siteKey,
          siteName: s.siteName,
          siteUrl: s.siteUrl,
          platform: 'wordpress',
          wpVersion: s.wpVersion ?? null,
          pluginVersion: s.pluginVersion ?? null,
          woocommerceActive: Boolean(s.woocommerceActive),
          status: s.status || 'active',
          totalRequests: s.totalRequests || 0,
          totalTokens: s.totalTokens || 0,
          lastVerifiedAt: s.lastVerifiedAt ? safeDate(s.lastVerifiedAt) : null,
          createdAt: safeDate(s.createdAt),
          updatedAt: safeDate(s.createdAt),
        })
        .onConflictDoNothing()
        .returning({ id: websites.id });
      summary.websites += insSite.length;

      const insCred = await db
        .insert(apiCredentials)
        .values({
          id: `cred_${s.id}`,
          orgId: s.orgId || DEFAULT_ORG_ID,
          websiteId: s.id,
          keyPrefix: s.siteKey.slice(0, 14),
          secretHash: s.secretHash,
          scopes: ['chat', 'config', 'usage'],
          status: s.status || 'active',
          createdAt: safeDate(s.createdAt),
        })
        .onConflictDoNothing()
        .returning({ id: apiCredentials.id });
      summary.apiCredentials += insCred.length;
    }

    for (const a of cloudData.auditLogs || []) {
      const ins = await db
        .insert(auditLogs)
        .values({
          id: a.id,
          orgId: a.orgId ?? null,
          websiteId: a.siteId && validSiteIds.has(a.siteId) ? a.siteId : null,
          actor: a.actor,
          action: a.action,
          detail: a.detail || '',
          createdAt: safeDate(a.createdAt),
        })
        .onConflictDoNothing()
        .returning({ id: auditLogs.id });
      summary.auditLogs += ins.length;
    }
  }

  // 3. Migrate main DB: chatbots, knowledge_sources, knowledge_chunks, conversations, messages, leads, usage_records, integrations
  if (mainData) {
    const validBotIds = new Set<string>();
    for (const bot of mainData.bots || []) {
      validBotIds.add(bot.id);
      const ins = await db
        .insert(chatbots)
        .values({
          id: bot.id,
          orgId: DEFAULT_ORG_ID,
          name: bot.name,
          role: bot.role,
          description: bot.description || '',
          provider: bot.provider || 'gemini',
          model: bot.model || 'gemini-helium',
          thinkingLevel: bot.thinkingLevel || 'low',
          systemPrompt: bot.systemPrompt,
          greeting: bot.greeting,
          language: bot.language || 'en',
          autoDetectLanguage: Boolean(bot.autoDetectLanguage),
          enabledTools: bot.enabledTools || [],
          enableCommerce: Boolean(bot.enableCommerce),
          enableLeadCapture: Boolean(bot.enableLeadCapture),
          enableBooking: Boolean(bot.enableBooking),
          widgetSettings: (mainData.widgetSettings || {}) as unknown as Record<string, unknown>,
          status: bot.status || 'active',
          createdAt: safeDate(bot.createdAt),
          updatedAt: safeDate(bot.updatedAt),
        })
        .onConflictDoNothing()
        .returning({ id: chatbots.id });
      summary.chatbots += ins.length;
    }

    const migratedSourceIds = new Map<string, string>();
    for (const src of mainData.knowledgeSources || []) {
      const targetOrgId = src.orgId || DEFAULT_ORG_ID;
      migratedSourceIds.set(src.id, targetOrgId);
      const ins = await db
        .insert(knowledgeSources)
        .values({
          id: src.id,
          orgId: targetOrgId,
          title: src.title,
          sourceType: src.type || 'txt',
          sourceUrl: src.url ?? null,
          fileName: src.fileName ?? null,
          contentHash: src.contentHash,
          chunkCount: src.chunkCount || 0,
          schedule: src.schedule || 'manual',
          status: src.status || 'indexed',
          errorMessage: src.errorMessage ?? null,
          content: src.content,
          lastSyncedAt: safeDate(src.lastSyncedAt),
          createdAt: safeDate(src.lastSyncedAt),
        })
        .onConflictDoNothing()
        .returning({ id: knowledgeSources.id });
      summary.knowledgeSources += ins.length;
    }

    for (const [idx, chunk] of (mainData.knowledgeChunks || []).entries()) {
      const targetOrgId = chunk.orgId || migratedSourceIds.get(chunk.sourceId) || DEFAULT_ORG_ID;
      const existing = await db
        .select({ id: knowledgeChunks.id, hasEmbedding: knowledgeChunks.embedding })
        .from(knowledgeChunks)
        .where(eq(knowledgeChunks.id, chunk.id))
        .limit(1);

      if (existing[0]) {
        if (!existing[0].hasEmbedding && shouldEmbed) {
          const vec = await generateEmbedding768(`${chunk.sourceTitle}\n${chunk.content}`);
          if (vec) {
            await db
              .update(knowledgeChunks)
              .set({ embedding: vec })
              .where(eq(knowledgeChunks.id, chunk.id));
            summary.embeddingsGenerated += 1;
          }
        }
        continue;
      }

      if (!migratedSourceIds.has(chunk.sourceId)) continue;

      const vec = shouldEmbed
        ? await generateEmbedding768(`${chunk.sourceTitle}\n${chunk.content}`)
        : null;
      if (vec) summary.embeddingsGenerated += 1;

      const ins = await db
        .insert(knowledgeChunks)
        .values({
          id: chunk.id,
          orgId: targetOrgId,
          sourceId: chunk.sourceId,
          sourceTitle: chunk.sourceTitle,
          sourceUrl: chunk.sourceUrl ?? null,
          chunkIndex: idx,
          content: chunk.content,
          tokenEstimate: chunk.tokenEstimate || 0,
          keywords: chunk.keywords || [],
          embedding: vec,
          createdAt: safeDate(chunk.createdAt),
        })
        .onConflictDoNothing()
        .returning({ id: knowledgeChunks.id });
      summary.knowledgeChunks += ins.length;
    }

    const validConvIds = new Set<string>();
    for (const conv of mainData.conversations || []) {
      const targetOrgId = conv.orgId || DEFAULT_ORG_ID;
      validConvIds.add(conv.id);
      const insConv = await db
        .insert(conversations)
        .values({
          id: conv.id,
          orgId: targetOrgId,
          chatbotId: conv.botId && validBotIds.has(conv.botId) ? conv.botId : null,
          siteKey: conv.siteKey ?? null,
          visitorName: conv.visitorName || 'Website Visitor',
          visitorEmail: conv.visitorEmail ?? null,
          visitorPage: conv.visitorPage || '/',
          language: conv.language || 'en',
          sentiment: conv.sentiment || 'neutral',
          intent: conv.intent || 'general_inquiry',
          status: conv.status || 'open',
          humanTakeover: Boolean(conv.humanTakeover),
          aiAttributedCartValue: String(Number(conv.aiAttributedCartValue || 0).toFixed(2)),
          createdAt: safeDate(conv.createdAt),
          updatedAt: safeDate(conv.updatedAt),
        })
        .onConflictDoNothing()
        .returning({ id: conversations.id });
      summary.conversations += insConv.length;

      for (const msg of conv.messages || []) {
        const insMsg = await db
          .insert(messages)
          .values({
            id: msg.id,
            orgId: targetOrgId,
            conversationId: conv.id,
            role: msg.role,
            content: msg.content,
            citations: msg.citations || [],
            cards: msg.cards || [],
            toolCalls: msg.toolCalls || [],
            tokensUsed: msg.tokensUsed || 0,
            responseTimeMs: msg.responseTimeMs ?? null,
            createdAt: safeDate(msg.createdAt),
          })
          .onConflictDoNothing()
          .returning({ id: messages.id });
        summary.messages += insMsg.length;
      }
    }

    for (const lead of mainData.leads || []) {
      const ins = await db
        .insert(leads)
        .values({
          id: lead.id,
          orgId: DEFAULT_ORG_ID,
          name: lead.name,
          email: lead.email,
          company: lead.company ?? null,
          serviceInterest: lead.serviceInterest,
          budgetRange: lead.budgetRange || 'Not specified',
          score: lead.score ?? 50,
          category: lead.category || 'warm',
          status: lead.status || 'new',
          source: lead.source || 'widget',
          consentGranted: Boolean(lead.consentGranted),
          notes: lead.notes || '',
          createdAt: safeDate(lead.createdAt),
        })
        .onConflictDoNothing()
        .returning({ id: leads.id });
      summary.leads += ins.length;
    }

    for (const usage of mainData.usageLogs || []) {
      const ins = await db
        .insert(usageRecords)
        .values({
          id: usage.id,
          orgId: DEFAULT_ORG_ID,
          provider: usage.provider || 'gemini',
          model: usage.model || 'gemini-helium',
          operation: usage.operation || 'chat',
          tokensIn: usage.tokensIn || 0,
          tokensOut: usage.tokensOut || 0,
          latencyMs: usage.latencyMs || 0,
          estimatedCostUsd: String(Number(usage.estimatedCostUsd || 0).toFixed(6)),
          createdAt: safeDate(usage.createdAt),
        })
        .onConflictDoNothing()
        .returning({ id: usageRecords.id });
      summary.usageRecords += ins.length;
    }

    for (const integ of mainData.integrations || []) {
      const ins = await db
        .insert(integrations)
        .values({
          id: `${DEFAULT_ORG_ID}_${integ.id}`,
          orgId: DEFAULT_ORG_ID,
          providerCode: integ.id,
          name: integ.name,
          category: integ.category,
          status: integ.status || 'not_configured',
          webhookUrl: integ.webhookUrl ?? null,
          config: { description: integ.description, docsNote: integ.docsNote },
          lastSyncAt: integ.lastSyncAt ? safeDate(integ.lastSyncAt) : null,
        })
        .onConflictDoNothing()
        .returning({ id: integrations.id });
      summary.integrations += ins.length;
    }
  }

  return summary;
}

const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('migrate-json-to-pg.ts');
if (isMain) {
  migrateJsonToPostgres()
    .then((summary) => {
      console.log('JSON -> PostgreSQL migration completed:', JSON.stringify(summary, null, 2));
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await pool.end();
    });
}
