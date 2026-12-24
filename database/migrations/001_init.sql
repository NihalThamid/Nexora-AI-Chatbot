-- =============================================================================
-- Nexora AI Chatbot — Cloud PostgreSQL 15+ & pgvector Schema Migration
-- File: database/migrations/001_init.sql
-- Developer: Nihal Thamid
-- Note: Target schema for Cloud SQL for PostgreSQL.
--       Local preview uses JSON persistence until DATABASE_URL is provisioned.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- 1. Subscription Plans
CREATE TABLE IF NOT EXISTS subscription_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(40) NOT NULL UNIQUE,
    name VARCHAR(80) NOT NULL,
    monthly_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    monthly_message_limit INTEGER NOT NULL DEFAULT 500,
    max_websites INTEGER NOT NULL DEFAULT 1,
    max_knowledge_sources INTEGER NOT NULL DEFAULT 25,
    features_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Organizations (Tenant Root)
CREATE TABLE IF NOT EXISTS organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(160) NOT NULL,
    slug VARCHAR(120) NOT NULL UNIQUE,
    plan_id UUID REFERENCES subscription_plans(id) ON DELETE SET NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'trial')),
    retention_days INTEGER NOT NULL DEFAULT 90,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Users
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(180) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role VARCHAR(24) NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_org ON users(organization_id);

-- 4. Connected Websites (WordPress / WooCommerce / SaaS)
CREATE TABLE IF NOT EXISTS websites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    site_key VARCHAR(64) NOT NULL UNIQUE,
    site_name VARCHAR(140) NOT NULL,
    site_url TEXT NOT NULL,
    platform VARCHAR(40) NOT NULL DEFAULT 'wordpress',
    wp_version VARCHAR(32),
    plugin_version VARCHAR(32),
    woocommerce_active BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'pending')),
    last_verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_websites_org ON websites(organization_id);

-- 5. API Credentials (stores SHA-256 hash only; plaintext secret shown once at creation)
CREATE TABLE IF NOT EXISTS api_credentials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    website_id UUID NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
    key_prefix VARCHAR(32) NOT NULL,
    secret_hash CHAR(64) NOT NULL UNIQUE,
    scopes TEXT[] NOT NULL DEFAULT ARRAY['chat', 'config', 'usage'],
    status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
    expires_at TIMESTAMPTZ,
    last_used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_api_credentials_site ON api_credentials(website_id);

-- 6. Chatbots
CREATE TABLE IF NOT EXISTS chatbots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    website_id UUID REFERENCES websites(id) ON DELETE SET NULL,
    name VARCHAR(100) NOT NULL,
    role VARCHAR(100) NOT NULL DEFAULT 'Sales & Support Assistant',
    description TEXT NOT NULL DEFAULT '',
    provider VARCHAR(32) NOT NULL DEFAULT 'gemini',
    model VARCHAR(80) NOT NULL DEFAULT 'gemini-helium',
    thinking_level VARCHAR(16) NOT NULL DEFAULT 'low',
    system_prompt TEXT NOT NULL,
    greeting TEXT NOT NULL,
    language VARCHAR(20) NOT NULL DEFAULT 'en',
    auto_detect_language BOOLEAN NOT NULL DEFAULT TRUE,
    enabled_tools TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    enable_commerce BOOLEAN NOT NULL DEFAULT TRUE,
    enable_lead_capture BOOLEAN NOT NULL DEFAULT TRUE,
    enable_booking BOOLEAN NOT NULL DEFAULT TRUE,
    widget_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_chatbots_org ON chatbots(organization_id);

-- 7. Conversations (Retention: purge rows older than organizations.retention_days)
CREATE TABLE IF NOT EXISTS conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    website_id UUID REFERENCES websites(id) ON DELETE SET NULL,
    chatbot_id UUID REFERENCES chatbots(id) ON DELETE SET NULL,
    visitor_session_id VARCHAR(120) NOT NULL,
    visitor_name VARCHAR(120) NOT NULL DEFAULT 'Website Visitor',
    visitor_email VARCHAR(180),
    visitor_page TEXT,
    language VARCHAR(20) NOT NULL DEFAULT 'en',
    sentiment VARCHAR(24) NOT NULL DEFAULT 'neutral',
    intent VARCHAR(64) NOT NULL DEFAULT 'general_inquiry',
    status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'human_active', 'resolved', 'escalated')),
    human_takeover BOOLEAN NOT NULL DEFAULT FALSE,
    ai_attributed_cart_value NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_conversations_org_updated ON conversations(organization_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_site ON conversations(website_id);

-- 8. Messages
CREATE TABLE IF NOT EXISTS messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role VARCHAR(16) NOT NULL CHECK (role IN ('user', 'assistant', 'agent', 'system')),
    content TEXT NOT NULL,
    citations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    cards_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    tool_calls_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    tokens_used INTEGER NOT NULL DEFAULT 0,
    response_time_ms INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at ASC);

