import { ZipArchive } from 'archiver';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { runChatTurn, testProviderConnection } from './ai-engine.ts';
import {
  chunkContent,
  clearDemoRecords,
  getOrCreateCart,
  loadDatabase,
  recalculateCart,
  restoreDemoRecords,
  saveDatabase,
} from './db.ts';
import {
  BookingCreateSchema,
  BotCreateSchema,
  ChatRequestSchema,
  checkRateLimit,
  hashContent,
  KnowledgeCreateSchema,
  LeadCreateSchema,
  makeId,
  OrderLookupSchema,
  resolveSafeSubpath,
  sanitizeCsvCell,
  signWebhookPayload,
  validateExternalUrl,
  validateSafeCss,
} from './security.ts';

export const apiRouter = express.Router();

const PLUGIN_DIR = path.resolve(process.cwd(), 'nexora-ai-chatbot');

function collectFilesRecursive(baseDir: string, currentDir = baseDir): string[] {
  if (!fs.existsSync(currentDir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(baseDir, full));
    } else if (entry.isFile()) {
      results.push(path.relative(baseDir, full).replace(/\\/g, '/'));
    }
  }
  return results.sort();
}

function computeAnalytics(db: ReturnType<typeof loadDatabase>) {
  const totalConversations = db.conversations.length;
  const totalMessages = db.conversations.reduce((s, c) => s + c.messages.length, 0);
  const resolvedCount = db.conversations.filter((c) => c.status === 'resolved').length;
  const escalatedCount = db.conversations.filter((c) => c.status === 'escalated' || c.humanTakeover).length;
  const responseTimes = db.conversations
    .flatMap((c) => c.messages)
    .map((m) => m.responseTimeMs)
    .filter((n): n is number => typeof n === 'number' && n > 0);
  const avgResponseTimeMs = responseTimes.length
    ? Math.round(responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length)
    : 0;
  const qualifiedLeads = db.leads.filter((l) => l.status === 'qualified' || l.status === 'converted').length;
  const attributedOrders = db.orders.filter((o) => o.aiAttributed);
  const attributedRevenue = attributedOrders.reduce((s, o) => s + o.total, 0);
  const assistedCartValue = Object.values(db.carts).reduce((s, c) => s + c.total, 0)
    + db.conversations.reduce((s, c) => s + (c.aiAttributedCartValue || 0), 0);
  const addToCartEvents = db.actionLogs.filter((a) => a.actionName === 'add_to_cart' && a.status === 'executed').length;
  const productSearches = db.actionLogs.filter((a) => a.actionName === 'search_products').length;
  const totalTokensIn = db.usageLogs.reduce((s, u) => s + u.tokensIn, 0);
  const totalTokensOut = db.usageLogs.reduce((s, u) => s + u.tokensOut, 0);
  const totalCostUsd = Number(db.usageLogs.reduce((s, u) => s + u.estimatedCostUsd, 0).toFixed(4));

  // Build real trend buckets grouped by date from conversations & usage logs
  const byDay = new Map<string, { date: string; conversations: number; leads: number; actions: number }>();
  const ensureDay = (iso: string) => {
    const key = iso.slice(0, 10);
    if (!byDay.has(key)) byDay.set(key, { date: key.slice(5), conversations: 0, leads: 0, actions: 0 });
    return byDay.get(key)!;
  };
  for (const c of db.conversations) ensureDay(c.createdAt).conversations += 1;
  for (const l of db.leads) ensureDay(l.createdAt).leads += 1;
  for (const a of db.actionLogs) ensureDay(a.createdAt).actions += 1;

  const dailyTrend = Array.from(byDay.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([, val]) => val);

  return {
    totalConversations,
    uniqueVisitors: new Set(db.conversations.map((c) => c.visitorEmail || c.visitorName)).size,
    totalMessages,
    avgResponseTimeMs,
    aiResolutionRate: totalConversations ? Math.round((resolvedCount / totalConversations) * 100) : 0,
    escalatedCount,
    unansweredQuestions: db.knowledgeGaps.filter((g) => g.status === 'open').length,
    totalLeads: db.leads.length,
    qualifiedLeads,
    leadConversionRate: totalConversations ? Math.round((db.leads.length / totalConversations) * 100) : 0,
    productInteractions: productSearches + addToCartEvents,
    addToCartEvents,
    attributedOrdersCount: attributedOrders.length,
    attributedRevenue,
    assistedCartValue,
    totalTokensIn,
    totalTokensOut,
    totalCostUsd,
    attributionWindowDays: db.settings.attributionWindowDays,
    dailyTrend,
    demoMode: db.settings.demoMode,
  };
}

