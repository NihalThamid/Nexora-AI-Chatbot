import { Pause, Play, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { apiRequest } from '../../api';
import type { ConversationRecord } from '../../types';

interface ConversationsViewProps {
  conversations: ConversationRecord[];
  onRefresh: () => Promise<void>;
  mode?: 'inbox' | 'agents';
}

export function ConversationsView({ conversations, onRefresh, mode = 'inbox' }: ConversationsViewProps) {
  const [filter, setFilter] = useState<'all' | 'human_active' | 'escalated' | 'resolved'>('all');
  const [selectedId, setSelectedId] = useState<string>(conversations[0]?.id || '');
  const [agentReply, setAgentReply] = useState('');
  const [noteText, setNoteText] = useState('');
  const [busy, setBusy] = useState(false);

  const filtered = conversations.filter((c) => {
    if (filter === 'all') return true;
    if (filter === 'human_active') return c.humanTakeover || c.status === 'human_active';
    return c.status === filter;
  });

  const active = filtered.find((c) => c.id === selectedId) || filtered[0];

  const handleTakeover = async (conv: ConversationRecord, next: boolean) => {
    setBusy(true);
    try {
      await apiRequest(`/conversations/${conv.id}/takeover`, {
        method: 'PUT',
        body: JSON.stringify({ humanTakeover: next, assignedAgent: next ? 'Nihal Thamid' : undefined }),
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleResolve = async (conv: ConversationRecord) => {
    setBusy(true);
    try {
      await apiRequest(`/conversations/${conv.id}/takeover`, {
        method: 'PUT',
        body: JSON.stringify({ humanTakeover: false, status: 'resolved' }),
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || !agentReply.trim()) return;
    setBusy(true);
    try {
      await apiRequest(`/conversations/${active.id}/agent-reply`, {
        method: 'POST',
        body: JSON.stringify({ content: agentReply.trim() }),
      });
      setAgentReply('');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || !noteText.trim()) return;
    setBusy(true);
    try {
      await apiRequest(`/conversations/${active.id}/notes`, {
        method: 'POST',
        body: JSON.stringify({ text: noteText.trim() }),
      });
      setNoteText('');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (conv: ConversationRecord) => {
    await apiRequest(`/conversations/${conv.id}`, { method: 'DELETE' });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[var(--nx-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">
            {mode === 'agents' ? 'Live Agents & Human Handover' : 'Conversations Inbox'}
          </h1>
          <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
            Take over live conversations at any time. Once paused, Nexora AI stops replying automatically.
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-[var(--nx-surface-subtle)] p-1">
          {(['all', 'human_active', 'escalated', 'resolved'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap ${
                filter === tab
                  ? 'bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-sm'
                  : 'text-[var(--nx-muted)] hover:text-[var(--nx-text)]'
              }`}
            >
              {tab === 'all' ? 'All' : tab === 'human_active' ? 'Human Active' : tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-6 py-16 text-center">
          <p className="text-[15px] font-medium text-[var(--nx-text)]">No conversations match this filter</p>
          <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
            Use the live chatbot widget to start a new thread, or switch filters above.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-2 max-h-[640px] overflow-y-auto pr-1">
            {filtered.map((conv) => (
              <button
                key={conv.id}
                type="button"
                onClick={() => setSelectedId(conv.id)}
                className={`w-full rounded-xl border p-4 text-left transition-colors ${
                  active?.id === conv.id
                    ? 'border-[#7F54B3] bg-[#F7F2FC] dark:bg-[#201A2E]'
                    : 'border-[var(--nx-border)] bg-[var(--nx-surface)] hover:bg-[var(--nx-surface-subtle)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-[13px] text-[var(--nx-text)]">
                    {conv.visitorName}
                  </span>
                  <span className="shrink-0 text-[11px] font-medium text-[#7F54B3] dark:text-[#C4A8EE]">
                    {conv.humanTakeover ? 'Human Active' : conv.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="mt-1 truncate text-[12px] text-[var(--nx-muted)]">
                  {conv.messages[conv.messages.length - 1]?.content || 'No messages yet'}
                </p>
                <div className="mt-1.5 text-[11px] text-[var(--nx-muted)]">
                  {conv.intent.replace(/_/g, ' ')} · {conv.sentiment} · {conv.visitorPage}
                </div>
              </button>
            ))}
          </div>

          {active && (
            <div className="lg:col-span-8 flex flex-col rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--nx-border)] px-5 py-4">
                <div>
                  <h2 className="text-[15px] font-semibold text-[var(--nx-text)]">{active.visitorName}</h2>
                  <p className="text-[12px] text-[var(--nx-muted)]">
                    Page: {active.visitorPage} · Language: {active.language.toUpperCase()} · Sentiment: {active.sentiment}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleTakeover(active, !active.humanTakeover)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium whitespace-nowrap ${
                      active.humanTakeover
                        ? 'border border-[var(--nx-border)] text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)]'
                        : 'bg-[#7F54B3] text-white hover:bg-[#674399]'
                    }`}
                  >
                    {active.humanTakeover ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                    {active.humanTakeover ? 'Resume AI' : 'Take Over'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleResolve(active)}
                    className="rounded-lg border border-[var(--nx-border)] px-3 py-1.5 text-[12px] font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)]"
                  >
                    Resolve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(active)}
                    aria-label="Delete conversation"
                    className="rounded-lg border border-[var(--nx-border)] p-1.5 text-[var(--nx-muted)] hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto p-5 max-h-[380px]">
                {active.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-start' : 'items-end'}`}
                  >
                    <div className="mb-1 text-[11px] text-[var(--nx-muted)]">
                      {msg.role === 'user' ? active.visitorName : msg.role === 'agent' ? 'Human Agent' : 'Nexora AI'}
                      {msg.responseTimeMs ? ` · ${msg.responseTimeMs} ms` : ''}
                      {msg.tokensUsed ? ` · ${msg.tokensUsed} tok` : ''}
                    </div>
                    <div
                      className={`max-w-[85%] rounded-xl px-4 py-2.5 text-[13px] leading-relaxed ${
                        msg.role === 'user'
                          ? 'border border-[var(--nx-border)] bg-[var(--nx-bg)] text-[var(--nx-text)]'
                          : msg.role === 'agent'
                          ? 'bg-[#24212B] text-white dark:bg-[#3A2F54]'
                          : 'bg-[#F7F2FC] text-[#24212B] dark:bg-[#2A2040] dark:text-[#EDE4F7]'
                      }`}
                    >
                      <ReactMarkdown>{msg.content}</ReactMarkdown>
                    </div>
                    {msg.toolCalls && msg.toolCalls.length > 0 && (
                      <div className="mt-1 text-[11px] text-[var(--nx-muted)] font-mono">
                        {msg.toolCalls.map((t) => `${t.name}: ${t.summary}`).join(' · ')}
                      </div>
                    )}
                    {msg.citations && msg.citations.length > 0 && (
                      <div className="mt-1 text-[11px] text-[#7F54B3] dark:text-[#C4A8EE]">
                        Sources: {msg.citations.map((c) => c.sourceTitle).join(' · ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <form onSubmit={handleReply} className="flex gap-2 border-t border-[var(--nx-border)] p-4">
                <input
                  value={agentReply}
                  onChange={(e) => setAgentReply(e.target.value)}
                  placeholder="Reply as human agent (automatically pauses AI for this thread)..."
                  className="flex-1 rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
                />
                <button
                  type="submit"
                  disabled={busy || !agentReply.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#674399] disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </button>
              </form>

              <div className="border-t border-[var(--nx-border)] bg-[var(--nx-surface-subtle)]/50 px-5 py-3">
                <div className="text-[11px] font-medium text-[var(--nx-muted)] mb-2">Internal Notes</div>
                <div className="space-y-1.5 mb-2">
                  {active.internalNotes.map((n) => (
                    <div key={n.id} className="text-[12px] text-[var(--nx-text)]">
                      <span className="font-medium">{n.author}:</span> {n.text}
                    </div>
                  ))}
                </div>
                <form onSubmit={handleAddNote} className="flex gap-2">
                  <input
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Add private note for team..."
                    className="flex-1 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-1.5 text-[12px] text-[var(--nx-text)]"
                  />
                  <button
                    type="submit"
                    className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--nx-text)]"
                  >
                    Save note
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
