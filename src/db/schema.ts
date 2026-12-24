import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  vector,
} from 'drizzle-orm/pg-core';

// 1. Organizations (Multi-Tenant Root)
export const organizations = pgTable('organizations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  planCode: text('plan_code').notNull().default('growth'),
  status: text('status').notNull().default('active'),
  retentionDays: integer('retention_days').notNull().default(90),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// 2. Users (supports both Firebase Auth UID sync and scrypt email/password accounts)
export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    firebaseUid: text('firebase_uid').unique(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash'),
    role: text('role').notNull().default('member'),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_users_org').on(t.orgId)]
);

// 3. Websites (WordPress / WooCommerce / SaaS)
export const websites = pgTable(
  'websites',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    siteKey: text('site_key').notNull().unique(),
    siteName: text('site_name').notNull(),
    siteUrl: text('site_url').notNull(),
    platform: text('platform').notNull().default('wordpress'),
    wpVersion: text('wp_version'),
    pluginVersion: text('plugin_version'),
    woocommerceActive: boolean('woocommerce_active').notNull().default(false),
    status: text('status').notNull().default('active'),
    totalRequests: integer('total_requests').notNull().default(0),
    totalTokens: integer('total_tokens').notNull().default(0),
    lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_websites_org').on(t.orgId)]
);

// 4. API Credentials (stores SHA-256 hash only; plaintext shown once at issuance)
export const apiCredentials = pgTable(
  'api_credentials',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    websiteId: text('website_id')
      .notNull()
      .references(() => websites.id, { onDelete: 'cascade' }),
    keyPrefix: text('key_prefix').notNull(),
    secretHash: text('secret_hash').notNull().unique(),
    scopes: jsonb('scopes').$type<string[]>().notNull().default(['chat', 'config', 'usage']),
    status: text('status').notNull().default('active'),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_api_credentials_site').on(t.websiteId)]
);

// 5. Chatbots
export const chatbots = pgTable(
  'chatbots',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    websiteId: text('website_id').references(() => websites.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    role: text('role').notNull().default('Sales & Support Assistant'),
    description: text('description').notNull().default(''),
    provider: text('provider').notNull().default('gemini'),
    model: text('model').notNull().default('gemini-helium'),
    thinkingLevel: text('thinking_level').notNull().default('low'),
    systemPrompt: text('system_prompt').notNull(),
    greeting: text('greeting').notNull(),
    language: text('language').notNull().default('en'),
    autoDetectLanguage: boolean('auto_detect_language').notNull().default(true),
    enabledTools: jsonb('enabled_tools').$type<string[]>().notNull().default([]),
    enableCommerce: boolean('enable_commerce').notNull().default(true),
    enableLeadCapture: boolean('enable_lead_capture').notNull().default(true),
    enableBooking: boolean('enable_booking').notNull().default(true),
    widgetSettings: jsonb('widget_settings').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_chatbots_org').on(t.orgId)]
);

// 6. Conversations
export const conversations = pgTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    websiteId: text('website_id').references(() => websites.id, { onDelete: 'set null' }),
    chatbotId: text('chatbot_id').references(() => chatbots.id, { onDelete: 'set null' }),
    siteKey: text('site_key'),
    visitorSessionId: text('visitor_session_id').notNull().default('default'),
    visitorName: text('visitor_name').notNull().default('Website Visitor'),
    visitorEmail: text('visitor_email'),
    visitorPage: text('visitor_page').notNull().default('/'),
    language: text('language').notNull().default('en'),
    sentiment: text('sentiment').notNull().default('neutral'),
    intent: text('intent').notNull().default('general_inquiry'),
    status: text('status').notNull().default('open'),
    humanTakeover: boolean('human_takeover').notNull().default(false),
    aiAttributedCartValue: numeric('ai_attributed_cart_value', { precision: 12, scale: 2 }).default('0.00'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_conversations_org_updated').on(t.orgId, t.updatedAt),
    index('idx_conversations_site_key').on(t.siteKey),
  ]
);

// 7. Messages
export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    content: text('content').notNull(),
    citations: jsonb('citations').$type<Array<{ sourceTitle: string; sourceUrl?: string }>>().notNull().default([]),
    cards: jsonb('cards').$type<unknown[]>().notNull().default([]),
    toolCalls: jsonb('tool_calls').$type<unknown[]>().notNull().default([]),
    tokensUsed: integer('tokens_used').notNull().default(0),
    responseTimeMs: integer('response_time_ms'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_messages_conv').on(t.conversationId, t.createdAt)]
);

// 8. Knowledge Sources
export const knowledgeSources = pgTable(
  'knowledge_sources',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    websiteId: text('website_id').references(() => websites.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    sourceType: text('source_type').notNull().default('txt'),
    sourceUrl: text('source_url'),
    fileName: text('file_name'),
    contentHash: text('content_hash').notNull(),
    chunkCount: integer('chunk_count').notNull().default(0),
    schedule: text('schedule').notNull().default('manual'),
    status: text('status').notNull().default('indexed'),
    errorMessage: text('error_message'),
    content: text('content').notNull(),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_knowledge_org_hash').on(t.orgId, t.contentHash)]
);

// 9. Knowledge Chunks with pgvector 768-dim embedding (gemini-embedding-2)
export const knowledgeChunks = pgTable(
  'knowledge_chunks',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sourceId: text('source_id')
      .notNull()
      .references(() => knowledgeSources.id, { onDelete: 'cascade' }),
    sourceTitle: text('source_title').notNull(),
    sourceUrl: text('source_url'),
    chunkIndex: integer('chunk_index').notNull().default(0),
    content: text('content').notNull(),
    tokenEstimate: integer('token_estimate').notNull().default(0),
    keywords: jsonb('keywords').$type<string[]>().notNull().default([]),
    embedding: vector('embedding', { dimensions: 768 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_chunks_source').on(t.sourceId),
    index('idx_chunks_org').on(t.orgId),
    index('idx_chunks_embedding_hnsw').using('hnsw', t.embedding.op('vector_cosine_ops')),
  ]
);

// 10. Leads
export const leads = pgTable(
  'leads',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    websiteId: text('website_id').references(() => websites.id, { onDelete: 'set null' }),
    conversationId: text('conversation_id').references(() => conversations.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    email: text('email').notNull(),
    company: text('company'),
    serviceInterest: text('service_interest').notNull(),
    budgetRange: text('budget_range').default('Not specified'),
    score: integer('score').notNull().default(50),
    category: text('category').notNull().default('warm'),
    status: text('status').notNull().default('new'),
    source: text('source').notNull().default('widget'),
    consentGranted: boolean('consent_granted').notNull().default(false),
    notes: text('notes').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_leads_org_created').on(t.orgId, t.createdAt)]
);

// 11. Usage Records
export const usageRecords = pgTable(
  'usage_records',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    websiteId: text('website_id').references(() => websites.id, { onDelete: 'set null' }),
    conversationId: text('conversation_id').references(() => conversations.id, { onDelete: 'set null' }),
    provider: text('provider').notNull().default('gemini'),
    model: text('model').notNull(),
    operation: text('operation').notNull().default('chat'),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    latencyMs: integer('latency_ms').notNull().default(0),
    estimatedCostUsd: numeric('estimated_cost_usd', { precision: 12, scale: 6 }).notNull().default('0'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_usage_org_created').on(t.orgId, t.createdAt)]
);

// 12. Integrations
export const integrations = pgTable(
  'integrations',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    providerCode: text('provider_code').notNull(),
    name: text('name').notNull(),
    category: text('category').notNull(),
    status: text('status').notNull().default('not_configured'),
    webhookUrl: text('webhook_url'),
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
    lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_integrations_org_code').on(t.orgId, t.providerCode)]
);

// 13. Audit Logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    orgId: text('org_id'),
    websiteId: text('website_id'),
    actor: text('actor').notNull(),
    action: text('action').notNull(),
    detail: text('detail').notNull().default(''),
    requestId: text('request_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_audit_org_created').on(t.orgId, t.createdAt)]
);

// 14. Distributed Security: WordPress Nonce Replay Protection
export const usedNonces = pgTable(
  'used_nonces',
  {
    nonceKey: text('nonce_key').primaryKey(),
    siteKey: text('site_key').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('idx_used_nonces_expires').on(t.expiresAt)]
);

// 15. Distributed Security: Rate-Limit Buckets
export const rateLimits = pgTable(
  'rate_limits',
  {
    bucketKey: text('bucket_key').primaryKey(),
    count: integer('count').notNull().default(1),
    windowResetAt: timestamp('window_reset_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('idx_rate_limits_reset').on(t.windowResetAt)]
);

// 16. Distributed Security: Revoked Refresh Token JTIs
export const revokedTokens = pgTable(
  'revoked_tokens',
  {
    jti: text('jti').primaryKey(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('idx_revoked_tokens_expires').on(t.expiresAt)]
);