// Bootstrap entire workspace state
apiRouter.get('/bootstrap', (_req, res) => {
  const db = loadDatabase();
  res.json({
    ...db,
    analytics: computeAnalytics(db),
  });
});

// Demo mode controls
apiRouter.post('/demo/clear', (_req, res) => {
  const db = clearDemoRecords(loadDatabase());
  res.json({ ok: true, demoMode: db.settings.demoMode, analytics: computeAnalytics(db) });
});

apiRouter.post('/demo/restore', (_req, res) => {
  const db = restoreDemoRecords(loadDatabase());
  res.json({ ok: true, demoMode: db.settings.demoMode, analytics: computeAnalytics(db) });
});

// Bots CRUD
apiRouter.get('/bots', (_req, res) => {
  res.json(loadDatabase().bots);
});

apiRouter.post('/bots', (req, res) => {
  const parsed = BotCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bot payload.' });
    return;
  }
  const db = loadDatabase();
  const now = new Date().toISOString();
  const bot = { id: makeId('bot'), ...parsed.data, createdAt: now, updatedAt: now };
  db.bots.unshift(bot);
  saveDatabase(db);
  res.status(201).json(bot);
});

apiRouter.put('/bots/:id', (req, res) => {
  const db = loadDatabase();
  const idx = db.bots.findIndex((b) => b.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Assistant not found.' });
    return;
  }
  const parsed = BotCreateSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update payload.' });
    return;
  }
  db.bots[idx] = { ...db.bots[idx], ...parsed.data, updatedAt: new Date().toISOString() };
  saveDatabase(db);
  res.json(db.bots[idx]);
});

apiRouter.delete('/bots/:id', (req, res) => {
  const db = loadDatabase();
  if (db.bots.length <= 1) {
    res.status(400).json({ error: 'At least one AI assistant must remain configured.' });
    return;
  }
  db.bots = db.bots.filter((b) => b.id !== req.params.id);
  saveDatabase(db);
  res.json({ ok: true });
});

// Providers
apiRouter.get('/providers', (_req, res) => {
  res.json(loadDatabase().providers);
});

apiRouter.put('/providers/:id', (req, res) => {
  const db = loadDatabase();
  const provider = db.providers.find((p) => p.id === req.params.id);
  if (!provider) {
    res.status(404).json({ error: 'Provider not found.' });
    return;
  }
  const { selectedModel, enabled, isFallback, mode } = req.body as Record<string, unknown>;
  if (typeof selectedModel === 'string' && selectedModel.length <= 80) provider.selectedModel = selectedModel;
  if (typeof enabled === 'boolean') provider.enabled = enabled;
  if (typeof isFallback === 'boolean') provider.isFallback = isFallback;
  if (mode === 'byok' || mode === 'managed') provider.mode = mode;
  saveDatabase(db);
  res.json(provider);
});

apiRouter.post('/providers/test', async (req, res) => {
  const { providerId, model } = req.body as { providerId?: string; model?: string };
  if (!providerId) {
    res.status(400).json({ error: 'providerId is required.' });
    return;
  }
  const result = await testProviderConnection(providerId, model);
  const db = loadDatabase();
  const provider = db.providers.find((p) => p.id === providerId);
  if (provider) {
    provider.lastTestedAt = new Date().toISOString();
    provider.lastTestStatus = result.ok ? 'connected' : 'error';
    provider.lastTestLatencyMs = result.latencyMs;
    provider.lastTestMessage = result.message;
    saveDatabase(db);
  }
  res.json(result);
});

// Knowledge Base
apiRouter.get('/knowledge', (_req, res) => {
  const db = loadDatabase();
  res.json({ sources: db.knowledgeSources, chunks: db.knowledgeChunks, gaps: db.knowledgeGaps });
});

apiRouter.post('/knowledge', async (req, res) => {
  const parsed = KnowledgeCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid knowledge source.' });
    return;
  }
  const db = loadDatabase();
  const { title, type, url, fileName, schedule } = parsed.data;
  let content = parsed.data.content;

  if (url && url.trim()) {
    const check = validateExternalUrl(url.trim());
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
  }

  const contentHash = hashContent(content);
  const duplicate = db.knowledgeSources.find((s) => s.contentHash === contentHash);
  if (duplicate) {
    res.status(409).json({ error: `Duplicate content detected — already indexed under "${duplicate.title}".` });
    return;
  }

  const source = {
    id: makeId('ks'),
    title,
    type,
    url: url?.trim() || undefined,
    fileName,
    contentHash,
    chunkCount: 0,
    status: 'indexed' as const,
    lastSyncedAt: new Date().toISOString(),
    schedule,
    content,
  };
  const chunks = chunkContent(source);
  source.chunkCount = chunks.length;
  db.knowledgeSources.unshift(source);
  db.knowledgeChunks.push(...chunks);
  saveDatabase(db);
  res.status(201).json({ source, chunksCreated: chunks.length });
});

