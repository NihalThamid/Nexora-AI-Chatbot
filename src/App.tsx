/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Menu, MessageSquare, Moon, Sun } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest, fetchBootstrap } from './api';
import { ChatWidget } from './components/ChatWidget';
import { Sidebar } from './components/Sidebar';
import { AnalyticsView } from './components/views/AnalyticsView';
import { AssistantsView } from './components/views/AssistantsView';
import { AutomationView } from './components/views/AutomationView';
import { CommerceView } from './components/views/CommerceView';
import { ConversationsView } from './components/views/ConversationsView';
import { DesignStudioView } from './components/views/DesignStudioView';
import { KnowledgeView } from './components/views/KnowledgeView';
import { LeadsBookingView } from './components/views/LeadsBookingView';
import { OverviewView } from './components/views/OverviewView';
import { PlatformView } from './components/views/PlatformView';
import type { BootstrapPayload, CartState, NavSection, WidgetSettings } from './types';

const SECTION_LABELS: Record<NavSection, string> = {
  overview: 'Overview',
  assistants: 'AI Assistants',
  conversations: 'Conversations',
  knowledge: 'Knowledge Base',
  sales: 'Sales Intelligence',
  products: 'Products',
  leads: 'Leads & CRM',
  booking: 'Booking',
  automation: 'Automation',
  live_agents: 'Live Agents',
  analytics: 'Analytics',
  design_studio: 'Design Studio',
  integrations: 'Integrations',
  providers: 'AI Providers',
  usage: 'Usage & Credits',
  licensing: 'Licensing',
  settings: 'Settings',
  docs: 'Documentation',
};

function getSessionId(): string {
  const key = 'nexora_cart_session';
  const existing = typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  if (existing) return existing;
  const fresh = `nx_${Math.random().toString(36).slice(2, 10)}`;
  if (typeof window !== 'undefined') window.localStorage.setItem(key, fresh);
  return fresh;
}

const EMPTY_CART: CartState = {
  sessionId: 'default',
  items: [],
  discountAmount: 0,
  subtotal: 0,
  total: 0,
  updatedAt: new Date().toISOString(),
};

