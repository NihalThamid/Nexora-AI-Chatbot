import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { apiRequest } from '../../api';
import type { ActionDefinition, BotConfig } from '../../types';

interface AssistantsViewProps {
  bots: BotConfig[];
  actions: ActionDefinition[];
  onRefresh: () => Promise<void>;
}

export function AssistantsView({ bots, actions, onRefresh }: AssistantsViewProps) {
  const [selectedId, setSelectedId] = useState<string>(bots[0]?.id || '');
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string>('');
  const [draft, setDraft] = useState({
    name: '',
    role: 'Sales & Support Assistant',
    greeting: 'Hello! How can I assist you today?',
    systemPrompt:
      'You are a helpful business assistant. Prioritize verified website knowledge and never invent prices, discounts, or order details.',
    model: 'gemini-helium',
    thinkingLevel: 'low' as const,
    maxLengthStyle: 'balanced' as const,
    language: 'en',
  });

  const active = bots.find((b) => b.id === selectedId) || bots[0];

  const handleToggleStatus = async (bot: BotConfig) => {
    setFeedback('');
    try {
      await apiRequest(`/bots/${bot.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: bot.status === 'active' ? 'paused' : 'active' }),
      });
      await onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to update assistant.');
    }
  };

  const handleSaveField = async (bot: BotConfig, patch: Partial<BotConfig>) => {
    setSaving(true);
    setFeedback('');
    try {
      await apiRequest(`/bots/${bot.id}`, { method: 'PUT', body: JSON.stringify(patch) });
      await onRefresh();
      setFeedback('Assistant configuration saved.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback('');
    try {
      const created = await apiRequest<BotConfig>('/bots', {
        method: 'POST',
        body: JSON.stringify({
          ...draft,
          enabledTools: actions.map((a) => a.name),
          provider: 'gemini',
        }),
      });
      setCreating(false);
      setDraft({ ...draft, name: '' });
      setSelectedId(created.id);
      await onRefresh();
      setFeedback(`Created "${created.name}".`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Could not create assistant.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (bot: BotConfig) => {
    setFeedback('');
    try {
      await apiRequest(`/bots/${bot.id}`, { method: 'DELETE' });
      await onRefresh();
      setSelectedId(bots.find((b) => b.id !== bot.id)?.id || '');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[var(--nx-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">AI Assistants</h1>
          <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
            Manage assistant personas, Gemini models, thinking depth, multilingual behavior, and allowed tools.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="inline-flex items-center gap-2 rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#674399] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          New Assistant
        </button>
      </div>

      {feedback && (
        <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] px-4 py-2.5 text-[13px] text-[var(--nx-text)]">
          {feedback}
        </div>
      )}

      {creating && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 space-y-4"
        >
          <h2 className="text-[16px] font-semibold text-[var(--nx-text)]">Create AI Assistant</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-[13px]">
              <span className="font-medium text-[var(--nx-text)]">Name</span>
              <input
                required
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="e.g., Support Concierge"
                className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
              />
            </label>
            <label className="block text-[13px]">
              <span className="font-medium text-[var(--nx-text)]">Role</span>
              <input
                required
                value={draft.role}
                onChange={(e) => setDraft({ ...draft, role: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
              />
            </label>
            <label className="block text-[13px]">
              <span className="font-medium text-[var(--nx-text)]">Model</span>
              <select
                value={draft.model}
                onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-[13px] text-[var(--nx-text)]"
              >
                <option value="gemini-helium">gemini-helium (Default)</option>
                <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Fast)</option>
                <option value="gemini-4-hydrogen">gemini-4-hydrogen (Balanced)</option>
              </select>
            </label>
            <label className="block text-[13px]">
              <span className="font-medium text-[var(--nx-text)]">Greeting</span>
              <input
                required
                value={draft.greeting}
                onChange={(e) => setDraft({ ...draft, greeting: e.target.value })}
                className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
              />
            </label>
          </div>
          <label className="block text-[13px]">
            <span className="font-medium text-[var(--nx-text)]">System Instructions</span>
            <textarea
              required
              rows={3}
              value={draft.systemPrompt}
              onChange={(e) => setDraft({ ...draft, systemPrompt: e.target.value })}
              className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
            />
          </label>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#674399] disabled:opacity-50"
            >
              {saving ? 'Creating...' : 'Create Assistant'}
            </button>
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="rounded-lg border border-[var(--nx-border)] px-4 py-2 text-[13px] font-medium text-[var(--nx-text)]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-2">
          {bots.map((bot) => (
            <button
              key={bot.id}
              type="button"
              onClick={() => setSelectedId(bot.id)}
              className={`w-full rounded-xl border p-4 text-left transition-colors ${
                active?.id === bot.id
                  ? 'border-[#7F54B3] bg-[#F7F2FC] dark:bg-[#201A2E]'
                  : 'border-[var(--nx-border)] bg-[var(--nx-surface)] hover:bg-[var(--nx-surface-subtle)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[14px] text-[var(--nx-text)]">{bot.name}</span>
                <span className="text-[11px] font-medium text-[var(--nx-muted)]">
                  {bot.status === 'active' ? 'Active' : 'Paused'}
                </span>
              </div>
              <div className="mt-1 text-[12px] text-[var(--nx-muted)]">{bot.role}</div>
              <div className="mt-2 font-mono text-[11px] text-[#7F54B3] dark:text-[#C4A8EE]">
                {bot.model} · {bot.enabledTools.length} tools
              </div>
            </button>
          ))}
        </div>

        {active && (
          <div className="lg:col-span-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--nx-border)] pb-4">
              <div>
                <h2 className="text-[18px] font-semibold text-[var(--nx-text)]">{active.name}</h2>
                <p className="text-[13px] text-[var(--nx-muted)]">{active.description || active.role}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleStatus(active)}
                  className="rounded-lg border border-[var(--nx-border)] px-3 py-1.5 text-[12px] font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)]"
                >
                  {active.status === 'active' ? 'Pause assistant' : 'Activate assistant'}
                </button>
                {bots.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleDelete(active)}
                    aria-label="Delete assistant"
                    className="rounded-lg border border-[var(--nx-border)] p-1.5 text-[var(--nx-muted)] hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="text-[12px]">
                <span className="font-medium text-[var(--nx-muted)]">Model</span>
                <select
                  value={active.model}
                  onChange={(e) => handleSaveField(active, { model: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-[13px] text-[var(--nx-text)]"
                >
                  <option value="gemini-helium">gemini-helium</option>
                  <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                  <option value="gemini-4-hydrogen">gemini-4-hydrogen</option>
                </select>
              </label>
              <label className="text-[12px]">
                <span className="font-medium text-[var(--nx-muted)]">Thinking Depth</span>
                <select
                  value={active.thinkingLevel}
                  onChange={(e) =>
                    handleSaveField(active, { thinkingLevel: e.target.value as BotConfig['thinkingLevel'] })
                  }
                  className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-[13px] text-[var(--nx-text)]"
                >
                  <option value="minimal">Minimal (Fastest)</option>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                </select>
              </label>
              <label className="text-[12px]">
                <span className="font-medium text-[var(--nx-muted)]">Response Length</span>
                <select
                  value={active.maxLengthStyle}
                  onChange={(e) =>
                    handleSaveField(active, { maxLengthStyle: e.target.value as BotConfig['maxLengthStyle'] })
                  }
                  className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-[13px] text-[var(--nx-text)]"
                >
                  <option value="concise">Concise</option>
                  <option value="balanced">Balanced</option>
                  <option value="detailed">Detailed</option>
                </select>
              </label>
            </div>

            <div className="space-y-2">
              <div className="text-[12px] font-medium text-[var(--nx-muted)]">Allowed Agentic Tools</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {actions.map((tool) => {
                  const enabled = active.enabledTools.includes(tool.name);
                  return (
                    <label
                      key={tool.name}
                      className="flex items-start gap-2.5 rounded-lg border border-[var(--nx-border)] p-3 text-[12px] cursor-pointer hover:bg-[var(--nx-surface-subtle)]"
                    >
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={() => {
                          const next = enabled
                            ? active.enabledTools.filter((t) => t !== tool.name)
                            : [...active.enabledTools, tool.name];
                          void handleSaveField(active, { enabledTools: next });
                        }}
                        className="mt-0.5 accent-[#7F54B3]"
                      />
                      <span>
                        <span className="block font-medium text-[var(--nx-text)]">{tool.label}</span>
                        <span className="text-[var(--nx-muted)] font-mono text-[11px]">{tool.name}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <label className="block text-[12px]">
              <span className="font-medium text-[var(--nx-muted)]">System Prompt</span>
              <textarea
                rows={4}
                defaultValue={active.systemPrompt}
                onBlur={(e) => {
                  if (e.target.value !== active.systemPrompt) {
                    void handleSaveField(active, { systemPrompt: e.target.value });
                  }
                }}
                className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );
}