apiRouter.post('/knowledge/fetch-url', async (req, res) => {
  const rawUrl = String((req.body as { url?: string }).url || '').trim();
  const check = validateExternalUrl(rawUrl);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }
  try {
    const response = await fetch(check.url.toString(), {
      headers: { 'User-Agent': 'NexoraAIChatbot-Indexer/1.0' },
      redirect: 'manual',
      signal: AbortSignal.timeout(7000),
    });
    if (response.status >= 300 && response.status < 400) {
      res.status(400).json({ error: 'Redirects are not followed for security. Provide the final public URL.' });
      return;
    }
    if (!response.ok) {
      res.status(502).json({ error: `Remote server responded HTTP ${response.status}.` });
      return;
    }
    const html = await response.text();
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const cleanText = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 15000);
    if (!cleanText || cleanText.length < 30) {
      res.status(422).json({ error: 'No readable text content extracted from this URL.' });
      return;
    }
    res.json({ title: (titleMatch?.[1] || check.url.hostname).trim(), content: cleanText, url: check.url.toString() });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Unable to fetch URL.' });
  }
});

apiRouter.delete('/knowledge/:id', (req, res) => {
  const db = loadDatabase();
  db.knowledgeSources = db.knowledgeSources.filter((s) => s.id !== req.params.id);
  db.knowledgeChunks = db.knowledgeChunks.filter((c) => c.sourceId !== req.params.id);
  saveDatabase(db);
  res.json({ ok: true });
});

apiRouter.post('/knowledge/:id/sync', (req, res) => {
  const db = loadDatabase();
  const src = db.knowledgeSources.find((s) => s.id === req.params.id);
  if (!src) {
    res.status(404).json({ error: 'Knowledge source not found.' });
    return;
  }
  db.knowledgeChunks = db.knowledgeChunks.filter((c) => c.sourceId !== src.id);
  const chunks = chunkContent(src);
  src.chunkCount = chunks.length;
  src.lastSyncedAt = new Date().toISOString();
  src.status = 'indexed';
  db.knowledgeChunks.push(...chunks);
  saveDatabase(db);
  res.json(src);
});

apiRouter.put('/knowledge-gaps/:id/resolve', (req, res) => {
  const db = loadDatabase();
  const gap = db.knowledgeGaps.find((g) => g.id === req.params.id);
  if (!gap) {
    res.status(404).json({ error: 'Gap not found.' });
    return;
  }
  gap.status = 'resolved';
  saveDatabase(db);
  res.json(gap);
});

// Products & Services
apiRouter.get('/products', (_req, res) => {
  const db = loadDatabase();
  res.json({ products: db.products, services: db.services });
});

apiRouter.post('/products', (req, res) => {
  const body = req.body as Record<string, unknown>;
  const name = String(body.name || '').trim();
  const price = Number(body.price || 0);
  if (!name || Number.isNaN(price) || price <= 0) {
    res.status(400).json({ error: 'Valid product name and positive price are required.' });
    return;
  }
  const db = loadDatabase();
  const product = {
    id: makeId('prod'),
    sku: String(body.sku || `NX-${Date.now().toString().slice(-4)}`),
    name,
    category: String(body.category || 'General'),
    price,
    currency: 'USD',
    stockStatus: (Number(body.stockQty ?? 10) > 0 ? 'in_stock' : 'out_of_stock') as 'in_stock' | 'out_of_stock',
    stockQty: Math.max(0, Number(body.stockQty ?? 10)),
    shortDescription: String(body.shortDescription || ''),
    specs: (typeof body.specs === 'object' && body.specs ? body.specs : {}) as Record<string, string>,
    url: String(body.url || '#'),
    imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl : undefined,
  };
  db.products.unshift(product);
  saveDatabase(db);
  res.status(201).json(product);
});

apiRouter.delete('/products/:id', (req, res) => {
  const db = loadDatabase();
  db.products = db.products.filter((p) => p.id !== req.params.id);
  saveDatabase(db);
  res.json({ ok: true });
});

// Cart Assistant
apiRouter.get('/cart/:sessionId', (req, res) => {
  const db = loadDatabase();
  res.json(getOrCreateCart(db, req.params.sessionId));
});