export default function App() {
  const [section, setSection] = useState<NavSection>('overview');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('nexora_theme') === 'dark';
  });
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [sessionId] = useState<string>(() => getSessionId());
  const [cart, setCart] = useState<CartState>({ ...EMPTY_CART, sessionId });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    window.localStorage.setItem('nexora_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const refresh = useCallback(async () => {
    try {
      const payload = await fetchBootstrap();
      setData(payload);
      setLoadError('');
      if (payload.carts && payload.carts[sessionId]) {
        setCart(payload.carts[sessionId]);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load Nexora workspace.');
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleClearDemo = async () => {
    await apiRequest('/demo/clear', { method: 'POST' });
    setCart({ ...EMPTY_CART, sessionId });
    await refresh();
  };

  const handleRestoreDemo = async () => {
    await apiRequest('/demo/restore', { method: 'POST' });
    await refresh();
  };

  const handleWidgetChange = (next: WidgetSettings) => {
    setData((prev) => (prev ? { ...prev, widgetSettings: next } : prev));
  };

  const activeBot = data?.bots.find((b) => b.status === 'active') || data?.bots[0];
  const openConvCount = data?.conversations.filter((c) => c.status !== 'resolved').length || 0;
  const openGapCount = data?.knowledgeGaps.filter((g) => g.status === 'open').length || 0;

  return (
    <div className="flex min-h-screen bg-[var(--nx-bg)] text-[var(--nx-text)]">
      <Sidebar
        active={section}
        onSelect={setSection}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        openCount={openConvCount}
        gapCount={openGapCount}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-[var(--nx-border)] bg-[var(--nx-surface)]/95 px-4 backdrop-blur sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="rounded-lg border border-[var(--nx-border)] p-2 text-[var(--nx-text)] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 truncate text-[13px]">
              <span className="text-[var(--nx-muted)] hidden sm:inline">Nexora AI</span>
              <span className="text-[var(--nx-muted)] hidden sm:inline">/</span>
              <span className="font-semibold text-[var(--nx-text)] truncate">{SECTION_LABELS[section]}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--nx-border)] text-[var(--nx-text)] transition-colors hover:bg-[var(--nx-surface-subtle)]"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setChatOpen(true)}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#7F54B3] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#674399] whitespace-nowrap"
            >
              <MessageSquare className="h-4 w-4" />
              <span className="hidden sm:inline">Live Widget</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 sm:px-8 sm:py-8 pb-24">
          {loading ? (
            <div className="space-y-6 animate-pulse">
              <div className="h-10 w-80 rounded-lg bg-[var(--nx-border)]" />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-28 rounded-xl bg-[var(--nx-border)]/70" />
                ))}
              </div>
              <div className="h-72 rounded-xl bg-[var(--nx-border)]/70" />
            </div>
          ) : loadError || !data ? (
            <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-10 text-center">
              <p className="text-[15px] font-semibold text-[var(--nx-text)]">Unable to load Nexora workspace</p>
              <p className="mt-1 text-[13px] text-[var(--nx-muted)]">{loadError || 'Server unavailable.'}</p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  void refresh();
                }}
                className="mt-4 rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white"
              >
                Retry
              </button>
            </div>
          ) : (
            <>
              {section === 'overview' && (
                <OverviewView
                  data={data}
                  onNavigate={setSection}
                  onOpenChat={() => setChatOpen(true)}
                  onClearDemo={handleClearDemo}
                  onRestoreDemo={handleRestoreDemo}
                />
              )}
              {section === 'assistants' && (
                <AssistantsView bots={data.bots} actions={data.actions} onRefresh={refresh} />
              )}
              {section === 'conversations' && (
                <ConversationsView conversations={data.conversations} onRefresh={refresh} mode="inbox" />
              )}
              {section === 'live_agents' && (
                <ConversationsView conversations={data.conversations} onRefresh={refresh} mode="agents" />
              )}
              {section === 'knowledge' && (
                <KnowledgeView
                  sources={data.knowledgeSources}
                  totalChunks={data.knowledgeChunks.length}
                  gaps={data.knowledgeGaps}
                  onRefresh={refresh}
                />
              )}
              {(section === 'sales' || section === 'products') && (
                <CommerceView
                  products={data.products}
                  cart={cart}
                  mode={section}
                  sessionId={sessionId}
                  onCartChange={setCart}
                  onRefresh={refresh}
                />
              )}
              {(section === 'leads' || section === 'booking') && (
                <LeadsBookingView
                  mode={section}
                  leads={data.leads}
                  bookings={data.bookings}
                  onRefresh={refresh}
                />
              )}
              {section === 'automation' && (
                <AutomationView
                  workflows={data.workflows}
                  actions={data.actions}
                  actionLogs={data.actionLogs}
                  onRefresh={refresh}
                />
              )}
              {section === 'analytics' && <AnalyticsView analytics={data.analytics} />}
              {section === 'design_studio' && (
                <DesignStudioView
                  settings={data.widgetSettings}
                  botId={activeBot?.id}
                  sessionId={sessionId}
                  onChange={handleWidgetChange}
                  onCartChange={setCart}
                  onRefresh={refresh}
                />
              )}
              {(section === 'integrations' ||
                section === 'providers' ||
                section === 'usage' ||
                section === 'licensing' ||
                section === 'settings' ||
                section === 'docs') && (
                <PlatformView
                  section={section}
                  data={data}
                  onRefresh={refresh}
                  onClearDemo={handleClearDemo}
                  onRestoreDemo={handleRestoreDemo}
                />
              )}
            </>
          )}
        </main>
      </div>

      {data && section !== 'design_studio' && (
        <ChatWidget
          settings={data.widgetSettings}
          botId={activeBot?.id}
          sessionId={sessionId}
          open={chatOpen}
          onToggleOpen={setChatOpen}
          onCartChange={setCart}
          onConversationUpdated={refresh}
        />
      )}
    </div>
  );
}
