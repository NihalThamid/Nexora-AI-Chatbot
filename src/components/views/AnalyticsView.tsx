import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AnalyticsSummary } from '../../types';

export function AnalyticsView({ analytics }: { analytics: AnalyticsSummary }) {
  const funnelData = [
    { stage: 'Visitors', value: analytics.uniqueVisitors },
    { stage: 'Conversations', value: analytics.totalConversations },
    { stage: 'Product Actions', value: analytics.productInteractions },
    { stage: 'Leads', value: analytics.totalLeads },
    { stage: 'Orders', value: analytics.attributedOrdersCount },
  ];

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--nx-border)] pb-5">
        <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">Analytics & Attribution</h1>
        <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
          All figures are calculated strictly from stored records · Attribution window: <span className="tabular-nums">{analytics.attributionWindowDays}</span> days
          {analytics.demoMode ? ' · Demo Mode dataset active' : ' · Live workspace records'}.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Verified AI-Attributed Revenue" value={`$${analytics.attributedRevenue.toLocaleString()}`} note={`${analytics.attributedOrdersCount} completed/shipped order(s)`} />
        <Stat label="Estimated Assisted Cart Value" value={`$${analytics.assistedCartValue.toLocaleString()}`} note="Open/unpaid session cart totals (not revenue)" />
        <Stat label="AI Resolution Rate" value={`${analytics.aiResolutionRate}%`} note={`${analytics.escalatedCount} escalated / human active`} />
        <Stat label="Token Cost Estimate" value={`$${analytics.totalCostUsd.toFixed(4)}`} note={`${(analytics.totalTokensIn + analytics.totalTokensOut).toLocaleString()} total tokens`} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6">
          <h2 className="text-[16px] font-semibold text-[var(--nx-text)]">Conversion Funnel</h2>
          <p className="text-[12px] text-[var(--nx-muted)]">End-to-end progression across persisted workspace events</p>
          <div className="mt-5 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={funnelData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(127,84,179,0.14)" vertical={false} />
                <XAxis dataKey="stage" tick={{ fill: '#77717F', fontSize: 12 }} axisLine={false} tickLine={false} />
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
                <Bar dataKey="value" fill="#7F54B3" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6">
          <h2 className="text-[16px] font-semibold text-[var(--nx-text)]">Attribution Breakdown</h2>
          <p className="text-[12px] text-[var(--nx-muted)]">Strict separation of actual vs assisted metrics</p>
          <dl className="mt-5 divide-y divide-[var(--nx-border)] text-[13px]">
            <Row k="Total Messages" v={String(analytics.totalMessages)} />
            <Row k="Avg AI Latency" v={analytics.avgResponseTimeMs ? `${analytics.avgResponseTimeMs} ms` : '—'} />
            <Row k="Product Interactions" v={String(analytics.productInteractions)} />
            <Row k="Add-to-Cart Events" v={String(analytics.addToCartEvents)} />
            <Row k="Qualified Leads" v={`${analytics.qualifiedLeads} / ${analytics.totalLeads}`} />
            <Row k="Unanswered Questions" v={String(analytics.unansweredQuestions)} />
            <Row k="Input / Output Tokens" v={`${analytics.totalTokensIn.toLocaleString()} / ${analytics.totalTokensOut.toLocaleString()}`} />
          </dl>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5">
      <div className="text-[12px] font-medium text-[var(--nx-muted)]">{label}</div>
      <div className="mt-2 text-[26px] font-semibold tabular-nums text-[var(--nx-text)]">{value}</div>
      <div className="mt-1 text-[12px] text-[var(--nx-muted)]">{note}</div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center justify-between py-3">
      <dt className="text-[var(--nx-muted)]">{k}</dt>
      <dd className="font-medium tabular-nums text-[var(--nx-text)]">{v}</dd>
    </div>
  );
}