apiRouter.post('/cart/:sessionId/add', (req, res) => {
  const db = loadDatabase();
  const { productId, quantity = 1 } = req.body as { productId?: string; quantity?: number };
  const product = db.products.find((p) => p.id === productId);
  if (!product) {
    res.status(404).json({ error: 'Product not found.' });
    return;
  }
  if (product.stockStatus === 'out_of_stock') {
    res.status(409).json({ error: 'Product is out of stock.' });
    return;
  }
  const cart = getOrCreateCart(db, req.params.sessionId);
  const existing = cart.items.find((i) => i.productId === product.id);
  if (existing) existing.quantity = Math.min(product.stockQty, existing.quantity + Math.max(1, Number(quantity)));
  else {
    cart.items.push({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      unitPrice: product.salePrice ?? product.price,
      quantity: Math.min(product.stockQty, Math.max(1, Number(quantity))),
      imageUrl: product.imageUrl,
    });
  }
  recalculateCart(cart);
  saveDatabase(db);
  res.json(cart);
});

apiRouter.post('/cart/:sessionId/remove', (req, res) => {
  const db = loadDatabase();
  const { productId } = req.body as { productId?: string };
  const cart = getOrCreateCart(db, req.params.sessionId);
  cart.items = cart.items.filter((i) => i.productId !== productId);
  recalculateCart(cart);
  saveDatabase(db);
  res.json(cart);
});

apiRouter.post('/cart/:sessionId/coupon', (req, res) => {
  const db = loadDatabase();
  const code = String((req.body as { code?: string }).code || '').trim().toUpperCase();
  const cart = getOrCreateCart(db, req.params.sessionId);
  if (code !== 'NEXORA10' && code !== 'SAVE25' && code !== '') {
    res.status(400).json({ error: 'Invalid coupon code. Valid demo coupons: NEXORA10 (10% off $100+), SAVE25 ($25 off $250+).' });
    return;
  }
  cart.couponCode = code || undefined;
  recalculateCart(cart);
  saveDatabase(db);
  res.json(cart);
});

// Orders (identity verified)
apiRouter.post('/orders/verify-lookup', (req, res) => {
  const parsed = OrderLookupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid order number and email are required.' });
    return;
  }
  const db = loadDatabase();
  const order = db.orders.find(
    (o) =>
      o.orderNumber.toUpperCase() === parsed.data.orderNumber.toUpperCase() &&
      o.customerEmail.toLowerCase() === parsed.data.email.toLowerCase()
  );
  if (!order) {
    res.status(404).json({ error: 'No matching order found for that order number and email address.' });
    return;
  }
  res.json(order);
});

// Leads
apiRouter.get('/leads', (_req, res) => {
  res.json(loadDatabase().leads);
});

apiRouter.post('/leads', (req, res) => {
  const parsed = LeadCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid lead payload.' });
    return;
  }
  const db = loadDatabase();
  const duplicate = db.leads.find((l) => l.email.toLowerCase() === parsed.data.email.toLowerCase());
  if (duplicate) {
    res.status(409).json({ error: `A lead for ${parsed.data.email} already exists.` });
    return;
  }
  const score = parsed.data.company ? 84 : 70;
  const lead = {
    id: makeId('lead'),
    ...parsed.data,
    score,
    category: (score >= 82 ? 'hot' : 'warm') as 'hot' | 'warm',
    status: 'new' as const,
    createdAt: new Date().toISOString(),
  };
  db.leads.unshift(lead);
  saveDatabase(db);
  res.status(201).json(lead);
});

apiRouter.put('/leads/:id', (req, res) => {
  const db = loadDatabase();
  const lead = db.leads.find((l) => l.id === req.params.id);
  if (!lead) {
    res.status(404).json({ error: 'Lead not found.' });
    return;
  }
  const allowed = new Set(['new', 'qualified', 'contacted', 'converted', 'archived']);
  const status = String((req.body as { status?: string }).status || '');
  if (allowed.has(status)) lead.status = status as typeof lead.status;
  saveDatabase(db);
  res.json(lead);
});

apiRouter.get('/leads/export', (_req, res) => {
  const db = loadDatabase();
  const headers = ['Name', 'Email', 'Company', 'Service Interest', 'Budget', 'Score', 'Status', 'Source', 'Created At'];
  const rows = db.leads.map((l) =>
    [l.name, l.email, l.company || '', l.serviceInterest, l.budgetRange, l.score, l.status, l.source, l.createdAt]
      .map(sanitizeCsvCell)
      .join(',')
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="nexora-leads.csv"');
  res.send([headers.join(','), ...rows].join('\n'));
});

// Bookings
apiRouter.get('/bookings', (_req, res) => {
  res.json(loadDatabase().bookings);
});

apiRouter.post('/bookings', (req, res) => {
  const parsed = BookingCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid booking request.' });
    return;
  }
  const db = loadDatabase();
  const booking = {
    id: makeId('bk'),
    ...parsed.data,
    status: 'requested' as const,
    providerConnected: false,
    createdAt: new Date().toISOString(),
  };
  db.bookings.unshift(booking);
  saveDatabase(db);
  res.status(201).json(booking);
});

