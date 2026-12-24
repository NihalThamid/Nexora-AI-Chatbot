import { Download, FileCode2, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiRequest } from '../../api';
import type { BootstrapPayload, NavSection } from '../../types';

interface PlatformViewProps {
  section: Extract<NavSection, 'integrations' | 'providers' | 'usage' | 'licensing' | 'settings' | 'docs'>;
  data: BootstrapPayload;
  onRefresh: () => Promise<void>;
  onClearDemo: () => Promise<void>;
  onRestoreDemo: () => Promise<void>;
}

const PLAN_TIERS = [
  { id: 'free', name: 'Free', audience: 'Personal sites testing BYOK', price: '$0', bots: '1 assistant', credits: 'BYOK only', highlights: 'Basic chat · Limited KB · Shadow DOM widget' },
  { id: 'starter', name: 'Starter', audience: 'Growing blogs & local businesses', price: '$19/mo', bots: '2 assistants', credits: '50K credits', highlights: 'RAG syncing · Custom branding · Core analytics' },
  { id: 'growth', name: 'Growth', audience: 'WooCommerce stores & agencies', price: '$49/mo', bots: '5 assistants', credits: '200K credits', highlights: 'WooCommerce cart · Leads & CRM · Webhooks' },
  { id: 'pro', name: 'Pro', audience: 'Scaling commerce operations', price: '$99/mo', bots: '15 assistants', credits: '750K credits', highlights: 'Agentic workflows · Voice · Attribution BI' },
  { id: 'agency', name: 'Agency', audience: 'Multi-site WordPress teams', price: '$199/mo', bots: 'Unlimited', credits: '2M credits', highlights: 'White-label · Multisite · Priority controls' },
];

