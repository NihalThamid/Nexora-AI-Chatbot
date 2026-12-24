import fs from 'fs';
import path from 'path';
import { hashContent, makeId } from './security.ts';
import type {
  ActionDefinition,
  CartState,
  KnowledgeChunk,
  KnowledgeSource,
  NexoraDatabase,
  ProductRecord,
} from './types.ts';

function getDataDir(): string {
  return process.env.NEXORA_DATA_DIR
    ? path.resolve(process.env.NEXORA_DATA_DIR)
    : path.resolve(process.cwd(), 'data');
}

function getDbPath(): string {
  return path.join(getDataDir(), 'nexora-db.json');
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'your', 'about',
  'what', 'when', 'where', 'which', 'will', 'into', 'our', 'are', 'you', 'can',
  'how', 'does', 'need', 'want', 'they', 'their', 'been', 'more', 'some', 'such',
  'only', 'also', 'than', 'then', 'them', 'just', 'like', 'very', 'over', 'most',
]);

export function extractKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s$-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  return Array.from(new Set(words)).slice(0, 60);
}

export function chunkContent(
  source: Pick<KnowledgeSource, 'id' | 'title' | 'url' | 'content' | 'orgId'>
): KnowledgeChunk[] {
  const clean = source.content.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  const paragraphs = clean.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks: KnowledgeChunk[] = [];
  let buffer = '';

  const flush = () => {
    const trimmed = buffer.trim();
    if (!trimmed) return;
    chunks.push({
      id: makeId('chk'),
      sourceId: source.id,
      sourceTitle: source.title,
      sourceUrl: source.url,
      content: trimmed,
      tokenEstimate: Math.ceil(trimmed.length / 4),
      keywords: extractKeywords(`${source.title} ${trimmed}`),
      orgId: source.orgId,
      createdAt: new Date().toISOString(),
    });
    buffer = '';
  };

  for (const para of paragraphs) {
    if (buffer.length + para.length > 680 && buffer.length > 0) {
      flush();
    }
    buffer += (buffer ? '\n\n' : '') + para;
  }
  flush();

  if (chunks.length === 0) {
    chunks.push({
      id: makeId('chk'),
      sourceId: source.id,
      sourceTitle: source.title,
      sourceUrl: source.url,
      content: clean.slice(0, 680),
      tokenEstimate: Math.ceil(Math.min(clean.length, 680) / 4),
      keywords: extractKeywords(`${source.title} ${clean}`),
      orgId: source.orgId,
      createdAt: new Date().toISOString(),
    });
  }
  return chunks;
}

export function defaultActions(): ActionDefinition[] {
  return [
    {
      name: 'search_products',
      label: 'Search Products',
      description: 'Search the WooCommerce product catalog by keyword, category, budget, or stock status.',
      category: 'commerce',
      enabled: true,
      requireConfirmation: false,
      rateLimitPerMin: 30,
    },
    {
      name: 'get_product_details',
      label: 'Get Product Details',
      description: 'Retrieve verified price, specs, variations, and stock count for a specific product.',
      category: 'commerce',
      enabled: true,
      requireConfirmation: false,
      rateLimitPerMin: 30,
    },
    {
      name: 'compare_products',
      label: 'Compare Products',
      description: 'Compare 2–3 WooCommerce products side by side across price, specs, and availability.',
      category: 'commerce',
      enabled: true,
      requireConfirmation: false,
      rateLimitPerMin: 20,
    },
    {
      name: 'add_to_cart',
      label: 'Add to Cart',
      description: 'Add a verified in-stock product to the customer session cart with quantity validation.',
      category: 'commerce',
      enabled: true,
      requireConfirmation: false,
      rateLimitPerMin: 15,
    },
    {
      name: 'search_services',
      label: 'Search Services',
      description: 'Search agency, consulting, or booking services with pricing tiers and deliverables.',
      category: 'booking',
      enabled: true,
      requireConfirmation: false,
      rateLimitPerMin: 25,
    },
    {
      name: 'create_lead',
      label: 'Create Lead',
      description: 'Capture and score a qualified visitor lead with explicit consent metadata.',
      category: 'leads',
      enabled: true,
      requireConfirmation: false,
      rateLimitPerMin: 10,
    },
    {
      name: 'check_availability',
      label: 'Check Availability',
      description: 'Check open consultation or appointment slots for a given date.',
      category: 'booking',
      enabled: true,
      requireConfirmation: false,
      rateLimitPerMin: 20,
    },
    {
      name: 'create_booking_request',
      label: 'Create Booking Request',
      description: 'Submit an appointment request (marked as requested until provider confirms).',
      category: 'booking',
      enabled: true,
      requireConfirmation: true,
      rateLimitPerMin: 8,
    },
    {
      name: 'lookup_order',
      label: 'Lookup Order',
      description: 'Verify order number and customer email before returning order shipping details.',
      category: 'orders',
      enabled: true,
      requireConfirmation: false,
      rateLimitPerMin: 10,
    },
    {
      name: 'send_webhook',
      label: 'Send Webhook',
      description: 'Dispatch an HMAC-signed JSON payload to a configured external automation URL.',
      category: 'automation',
      enabled: true,
      requireConfirmation: true,
      rateLimitPerMin: 10,
    },
  ];
}