apiRouter.put('/bookings/:id', (req, res) => {
  const db = loadDatabase();
  const booking = db.bookings.find((b) => b.id === req.params.id);
  if (!booking) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  const allowed = new Set(['requested', 'confirmed', 'rescheduled', 'cancelled']);
  const status = String((req.body as { status?: string }).status || '');
  if (allowed.has(status)) booking.status = status as typeof booking.status;
  saveDatabase(db);
  res.json(booking);
});

// Conversations & Human Handover
apiRouter.get('/conversations', (_req, res) => {
  res.json(loadDatabase().conversations);
});

apiRouter.get('/conversations/:id', (req, res) => {
  const conv = loadDatabase().conversations.find((c) => c.id === req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json(conv);
});

apiRouter.put('/conversations/:id/takeover', (req, res) => {
  const db = loadDatabase();
  const conv = db.conversations.find((c) => c.id === req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const { humanTakeover, assignedAgent, status } = req.body as {
    humanTakeover?: boolean;
    assignedAgent?: string;
    status?: string;
  };
  if (typeof humanTakeover === 'boolean') {
    conv.humanTakeover = humanTakeover;
    conv.status = humanTakeover ? 'human_active' : 'open';
  }
  if (typeof assignedAgent === 'string') conv.assignedAgent = assignedAgent.slice(0, 80);
  if (status && ['open', 'human_active', 'resolved', 'escalated'].includes(status)) {
    conv.status = status as typeof conv.status;
  }
  conv.updatedAt = new Date().toISOString();
  saveDatabase(db);
  res.json(conv);
});

apiRouter.post('/conversations/:id/notes', (req, res) => {
  const db = loadDatabase();
  const conv = db.conversations.find((c) => c.id === req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const text = String((req.body as { text?: string }).text || '').trim().slice(0, 1000);
  if (!text) {
    res.status(400).json({ error: 'Note text is required.' });
    return;
  }
  conv.internalNotes.push({
    id: makeId('note'),
    author: 'Nihal Thamid',
    text,
    createdAt: new Date().toISOString(),
  });
  conv.updatedAt = new Date().toISOString();
  saveDatabase(db);
  res.json(conv);
});

apiRouter.post('/conversations/:id/agent-reply', (req, res) => {
  const db = loadDatabase();
  const conv = db.conversations.find((c) => c.id === req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const content = String((req.body as { content?: string }).content || '').trim().slice(0, 2000);
  if (!content) {
    res.status(400).json({ error: 'Reply content is required.' });
    return;
  }
  conv.humanTakeover = true;
  conv.status = 'human_active';
  conv.messages.push({
    id: makeId('msg'),
    conversationId: conv.id,
    role: 'agent',
    content,
    createdAt: new Date().toISOString(),
  });
  conv.updatedAt = new Date().toISOString();
  saveDatabase(db);
  res.json(conv);
});

apiRouter.delete('/conversations/:id', (req, res) => {
  const db = loadDatabase();
  db.conversations = db.conversations.filter((c) => c.id !== req.params.id);
  saveDatabase(db);
  res.json({ ok: true });
});

// Live Streaming AI Chat Endpoint (SSE)
apiRouter.post('/chat', async (req, res) => {
  const parsed = ChatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid chat request.' });
    return;
  }
  const db = loadDatabase();
  const clientIp = req.ip || 'anon';
  if (!checkRateLimit(`chat:${clientIp}`, db.settings.rateLimitPerMinute)) {
    res.status(429).json({ error: 'Rate limit exceeded. Please wait a moment.' });
    return;
  }

  const { conversationId, botId, message, visitorName, visitorPage, sessionId, confirmAction } = parsed.data;
  const bot = db.bots.find((b) => b.id === botId) || db.bots.find((b) => b.status === 'active') || db.bots[0];
  if (!bot) {
    res.status(400).json({ error: 'No AI assistant is configured.' });
    return;
  }

  let conv = conversationId ? db.conversations.find((c) => c.id === conversationId) : undefined;
  if (!conv) {
    conv = {
      id: makeId('conv'),
      botId: bot.id,
      visitorName: visitorName || 'Website Visitor',
      visitorPage: visitorPage || '/',
      language: bot.language,
      sentiment: 'neutral',
      intent: 'general_inquiry',
      status: 'open',
      humanTakeover: false,
      internalNotes: [],
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    db.conversations.unshift(conv);
  }

  const userMsg = {
    id: makeId('msg'),
    conversationId: conv.id,
    role: 'user' as const,
    content: message,
    createdAt: new Date().toISOString(),
  };
  conv.messages.push(userMsg);
  conv.updatedAt = new Date().toISOString();

  // Simple sentiment/intent tagging
  if (/\b(urgent|broken|angry|asap|refund now)\b/i.test(message)) conv.sentiment = 'urgent';
  else if (/\b(thanks|awesome|great|perfect)\b/i.test(message)) conv.sentiment = 'positive';
  if (/\b(laptop|keyboard|monitor|buy|price|product|cart|compare)\b/i.test(message)) conv.intent = 'product_recommendation';
  else if (/\b(book|schedule|call|appointment)\b/i.test(message)) conv.intent = 'booking_request';
  else if (/\b(order|track|shipping status)\b/i.test(message)) conv.intent = 'order_lookup';
  else if (/\b(quote|agency|service|hire|email|@)\b/i.test(message)) conv.intent = 'lead_qualification';

  saveDatabase(db);

  // Set SSE headers
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');

  const emit = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  emit('meta', { conversationId: conv.id, humanTakeover: conv.humanTakeover });

  // Respect explicit human agent takeover: AI stays silent!
  if (conv.humanTakeover) {
    emit('done', {
      conversationId: conv.id,
      humanTakeover: true,
      pausedNotice: 'A human agent has taken over this conversation. Your message was delivered to their inbox.',
    });
    res.end();
    return;
  }

  try {
    const result = await runChatTurn(db, bot, {
      conversationId: conv.id,
      sessionId,
      userMessage: message,
      visitorPage,
      confirmAction,
      onDelta: (delta) => emit('delta', { text: delta }),
      onTool: (info) => emit('tool', info),
    });

    const assistantMsg = {
      id: makeId('msg'),
      conversationId: conv.id,
      role: 'assistant' as const,
      content: result.replyText,
      citations: result.citations,
      cards: result.cards,
      toolCalls: result.toolCalls,
      createdAt: new Date().toISOString(),
      tokensUsed: result.tokensIn + result.tokensOut,
      responseTimeMs: result.latencyMs,
    };
    conv.messages.push(assistantMsg);
    conv.updatedAt = new Date().toISOString();
    saveDatabase(db);

    emit('complete', {
      conversationId: conv.id,
      message: assistantMsg,
      cart: getOrCreateCart(db, sessionId),
      modelUsed: result.modelUsed,
    });
    res.end();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to generate AI response.';
    emit('error', { error: msg });
    res.end();
  }
});

// Action Registry & Audit Logs
apiRouter.get('/actions', (_req, res) => {
  const db = loadDatabase();
  res.json({ actions: db.actions, logs: db.actionLogs });
});

apiRouter.put('/actions/:name', (req, res) => {
  const db = loadDatabase();
  const action = db.actions.find((a) => a.name === req.params.name);
  if (!action) {
    res.status(404).json({ error: 'Action not found.' });
    return;
  }
  const { enabled, requireConfirmation, rateLimitPerMin } = req.body as Record<string, unknown>;
  if (typeof enabled === 'boolean') action.enabled = enabled;
  if (typeof requireConfirmation === 'boolean') action.requireConfirmation = requireConfirmation;
  if (typeof rateLimitPerMin === 'number' && rateLimitPerMin >= 1 && rateLimitPerMin <= 120) {
    action.rateLimitPerMin = Math.round(rateLimitPerMin);
  }
  saveDatabase(db);
  res.json(action);
});

// Workflows
apiRouter.get('/workflows', (_req, res) => {
  res.json(loadDatabase().workflows);
});

apiRouter.put('/workflows/:id', (req, res) => {
  const db = loadDatabase();
  const wf = db.workflows.find((w) => w.id === req.params.id);
  if (!wf) {
    res.status(404).json({ error: 'Workflow not found.' });
    return;
  }
  const { active, name, description } = req.body as Record<string, unknown>;
  if (typeof active === 'boolean') wf.active = active;
  if (typeof name === 'string') wf.name = name.slice(0, 120);
  if (typeof description === 'string') wf.description = description.slice(0, 400);
  saveDatabase(db);
  res.json(wf);
});

apiRouter.post('/workflows', (req, res) => {
  const body = req.body as Record<string, unknown>;
  const name = String(body.name || '').trim();
  if (!name) {
    res.status(400).json({ error: 'Workflow name is required.' });
    return;
  }
  const db = loadDatabase();
  const wf = {
    id: makeId('wf'),
    name,
    description: String(body.description || 'Custom automation workflow.'),
    active: true,
    trigger: String(body.trigger || 'event:custom'),
    runsCount: 0,
    nodes: [
      { id: makeId('n'), type: 'trigger' as const, title: 'Trigger event', configSummary: String(body.trigger || 'event:custom'), x: 60, y: 120 },
      { id: makeId('n'), type: 'condition' as const, title: 'Evaluate condition', configSummary: 'Confidence ≥ 0.7', x: 290, y: 120 },
      { id: makeId('n'), type: 'action' as const, title: 'Execute action', configSummary: 'Action Registry', x: 520, y: 120 },
      { id: makeId('n'), type: 'end' as const, title: 'Complete', configSummary: 'Audit log saved', x: 750, y: 120 },
    ],
  };
  db.workflows.unshift(wf);
  saveDatabase(db);
  res.status(201).json(wf);
});

apiRouter.post('/workflows/:id/test', (req, res) => {
  const db = loadDatabase();
  const wf = db.workflows.find((w) => w.id === req.params.id);
  if (!wf) {
    res.status(404).json({ error: 'Workflow not found.' });
    return;
  }
  wf.runsCount += 1;
  wf.lastRunAt = new Date().toISOString();
  db.actionLogs.unshift({
    id: makeId('act'),
    actionName: 'workflow_test',
    status: 'executed',
    inputSummary: `Workflow: ${wf.name}`,
    resultSummary: `Validated ${wf.nodes.length} nodes (${wf.trigger})`,
    durationMs: 24,
    createdAt: new Date().toISOString(),
  });
  saveDatabase(db);
  res.json(wf);
});

// Integrations
apiRouter.get('/integrations', (_req, res) => {
  res.json(loadDatabase().integrations);
});

apiRouter.put('/integrations/:id', (req, res) => {
  const db = loadDatabase();
  const item = db.integrations.find((i) => i.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Integration not found.' });
    return;
  }
  const { webhookUrl, status } = req.body as { webhookUrl?: string; status?: string };
  if (typeof webhookUrl === 'string' && webhookUrl.trim()) {
    const check = validateExternalUrl(webhookUrl.trim());
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    item.webhookUrl = check.url.toString();
    item.status = 'connected';
    item.lastSyncAt = new Date().toISOString();
  } else if (webhookUrl === '') {
    item.webhookUrl = undefined;
    item.status = 'not_configured';
  }
  if (status && ['connected', 'not_configured', 'error'].includes(status)) {
    item.status = status as typeof item.status;
  }
  saveDatabase(db);
  res.json(item);
});

apiRouter.post('/integrations/:id/test-webhook', async (req, res) => {
  const db = loadDatabase();
  const item = db.integrations.find((i) => i.id === req.params.id);
  if (!item || !item.webhookUrl) {
    res.status(400).json({ error: 'Configure a public HTTPS webhook URL first.' });
    return;
  }
  const check = validateExternalUrl(item.webhookUrl);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }
  const payload = JSON.stringify({ event: 'nexora.ping', integration: item.id, sentAt: new Date().toISOString() });
  const { signature, timestamp } = signWebhookPayload(payload);
  try {
    const resp = await fetch(check.url.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Nexora-Signature': signature,
        'X-Nexora-Timestamp': timestamp,
      },
      body: payload,
      redirect: 'manual',
      signal: AbortSignal.timeout(6000),
    });
    if (resp.status >= 300 && resp.status < 400) {
      res.status(400).json({ error: 'Webhook redirects are blocked. Use the direct HTTPS destination URL.' });
      return;
    }
    item.lastSyncAt = new Date().toISOString();
    saveDatabase(db);
    res.json({ ok: resp.ok, status: resp.status });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Webhook test failed.' });
  }
});

// Widget Design Studio Settings
apiRouter.get('/widget-settings', (_req, res) => {
  res.json(loadDatabase().widgetSettings);
});

apiRouter.put('/widget-settings', (req, res) => {
  const db = loadDatabase();
  const body = req.body as Record<string, unknown>;
  const safeCustomCss = typeof body.customCss === 'string' ? validateSafeCss(body.customCss) : db.widgetSettings.customCss;
  db.widgetSettings = {
    ...db.widgetSettings,
    ...(typeof body.brandName === 'string' ? { brandName: body.brandName.slice(0, 60) } : {}),
    ...(typeof body.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.primaryColor) ? { primaryColor: body.primaryColor } : {}),
    ...(typeof body.secondaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.secondaryColor) ? { secondaryColor: body.secondaryColor } : {}),
    ...(body.fontSize === 'sm' || body.fontSize === 'md' || body.fontSize === 'lg' ? { fontSize: body.fontSize } : {}),
    ...(body.borderRadius === 'sharp' || body.borderRadius === 'rounded' || body.borderRadius === 'soft' ? { borderRadius: body.borderRadius } : {}),
    ...(body.launcherPosition === 'bottom-right' || body.launcherPosition === 'bottom-left' ? { launcherPosition: body.launcherPosition } : {}),
    ...(body.headerStyle === 'solid' || body.headerStyle === 'minimal' || body.headerStyle === 'gradient' ? { headerStyle: body.headerStyle } : {}),
    ...(body.bubbleStyle === 'filled' || body.bubbleStyle === 'outlined' ? { bubbleStyle: body.bubbleStyle } : {}),
    ...(body.themeMode === 'light' || body.themeMode === 'dark' || body.themeMode === 'auto' ? { themeMode: body.themeMode } : {}),
    ...(body.animationPreset === 'subtle' || body.animationPreset === 'spring' || body.animationPreset === 'none' ? { animationPreset: body.animationPreset } : {}),
    ...(typeof body.welcomeTitle === 'string' ? { welcomeTitle: body.welcomeTitle.slice(0, 120) } : {}),
    ...(typeof body.welcomeSubtitle === 'string' ? { welcomeSubtitle: body.welcomeSubtitle.slice(0, 220) } : {}),
    ...(typeof body.enableVoiceInput === 'boolean' ? { enableVoiceInput: body.enableVoiceInput } : {}),
    ...(typeof body.enableTTS === 'boolean' ? { enableTTS: body.enableTTS } : {}),
    ...(typeof body.enableSoundEffects === 'boolean' ? { enableSoundEffects: body.enableSoundEffects } : {}),
    ...(Array.isArray(body.suggestedPrompts) ? { suggestedPrompts: body.suggestedPrompts.slice(0, 6).map((p) => String(p).slice(0, 140)) } : {}),
    customCss: safeCustomCss,
  };
  saveDatabase(db);
  res.json(db.widgetSettings);
});

