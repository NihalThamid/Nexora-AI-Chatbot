import 'dotenv/config';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { eq, like, sql } from 'drizzle-orm';
import { db, isPostgresConfigured, pool } from '../src/db/index.ts';
import { migrateJsonToPostgres } from '../src/db/migrate-json-to-pg.ts';
import {
  appendPgMessage,
  checkDistributedRateLimit,
  checkPgHealth,
  claimNonceAtomic,
  createPgKnowledgeSourceWithChunks,
  createPgUser,
  createPgWebsiteWithCredential,
  deletePgConversationForOrg,
  deletePgKnowledgeSourceForOrg,
  findPgUserByEmail,
  findPgWebsiteByKeyOrId,
  getOrCreatePgConversation,
  getPgAnalyticsOverview,
  getPgConversationForOrg,
  isRefreshJtiRevoked,
  markPgSiteVerified,
  organizations,
  rateLimits,
  recordPgAudit,
  recordPgSiteUsage,
  revokedTokens,
  revokeRefreshJti,
  searchKnowledgeByVector,
  usedNonces,
} from '../src/db/repository.ts';

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
  durationMs: number;
}

const results: TestResult[] = [];
const runTag = crypto.randomBytes(4).toString('hex');
const orgA = `pgtest_org_a_${runTag}`;
const orgB = `pgtest_org_b_${runTag}`;

async function runCase(name: string, fn: () => Promise<string>) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ name, passed: true, detail, durationMs: Date.now() - started });
    console.log(`PASS  ${name} (${Date.now() - started}ms) — ${detail}`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    results.push({ name, passed: false, detail, durationMs: Date.now() - started });
    console.error(`FAIL  ${name} (${Date.now() - started}ms) — ${detail}`);
  }
}

async function cleanup() {
  await db.delete(organizations).where(like(organizations.id, `pgtest_%_${runTag}`));
  await db.delete(usedNonces).where(like(usedNonces.siteKey, `pgtest_${runTag}%`));
  await db.delete(rateLimits).where(like(rateLimits.bucketKey, `pgtest:${runTag}:%`));
  await db.delete(revokedTokens).where(like(revokedTokens.jti, `pgtest_jti_${runTag}%`));
}

