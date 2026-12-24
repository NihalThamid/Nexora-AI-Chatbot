import type { Express } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { computeWordPressSignature, sha256Hex } from '../server/auth.ts';
import { resetDatabaseCacheForTests } from '../server/db.ts';
import { resetCloudStoreForTests } from '../server/store.ts';
import { createApp } from '../server.ts';

describe('Nexora AI Chatbot /api/v1 backend', () => {
  let app: Express;
  let tempDir: string;
  let savedGeminiKey: string | undefined;
  let savedSqlHost: string | undefined;

  let accessToken = '';
  let refreshToken = '';
  let createdConvId = '';
  let createdSourceId = '';
  let wpSiteKey = '';
  let wpSiteSecret = '';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexora-v1-test-'));
    process.env.NEXORA_DATA_DIR = tempDir;
    savedGeminiKey = process.env.GEMINI_API_KEY;
    savedSqlHost = process.env.SQL_HOST;
    delete process.env.SQL_HOST;
    resetCloudStoreForTests();
    resetDatabaseCacheForTests();
    app = await createApp({ withFrontend: false });
  });

  afterAll(() => {
    if (savedGeminiKey !== undefined) process.env.GEMINI_API_KEY = savedGeminiKey;
    else delete process.env.GEMINI_API_KEY;
    if (savedSqlHost !== undefined) process.env.SQL_HOST = savedSqlHost;
    else delete process.env.SQL_HOST;
    delete process.env.NEXORA_DATA_DIR;
    resetCloudStoreForTests();
    resetDatabaseCacheForTests();
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  describe('System & Routing', () => {
    it('GET /api/v1/health returns ok envelope', async () => {
      const res = await request(app).get('/api/v1/health');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('ok');
      expect(res.headers['x-request-id']).toBeTruthy();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    });

    it('GET /api/v1/status returns runtime metadata without exposing secrets', async () => {
      const res = await request(app).get('/api/v1/status');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.data.aiProviders.geminiConfigured).toBe('boolean');
      expect(JSON.stringify(res.body)).not.toContain('GEMINI_API_KEY');
    });

    it('GET /api/v1/version returns Nexora metadata', async () => {
      const res = await request(app).get('/api/v1/version');
      expect(res.status).toBe(200);
      expect(res.body.data.apiVersion).toBe('v1');
      expect(res.body.data.developer).toBe('Nihal Thamid');
    });

    it('POST / returns 405 JSON envelope instead of Cannot POST /', async () => {
      const res = await request(app).post('/').send({ message: 'hi' });
      expect(res.status).toBe(405);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('METHOD_NOT_ALLOWED');
    });

    it('returns 404 envelope for unknown /api/v1 endpoints', async () => {
      const res = await request(app).get('/api/v1/does-not-exist');
      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('returns 400 INVALID_JSON on malformed JSON payload', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send('{bad json');
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_JSON');
    });

    it('blocks preflight OPTIONS from unlisted origin on /api/v1/*', async () => {
      const res = await request(app)
        .options('/api/v1/chat')
        .set('Origin', 'https://evil-unlisted.example');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('CORS_FORBIDDEN');
    });
  });

  describe('Authentication Lifecycle', () => {
    it('registers a new account and issues token pair', async () => {
      const res = await request(app).post('/api/v1/auth/register').send({
        name: 'Test Owner',
        email: 'owner@nexora-test.example',
        password: 'StrongPassword123!',
        orgName: 'Nexora Test Org',
      });
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.accessToken).toBeTruthy();
      expect(res.body.data.refreshToken).toBeTruthy();
      expect(res.body.data.user.passwordHash).toBeUndefined();
      accessToken = res.body.data.accessToken;
      refreshToken = res.body.data.refreshToken;
    });

    it('rejects duplicate email registration with 409', async () => {
      const res = await request(app).post('/api/v1/auth/register').send({
        name: 'Duplicate User',
        email: 'owner@nexora-test.example',
        password: 'StrongPassword123!',
      });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EMAIL_EXISTS');
    });

    it('rejects login with invalid password', async () => {
      const res = await request(app).post('/api/v1/auth/login').send({
        email: 'owner@nexora-test.example',
        password: 'WrongPassword!',
      });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    });

    it('logs in with valid credentials', async () => {
      const res = await request(app).post('/api/v1/auth/login').send({
        email: 'owner@nexora-test.example',
        password: 'StrongPassword123!',
      });
      expect(res.status).toBe(200);
      expect(res.body.data.accessToken).toBeTruthy();
    });

    it('verifies a valid Bearer access token', async () => {
      const res = await request(app)
        .post('/api/v1/auth/verify')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.valid).toBe(true);
    });

    it('rotates refresh token and rejects reuse of old token', async () => {
      const oldRefresh = refreshToken;
      const first = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: oldRefresh });
      expect(first.status).toBe(200);
      accessToken = first.body.data.accessToken;
      refreshToken = first.body.data.refreshToken;

      const replay = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: oldRefresh });
      expect(replay.status).toBe(401);
      expect(replay.body.error.code).toBe('REFRESH_REVOKED');
    });

    it('rejects unauthenticated access to protected routes', async () => {
      const res = await request(app).get('/api/v1/conversations');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('AUTH_REQUIRED');
    });
  });

  describe('Conversations & Chat Validation', () => {
    it('creates, lists, retrieves, and deletes a conversation', async () => {
      const created = await request(app)
        .post('/api/v1/conversations')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ visitorName: 'Sara Tester', visitorPage: '/pricing' });
      expect(created.status).toBe(201);
      createdConvId = created.body.data.conversation.id;

      const list = await request(app)
        .get('/api/v1/conversations')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(list.status).toBe(200);
      expect(list.body.data.conversations.some((c: { id: string }) => c.id === createdConvId)).toBe(true);

      const getOne = await request(app)
        .get(`/api/v1/conversations/${createdConvId}`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect(getOne.status).toBe(200);
      expect(getOne.body.data.conversation.visitorName).toBe('Sara Tester');

      const del = await request(app)
        .delete(`/api/v1/conversations/${createdConvId}`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect(del.status).toBe(200);
      expect(del.body.data.deleted).toBe(true);

      const missing = await request(app)
        .get(`/api/v1/conversations/${createdConvId}`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect(missing.status).toBe(404);
    });

    it('rejects invalid chat payloads with 400 VALIDATION_ERROR', async () => {
      const res = await request(app)
        .post('/api/v1/chat')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ message: '' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns clean 503 AI_PROVIDER_UNAVAILABLE when GEMINI_API_KEY is unset', async () => {
      delete process.env.GEMINI_API_KEY;
      const res = await request(app)
        .post('/api/v1/chat')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ message: 'Hello Nexora, what products do you sell?' });
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('AI_PROVIDER_UNAVAILABLE');
    });
  });

  describe('Knowledge Base & URL Validation', () => {
    it('blocks private/metadata URLs when creating knowledge sources', async () => {
      const res = await request(app)
        .post('/api/v1/knowledge/sources')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          title: 'Metadata Probe',
          type: 'url',
          url: 'http://169.254.169.254/latest/meta-data/',
          content: 'Sample content that is definitely longer than ten characters.',
        });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_URL');
    });

    it('creates, lists, syncs, and deletes a knowledge source', async () => {
      const createRes = await request(app)
        .post('/api/v1/knowledge/sources')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          title: 'Warranty FAQ',
          type: 'faq',
          url: 'https://example.com/warranty-faq',
          content: 'All hardware products include a 24-month warranty covering defects in materials and workmanship.',
        });
      expect(createRes.status).toBe(201);
      createdSourceId = createRes.body.data.source.id;

      const listRes = await request(app)
        .get('/api/v1/knowledge/sources')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.sources.some((s: { id: string }) => s.id === createdSourceId)).toBe(true);

      const syncRes = await request(app)
        .post('/api/v1/knowledge/sync')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ sourceId: createdSourceId });
      expect(syncRes.status).toBe(200);
      expect(syncRes.body.data.syncedSources).toBe(1);

      const delRes = await request(app)
        .delete(`/api/v1/knowledge/sources/${createdSourceId}`)
        .set('Authorization', `Bearer ${accessToken}`);
      expect(delRes.status).toBe(200);
    });
  });

  describe('WordPress HMAC Integration & Replay Protection', () => {
    it('connects a WordPress site and returns credentials once', async () => {
      const res = await request(app)
        .post('/api/v1/wordpress/connect')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          siteUrl: 'https://shop.example.com',
          siteName: 'Example WooCommerce Store',
          wpVersion: '6.7',
          pluginVersion: '1.0.0',
          woocommerceActive: true,
        });
      expect(res.status).toBe(201);
      wpSiteKey = res.body.data.siteKey;
      wpSiteSecret = res.body.data.siteSecret;
      expect(wpSiteKey).toMatch(/^nx_site_/);
      expect(wpSiteSecret).toMatch(/^nx_sec_/);
      expect(res.body.data.secretHash).toBeUndefined();
    });

    it('verifies a validly signed request and blocks nonce replay', async () => {
      const payload = {};
      const timestamp = String(Math.floor(Date.now() / 1000));
      const nonce = 'nonce_unique_001';
      const sig = computeWordPressSignature(timestamp, nonce, JSON.stringify(payload), sha256Hex(wpSiteSecret));

      const okRes = await request(app)
        .post('/api/v1/wordpress/verify')
        .set('X-Nexora-Site-Id', wpSiteKey)
        .set('X-Nexora-Timestamp', timestamp)
        .set('X-Nexora-Nonce', nonce)
        .set('X-Nexora-Signature', sig)
        .send(payload);
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.verified).toBe(true);

      const replayRes = await request(app)
        .post('/api/v1/wordpress/verify')
        .set('X-Nexora-Site-Id', wpSiteKey)
        .set('X-Nexora-Timestamp', timestamp)
        .set('X-Nexora-Nonce', nonce)
        .set('X-Nexora-Signature', sig)
        .send(payload);
      expect(replayRes.status).toBe(409);
      expect(replayRes.body.error.code).toBe('WP_NONCE_REPLAY');
    });

    it('rejects invalid HMAC signature and expired timestamp', async () => {
      const payload = {};
      const nowTs = String(Math.floor(Date.now() / 1000));
      const badSigRes = await request(app)
        .post('/api/v1/wordpress/verify')
        .set('X-Nexora-Site-Id', wpSiteKey)
        .set('X-Nexora-Timestamp', nowTs)
        .set('X-Nexora-Nonce', 'nonce_bad_sig_001')
        .set('X-Nexora-Signature', 'sha256=deadbeef')
        .send(payload);
      expect(badSigRes.status).toBe(401);
      expect(badSigRes.body.error.code).toBe('WP_SIGNATURE_INVALID');

      const oldTs = String(Math.floor(Date.now() / 1000) - 600);
      const oldSig = computeWordPressSignature(oldTs, 'nonce_old_001', JSON.stringify(payload), sha256Hex(wpSiteSecret));
      const expiredRes = await request(app)
        .post('/api/v1/wordpress/verify')
        .set('X-Nexora-Site-Id', wpSiteKey)
        .set('X-Nexora-Timestamp', oldTs)
        .set('X-Nexora-Nonce', 'nonce_old_001')
        .set('X-Nexora-Signature', oldSig)
        .send(payload);
      expect(expiredRes.status).toBe(401);
      expect(expiredRes.body.error.code).toBe('WP_TIMESTAMP_EXPIRED');
    });

    it('returns remote widget config without exposing secrets and records usage', async () => {
      const ts1 = String(Math.floor(Date.now() / 1000));
      const nonce1 = 'nonce_cfg_001';
      const sig1 = computeWordPressSignature(ts1, nonce1, '', sha256Hex(wpSiteSecret));
      const cfgRes = await request(app)
        .get('/api/v1/wordpress/config')
        .set('X-Nexora-Site-Id', wpSiteKey)
        .set('X-Nexora-Timestamp', ts1)
        .set('X-Nexora-Nonce', nonce1)
        .set('X-Nexora-Signature', sig1);
      expect(cfgRes.status).toBe(200);
      expect(cfgRes.body.data.widget.brandName).toBeTruthy();
      expect(JSON.stringify(cfgRes.body)).not.toContain(wpSiteSecret);

      const usageBody = { tokensIn: 120, tokensOut: 45, latencyMs: 320, model: 'gemini-helium', operation: 'chat' };
      const ts2 = String(Math.floor(Date.now() / 1000));
      const nonce2 = 'nonce_usage_001';
      const sig2 = computeWordPressSignature(ts2, nonce2, JSON.stringify(usageBody), sha256Hex(wpSiteSecret));
      const usageRes = await request(app)
        .post('/api/v1/wordpress/usage')
        .set('X-Nexora-Site-Id', wpSiteKey)
        .set('X-Nexora-Timestamp', ts2)
        .set('X-Nexora-Nonce', nonce2)
        .set('X-Nexora-Signature', sig2)
        .send(usageBody);
      expect(usageRes.status).toBe(201);
      expect(usageRes.body.data.totalTokens).toBe(165);
    });
  });

  describe('Analytics Endpoints', () => {
    it('returns overview, conversations, and usage analytics', async () => {
      const overview = await request(app)
        .get('/api/v1/analytics/overview')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(overview.status).toBe(200);
      expect(overview.body.data.connectedSites).toBe(1);

      const convs = await request(app)
        .get('/api/v1/analytics/conversations')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(convs.status).toBe(200);
      expect(convs.body.data.byStatus).toBeDefined();

      const usage = await request(app)
        .get('/api/v1/analytics/usage')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(usage.status).toBe(200);
      expect(usage.body.data.sites.length).toBe(1);
    });
  });

  describe('Security Regression & Multi-Tenant Isolation', () => {
    let userBToken = '';
    let orgAConvId = '';
    let orgAKnowledgeId = '';

    it('blocks spoofed localhost substring in CORS Origin header', async () => {
      const res = await request(app)
        .options('/api/v1/chat')
        .set('Origin', 'https://evil.example/?ref=://localhost:3000');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('CORS_FORBIDDEN');
    });

    it('verifies raw HTTP body HMAC signatures matching PHP wp_json_encode escaped slashes', async () => {
      const phpEncodedBody = '{"tokensIn":10,"tokensOut":5,"model":"gemini-helium","operation":"chat"}';
      const spacedBody = '{\n  "tokensIn": 10,\n  "tokensOut": 5,\n  "model": "gemini-helium",\n  "operation": "chat"\n}';
      const ts = String(Math.floor(Date.now() / 1000));
      const nonce = 'nonce_rawbody_php_001';
      const sig = computeWordPressSignature(ts, nonce, spacedBody, sha256Hex(wpSiteSecret));
      expect(phpEncodedBody).not.toBe(spacedBody);

      const res = await request(app)
        .post('/api/v1/wordpress/usage')
        .set('Content-Type', 'application/json')
        .set('X-Nexora-Site-Id', wpSiteKey)
        .set('X-Nexora-Timestamp', ts)
        .set('X-Nexora-Nonce', nonce)
        .set('X-Nexora-Signature', sig)
        .send(spacedBody);
      expect(res.status).toBe(201);
    });

    it('isolates conversations, knowledge sources, and analytics across organizations', async () => {
      const convA = await request(app)
        .post('/api/v1/conversations')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ visitorName: 'Org A Private Visitor' });
      expect(convA.status).toBe(201);
      orgAConvId = convA.body.data.conversation.id;

      const ksA = await request(app)
        .post('/api/v1/knowledge/sources')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          title: 'Org A Confidential Policy',
          type: 'txt',
          content: 'Confidential internal discount rules exclusively for Organization A members.',
        });
      expect(ksA.status).toBe(201);
      orgAKnowledgeId = ksA.body.data.source.id;

      const regB = await request(app).post('/api/v1/auth/register').send({
        name: 'Org B Owner',
        email: 'orgb@nexora-test.example',
        password: 'StrongPassword456!',
        orgName: 'Other Org',
      });
      expect(regB.status).toBe(201);
      userBToken = regB.body.data.accessToken;

      const readConvB = await request(app)
        .get(`/api/v1/conversations/${orgAConvId}`)
        .set('Authorization', `Bearer ${userBToken}`);
      expect(readConvB.status).toBe(404);

      const delConvB = await request(app)
        .delete(`/api/v1/conversations/${orgAConvId}`)
        .set('Authorization', `Bearer ${userBToken}`);
      expect(delConvB.status).toBe(404);

      const listKsB = await request(app)
        .get('/api/v1/knowledge/sources')
        .set('Authorization', `Bearer ${userBToken}`);
      expect(listKsB.status).toBe(200);
      expect(listKsB.body.data.sources.some((s: { id: string }) => s.id === orgAKnowledgeId)).toBe(false);

      const delKsB = await request(app)
        .delete(`/api/v1/knowledge/sources/${orgAKnowledgeId}`)
        .set('Authorization', `Bearer ${userBToken}`);
      expect(delKsB.status).toBe(404);

      const analyticsB = await request(app)
        .get('/api/v1/analytics/overview')
        .set('Authorization', `Bearer ${userBToken}`);
      expect(analyticsB.status).toBe(200);
      expect(analyticsB.body.data.connectedSites).toBe(0);
      expect(analyticsB.body.data.totalConversations).toBe(0);
    });

    it('blocks legacy unauthenticated /api routes when NEXORA_DISABLE_LEGACY_API=true', async () => {
      process.env.NEXORA_DISABLE_LEGACY_API = 'true';
      try {
        const lockedApp = await createApp({ withFrontend: false });
        const legacyRes = await request(lockedApp).get('/api/leads');
        expect(legacyRes.status).toBe(403);
        expect(legacyRes.body.error.code).toBe('LEGACY_API_DISABLED');

        const healthRes = await request(lockedApp).get('/api/v1/health');
        expect(healthRes.status).toBe(200);
      } finally {
        delete process.env.NEXORA_DISABLE_LEGACY_API;
      }
    });

    it('blocks cross-site conversation hijack via /api/v1/wordpress/chat', async () => {
      const siteBReg = await request(app)
        .post('/api/v1/wordpress/connect')
        .set('Authorization', `Bearer ${userBToken}`)
        .send({
          siteUrl: 'https://other-store.example.com',
          siteName: 'Other Store',
          woocommerceActive: false,
        });
      expect(siteBReg.status).toBe(201);
      const bKey = siteBReg.body.data.siteKey;
      const bSecret = siteBReg.body.data.siteSecret;

      const body = JSON.stringify({
        conversationId: orgAConvId,
        message: 'Trying to hijack Org A conversation',
      });
      const ts = String(Math.floor(Date.now() / 1000));
      const nonce = 'nonce_hijack_attempt_001';
      const sig = computeWordPressSignature(ts, nonce, body, sha256Hex(bSecret));

      const res = await request(app)
        .post('/api/v1/wordpress/chat')
        .set('Content-Type', 'application/json')
        .set('X-Nexora-Site-Id', bKey)
        .set('X-Nexora-Timestamp', ts)
        .set('X-Nexora-Nonce', nonce)
        .set('X-Nexora-Signature', sig)
        .send(body);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('CONVERSATION_NOT_FOUND');
    });
  });
});