// Platform Settings
apiRouter.get('/settings', (_req, res) => {
  res.json(loadDatabase().settings);
});

apiRouter.put('/settings', (req, res) => {
  const db = loadDatabase();
  const body = req.body as Record<string, unknown>;
  if (body.operatingMode === 'byok' || body.operatingMode === 'managed') db.settings.operatingMode = body.operatingMode;
  if (['free', 'starter', 'growth', 'pro', 'agency'].includes(String(body.activePlan))) {
    db.settings.activePlan = body.activePlan as typeof db.settings.activePlan;
  }
  if (typeof body.siteName === 'string') db.settings.siteName = body.siteName.slice(0, 100);
  if (typeof body.siteUrl === 'string') db.settings.siteUrl = body.siteUrl.slice(0, 200);
  if (typeof body.retentionDays === 'number' && body.retentionDays >= 7 && body.retentionDays <= 3650) {
    db.settings.retentionDays = Math.round(body.retentionDays);
  }
  if (typeof body.attributionWindowDays === 'number' && body.attributionWindowDays >= 1 && body.attributionWindowDays <= 90) {
    db.settings.attributionWindowDays = Math.round(body.attributionWindowDays);
  }
  if (typeof body.consentRequired === 'boolean') db.settings.consentRequired = body.consentRequired;
  if (typeof body.enableAuditLogging === 'boolean') db.settings.enableAuditLogging = body.enableAuditLogging;
  if (typeof body.uninstallDeleteData === 'boolean') db.settings.uninstallDeleteData = body.uninstallDeleteData;
  if (typeof body.rateLimitPerMinute === 'number' && body.rateLimitPerMinute >= 5 && body.rateLimitPerMinute <= 300) {
    db.settings.rateLimitPerMinute = Math.round(body.rateLimitPerMinute);
  }
  saveDatabase(db);
  res.json(db.settings);
});