export function createSeedDatabase(withDemoData = true): NexoraDatabase {
  const now = new Date();
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000).toISOString();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86400_000).toISOString();

  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);

  const knowledgeSources: KnowledgeSource[] = withDemoData
    ? [
        {
          id: 'ks_shipping',
          title: 'Shipping & Delivery Policy',
          type: 'page',
          url: 'https://demo-store.example/shipping-policy',
          contentHash: hashContent('shipping policy standard express free over 150'),
          chunkCount: 0,
          status: 'indexed',
          lastSyncedAt: hoursAgo(3),
          schedule: 'daily',
          isDemo: true,
          content: `Standard Shipping takes 3–5 business days and is $9.95 on orders under $150, or free on all orders over $150.\n\nExpress Shipping takes 1–2 business days for $24.95. Orders placed before 2:00 PM EST ship the same business day.\n\nInternational shipping is available to Canada, the UK, Germany, and Bangladesh with tracked courier delivery in 6–10 business days.`,
        },
        {
          id: 'ks_returns',
          title: 'Returns, Warranty & Refund Policy',
          type: 'page',
          url: 'https://demo-store.example/returns',
          contentHash: hashContent('returns warranty 30 day money back 2 year hardware'),
          chunkCount: 0,
          status: 'indexed',
          lastSyncedAt: hoursAgo(6),
          schedule: 'weekly',
          isDemo: true,
          content: `Customers can return unopened or gently used items within 30 days of delivery for a full refund to the original payment method.\n\nAll laptops and studio monitors include a 2-year limited hardware warranty covering manufacturing defects. Mechanical keyboards carry a 1-year switch warranty.\n\nRefunds are processed within 3–5 business days after the returned item passes warehouse inspection. Return shipping is free for defective items.`,
        },
        {
          id: 'ks_services',
          title: 'WordPress & WooCommerce Services Guide',
          type: 'pdf',
          fileName: 'nexora-services-2026.pdf',
          contentHash: hashContent('services wordpress woocommerce migration performance'),
          chunkCount: 0,
          status: 'indexed',
          lastSyncedAt: daysAgo(1),
          schedule: 'manual',
          isDemo: true,
          content: `Our team offers custom WooCommerce store builds, WordPress performance optimization, Elementor to Gutenberg migrations, and AI sales assistant onboarding.\n\nWooCommerce Store Setup starts at $1,200 (2–3 weeks). AI Assistant Onboarding & RAG Training starts at $450 (3–5 days). Performance Audit & Core Web Vitals Tuning starts at $650 (1 week).\n\nAll engagements include a 30-day post-launch support window and full documentation.`,
        },
      ]
    : [];

  const knowledgeChunks: KnowledgeChunk[] = [];
  for (const src of knowledgeSources) {
    const built = chunkContent(src);
    src.chunkCount = built.length;
    knowledgeChunks.push(...built);
  }

  const products: ProductRecord[] = withDemoData
    ? [
        {
          id: 'prod_nx_air_14',
          sku: 'NX-LAP-14',
          name: 'DevBook Air 14 (Programming Edition)',
          category: 'Laptops',
          price: 779,
          currency: 'USD',
          stockStatus: 'in_stock',
          stockQty: 14,
          shortDescription: 'Lightweight 14-inch aluminum developer laptop with 16GB RAM, 512GB NVMe SSD, and 14-hour battery life.',
          specs: {
            CPU: '8-Core ARM/x64 Hybrid 3.4GHz',
            RAM: '16GB LPDDR5',
            Storage: '512GB NVMe PCIe 4.0',
            Display: '14" 2560x1600 IPS 100% sRGB',
            Battery: '14 hours',
            Weight: '1.28 kg',
          },
          variations: ['Space Gray · 16GB/512GB', 'Silver · 16GB/512GB'],
          imageUrl: '/src/assets/images/product_laptop_pro_1798065914157.jpg',
          url: 'https://demo-store.example/products/devbook-air-14',
          rating: 4.8,
          isDemo: true,
        },
        {
          id: 'prod_nx_pro_16',
          sku: 'NX-LAP-16',
          name: 'StudioBook Pro 16 Workstation',
          category: 'Laptops',
          price: 1399,
          salePrice: 1299,
          currency: 'USD',
          stockStatus: 'in_stock',
          stockQty: 6,
          shortDescription: 'High-output workstation laptop engineered for Docker clusters, video editing, and local AI workflows.',
          specs: {
            CPU: '12-Core Performance 4.2GHz',
            RAM: '32GB Unified Memory',
            Storage: '1TB NVMe PCIe 4.0',
            Display: '16" 3072x1920 120Hz Mini-LED',
            Battery: '16 hours',
            Weight: '1.85 kg',
          },
          variations: ['Graphite · 32GB/1TB', 'Silver · 32GB/1TB'],
          imageUrl: '/src/assets/images/product_laptop_pro_1798065914157.jpg',
          url: 'https://demo-store.example/products/studiobook-pro-16',
          rating: 4.9,
          isDemo: true,
        },
        {
          id: 'prod_nx_kb_75',
          sku: 'NX-KBD-75',
          name: 'KeyCraft 75% Wireless Mechanical Keyboard',
          category: 'Accessories',
          price: 149,
          currency: 'USD',
          stockStatus: 'in_stock',
          stockQty: 28,
          shortDescription: 'Tri-mode wireless mechanical keyboard with gasket mount, hot-swappable tactile switches, and PBT keycaps.',
          specs: {
            Layout: '75% Compact (81 keys)',
            Switches: 'Tactile Lavender (Hot-swap)',
            Connectivity: 'USB-C / 2.4GHz / Bluetooth 5.2',
            Battery: '4000mAh (~3 weeks)',
          },
          variations: ['Charcoal + Cream', 'Slate + Lavender'],
          imageUrl: '/src/assets/images/product_keyboard_mech_1798065915251.jpg',
          url: 'https://demo-store.example/products/keycraft-75-wireless',
          rating: 4.7,
          isDemo: true,
        },
        {
          id: 'prod_nx_mon_34',
          sku: 'NX-MON-34',
          name: 'LuminaView 34" 4K Ultrawide Monitor',
          category: 'Monitors',
          price: 689,
          salePrice: 649,
          currency: 'USD',
          stockStatus: 'low_stock',
          stockQty: 3,
          shortDescription: 'Frameless color-calibrated 34-inch studio monitor with 90W USB-C single-cable laptop charging.',
          specs: {
            Resolution: '3440x1440 WQHD IPS',
            RefreshRate: '100Hz',
            Color: '99% sRGB / 95% DCI-P3',
            PowerDelivery: '90W USB-C',
          },
          variations: ['Brushed Silver Stand'],
          imageUrl: '/src/assets/images/product_monitor_4k_1798065916563.jpg',
          url: 'https://demo-store.example/products/luminaview-34-ultrawide',
          rating: 4.8,
          isDemo: true,
        },
        {
          id: 'prod_nx_core_13',
          sku: 'NX-LAP-13',
          name: 'CodeLite 13 Compact Laptop',
          category: 'Laptops',
          price: 629,
          currency: 'USD',
          stockStatus: 'in_stock',
          stockQty: 19,
          shortDescription: 'Portable 13-inch coding laptop under $650 with backlit keyboard, 16GB RAM, and Linux/Windows compatibility.',
          specs: {
            CPU: '6-Core 3.0GHz',
            RAM: '16GB DDR5',
            Storage: '256GB NVMe SSD',
            Display: '13.3" 1920x1200 Matte IPS',
            Battery: '11 hours',
            Weight: '1.12 kg',
          },
          variations: ['Matte Silver · 16GB/256GB'],
          imageUrl: '/src/assets/images/product_laptop_pro_1798065914157.jpg',
          url: 'https://demo-store.example/products/codelite-13',
          rating: 4.5,
          isDemo: true,
        },
      ]
    : [];

  return {
    bots: [
      {
        id: 'bot_sales_default',
        name: 'Nexora Sales Agent',
        role: 'AI Commerce & Lead Specialist',
        description: 'Handles WooCommerce product discovery, side-by-side comparisons, cart assistance, order lookups, and lead qualification.',
        status: 'active',
        provider: 'gemini',
        model: 'gemini-helium',
        thinkingLevel: 'low',
        maxLengthStyle: 'balanced',
        systemPrompt:
          'You are Nexora, the AI sales and support assistant for a WordPress and WooCommerce website. Prioritize verified store knowledge and tool outputs over assumptions. Never invent product prices, discounts, stock status, order records, or confirmed bookings. If information is missing from the catalog or knowledge base, clearly say you do not have that detail yet and offer to create a lead or escalate to a human agent. Be concise, trustworthy, and helpful.',
        greeting: 'Welcome! I can help you compare products, check shipping & warranties, look up an order, or book a consultation.',
        language: 'en',
        autoDetectLanguage: true,
        enabledTools: defaultActions().map((a) => a.name),
        enableCommerce: true,
        enableLeadCapture: true,
        enableBooking: true,
        requireKnowledgeGrounding: true,
        createdAt: daysAgo(14),
        updatedAt: hoursAgo(2),
      },
      {
        id: 'bot_agency_leads',
        name: 'Client Discovery Bot',
        role: 'Agency Qualification Assistant',
        description: 'Qualifies service inquiries, collects project budgets, and schedules discovery consultations.',
        status: 'paused',
        provider: 'gemini',
        model: 'gemini-3.5-flash-lite',
        thinkingLevel: 'minimal',
        maxLengthStyle: 'concise',
        systemPrompt:
          'You are a concise consultation coordinator. Ask 1–2 qualifying questions about scope and budget, match visitors to verified services using search_services, and capture consented leads with create_lead.',
        greeting: 'Looking for WordPress or WooCommerce help? Tell me about your project and target timeline.',
        language: 'en',
        autoDetectLanguage: true,
        enabledTools: ['search_services', 'create_lead', 'check_availability', 'create_booking_request'],
        enableCommerce: false,
        enableLeadCapture: true,
        enableBooking: true,
        requireKnowledgeGrounding: true,
        createdAt: daysAgo(7),
        updatedAt: daysAgo(1),
      },
    ],
    providers: [
      {
        id: 'gemini',
        name: 'Google Gemini',
        mode: 'managed',
        selectedModel: 'gemini-helium',
        availableModels: ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'],
        enabled: true,
        isFallback: false,
        serverConfigured: geminiConfigured,
        envHint: 'GEMINI_API_KEY (configured server-side via environment)',
        lastTestStatus: geminiConfigured ? 'untested' : 'error',
        notes: 'Primary server-side adapter using @google/genai Interactions API with streaming and function calling.',
      },
      {
        id: 'openai',
        name: 'OpenAI',
        mode: 'byok',
        selectedModel: 'gpt-4o-mini',
        availableModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
        enabled: false,
        isFallback: true,
        serverConfigured: Boolean(process.env.OPENAI_API_KEY),
        envHint: 'OPENAI_API_KEY (configure in WordPress wp-config.php or server env)',
        lastTestStatus: 'untested',
        notes: 'BYOK provider adapter ready inside the WordPress plugin (includes/class-nexora-ai-engine.php).',
      },
      {
        id: 'anthropic',
        name: 'Anthropic Claude',
        mode: 'byok',
        selectedModel: 'claude-3-5-sonnet-latest',
        availableModels: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest'],
        enabled: false,
        isFallback: false,
        serverConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
        envHint: 'ANTHROPIC_API_KEY (configure in WordPress wp-config.php or server env)',
        lastTestStatus: 'untested',
        notes: 'BYOK provider adapter with tool-use schema mapping.',
      },
      {
        id: 'openai_compatible',
        name: 'OpenAI-Compatible Endpoint',
        mode: 'byok',
        selectedModel: 'custom-model',
        availableModels: ['custom-model'],
        enabled: false,
        isFallback: false,
        serverConfigured: Boolean(process.env.OPENAI_COMPAT_BASE_URL),
        envHint: 'OPENAI_COMPAT_BASE_URL + OPENAI_COMPAT_API_KEY (server env)',
        lastTestStatus: 'untested',
        notes: 'Connect self-hosted vLLM, Ollama gateway, or Azure-compatible REST endpoints.',
      },
    ],
    knowledgeSources,
    knowledgeChunks,
    products,
    services: withDemoData
      ? [
          {
            id: 'srv_wc_build',
            name: 'WooCommerce Store Build',
            category: 'Development',
            startingPrice: 1200,
            currency: 'USD',
            duration: '2–3 weeks',
            summary: 'Custom high-converting WooCommerce storefront with theme tuning, checkout optimization, and payment setup.',
            deliverables: ['Responsive store layout', 'Product & variation import', 'Checkout & shipping setup', '30-day support'],
            available: true,
            isDemo: true,
          },
          {
            id: 'srv_ai_onboard',
            name: 'Nexora AI Onboarding & RAG Setup',
            category: 'AI Automation',
            startingPrice: 450,
            currency: 'USD',
            duration: '3–5 days',
            summary: 'Full knowledge base ingestion, WooCommerce sync, prompt guardrails, and CRM webhook automation.',
            deliverables: ['Sitemap & PDF indexing', 'Action Registry rules', 'Design Studio branding', 'QA testing'],
            available: true,
            isDemo: true,
          },
          {
            id: 'srv_perf_audit',
            name: 'WordPress Performance & Security Audit',
            category: 'Optimization',
            startingPrice: 650,
            currency: 'USD',
            duration: '1 week',
            summary: 'Core Web Vitals tuning, database indexing review, caching compatibility, and security hardening.',
            deliverables: ['Lighthouse report', 'SQL query review', 'Plugin conflict test', 'Hardening checklist'],
            available: true,
            isDemo: true,
          },
        ]
      : [],
    carts: {},
    orders: withDemoData
      ? [
          {
            id: 'ord_1042',
            orderNumber: 'NX-1042',
            customerName: 'Amina Rahman',
            customerEmail: 'amina@example.com',
            status: 'shipped',
            total: 928,
            currency: 'USD',
            items: [
              { name: 'DevBook Air 14 (Programming Edition)', quantity: 1, price: 779 },
              { name: 'KeyCraft 75% Wireless Mechanical Keyboard', quantity: 1, price: 149 },
            ],
            carrier: 'DHL Express',
            trackingCode: 'DHL-88412904',
            shippingCity: 'Berlin',
            placedAt: daysAgo(2),
            aiAttributed: true,
            isDemo: true,
          },
          {
            id: 'ord_1043',
            orderNumber: 'NX-1043',
            customerName: 'David Chen',
            customerEmail: 'david@example.com',
            status: 'processing',
            total: 649,
            currency: 'USD',
            items: [{ name: 'LuminaView 34" 4K Ultrawide Monitor', quantity: 1, price: 649 }],
            shippingCity: 'Toronto',
            placedAt: hoursAgo(11),
            aiAttributed: false,
            isDemo: true,
          },
        ]
      : [],
    leads: withDemoData
      ? [
          {
            id: 'lead_1',
            name: 'Hannah Lindqvist',
            email: 'hannah@nordicgear.example',
            company: 'NordicGear AB',
            serviceInterest: 'WooCommerce Store Build',
            budgetRange: '$1,500 – $3,000',
            score: 88,
            category: 'hot',
            status: 'qualified',
            source: 'AI Sales Agent · /services',
            consentGranted: true,
            notes: 'Needs 180 SKU migration and German/English chatbot widget.',
            createdAt: hoursAgo(5),
            isDemo: true,
          },
          {
            id: 'lead_2',
            name: 'Rafiul Karim',
            email: 'rafiul@craftstudio.example',
            company: 'CraftStudio',
            serviceInterest: 'Nexora AI Onboarding & RAG Setup',
            budgetRange: '$450 – $800',
            score: 74,
            category: 'warm',
            status: 'new',
            source: 'AI Sales Agent · /pricing',
            consentGranted: true,
            notes: 'Asked about Bengali language auto-detection and FluentCRM webhook.',
            createdAt: daysAgo(1),
            isDemo: true,
          },
        ]
      : [],
    bookings: withDemoData
      ? [
          {
            id: 'bk_1',
            customerName: 'Martin Weber',
            customerEmail: 'martin@weber-agency.example',
            serviceName: 'Nexora AI Onboarding & RAG Setup',
            requestedDate: '2026-12-28',
            requestedTime: '14:00',
            timezone: 'CET',
            status: 'requested',
            providerConnected: false,
            notes: 'Wants to review Elementor and Kadence compatibility.',
            createdAt: hoursAgo(8),
            isDemo: true,
          },
        ]
      : [],
    conversations: withDemoData
      ? [
          {
            id: 'conv_demo_1',
            botId: 'bot_sales_default',
            visitorName: 'Amina Rahman',
            visitorEmail: 'amina@example.com',
            visitorPage: '/shop/laptops',
            language: 'en',
            sentiment: 'positive',
            intent: 'product_recommendation',
            status: 'resolved',
            humanTakeover: false,
            internalNotes: [],
            aiAttributedCartValue: 928,
            createdAt: hoursAgo(14),
            updatedAt: hoursAgo(13),
            isDemo: true,
            messages: [
              {
                id: 'msg_d1_1',
                conversationId: 'conv_demo_1',
                role: 'user',
                content: 'I need a laptop for programming under $800.',
                createdAt: hoursAgo(14),
              },
              {
                id: 'msg_d1_2',
                conversationId: 'conv_demo_1',
                role: 'assistant',
                content: 'I found two in-stock laptops under $800 suited for development: **DevBook Air 14 ($779)** with a 14" 2560x1600 display, 16GB RAM, and 512GB NVMe SSD, and **CodeLite 13 ($629)** for a lighter budget option. Would you like me to compare them or add one to your cart?',
                toolCalls: [{ name: 'search_products', status: 'success', summary: 'Found 2 laptops ≤ $800' }],
                createdAt: hoursAgo(14),
                tokensUsed: 184,
                responseTimeMs: 740,
              },
            ],
          },
          {
            id: 'conv_demo_2',
            botId: 'bot_sales_default',
            visitorName: 'Hannah Lindqvist',
            visitorEmail: 'hannah@nordicgear.example',
            visitorPage: '/services',
            language: 'en',
            sentiment: 'neutral',
            intent: 'lead_qualification',
            status: 'escalated',
            humanTakeover: false,
            internalNotes: [
              {
                id: 'note_1',
                author: 'Nihal Thamid',
                text: 'Follow up with agency multisite proposal.',
                createdAt: hoursAgo(4),
              },
            ],
            createdAt: hoursAgo(5),
            updatedAt: hoursAgo(4),
            isDemo: true,
            messages: [
              {
                id: 'msg_d2_1',
                conversationId: 'conv_demo_2',
                role: 'user',
                content: 'Do you offer custom WooCommerce builds with multilingual chat?',
                createdAt: hoursAgo(5),
              },
              {
                id: 'msg_d2_2',
                conversationId: 'conv_demo_2',
                role: 'assistant',
                content: 'Yes — our WooCommerce Store Build starts at $1,200 (2–3 weeks), and Nexora supports automatic language detection including English, Bengali, and German. I have captured your inquiry so our team can reach out.',
                citations: [{ sourceTitle: 'WordPress & WooCommerce Services Guide' }],
                toolCalls: [{ name: 'create_lead', status: 'success', summary: 'Lead saved (score 88)' }],
                createdAt: hoursAgo(5),
                tokensUsed: 210,
                responseTimeMs: 820,
              },
            ],
          },
        ]
      : [],
    actions: defaultActions(),
    actionLogs: withDemoData
      ? [
          {
            id: 'act_1',
            actionName: 'search_products',
            conversationId: 'conv_demo_1',
            status: 'executed',
            inputSummary: 'category="Laptops", maxPrice=800',
            resultSummary: 'Returned 2 verified products (NX-LAP-14, NX-LAP-13)',
            durationMs: 42,
            createdAt: hoursAgo(14),
            isDemo: true,
          },
          {
            id: 'act_2',
            actionName: 'create_lead',
            conversationId: 'conv_demo_2',
            status: 'executed',
            inputSummary: 'hannah@nordicgear.example · WooCommerce Store Build',
            resultSummary: 'Lead created with score 88 (hot)',
            durationMs: 18,
            createdAt: hoursAgo(5),
            isDemo: true,
          },
        ]
      : [],
    workflows: withDemoData
      ? [
          {
            id: 'wf_lead_crm',
            name: 'Service Inquiry to CRM Webhook',
            description: 'Qualifies visitor service inquiries, saves consented leads, and posts HMAC-signed events to n8n or CRM.',
            active: true,
            trigger: 'intent:service_inquiry',
            runsCount: 12,
            lastRunAt: hoursAgo(5),
            isDemo: true,
            nodes: [
              { id: 'n1', type: 'trigger', title: 'Visitor asks about service', configSummary: 'On user message', x: 60, y: 120 },
              { id: 'n2', type: 'intent', title: 'Classify buying intent', configSummary: 'Confidence ≥ 0.72', x: 280, y: 120 },
              { id: 'n3', type: 'action', title: 'Create qualified lead', configSummary: 'create_lead tool', x: 500, y: 120 },
              { id: 'n4', type: 'webhook', title: 'Send signed webhook', configSummary: 'HMAC-SHA256 → CRM', x: 720, y: 120 },
              { id: 'n5', type: 'end', title: 'Confirm follow-up', configSummary: 'Reply in widget', x: 940, y: 120 },
            ],
          },
          {
            id: 'wf_oos_alt',
            name: 'Out-of-Stock Alternative Finder',
            description: 'Detects unavailable WooCommerce products and recommends in-stock alternatives within the same budget.',
            active: true,
            trigger: 'event:stock_unavailable',
            runsCount: 5,
            lastRunAt: daysAgo(1),
            isDemo: true,
            nodes: [
              { id: 'n1', type: 'trigger', title: 'Product out of stock', configSummary: 'WooCommerce stock == 0', x: 60, y: 120 },
              { id: 'n2', type: 'condition', title: 'Check same category', configSummary: 'price <= budget * 1.15', x: 290, y: 120 },
              { id: 'n3', type: 'action', title: 'Compare alternatives', configSummary: 'compare_products', x: 520, y: 120 },
              { id: 'n4', type: 'end', title: 'Present product cards', configSummary: 'Interactive carousel', x: 750, y: 120 },
            ],
          },
          {
            id: 'wf_gap_alert',
            name: 'Knowledge Gap Capture',
            description: 'Logs unanswered visitor questions so administrators can add verified documentation sources.',
            active: true,
            trigger: 'event:unanswered_query',
            runsCount: 3,
            lastRunAt: daysAgo(2),
            isDemo: true,
            nodes: [
              { id: 'n1', type: 'trigger', title: 'Insufficient KB match', configSummary: 'Top similarity < 0.2', x: 60, y: 120 },
              { id: 'n2', type: 'action', title: 'Record knowledge gap', configSummary: 'wp_nexora_events', x: 300, y: 120 },
              { id: 'n3', type: 'delay', title: 'Digest window', configSummary: 'Wait 1 hour', x: 540, y: 120 },
              { id: 'n4', type: 'end', title: 'Notify admin', configSummary: 'Show in inbox', x: 760, y: 120 },
            ],
          },
        ]
      : [],
    integrations: [
      {
        id: 'woocommerce',
        name: 'WooCommerce',
        category: 'ecommerce',
        status: withDemoData ? 'connected' : 'not_configured',
        description: 'Automatic catalog sync, real-time stock checks, variation filtering, and safe cart session actions.',
        lastSyncAt: withDemoData ? hoursAgo(1) : undefined,
        docsNote: 'Detected automatically in WordPress via class_exists("WooCommerce").',
      },
      {
        id: 'hubspot',
        name: 'HubSpot CRM',
        category: 'crm',
        status: 'not_configured',
        description: 'Sync qualified leads, scores, and conversation summaries into HubSpot Contacts.',
        docsNote: 'Requires server-side HubSpot Private App token via WP constant or env var.',
      },
      {
        id: 'gohighlevel',
        name: 'GoHighLevel',
        category: 'crm',
        status: 'not_configured',
        description: 'Push pipeline opportunities and booking requests to GoHighLevel locations.',
        docsNote: 'Configure signed inbound webhook URL to activate.',
      },
      {
        id: 'fluentcrm',
        name: 'FluentCRM',
        category: 'crm',
        status: 'not_configured',
        description: 'Native WordPress list tagging and automated email follow-up sequences.',
        docsNote: 'Uses FluentCRM PHP API when plugin is active on the same WordPress site.',
      },
      {
        id: 'n8n_make',
        name: 'n8n / Make Webhooks',
        category: 'automation',
        status: 'not_configured',
        description: 'Emit HMAC-SHA256 signed events for custom multi-step automations.',
        docsNote: 'Accepts public HTTPS webhook endpoints only (private IPs blocked).',
      },
      {
        id: 'cal_booking',
        name: 'Calendar & Booking Connector',
        category: 'booking',
        status: 'not_configured',
        description: 'Real-time availability verification before confirming appointments.',
        docsNote: 'Requests remain "requested" until an external calendar provider confirms.',
      },
      {
        id: 'wp_builders',
        name: 'Elementor / Gutenberg / Divi',
        category: 'builder',
        status: 'connected',
        description: 'Isolated Shadow DOM widget prevents CSS/JS conflicts across major page builders.',
        lastSyncAt: hoursAgo(2),
        docsNote: 'Supports [nexora_chatbot] shortcode, Gutenberg block, and Elementor widget.',
      },
    ],
    widgetSettings: {
      brandName: 'Nexora AI',
      primaryColor: '#7F54B3',
      secondaryColor: '#674399',
      fontSize: 'md',
      borderRadius: 'rounded',
      launcherPosition: 'bottom-right',
      headerStyle: 'solid',
      bubbleStyle: 'filled',
      themeMode: 'light',
      animationPreset: 'subtle',
      widthPx: 392,
      heightPx: 590,
      avatarUrl: '/src/assets/images/nexora_avatar_1798065914775.jpg',
      welcomeTitle: 'Hi there, how can I help?',
      welcomeSubtitle: 'Ask about products, compare specs, check shipping, or book a call.',
      suggestedPrompts: [
        'I need a laptop for programming under $800',
        'Compare DevBook Air 14 and StudioBook Pro 16',
        'What is your return and warranty policy?',
        'I want to book a WooCommerce setup call',
      ],
      enableVoiceInput: true,
      enableTTS: false,
      enableSoundEffects: false,
      customCss: '',
    },
    knowledgeGaps: withDemoData
      ? [
          {
            id: 'gap_1',
            query: 'Do you offer student education discounts on laptops?',
            conversationId: 'conv_demo_1',
            count: 3,
            status: 'open',
            createdAt: hoursAgo(10),
            isDemo: true,
          },
        ]
      : [],
    usageLogs: withDemoData
      ? [
          {
            id: 'use_1',
            provider: 'gemini',
            model: 'gemini-helium',
            operation: 'chat',
            tokensIn: 620,
            tokensOut: 184,
            latencyMs: 740,
            estimatedCostUsd: 0.0004,
            createdAt: hoursAgo(14),
            isDemo: true,
          },
          {
            id: 'use_2',
            provider: 'gemini',
            model: 'gemini-helium',
            operation: 'chat',
            tokensIn: 710,
            tokensOut: 210,
            latencyMs: 820,
            estimatedCostUsd: 0.0005,
            createdAt: hoursAgo(5),
            isDemo: true,
          },
        ]
      : [],
    settings: {
      operatingMode: 'managed',
      activePlan: 'growth',
      siteName: 'Nexora Demo Store',
      siteUrl: 'https://demo-store.example',
      retentionDays: 90,
      consentRequired: true,
      attributionWindowDays: 7,
      enableAuditLogging: true,
      rateLimitPerMinute: 30,
      uninstallDeleteData: false,
      demoMode: withDemoData,
      demoCleared: !withDemoData,
    },
  };
}