-- 9. Knowledge Sources
CREATE TABLE IF NOT EXISTS knowledge_sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    website_id UUID REFERENCES websites(id) ON DELETE SET NULL,
    title VARCHAR(200) NOT NULL,
    source_type VARCHAR(24) NOT NULL CHECK (source_type IN ('page', 'post', 'product', 'pdf', 'docx', 'txt', 'url', 'sitemap', 'faq')),
    source_url TEXT,
    gcs_object_path TEXT,
    content_hash CHAR(64) NOT NULL,
    chunk_count INTEGER NOT NULL DEFAULT 0,
    schedule VARCHAR(24) NOT NULL DEFAULT 'manual',
    status VARCHAR(24) NOT NULL DEFAULT 'indexed' CHECK (status IN ('indexed', 'syncing', 'failed')),
    error_message TEXT,
    last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_knowledge_sources_org_hash ON knowledge_sources(organization_id, content_hash);

-- 10. Knowledge Chunks with pgvector embedding column (768-dim compatible with Gemini text embeddings)
CREATE TABLE IF NOT EXISTS knowledge_chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    source_id UUID NOT NULL REFERENCES knowledge_sources(id) ON DELETE CASCADE,
    chunk_index INTEGER NOT NULL DEFAULT 0,
    content TEXT NOT NULL,
    token_estimate INTEGER NOT NULL DEFAULT 0,
    keywords TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    embedding vector(768),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_source ON knowledge_chunks(source_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_org ON knowledge_chunks(organization_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_embedding ON knowledge_chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

-- 11. Leads
CREATE TABLE IF NOT EXISTS leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    website_id UUID REFERENCES websites(id) ON DELETE SET NULL,
    conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(180) NOT NULL,
    company VARCHAR(140),
    service_interest VARCHAR(180) NOT NULL,
    budget_range VARCHAR(80),
    score INTEGER NOT NULL DEFAULT 50 CHECK (score >= 0 AND score <= 100),
    category VARCHAR(20) NOT NULL DEFAULT 'warm' CHECK (category IN ('hot', 'warm', 'nurture')),
    status VARCHAR(24) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'qualified', 'contacted', 'converted', 'archived')),
    consent_granted BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_leads_org_created ON leads(organization_id, created_at DESC);

-- 12. Usage Records
CREATE TABLE IF NOT EXISTS usage_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    website_id UUID REFERENCES websites(id) ON DELETE SET NULL,
    conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
    provider VARCHAR(32) NOT NULL DEFAULT 'gemini',
    model VARCHAR(80) NOT NULL,
    operation VARCHAR(32) NOT NULL,
    tokens_in INTEGER NOT NULL DEFAULT 0,
    tokens_out INTEGER NOT NULL DEFAULT 0,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_usage_org_created ON usage_records(organization_id, created_at DESC);

-- 13. AI Provider Configurations (stores Secret Manager reference names only, never raw keys)
CREATE TABLE IF NOT EXISTS ai_provider_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider VARCHAR(32) NOT NULL,
    mode VARCHAR(16) NOT NULL DEFAULT 'managed' CHECK (mode IN ('managed', 'byok')),
    selected_model VARCHAR(80) NOT NULL,
    secret_manager_ref VARCHAR(255),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    is_fallback BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, provider)
);

-- 14. Integrations (WooCommerce, CRM, Webhooks)
CREATE TABLE IF NOT EXISTS integrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    website_id UUID REFERENCES websites(id) ON DELETE SET NULL,
    provider_code VARCHAR(48) NOT NULL,
    category VARCHAR(32) NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'not_configured',
    webhook_url TEXT,
    secret_manager_ref VARCHAR(255),
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_sync_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_integrations_org ON integrations(organization_id);

-- 15. Audit Logs (Retention: 365 days minimum recommended for security reviews)
CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
    website_id UUID REFERENCES websites(id) ON DELETE SET NULL,
    actor VARCHAR(180) NOT NULL,
    action VARCHAR(80) NOT NULL,
    detail TEXT,
    request_id VARCHAR(80),
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_org_created ON audit_logs(organization_id, created_at DESC);

-- Seed baseline plans safely (idempotent)
INSERT INTO subscription_plans (code, name, monthly_price_usd, monthly_message_limit, max_websites, max_knowledge_sources)
VALUES
    ('free', 'Free Starter', 0.00, 250, 1, 10),
    ('starter', 'Starter', 29.00, 2500, 1, 50),
    ('growth', 'Growth', 79.00, 12000, 3, 250),
    ('pro', 'Pro', 199.00, 50000, 10, 1000),
    ('agency', 'Agency', 399.00, 150000, 50, 5000)
ON CONFLICT (code) DO NOTHING;