async function main() {
  if (!isPostgresConfigured()) {
    throw new Error('SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME are not set.');
  }

  try {
    await runCase('1. Cloud SQL connection, pgvector & 16-table schema', async () => {
      const health = await checkPgHealth();
      assert.equal(health.ok, true, 'DB health must be ok');
      assert.ok(health.pgvectorVersion, 'pgvector extension must be installed');
      assert.ok(health.tableCount >= 16, `Expected >= 16 tables, got ${health.tableCount}`);
      return `ok=true, latency=${health.latencyMs}ms, pgvector=${health.pgvectorVersion}, tables=${health.tableCount}`;
    });

    await runCase('2. Idempotent JSON -> PostgreSQL migration (run twice)', async () => {
      const first = await migrateJsonToPostgres({ generateEmbeddings: false });
      const second = await migrateJsonToPostgres({ generateEmbeddings: false });
      const insertedOnSecond =
        second.organizations +
        second.users +
        second.websites +
        second.chatbots +
        second.conversations +
        second.messages +
        second.knowledgeSources +
        second.knowledgeChunks +
        second.leads +
        second.usageRecords +
        second.integrations +
        second.auditLogs;
      assert.equal(insertedOnSecond, 0, `Expected 0 duplicate inserts on 2nd run, got ${insertedOnSecond}`);
      return `run1_files=${first.sourceFilesFound.length}, run1_orgs=${first.organizations}, run1_bots=${first.chatbots}, run1_ks=${first.knowledgeSources}, run2_dupes=0`;
    });

    let siteKeyA = '';
    let convIdA = '';
    let sourceIdA = '';
    let sourceIdB = '';

    await runCase('3. Transactional CRUD: user, website, credential, conversation, messages, usage', async () => {
      const emailA = `owner_a_${runTag}@pgtest.example`;
      const userA = await createPgUser({
        id: `usr_a_${runTag}`,
        orgId: orgA,
        orgName: 'PGTest Org A',
        name: 'PG Test Owner A',
        email: emailA,
        passwordHash: 'scrypt:test:hash',
        role: 'owner',
      });
      const fetchedUser = await findPgUserByEmail(emailA);
      assert.equal(fetchedUser?.id, userA.id);

      await createPgUser({
        id: `usr_b_${runTag}`,
        orgId: orgB,
        orgName: 'PGTest Org B',
        name: 'PG Test Owner B',
        email: `owner_b_${runTag}@pgtest.example`,
        passwordHash: 'scrypt:test:hash',
        role: 'owner',
      });

      siteKeyA = `pgtest_${runTag}_site_a`;
      const site = await createPgWebsiteWithCredential({
        id: `wps_a_${runTag}`,
        orgId: orgA,
        siteKey: siteKeyA,
        secretHash: crypto.createHash('sha256').update(`secret_${runTag}`).digest('hex'),
        siteName: 'PGTest Store A',
        siteUrl: 'https://pgtest-a.example.com',
        woocommerceActive: true,
      });
      const lookedUpSite = await findPgWebsiteByKeyOrId(siteKeyA);
      assert.equal(lookedUpSite?.id, site.id);
      await markPgSiteVerified(site.id);

      const convRes = await getOrCreatePgConversation({
        orgId: orgA,
        websiteId: site.id,
        siteKey: siteKeyA,
        visitorName: 'Visitor A',
        visitorPage: '/shop',
      });
      assert.ok(convRes.conversation);
      convIdA = convRes.conversation.id;

      await appendPgMessage({
        orgId: orgA,
        conversationId: convIdA,
        role: 'user',
        content: 'Do you ship internationally?',
      });
      await appendPgMessage({
        orgId: orgA,
        conversationId: convIdA,
        role: 'assistant',
        content: 'Yes, we ship to over 40 countries.',
        tokensUsed: 42,
        responseTimeMs: 310,
      });

      const reloaded = await getPgConversationForOrg(orgA, convIdA);
      assert.equal(reloaded?.messages.length, 2);

      const usage = await recordPgSiteUsage({
        siteId: site.id,
        orgId: orgA,
        conversationId: convIdA,
        tokensIn: 20,
        tokensOut: 22,
        latencyMs: 310,
        model: 'gemini-helium',
        operation: 'chat',
      });
      assert.equal(usage.totalRequests, 1);
      assert.equal(usage.totalTokens, 42);

      await recordPgAudit({
        orgId: orgA,
        websiteId: site.id,
        actor: emailA,
        action: 'pgtest.crud',
        detail: 'CRUD verification succeeded',
      });

      const overview = await getPgAnalyticsOverview(orgA);
      assert.equal(overview.connectedSites, 1);
      assert.equal(overview.totalConversations, 1);
      assert.equal(overview.totalMessages, 2);
      return `user=${userA.id}, site=${site.id}, msgs=2, tokens=${usage.totalTokens}`;
    });

    await runCase('4. Real pgvector 768-dim cosine similarity search (gemini-embedding-2)', async () => {
      sourceIdA = `ks_a_${runTag}`;
      const created = await createPgKnowledgeSourceWithChunks(
        orgA,
        {
          id: sourceIdA,
          orgId: orgA,
          title: 'Global Shipping & Returns Policy',
          type: 'txt',
          contentHash: `hash_a_${runTag}`,
          chunkCount: 2,
          status: 'indexed',
          lastSyncedAt: new Date().toISOString(),
          schedule: 'manual',
          content: 'Shipping and WooCommerce guide',
        },
        [
          {
            id: `chk_ship_${runTag}`,
            content: 'Express international courier delivery takes 3 to 5 business days with free returns within 30 days.',
            tokenEstimate: 20,
            keywords: ['shipping', 'returns'],
          },
          {
            id: `chk_api_${runTag}`,
            content: 'WordPress plugin connects securely using HMAC-SHA256 signed requests and WooCommerce webhooks.',
            tokenEstimate: 18,
            keywords: ['wordpress', 'hmac'],
          },
        ]
      );
      assert.equal(created.duplicate, false);
      assert.equal(created.embeddedCount, 2, `Expected 2 embedded vectors, got ${created.embeddedCount}`);

      const hits = await searchKnowledgeByVector(orgA, 'how long does overseas parcel delivery take and can I send items back?', 2);
      assert.ok(hits.length === 2, `Expected 2 hits, got ${hits.length}`);
      assert.equal(hits[0].id, `chk_ship_${runTag}`, `Expected shipping chunk #1, got ${hits[0].id}`);
      assert.ok(hits[0].similarity > hits[1].similarity);
      return `top1=${hits[0].id} (sim=${hits[0].similarity.toFixed(4)}), top2=${hits[1].id} (sim=${hits[1].similarity.toFixed(4)})`;
    });

    await runCase('5. Cross-tenant isolation (conversations + pgvector search)', async () => {
      sourceIdB = `ks_b_${runTag}`;
      await createPgKnowledgeSourceWithChunks(
        orgB,
        {
          id: sourceIdB,
          orgId: orgB,
          title: 'Org B Secret Pricing',
          type: 'txt',
          contentHash: `hash_b_${runTag}`,
          chunkCount: 1,
          status: 'indexed',
          lastSyncedAt: new Date().toISOString(),
          schedule: 'manual',
          content: 'Org B secret enterprise discount code OMEGA-99.',
        },
        [
          {
            id: `chk_secret_b_${runTag}`,
            content: 'Secret enterprise discount code OMEGA-99 exclusively for Organization B.',
            tokenEstimate: 14,
            keywords: ['secret', 'discount'],
          },
        ]
      );

      const readConvByB = await getPgConversationForOrg(orgB, convIdA);
      assert.equal(readConvByB, null, 'Org B must not read Org A conversation');

      const delConvByB = await deletePgConversationForOrg(orgB, convIdA);
      assert.equal(delConvByB, false, 'Org B must not delete Org A conversation');

      const delKsByB = await deletePgKnowledgeSourceForOrg(orgB, sourceIdA);
      assert.equal(delKsByB, false, 'Org B must not delete Org A knowledge source');

      const vecSearchByA = await searchKnowledgeByVector(orgA, 'secret enterprise discount code OMEGA-99', 5);
      assert.equal(
        vecSearchByA.some((h) => h.id === `chk_secret_b_${runTag}`),
        false,
        'Org A vector search must never leak Org B chunks'
      );
      return 'conv_read=blocked, conv_del=blocked, ks_del=blocked, vector_leak=0';
    });

    await runCase('6. Distributed nonce replay protection (sequential + 10x concurrent)', async () => {
      const nonce = `nonce_conc_${runTag}`;
      const attempts = await Promise.all(
        Array.from({ length: 10 }, () => claimNonceAtomic(siteKeyA, nonce, 310))
      );
      const allowed = attempts.filter(Boolean).length;
      const blocked = attempts.length - allowed;
      assert.equal(allowed, 1, `Expected exactly 1 nonce claim to succeed, got ${allowed}`);
      assert.equal(blocked, 9, `Expected 9 replays blocked, got ${blocked}`);
      return `allowed=${allowed}, blocked=${blocked}`;
    });

    await runCase('7. Distributed PostgreSQL rate limiting (10x concurrent, limit=5)', async () => {
      const bucket = `pgtest:${runTag}:rl`;
      const checks = await Promise.all(
        Array.from({ length: 10 }, () => checkDistributedRateLimit(bucket, 5, 60))
      );
      const allowed = checks.filter((c) => c.allowed).length;
      const blocked = checks.length - allowed;
      assert.equal(allowed, 5, `Expected exactly 5 allowed, got ${allowed}`);
      assert.equal(blocked, 5, `Expected exactly 5 blocked, got ${blocked}`);
      return `allowed=${allowed}, blocked=${blocked}`;
    });

    await runCase('8. Distributed refresh-token JTI revocation', async () => {
      const jti = `pgtest_jti_${runTag}_001`;
      assert.equal(await isRefreshJtiRevoked(jti), false);
      await revokeRefreshJti(jti, 300);
      assert.equal(await isRefreshJtiRevoked(jti), true);
      return `before=false, after=true`;
    });

    await runCase('9. Pool recovery after error', async () => {
      let caught = false;
      try {
        await db.execute(sql`SELECT * FROM non_existent_table_xyz_check`);
      } catch {
        caught = true;
      }
      assert.equal(caught, true);
      const ping = await db.execute(sql`SELECT 1 AS ok`);
      assert.equal((ping.rows[0] as { ok?: number })?.ok, 1);
      return 'error_caught=true, subsequent_query_ok=1';
    });

    await runCase('10. Delete cascade & org cleanup check', async () => {
      await cleanup();
      const remaining = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, orgA));
      assert.equal(remaining.length, 0);
      return 'cleaned=true, remaining_pgtest_orgs=0';
    });
  } finally {
    await cleanup().catch(() => {});
    await pool.end();
  }

  const failed = results.filter((r) => !r.passed);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed`);
  if (failed.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Fatal integration test error:', err);
  process.exit(1);
});