let dbInstance: NexoraDatabase | null = null;

function ensureDir() {
  const dataDir = getDataDir();
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

export function resetDatabaseCacheForTests(): void {
  dbInstance = null;
}

export function loadDatabase(): NexoraDatabase {
  if (dbInstance) return dbInstance;
  ensureDir();
  const dbPath = getDbPath();
  if (fs.existsSync(dbPath)) {
    try {
      const raw = fs.readFileSync(dbPath, 'utf-8');
      const parsed = JSON.parse(raw) as NexoraDatabase;
      // Keep live server env status accurate on every boot
      parsed.providers = parsed.providers.map((p) => {
        if (p.id === 'gemini') return { ...p, serverConfigured: Boolean(process.env.GEMINI_API_KEY) };
        if (p.id === 'openai') return { ...p, serverConfigured: Boolean(process.env.OPENAI_API_KEY) };
        if (p.id === 'anthropic') return { ...p, serverConfigured: Boolean(process.env.ANTHROPIC_API_KEY) };
        if (p.id === 'openai_compatible') return { ...p, serverConfigured: Boolean(process.env.OPENAI_COMPAT_BASE_URL) };
        return p;
      });
      dbInstance = parsed;
      return dbInstance;
    } catch {
      // Corrupt file fallback to fresh seed
    }
  }
  dbInstance = createSeedDatabase(true);
  saveDatabase(dbInstance);
  return dbInstance;
}

export function saveDatabase(db: NexoraDatabase): void {
  ensureDir();
  const dbPath = getDbPath();
  const tmpPath = `${dbPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tmpPath, dbPath);
  dbInstance = db;
}

export function getOrCreateCart(db: NexoraDatabase, sessionId: string): CartState {
  if (!db.carts[sessionId]) {
    db.carts[sessionId] = {
      sessionId,
      items: [],
      discountAmount: 0,
      subtotal: 0,
      total: 0,
      updatedAt: new Date().toISOString(),
    };
  }
  return db.carts[sessionId];
}

export function recalculateCart(cart: CartState): CartState {
  const subtotal = cart.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  let discount = 0;
  if (cart.couponCode === 'NEXORA10' && subtotal >= 100) {
    discount = Math.round(subtotal * 0.1 * 100) / 100;
  } else if (cart.couponCode === 'SAVE25' && subtotal >= 250) {
    discount = 25;
  }
  cart.subtotal = Math.round(subtotal * 100) / 100;
  cart.discountAmount = discount;
  cart.total = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
  cart.updatedAt = new Date().toISOString();
  return cart;
}

export function retrieveKnowledge(
  db: NexoraDatabase,
  query: string,
  topK = 4,
  orgId?: string
): Array<{ chunk: KnowledgeChunk; score: number }> {
  const qKeywords = extractKeywords(query);
  const scopedChunks = orgId
    ? db.knowledgeChunks.filter((c) => !c.orgId || c.orgId === orgId)
    : db.knowledgeChunks;
  if (qKeywords.length === 0 || scopedChunks.length === 0) return [];

  const qLower = query.toLowerCase();
  const scored = scopedChunks.map((chunk) => {
    const chunkText = `${chunk.sourceTitle} ${chunk.content}`.toLowerCase();
    let overlap = 0;
    for (const kw of qKeywords) {
      if (chunk.keywords.includes(kw)) overlap += 1.2;
      else if (chunkText.includes(kw)) overlap += 0.6;
    }
    const phraseBonus = chunkText.includes(qLower.slice(0, 24)) ? 0.5 : 0;
    const score = Math.min(1, (overlap + phraseBonus) / Math.max(2.5, qKeywords.length * 0.9));
    return { chunk, score };
  });

  return scored
    .filter((entry) => entry.score >= 0.18)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

export function clearDemoRecords(db: NexoraDatabase): NexoraDatabase {
  db.knowledgeSources = db.knowledgeSources.filter((s) => !s.isDemo);
  const keptSourceIds = new Set(db.knowledgeSources.map((s) => s.id));
  db.knowledgeChunks = db.knowledgeChunks.filter((c) => keptSourceIds.has(c.sourceId));
  db.products = db.products.filter((p) => !p.isDemo);
  db.services = db.services.filter((s) => !s.isDemo);
  db.orders = db.orders.filter((o) => !o.isDemo);
  db.leads = db.leads.filter((l) => !l.isDemo);
  db.bookings = db.bookings.filter((b) => !b.isDemo);
  db.conversations = db.conversations.filter((c) => !c.isDemo);
  db.actionLogs = db.actionLogs.filter((a) => !a.isDemo);
  db.workflows = db.workflows.filter((w) => !w.isDemo);
  db.knowledgeGaps = db.knowledgeGaps.filter((g) => !g.isDemo);
  db.usageLogs = db.usageLogs.filter((u) => !u.isDemo);
  db.settings.demoMode = false;
  db.settings.demoCleared = true;
  db.integrations = db.integrations.map((i) =>
    i.id === 'woocommerce' ? { ...i, status: 'not_configured', lastSyncAt: undefined } : i
  );
  saveDatabase(db);
  return db;
}

export function restoreDemoRecords(db: NexoraDatabase): NexoraDatabase {
  const seed = createSeedDatabase(true);
  seed.bots = db.bots.length ? db.bots : seed.bots;
  seed.widgetSettings = db.widgetSettings;
  seed.settings = { ...seed.settings, siteName: db.settings.siteName, siteUrl: db.settings.siteUrl, demoMode: true, demoCleared: false };
  saveDatabase(seed);
  return seed;
}
