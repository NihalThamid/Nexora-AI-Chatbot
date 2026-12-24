import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Download, MessageSquare } from 'lucide-react';
import type { BootstrapPayload, NavSection } from '../../types';

interface OverviewViewProps {
  data: BootstrapPayload;
  onNavigate: (section: NavSection) => void;
  onOpenChat: () => void;
  onClearDemo: () => Promise<void>;
  onRestoreDemo: () => Promise<void>;
}

export function OverviewView({
  data,
  onNavigate,
  onOpenChat,
  onClearDemo,
  onRestoreDemo,
}: OverviewViewProps) {
  const { analytics, bots, conversations, knowledgeSources, knowledgeGaps, integrations } = data;
  const activeBot = bots.find((b) => b.status === 'active') || bots[0];
  const connectedIntegrations = integrations.filter((i) => i.status === 'connected').length;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-[var(--nx-border)] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[12px] font-medium text-[#7F54B3] dark:text-[#C4A8EE]">
            Nexora AI Chatbot · Developed by Nihal Thamid
          </p>
          <h1 className="mt-1 text-[28px] font-semibold tracking-tight text-[var(--nx-text)]">
            More Than a Chatbot. Your Website&apos;s AI Sales Agent.
          </h1>
          <p className="mt-1.5 text-[14px] text-[var(--nx-muted)]">
            Active assistant: <span className="font-medium text-[var(--nx-text)]">{activeBot?.name || 'None'}</span>
            {' · '}
            Mode: {data.settings.operatingMode === 'managed' ? 'Managed Cloud AI' : 'BYOK'}
            {' · '}
            Plan: {data.settings.activePlan.charAt(0).toUpperCase() + data.settings.activePlan.slice(1)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <a
            href="/api/plugin/download"
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 py-2 text-[13px] font-medium text-[var(--nx-text)] transition-colors hover:bg-[var(--nx-surface-subtle)] whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            Export WP Plugin
          </a>
          <button
            type="button"
            onClick={onOpenChat}
            className="inline-flex items-center gap-2 rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-[#674399] whitespace-nowrap"
          >
            <MessageSquare className="h-4 w-4" />
            Test Live Widget
          </button>
        </div>
      </div>

      {data.settings.demoMode ? (
        <div className="flex flex-col gap-3 rounded-xl border border-[#7F54B3]/30 bg-[#F7F2FC] px-5 py-3.5 text-[13px] text-[#24212B] dark:border-[#9656D6]/40 dark:bg-[#201A2E] dark:text-[#EDE4F7] sm:flex-row sm:items-center sm:justify-between">
          <span>
            <strong>Demo Mode active.</strong> Sample WooCommerce products, conversations, and orders are loaded for exploration. No fabricated telemetry is shown after clearing.
          </span>
          <button
            type="button"
            onClick={onClearDemo}
            className="shrink-0 font-medium text-[#674399] underline underline-offset-4 hover:text-[#7F54B3] dark:text-[#C4A8EE] whitespace-nowrap"
          >
            Clear demo data
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-5 py-3.5 text-[13px] text-[var(--nx-muted)] sm:flex-row sm:items-center sm:justify-between">
          <span>Clean workspace active — every metric below reflects real records saved in your local database.</span>
          <button
            type="button"
            onClick={onRestoreDemo}
            className="shrink-0 font-medium text-[#7F54B3] hover:text-[#674399] dark:text-[#C4A8EE] whitespace-nowrap"
          >
            Restore demo catalog
          </button>
        </div>
      )}

      {/* Primary KPI row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Total Conversations"
          value={String(analytics.totalConversations)}
          meta={`${analytics.uniqueVisitors} unique visitors · ${analytics.totalMessages} messages`}
        />
        <KpiCard
          label="Qualified Leads"
          value={String(analytics.qualifiedLeads)}
          meta={`${analytics.totalLeads} total captured · ${analytics.leadConversionRate}% rate`}
        />
        <KpiCard
          label="AI-Attributed Revenue"
          value={`$${analytics.attributedRevenue.toLocaleString()}`}
          meta={`${analytics.attributedOrdersCount} verified order(s) · ${analytics.attributionWindowDays}d window`}
        />
        <KpiCard
          label="Avg Response Time"
          value={analytics.avgResponseTimeMs ? `${analytics.avgResponseTimeMs} ms` : '—'}
          meta={`${analytics.aiResolutionRate}% resolved · ${analytics.unansweredQuestions} open gap(s)`}
        />
      </div>

      {/* Main 2-column split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6">
          <div className="flex items-center justify-between gap-4 pb-5">
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--nx-text)]">Activity Trend</h2>
              <p className="text-[12px] text-[var(--nx-muted)]">
                Conversations, captured leads, and executed agentic actions computed directly from persisted logs.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[#7F54B3] hover:text-[#674399] dark:text-[#C4A8EE] whitespace-nowrap"
            >
              View analytics <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {analytics.dailyTrend.length === 0 ? (
            <div className="flex h-60 flex-col items-center justify-center rounded-lg bg-[var(--nx-surface-subtle)] text-center px-6">
              <p className="text-[14px] font-medium text-[var(--nx-text)]">No recorded activity yet</p>
              <p className="mt-1 max-w-sm text-[13px] text-[var(--nx-muted)]">
                Open the live chatbot widget to send a real message and populate your activity chart.
              </p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={analytics.dailyTrend} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="nxPurpleFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#7F54B3" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#7F54B3" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(127,84,179,0.14)" vertical={false} />
                  <XAxis dataKey="date" tick={{ fill: '#77717F', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: '#77717F', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--nx-surface)',
                      border: '1px solid var(--nx-border)',
                      borderRadius: '10px',
                      fontSize: '12px',
                      color: 'var(--nx-text)',
                    }}
                  />
                  <Area type="monotone" dataKey="conversations" name="Conversations" stroke="#7F54B3" strokeWidth={2} fill="url(#nxPurpleFill)" />
                  <Area type="monotone" dataKey="actions" name="Tool Actions" stroke="#9656D6" strokeWidth={2} fill="transparent" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6">
          <h2 className="text-[16px] font-semibold text-[var(--nx-text)]">Workspace Readiness</h2>
          <p className="mt-0.5 text-[12px] text-[var(--nx-muted)]">Live state across core Nexora modules</p>
          <dl className="mt-5 divide-y divide-[var(--nx-border)] text-[13px]">
            <div className="flex items-center justify-between py-3">
              <dt className="text-[var(--nx-muted)]">Knowledge Sources</dt>
              <dd className="font-medium tabular-nums text-[var(--nx-text)]">
                {knowledgeSources.length} indexed ({data.knowledgeChunks.length} chunks)
              </dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-[var(--nx-muted)]">WooCommerce Products</dt>
              <dd className="font-medium tabular-nums text-[var(--nx-text)]">{data.products.length}</dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-[var(--nx-muted)]">Active Workflows</dt>
              <dd className="font-medium tabular-nums text-[var(--nx-text)]">
                {data.workflows.filter((w) => w.active).length} / {data.workflows.length}
              </dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-[var(--nx-muted)]">Connected Integrations</dt>
              <dd className="font-medium tabular-nums text-[var(--nx-text)]">
                {connectedIntegrations} / {integrations.length}
              </dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-[var(--nx-muted)]">Token Usage</dt>
              <dd className="font-medium tabular-nums text-[var(--nx-text)]">
                {(analytics.totalTokensIn + analytics.totalTokensOut).toLocaleString()}
              </dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-[var(--nx-muted)]">Open Knowledge Gaps</dt>
              <dd className="font-medium tabular-nums text-[var(--nx-text)]">
                {knowledgeGaps.filter((g) => g.status === 'open').length}
              </dd>
            </div>
          </dl>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onNavigate('knowledge')}
              className="rounded-lg border border-[var(--nx-border)] px-3 py-2 text-[12px] font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)]"
            >
              Add Knowledge
            </button>
            <button
              type="button"
              onClick={() => onNavigate('design_studio')}
              className="rounded-lg border border-[var(--nx-border)] px-3 py-2 text-[12px] font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)]"
            >
              Design Studio
            </button>
          </div>
        </div>
      </div>

      {/* Recent Conversations & Open Gaps */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6">
          <div className="flex items-center justify-between pb-4">
            <h2 className="text-[16px] font-semibold text-[var(--nx-text)]">Recent Conversations</h2>
            <button
              type="button"
              onClick={() => onNavigate('conversations')}
              className="text-[12px] font-medium text-[#7F54B3] hover:text-[#674399] dark:text-[#C4A8EE]"
            >
              Open inbox
            </button>
          </div>
          {conversations.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-[var(--nx-muted)]">
              No conversations yet. Start a test chat to see threads here.
            </p>
          ) : (
            <div className="divide-y divide-[var(--nx-border)]">
              {conversations.slice(0, 4).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onNavigate('conversations')}
                  className="flex w-full items-start justify-between gap-4 py-3 text-left transition-colors hover:opacity-80"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium text-[var(--nx-text)]">
                      {c.visitorName}
                    </div>
                    <div className="mt-0.5 truncate text-[12px] text-[var(--nx-muted)]">
                      {c.messages[0]?.content || 'Empty conversation'}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--nx-muted)]">
                      {c.intent.replace(/_/g, ' ')} · {c.visitorPage} · {c.status.replace(/_/g, ' ')}
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] tabular-nums text-[var(--nx-muted)]">
                    {c.messages.length} msgs
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6">
          <div className="flex items-center justify-between pb-4">
            <h2 className="text-[16px] font-semibold text-[var(--nx-text)]">Knowledge Gaps & Queries</h2>
            <button
              type="button"
              onClick={() => onNavigate('knowledge')}
              className="text-[12px] font-medium text-[#7F54B3] hover:text-[#674399] dark:text-[#C4A8EE]"
            >
              Manage sources
            </button>
          </div>
          {knowledgeGaps.filter((g) => g.status === 'open').length === 0 ? (
            <p className="py-8 text-center text-[13px] text-[var(--nx-muted)]">
              No unanswered policy questions detected right now.
            </p>
          ) : (
            <div className="divide-y divide-[var(--nx-border)]">
              {knowledgeGaps
                .filter((g) => g.status === 'open')
                .slice(0, 4)
                .map((gap) => (
                  <div key={gap.id} className="flex items-start justify-between gap-4 py-3">
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[var(--nx-text)]">{gap.query}</p>
                      <p className="mt-0.5 text-[12px] text-[var(--nx-muted)]">
                        Asked <span className="tabular-nums">{gap.count}</span> time(s) without verified KB match
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('knowledge')}
                      className="shrink-0 text-[12px] font-medium text-[#7F54B3] hover:underline dark:text-[#C4A8EE]"
                    >
                      Add answer
                    </button>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function KpiCard({ label, value, meta }: { label: string; value: string; meta: string }) {
  return (
    <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5">
      <div className="text-[12px] font-medium text-[var(--nx-muted)]">{label}</div>
      <div className="mt-2 text-[28px] font-semibold tracking-tight tabular-nums text-[var(--nx-text)]">
        {value}
      </div>
      <div className="mt-1 text-[12px] text-[var(--nx-muted)]">{meta}</div>
    </div>
  );
}