// Analytics
apiRouter.get('/analytics', (_req, res) => {
  res.json(computeAnalytics(loadDatabase()));
});

// WordPress Plugin File Browser & Real ZIP Export
apiRouter.get('/plugin/files', (_req, res) => {
  const files = collectFilesRecursive(PLUGIN_DIR);
  res.json({ root: 'nexora-ai-chatbot', files });
});

apiRouter.get('/plugin/file', (req, res) => {
  const relPath = String(req.query.path || '');
  const resolved = resolveSafeSubpath(PLUGIN_DIR, relPath);
  if (!resolved || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.status(404).json({ error: 'Plugin file not found.' });
    return;
  }
  const content = fs.readFileSync(resolved, 'utf-8');
  res.json({ path: relPath, content });
});

apiRouter.get('/plugin/download', (_req, res) => {
  if (!fs.existsSync(PLUGIN_DIR)) {
    res.status(404).json({ error: 'Plugin directory not found.' });
    return;
  }
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="nexora-ai-chatbot.zip"');
  const archive = new ZipArchive({ zlib: { level: 9 } });
  archive.on('error', (err) => {
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    } else {
      res.end();
    }
  });
  archive.pipe(res);
  archive.directory(PLUGIN_DIR, 'nexora-ai-chatbot');
  void archive.finalize();
});
