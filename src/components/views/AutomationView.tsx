import { ArrowRight, Play, Plus } from 'lucide-react';
import { useState } from 'react';
import { apiRequest } from '../../api';
import type { ActionDefinition, ActionLog, WorkflowRecord } from '../../types';

interface AutomationViewProps {
  workflows: WorkflowRecord[];
  actions: ActionDefinition[];
  actionLogs: ActionLog[];
  onRefresh: () => Promise<void>;
}

export function AutomationView({ workflows, actions, actionLogs, onRefresh }: AutomationViewProps) {
  const [selectedId, setSelectedId] = useState<string>(workflows[0]?.id || '');
  const [tab, setTab] = useState<'workflows' | 'actions' | 'logs'>('workflows');
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTrigger, setNewTrigger] = useState('intent:service_inquiry');
  const [notice, setNotice] = useState('');

  const activeWf = workflows.find((w) => w.id === selectedId) || workflows[0];

  const handleToggleWorkflow = async (wf: WorkflowRecord) => {
    await apiRequest(`/workflows/${wf.id}`, { method: 'PUT', body: JSON.stringify({ active: !wf.active }) });
    await onRefresh();
  };

  const handleTestWorkflow = async (wf: WorkflowRecord) => {
    await apiRequest(`/workflows/${wf.id}/test`, { method: 'POST' });
    setNotice(`Test run executed for "${wf.name}" — logged to Action Audit Logs.`);
    await onRefresh();
  };

  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    const created = await apiRequest<WorkflowRecord>('/workflows', {
      method: 'POST',
      body: JSON.stringify({ name: newName, trigger: newTrigger }),
    });
    setNewName('');
    setCreating(false);
    setSelectedId(created.id);
    await onRefresh();
  };

  const handleUpdateAction = async (name: string, patch: Partial<ActionDefinition>) => {
    await apiRequest(`/actions/${name}`, { method: 'PUT', body: JSON.stringify(patch) });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[var(--nx-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">Automation & Action Registry</h1>
          <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
            Visual workflow pipelines, allowlisted server-side AI tools, confirmation gates, and audit trails.
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-[var(--nx-surface-subtle)] p-1 shrink-0">
          {(['workflows', 'actions', 'logs'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded-md px-3 py-1.5 text-[12px] font-medium whitespace-nowrap ${
                tab === t
                  ? 'bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-sm'
                  : 'text-[var(--nx-muted)] hover:text-[var(--nx-text)]'
              }`}
            >
              {t === 'workflows' ? 'Workflow Builder' : t === 'actions' ? 'Action Registry' : 'Audit Logs'}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] px-4 py-2.5 text-[13px] text-[var(--nx-text)]">
          {notice}
        </div>
      )}

      {tab === 'workflows' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="text-[13px] text-[var(--nx-muted)]">{workflows.length} configured workflow(s)</div>
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#7F54B3] px-3.5 py-2 text-[13px] font-medium text-white hover:bg-[#674399]"
            >
              <Plus className="h-4 w-4" />
              New Workflow
            </button>
          </div>

          {creating && (
            <form onSubmit={handleCreateWorkflow} className="flex flex-col gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 sm:flex-row">
              <input required placeholder="Workflow name" value={newName} onChange={(e) => setNewName(e.target.value)} className="flex-1 rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]" />
              <select value={newTrigger} onChange={(e) => setNewTrigger(e.target.value)} className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-[13px] text-[var(--nx-text)]">
                <option value="intent:service_inquiry">Intent: Service Inquiry</option>
                <option value="event:stock_unavailable">Event: Out of Stock</option>
                <option value="event:cart_abandoned">Event: Cart Abandoned</option>
                <option value="event:unanswered_query">Event: Knowledge Gap</option>
              </select>
              <button type="submit" className="rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white">Create</button>
            </form>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {workflows.map((wf) => (
              <button
                key={wf.id}
                type="button"
                onClick={() => setSelectedId(wf.id)}
                className={`rounded-xl border p-4 text-left transition-colors ${
                  activeWf?.id === wf.id
                    ? 'border-[#7F54B3] bg-[#F7F2FC] dark:bg-[#201A2E]'
                    : 'border-[var(--nx-border)] bg-[var(--nx-surface)] hover:bg-[var(--nx-surface-subtle)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[14px] text-[var(--nx-text)]">{wf.name}</span>
                  <span className="text-[11px] font-medium text-[var(--nx-muted)]">{wf.active ? 'Active' : 'Paused'}</span>
                </div>
                <p className="mt-1 text-[12px] text-[var(--nx-muted)]">{wf.description}</p>
                <div className="mt-2 font-mono text-[11px] tabular-nums text-[#7F54B3] dark:text-[#C4A8EE]">
                  {wf.trigger} · {wf.runsCount} runs
                </div>
              </button>
            ))}
          </div>

          {activeWf && (
            <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--nx-border)] pb-4">
                <div>
                  <h2 className="text-[16px] font-semibold text-[var(--nx-text)]">{activeWf.name}</h2>
                  <p className="text-[12px] text-[var(--nx-muted)]">Trigger: <span className="font-mono">{activeWf.trigger}</span></p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleWorkflow(activeWf)}
                    className="rounded-lg border border-[var(--nx-border)] px-3 py-1.5 text-[12px] font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)]"
                  >
                    {activeWf.active ? 'Pause' : 'Activate'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTestWorkflow(activeWf)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#7F54B3] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#674399]"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Test Run
                  </button>
                </div>
              </div>

              <div className="mt-6 overflow-x-auto pb-2">
                <div className="flex min-w-max items-center gap-3">
                  {activeWf.nodes.map((node, idx) => (
                    <div key={node.id} className="flex items-center gap-3">
                      <div className="w-44 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-bg)] p-3.5">
                        <div className="text-[11px] font-medium capitalize text-[#7F54B3] dark:text-[#C4A8EE]">
                          {node.type}
                        </div>
                        <div className="mt-1 text-[13px] font-semibold text-[var(--nx-text)]">{node.title}</div>
                        <div className="mt-1 text-[11px] font-mono text-[var(--nx-muted)]">{node.configSummary}</div>
                      </div>
                      {idx < activeWf.nodes.length - 1 && (
                        <ArrowRight className="h-4 w-4 shrink-0 text-[var(--nx-muted)]" />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'actions' && (
        <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[var(--nx-border)] text-[12px] font-medium text-[var(--nx-muted)]">
              <tr>
                <th className="px-5 py-3">Action Tool</th>
                <th className="px-5 py-3">Category</th>
                <th className="px-5 py-3 text-right">Rate / min</th>
                <th className="px-5 py-3 text-center">Confirm Gate</th>
                <th className="px-5 py-3 text-right">Enabled</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {actions.map((a) => (
                <tr key={a.name}>
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-[var(--nx-text)]">{a.label}</div>
                    <div className="text-[11px] font-mono text-[var(--nx-muted)]">{a.name}</div>
                    <div className="text-[12px] text-[var(--nx-muted)]">{a.description}</div>
                  </td>
                  <td className="px-5 py-3.5 capitalize text-[var(--nx-muted)]">{a.category}</td>
                  <td className="px-5 py-3.5 text-right tabular-nums text-[var(--nx-text)]">{a.rateLimitPerMin}</td>
                  <td className="px-5 py-3.5 text-center">
                    <input
                      type="checkbox"
                      checked={a.requireConfirmation}
                      onChange={() => handleUpdateAction(a.name, { requireConfirmation: !a.requireConfirmation })}
                      className="accent-[#7F54B3]"
                      aria-label={`Require confirmation for ${a.label}`}
                    />
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <input
                      type="checkbox"
                      checked={a.enabled}
                      onChange={() => handleUpdateAction(a.name, { enabled: !a.enabled })}
                      className="accent-[#7F54B3]"
                      aria-label={`Enable ${a.label}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'logs' && (
        <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[var(--nx-border)] text-[12px] font-medium text-[var(--nx-muted)]">
              <tr>
                <th className="px-5 py-3">Tool</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Summary</th>
                <th className="px-5 py-3 text-right">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {actionLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-12 text-center text-[var(--nx-muted)]">No action executions logged yet.</td>
                </tr>
              ) : (
                actionLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-5 py-3 font-mono text-[12px] text-[var(--nx-text)]">{log.actionName}</td>
                    <td className="px-5 py-3 capitalize text-[var(--nx-text)]">{log.status.replace(/_/g, ' ')}</td>
                    <td className="px-5 py-3 text-[var(--nx-muted)]">{log.resultSummary}</td>
                    <td className="px-5 py-3 text-right tabular-nums text-[var(--nx-muted)]">{log.durationMs} ms</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