export function PlatformView({ section, data, onRefresh, onClearDemo, onRestoreDemo }: PlatformViewProps) {
  const [testingId, setTestingId] = useState<string>('');
  const [feedback, setFeedback] = useState<string>('');
  const [webhookDrafts, setWebhookDrafts] = useState<Record<string, string>>({});
  const [pluginFiles, setPluginFiles] = useState<string[]>([]);
  const [selectedFile, setSelectedFile] = useState<string>('nexora-ai-chatbot.php');
  const [fileContent, setFileContent] = useState<string>('');
  const [settingsDraft, setSettingsDraft] = useState(data.settings);

  useEffect(() => {
    setSettingsDraft(data.settings);
  }, [data.settings]);

  useEffect(() => {
    if (section === 'docs') {
      apiRequest<{ files: string[] }>('/plugin/files')
        .then((res) => {
          setPluginFiles(res.files);
          if (res.files.length && !res.files.includes(selectedFile)) {
            setSelectedFile(res.files[0]);
          }
        })
        .catch(() => {});
    }
  }, [section, selectedFile]);

  useEffect(() => {
    if (section === 'docs' && selectedFile) {
      apiRequest<{ content: string }>(`/plugin/file?path=${encodeURIComponent(selectedFile)}`)
        .then((res) => setFileContent(res.content))
        .catch(() => setFileContent('Unable to read file.'));
    }
  }, [section, selectedFile]);

  if (section === 'providers') {
    return (
      <div className="space-y-6">
        <div className="border-b border-[var(--nx-border)] pb-5">
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">AI Providers & Adapters</h1>
          <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
            Hybrid BYOK + Managed AI architecture. Credentials are loaded strictly from server-side environment variables or WordPress <span className="font-mono">wp-config.php</span> constants.
          </p>
        </div>

        {feedback && (
          <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] px-4 py-2.5 text-[13px] text-[var(--nx-text)]">
            {feedback}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {data.providers.map((p) => (
            <div key={p.id} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-[16px] font-semibold text-[var(--nx-text)]">{p.name}</h2>
                  <p className="mt-0.5 text-[12px] text-[var(--nx-muted)]">{p.notes}</p>
                </div>
                <span className="shrink-0 text-[12px] font-medium text-[#7F54B3] dark:text-[#C4A8EE]">
                  {p.serverConfigured ? 'Env Ready' : 'Pending Env'}
                </span>
              </div>
              <div className="text-[12px] font-mono text-[var(--nx-muted)]">{p.envHint}</div>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={p.selectedModel}
                  onChange={async (e) => {
                    await apiRequest(`/providers/${p.id}`, {
                      method: 'PUT',
                      body: JSON.stringify({ selectedModel: e.target.value }),
                    });
                    await onRefresh();
                  }}
                  className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-[13px] text-[var(--nx-text)]"
                >
                  {p.availableModels.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={testingId === p.id}
                  onClick={async () => {
                    setTestingId(p.id);
                    setFeedback('');
                    try {
                      const res = await apiRequest<{ ok: boolean; latencyMs: number; message: string }>('/providers/test', {
                        method: 'POST',
                        body: JSON.stringify({ providerId: p.id, model: p.selectedModel }),
                      });
                      setFeedback(`${p.name}: ${res.message} (${res.latencyMs} ms)`);
                      await onRefresh();
                    } finally {
                      setTestingId('');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#7F54B3] px-3.5 py-2 text-[13px] font-medium text-white hover:bg-[#674399] disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {testingId === p.id ? 'Testing...' : 'Test Connection'}
                </button>
              </div>
              {p.lastTestMessage && (
                <div className="text-[12px] text-[var(--nx-muted)]">
                  Last check: <span className="font-medium text-[var(--nx-text)]">{p.lastTestStatus}</span> · {p.lastTestLatencyMs} ms · {p.lastTestMessage}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'integrations') {
    return (
      <div className="space-y-6">
        <div className="border-b border-[var(--nx-border)] pb-5">
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">Integrations</h1>
          <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
            Connect WooCommerce, CRM adapters, page builders, and HMAC-signed public HTTPS webhooks (n8n / Make).
          </p>
        </div>

        {feedback && (
          <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] px-4 py-2.5 text-[13px] text-[var(--nx-text)]">
            {feedback}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {data.integrations.map((item) => (
            <div key={item.id} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-semibold text-[var(--nx-text)]">{item.name}</h2>
                  <p className="text-[12px] text-[var(--nx-muted)]">{item.description}</p>
                </div>
                <span className="shrink-0 text-[12px] font-medium text-[var(--nx-text)] capitalize">
                  {item.status.replace(/_/g, ' ')}
                </span>
              </div>
              <p className="text-[11px] text-[var(--nx-muted)]">{item.docsNote}</p>
              {(item.category === 'automation' || item.category === 'crm') && (
                <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                  <input
                    type="url"
                    value={webhookDrafts[item.id] ?? item.webhookUrl ?? ''}
                    onChange={(e) => setWebhookDrafts({ ...webhookDrafts, [item.id]: e.target.value })}
                    placeholder="https://hooks.example.com/nexora"
                    className="flex-1 rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-1.5 text-[12px] text-[var(--nx-text)]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      setFeedback('');
                      try {
                        await apiRequest(`/integrations/${item.id}`, {
                          method: 'PUT',
                          body: JSON.stringify({ webhookUrl: webhookDrafts[item.id] ?? item.webhookUrl ?? '' }),
                        });
                        setFeedback(`Saved webhook for ${item.name}.`);
                        await onRefresh();
                      } catch (err) {
                        setFeedback(err instanceof Error ? err.message : 'Invalid webhook URL.');
                      }
                    }}
                    className="rounded-lg border border-[var(--nx-border)] px-3 py-1.5 text-[12px] font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)]"
                  >
                    Save URL
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'usage') {
    return (
      <div className="space-y-6">
        <div className="border-b border-[var(--nx-border)] pb-5">
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">Usage & Credits</h1>
          <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
            Metered token consumption and latency recorded per real Gemini interaction.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5">
            <div className="text-[12px] text-[var(--nx-muted)]">Tokens In</div>
            <div className="mt-1 text-[26px] font-semibold tabular-nums text-[var(--nx-text)]">{data.analytics.totalTokensIn.toLocaleString()}</div>
          </div>
          <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5">
            <div className="text-[12px] text-[var(--nx-muted)]">Tokens Out</div>
            <div className="mt-1 text-[26px] font-semibold tabular-nums text-[var(--nx-text)]">{data.analytics.totalTokensOut.toLocaleString()}</div>
          </div>
          <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5">
            <div className="text-[12px] text-[var(--nx-muted)]">Estimated Spend</div>
            <div className="mt-1 text-[26px] font-semibold tabular-nums text-[var(--nx-text)]">${data.analytics.totalCostUsd.toFixed(4)}</div>
          </div>
        </div>

        <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[var(--nx-border)] text-[12px] font-medium text-[var(--nx-muted)]">
              <tr>
                <th className="px-5 py-3">Model</th>
                <th className="px-5 py-3">Operation</th>
                <th className="px-5 py-3 text-right">In / Out Tokens</th>
                <th className="px-5 py-3 text-right">Latency</th>
                <th className="px-5 py-3 text-right">Est. Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {data.usageLogs.length === 0 ? (
                <tr><td colSpan={5} className="px-5 py-10 text-center text-[var(--nx-muted)]">No usage records yet.</td></tr>
              ) : (
                data.usageLogs.map((u) => (
                  <tr key={u.id}>
                    <td className="px-5 py-3 font-mono text-[12px] text-[var(--nx-text)]">{u.model}</td>
                    <td className="px-5 py-3 capitalize text-[var(--nx-muted)]">{u.operation}</td>
                    <td className="px-5 py-3 text-right tabular-nums text-[var(--nx-text)]">{u.tokensIn} / {u.tokensOut}</td>
                    <td className="px-5 py-3 text-right tabular-nums text-[var(--nx-muted)]">{u.latencyMs} ms</td>
                    <td className="px-5 py-3 text-right tabular-nums text-[var(--nx-text)]">${u.estimatedCostUsd.toFixed(5)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (section === 'licensing') {
    return (
      <div className="space-y-6">
        <div className="border-b border-[var(--nx-border)] pb-5">
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">Licensing & SaaS Entitlements</h1>
          <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
            Configurable plan matrix supporting freemium BYOK WordPress sites and managed cloud subscriptions.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {PLAN_TIERS.map((tier) => {
            const current = data.settings.activePlan === tier.id;
            return (
              <div
                key={tier.id}
                className={`rounded-xl border p-6 flex flex-col justify-between ${
                  current
                    ? 'border-[#7F54B3] bg-[#F7F2FC] dark:bg-[#201A2E]'
                    : 'border-[var(--nx-border)] bg-[var(--nx-surface)]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h2 className="text-[17px] font-semibold text-[var(--nx-text)]">{tier.name}</h2>
                    {current && <span className="text-[12px] font-medium text-[#7F54B3] dark:text-[#C4A8EE]">Current</span>}
                  </div>
                  <p className="mt-1 text-[12px] text-[var(--nx-muted)]">{tier.audience}</p>
                  <div className="mt-4 text-[28px] font-semibold tabular-nums text-[var(--nx-text)]">{tier.price}</div>
                  <dl className="mt-4 space-y-1.5 text-[12px] text-[var(--nx-muted)]">
                    <div>Assistants: <span className="text-[var(--nx-text)] font-medium">{tier.bots}</span></div>
                    <div>Quota: <span className="text-[var(--nx-text)] font-medium">{tier.credits}</span></div>
                    <div className="pt-1">{tier.highlights}</div>
                  </dl>
                </div>
                <button
                  type="button"
                  disabled={current}
                  onClick={async () => {
                    await apiRequest('/settings', { method: 'PUT', body: JSON.stringify({ activePlan: tier.id }) });
                    await onRefresh();
                  }}
                  className="mt-5 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] py-2 text-[12px] font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)] disabled:opacity-50"
                >
                  {current ? 'Active Plan' : `Preview ${tier.name} Entitlements`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (section === 'settings') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 border-b border-[var(--nx-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">Platform Settings & Privacy</h1>
            <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
              Retention policy, visitor consent enforcement, attribution windows, rate limiting, and WordPress uninstall options.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await apiRequest('/settings', { method: 'PUT', body: JSON.stringify(settingsDraft) });
              await onRefresh();
              setFeedback('Settings saved.');
            }}
            className="rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#674399]"
          >
            Save Settings
          </button>
        </div>

        {feedback && (
          <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] px-4 py-2.5 text-[13px] text-[var(--nx-text)]">
            {feedback}
          </div>
        )}

        <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 space-y-5 max-w-3xl">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="text-[12px]">
              <span className="font-medium text-[var(--nx-muted)]">Site Name</span>
              <input value={settingsDraft.siteName} onChange={(e) => setSettingsDraft({ ...settingsDraft, siteName: e.target.value })} className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]" />
            </label>
            <label className="text-[12px]">
              <span className="font-medium text-[var(--nx-muted)]">Operating Mode</span>
              <select value={settingsDraft.operatingMode} onChange={(e) => setSettingsDraft({ ...settingsDraft, operatingMode: e.target.value as 'byok' | 'managed' })} className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-[13px] text-[var(--nx-text)]">
                <option value="managed">Managed Nexora Cloud</option>
                <option value="byok">Bring Your Own Key (BYOK)</option>
              </select>
            </label>
            <label className="text-[12px]">
              <span className="font-medium text-[var(--nx-muted)]">Data Retention (Days)</span>
              <input type="number" min={7} max={3650} value={settingsDraft.retentionDays} onChange={(e) => setSettingsDraft({ ...settingsDraft, retentionDays: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 tabular-nums text-[13px] text-[var(--nx-text)]" />
            </label>
            <label className="text-[12px]">
              <span className="font-medium text-[var(--nx-muted)]">Attribution Window (Days)</span>
              <input type="number" min={1} max={90} value={settingsDraft.attributionWindowDays} onChange={(e) => setSettingsDraft({ ...settingsDraft, attributionWindowDays: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 tabular-nums text-[13px] text-[var(--nx-text)]" />
            </label>
            <label className="text-[12px]">
              <span className="font-medium text-[var(--nx-muted)]">Rate Limit (Chat msgs / min / IP)</span>
              <input type="number" min={5} max={300} value={settingsDraft.rateLimitPerMinute} onChange={(e) => setSettingsDraft({ ...settingsDraft, rateLimitPerMinute: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 tabular-nums text-[13px] text-[var(--nx-text)]" />
            </label>
          </div>
          <div className="space-y-2.5 text-[13px]">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input type="checkbox" checked={settingsDraft.consentRequired} onChange={(e) => setSettingsDraft({ ...settingsDraft, consentRequired: e.target.checked })} className="accent-[#7F54B3]" />
              Require visitor privacy consent before storing personal lead context
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input type="checkbox" checked={settingsDraft.enableAuditLogging} onChange={(e) => setSettingsDraft({ ...settingsDraft, enableAuditLogging: e.target.checked })} className="accent-[#7F54B3]" />
              Enable immutable Action Registry audit logging
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input type="checkbox" checked={settingsDraft.uninstallDeleteData} onChange={(e) => setSettingsDraft({ ...settingsDraft, uninstallDeleteData: e.target.checked })} className="accent-[#7F54B3]" />
              Delete custom WordPress database tables on plugin uninstall
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-[var(--nx-border)] pt-4">
            <button type="button" onClick={onClearDemo} className="rounded-lg border border-[var(--nx-border)] px-3.5 py-2 text-[12px] font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)]">
              Clear Demo Data
            </button>
            <button type="button" onClick={onRestoreDemo} className="rounded-lg border border-[var(--nx-border)] px-3.5 py-2 text-[12px] font-medium text-[#7F54B3] dark:text-[#C4A8EE]">
              Restore Demo Catalog
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Documentation + WordPress Plugin Source Explorer + Compatibility Matrix
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[var(--nx-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">Documentation & WordPress Plugin</h1>
          <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
            Inspect the installable PHP 8.1+ <span className="font-mono">nexora-ai-chatbot</span> plugin, PostgreSQL/pgvector schema, and builder compatibility matrix.
          </p>
        </div>
        <a
          href="/api/plugin/download"
          className="inline-flex items-center gap-2 rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#674399] whitespace-nowrap"
        >
          <Download className="h-4 w-4" />
          Download nexora-ai-chatbot.zip
        </a>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
          <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold text-[var(--nx-text)]">
            <FileCode2 className="h-4 w-4 text-[#7F54B3]" />
            Plugin Source Tree
          </div>
          <ul className="space-y-1 max-h-[420px] overflow-y-auto">
            {pluginFiles.map((f) => (
              <li key={f}>
                <button
                  type="button"
                  onClick={() => setSelectedFile(f)}
                  className={`w-full rounded-md px-2.5 py-1.5 text-left font-mono text-[11px] truncate transition-colors ${
                    selectedFile === f
                      ? 'bg-[#F7F2FC] text-[#674399] font-medium dark:bg-[#2A2040] dark:text-[#EDE4F7]'
                      : 'text-[var(--nx-muted)] hover:text-[var(--nx-text)]'
                  }`}
                >
                  {f}
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-8 rounded-xl border border-[var(--nx-border)] bg-[#171321] text-[#EDE4F7] overflow-hidden">
          <div className="border-b border-[#2C243D] px-4 py-2.5 font-mono text-[12px] text-[#C4A8EE]">
            nexora-ai-chatbot/{selectedFile}
          </div>
          <pre className="max-h-[420px] overflow-auto p-4 font-mono text-[12px] leading-relaxed">
            {fileContent}
          </pre>
        </div>
      </div>

      <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6">
        <h2 className="text-[16px] font-semibold text-[var(--nx-text)]">Theme & Page Builder Compatibility Matrix</h2>
        <p className="mt-0.5 text-[12px] text-[var(--nx-muted)]">
          Frontend widget mounts inside an isolated Shadow DOM host (<span className="font-mono">#nexora-chatbot-host</span>) with <span className="font-mono">all: initial</span>.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[var(--nx-border)] text-[12px] font-medium text-[var(--nx-muted)]">
              <tr>
                <th className="py-2 pr-4">Platform / Builder</th>
                <th className="py-2 pr-4">Integration Method</th>
                <th className="py-2 pr-4">Isolation Strategy</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {[
                ['WordPress 6.2+', 'Plugin bootstrap + dbDelta + WP-Cron', 'Scoped REST namespace nexora/v1', 'Implemented'],
                ['WooCommerce', 'Auto-detect class_exists("WooCommerce")', 'Server-side price/stock verification', 'Implemented'],
                ['Gutenberg', 'Native Block API v3 (block.json)', 'Render callback + Shadow DOM', 'Implemented'],
                ['Elementor / Divi / Avada', '[nexora_chatbot] shortcode slot', 'Shadow DOM prevents CSS leaks', 'Implemented'],
                ['Astra / Kadence', 'Footer host mount point', 'High z-index scoped container', 'Implemented'],
              ].map(([p, m, i, s]) => (
                <tr key={p}>
                  <td className="py-2.5 pr-4 font-medium text-[var(--nx-text)]">{p}</td>
                  <td className="py-2.5 pr-4 text-[var(--nx-muted)]">{m}</td>
                  <td className="py-2.5 pr-4 text-[var(--nx-muted)]">{i}</td>
                  <td className="py-2.5 font-medium text-[#7F54B3] dark:text-[#C4A8EE]">{s}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6">
        <h2 className="text-[16px] font-semibold text-[var(--nx-text)]">Implementation Status (Completed vs Pending)</h2>
        <div className="mt-3 grid grid-cols-1 gap-4 text-[13px] md:grid-cols-2">
          <div>
            <div className="font-semibold text-[var(--nx-text)] mb-1.5">Completed in this build</div>
            <ul className="space-y-1 text-[var(--nx-muted)] list-disc pl-5">
              <li>Installable WordPress plugin codebase + downloadable ZIP archive</li>
              <li>12 custom <span className="font-mono">wp_nexora_*</span> MySQL tables + PostgreSQL/pgvector schema</li>
              <li>Live Gemini streaming chat engine with RAG grounding &amp; 10 Action Registry tools</li>
              <li>WooCommerce catalog, session cart, coupons, and verified order lookup</li>
              <li>Human takeover inbox, lead scoring/CSV export, booking requests, Design Studio</li>
              <li>SSRF protection, AES-256-GCM encryption helper, HMAC webhook signing, audit logs</li>
            </ul>
          </div>
          <div>
            <div className="font-semibold text-[var(--nx-text)] mb-1.5">Planned / requires external credentials</div>
            <ul className="space-y-1 text-[var(--nx-muted)] list-disc pl-5">
              <li>Direct live OAuth connectors for HubSpot, GoHighLevel, and external calendars</li>
              <li>PDF/DOCX binary server parser worker for large uploaded documents</li>
              <li>Hosted PostgreSQL + pgvector + Redis multi-tenant cloud deployment</li>
              <li>Live Stripe/LemonSqueezy billing webhook verification adapter</li>
              <li>Automated PHPUnit &amp; WordPress multisite matrix CI pipeline</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
