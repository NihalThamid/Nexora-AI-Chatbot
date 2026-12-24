export type NavSection =
  | 'overview'
  | 'assistants'
  | 'conversations'
  | 'knowledge'
  | 'sales'
  | 'products'
  | 'leads'
  | 'booking'
  | 'automation'
  | 'live_agents'
  | 'analytics'
  | 'design_studio'
  | 'integrations'
  | 'providers'
  | 'usage'
  | 'licensing'
  | 'settings'
  | 'docs';

export interface BotConfig {
  id: string;
  name: string;
  role: string;
  description: string;
  status: 'active' | 'paused';
  provider: 'gemini' | 'openai' | 'anthropic' | 'openai_compatible';
  model: string;
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
  maxLengthStyle: 'concise' | 'balanced' | 'detailed';
  systemPrompt: string;
  greeting: string;
  language: string;
  autoDetectLanguage: boolean;
  enabledTools: string[];
  enableCommerce: boolean;
  enableLeadCapture: boolean;
  enableBooking: boolean;
  requireKnowledgeGrounding: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderConfig {
  id: 'gemini' | 'openai' | 'anthropic' | 'openai_compatible';
  name: string;
  mode: 'byok' | 'managed';
  selectedModel: string;
  availableModels: string[];
  enabled: boolean;
  isFallback: boolean;
  serverConfigured: boolean;
  envHint: string;
  lastTestedAt?: string;
  lastTestStatus?: 'connected' | 'error' | 'untested';
  lastTestLatencyMs?: number;
  lastTestMessage?: string;
  notes: string;
}

export interface KnowledgeSource {
  id: string;
  title: string;
  type: 'page' | 'post' | 'product' | 'pdf' | 'docx' | 'txt' | 'url' | 'sitemap' | 'faq';
  url?: string;
  fileName?: string;
  contentHash: string;
  chunkCount: number;
  status: 'indexed' | 'syncing' | 'failed';
  errorMessage?: string;
  lastSyncedAt: string;
  schedule: 'manual' | 'daily' | 'weekly';
  content: string;
  isDemo?: boolean;
}

export interface KnowledgeGap {
  id: string;
  query: string;
  conversationId: string;
  count: number;
  status: 'open' | 'resolved';
  createdAt: string;
}

export interface ProductRecord {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  salePrice?: number;
  currency: string;
  stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock';
  stockQty: number;
  shortDescription: string;
  specs: Record<string, string>;
  imageUrl?: string;
  variations?: string[];
  url: string;
  rating?: number;
}

export interface ServiceRecord {
  id: string;
  name: string;
  category: string;
  startingPrice: number;
  currency: string;
  duration: string;
  summary: string;
  deliverables: string[];
  available: boolean;
}

export interface CartItem {
  productId: string;
  sku: string;
  name: string;
  unitPrice: number;
  quantity: number;
  variation?: string;
  imageUrl?: string;
}

export interface CartState {
  sessionId: string;
  items: CartItem[];
  couponCode?: string;
  discountAmount: number;
  subtotal: number;
  total: number;
  updatedAt: string;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  status: 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'refunded';
  total: number;
  currency: string;
  items: Array<{ name: string; quantity: number; price: number }>;
  carrier?: string;
  trackingCode?: string;
  shippingCity: string;
  placedAt: string;
  aiAttributed: boolean;
}

export interface LeadRecord {
  id: string;
  name: string;
  email: string;
  company?: string;
  serviceInterest: string;
  budgetRange: string;
  score: number;
  category: 'hot' | 'warm' | 'nurture';
  status: 'new' | 'qualified' | 'contacted' | 'converted' | 'archived';
  source: string;
  consentGranted: boolean;
  notes: string;
  createdAt: string;
}

export interface BookingRecord {
  id: string;
  customerName: string;
  customerEmail: string;
  serviceName: string;
  requestedDate: string;
  requestedTime: string;
  timezone: string;
  status: 'requested' | 'confirmed' | 'rescheduled' | 'cancelled';
  providerConnected: boolean;
  notes: string;
  createdAt: string;
}

export interface ChatMessageCard {
  type: 'product_list' | 'product_comparison' | 'cart_summary' | 'lead_captured' | 'booking_request' | 'order_status' | 'action_notice';
  title?: string;
  data: unknown;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'agent' | 'system';
  content: string;
  citations?: Array<{ sourceTitle: string; sourceUrl?: string }>;
  cards?: ChatMessageCard[];
  toolCalls?: Array<{ name: string; status: 'success' | 'error' | 'awaiting_confirmation'; summary: string }>;
  createdAt: string;
  tokensUsed?: number;
  responseTimeMs?: number;
}

export interface ConversationRecord {
  id: string;
  botId: string;
  visitorName: string;
  visitorEmail?: string;
  visitorPage: string;
  language: string;
  sentiment: 'positive' | 'neutral' | 'urgent' | 'frustrated';
  intent: string;
  status: 'open' | 'human_active' | 'resolved' | 'escalated';
  humanTakeover: boolean;
  assignedAgent?: string;
  internalNotes: Array<{ id: string; author: string; text: string; createdAt: string }>;
  messages: ChatMessage[];
  aiAttributedCartValue?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ActionDefinition {
  name: string;
  label: string;
  description: string;
  category: 'commerce' | 'leads' | 'booking' | 'orders' | 'automation';
  enabled: boolean;
  requireConfirmation: boolean;
  rateLimitPerMin: number;
}

export interface ActionLog {
  id: string;
  actionName: string;
  conversationId?: string;
  status: 'executed' | 'blocked' | 'failed' | 'awaiting_confirmation';
  inputSummary: string;
  resultSummary: string;
  durationMs: number;
  createdAt: string;
}

export interface WorkflowNode {
  id: string;
  type: 'trigger' | 'condition' | 'intent' | 'action' | 'webhook' | 'delay' | 'end';
  title: string;
  configSummary: string;
  x: number;
  y: number;
}

export interface WorkflowRecord {
  id: string;
  name: string;
  description: string;
  active: boolean;
  trigger: string;
  runsCount: number;
  lastRunAt?: string;
  nodes: WorkflowNode[];
}

export interface IntegrationRecord {
  id: string;
  name: string;
  category: 'ecommerce' | 'crm' | 'automation' | 'booking' | 'builder';
  status: 'connected' | 'not_configured' | 'error';
  description: string;
  webhookUrl?: string;
  lastSyncAt?: string;
  docsNote: string;
}

export interface WidgetSettings {
  brandName: string;
  primaryColor: string;
  secondaryColor: string;
  fontSize: 'sm' | 'md' | 'lg';
  borderRadius: 'sharp' | 'rounded' | 'soft';
  launcherPosition: 'bottom-right' | 'bottom-left';
  headerStyle: 'solid' | 'minimal' | 'gradient';
  bubbleStyle: 'filled' | 'outlined';
  themeMode: 'light' | 'dark' | 'auto';
  animationPreset: 'subtle' | 'spring' | 'none';
  widthPx: number;
  heightPx: number;
  avatarUrl: string;
  welcomeTitle: string;
  welcomeSubtitle: string;
  suggestedPrompts: string[];
  enableVoiceInput: boolean;
  enableTTS: boolean;
  enableSoundEffects: boolean;
  customCss: string;
}

export interface UsageLog {
  id: string;
  provider: string;
  model: string;
  operation: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  estimatedCostUsd: number;
  createdAt: string;
}

export interface PlatformSettings {
  operatingMode: 'byok' | 'managed';
  activePlan: 'free' | 'starter' | 'growth' | 'pro' | 'agency';
  siteName: string;
  siteUrl: string;
  retentionDays: number;
  consentRequired: boolean;
  attributionWindowDays: number;
  enableAuditLogging: boolean;
  rateLimitPerMinute: number;
  uninstallDeleteData: boolean;
  demoMode: boolean;
  demoCleared: boolean;
}

export interface AnalyticsSummary {
  totalConversations: number;
  uniqueVisitors: number;
  totalMessages: number;
  avgResponseTimeMs: number;
  aiResolutionRate: number;
  escalatedCount: number;
  unansweredQuestions: number;
  totalLeads: number;
  qualifiedLeads: number;
  leadConversionRate: number;
  productInteractions: number;
  addToCartEvents: number;
  attributedOrdersCount: number;
  attributedRevenue: number;
  assistedCartValue: number;
  totalTokensIn: number;
  totalTokensOut: number;
  totalCostUsd: number;
  attributionWindowDays: number;
  dailyTrend: Array<{ date: string; conversations: number; leads: number; actions: number }>;
  demoMode: boolean;
}

export interface BootstrapPayload {
  bots: BotConfig[];
  providers: ProviderConfig[];
  knowledgeSources: KnowledgeSource[];
  knowledgeChunks: Array<{ id: string; sourceId: string; sourceTitle: string; content: string }>;
  products: ProductRecord[];
  services: ServiceRecord[];
  carts: Record<string, CartState>;
  orders: OrderRecord[];
  leads: LeadRecord[];
  bookings: BookingRecord[];
  conversations: ConversationRecord[];
  actions: ActionDefinition[];
  actionLogs: ActionLog[];
  workflows: WorkflowRecord[];
  integrations: IntegrationRecord[];
  widgetSettings: WidgetSettings;
  knowledgeGaps: KnowledgeGap[];
  usageLogs: UsageLog[];
  settings: PlatformSettings;
  analytics: AnalyticsSummary;
}
