import { Globe, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import { useState } from 'react';
import { apiRequest } from '../../api';
import type { KnowledgeGap, KnowledgeSource } from '../../types';

interface KnowledgeViewProps {
  sources: KnowledgeSource[];
  totalChunks: number;
  gaps: KnowledgeGap[];
  onRefresh: () => Promise<void>;
}

export function KnowledgeView({ sources, totalChunks, gaps, onRefresh }: KnowledgeViewProps) {
  const [mode, setMode] = useState<'none' | 'text' | 'url'>('none');
  const [title, setTitle] = useState('');
  const [type, setType] = useState<KnowledgeSource['type']>('faq');
  const [urlInput, setUrlInput] = useState('');
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const handleFetchUrl = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ title: string; content: string; url: string }>('/knowledge/fetch-url', {
        method: 'POST',
        body: JSON.stringify({ url: urlInput }),
      });
      setTitle(res.title);
      setContent(res.content);
      setType('url');
      setFeedback({ kind: 'ok', text: `Extracted ${res.content.length} characters. Click Index Source to save.` });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to fetch URL.' });
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setMode('text');
      setTitle(file.name.replace(/\.(txt|md|csv)$/i, ''));
      setType('txt');
      setContent(String(reader.result || ''));
      setFeedback({ kind: 'ok', text: `Loaded ${file.name}. Review and click Index Source.` });
    };
    reader.readAsText(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ chunksCreated: number }>('/knowledge', {
        method: 'POST',
        body: JSON.stringify({ title, type, url: urlInput || undefined, content, schedule: 'manual' }),
      });
      setTitle('');
      setContent('');
      setUrlInput('');
      setMode('none');
      await onRefresh();
      setFeedback({ kind: 'ok', text: `Indexed successfully into ${res.chunksCreated} semantic chunk(s).` });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Indexing failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async (id: string) => {
    setBusy(true);
    try {
      await apiRequest(`/knowledge/${id}/sync`, { method: 'POST' });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/knowledge/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  const handleResolveGap = async (id: string) => {
    await apiRequest(`/knowledge-gaps/${id}/resolve`, { method: 'PUT' });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[var(--nx-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">Knowledge Base (RAG)</h1>
          <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
            {sources.length} indexed source(s) · <span className="tabular-nums">{totalChunks}</span> searchable chunks · Duplicate detection enabled.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)] whitespace-nowrap">
            <Upload className="h-4 w-4" />
            Upload TXT/MD
            <input type="file" accept=".txt,.md,.csv" onChange={handleFileUpload} className="hidden" />
          </label>
          <button
            type="button"
            onClick={() => setMode(mode === 'url' ? 'none' : 'url')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)] whitespace-nowrap"
          >
            <Globe className="h-4 w-4" />
            Crawl URL
          </button>
          <button
            type="button"
            onClick={() => setMode(mode === 'text' ? 'none' : 'text')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#7F54B3] px-3.5 py-2 text-[13px] font-medium text-white hover:bg-[#674399] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Add Source
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-[13px] ${
            feedback.kind === 'err'
              ? 'border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200'
              : 'border-[var(--nx-border)] bg-[var(--nx-surface-subtle)] text-[var(--nx-text)]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {mode !== 'none' && (
        <form
          onSubmit={handleSave}
          className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 space-y-4"
        >
          {mode === 'url' && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/shipping-policy (public HTTP/HTTPS only)"
                className="flex-1 rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
              />
              <button
                type="button"
                disabled={busy || !urlInput}
                onClick={handleFetchUrl}
                className="rounded-lg border border-[#7F54B3] px-4 py-2 text-[13px] font-medium text-[#7F54B3] hover:bg-[#F7F2FC] dark:text-[#C4A8EE] whitespace-nowrap"
              >
                Extract text
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="sm:col-span-2 text-[13px]">
              <span className="font-medium text-[var(--nx-text)]">Source Title</span>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Student Discount Policy"
                className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
              />
            </label>
            <label className="text-[13px]">
              <span className="font-medium text-[var(--nx-text)]">Type</span>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as KnowledgeSource['type'])}
                className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-[13px] text-[var(--nx-text)]"
              >
                <option value="faq">FAQ</option>
                <option value="page">WordPress Page</option>
                <option value="post">Blog Post</option>
                <option value="url">Crawled URL</option>
                <option value="txt">Uploaded Document</option>
              </select>
            </label>
          </div>
          <label className="block text-[13px]">
            <span className="font-medium text-[var(--nx-text)]">Verified Content</span>
            <textarea
              required
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Paste verified business facts, policies, pricing details, or documentation..."
              className="mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
            />
          </label>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#674399] disabled:opacity-50"
            >
              Index Source
            </button>
            <button
              type="button"
              onClick={() => setMode('none')}
              className="rounded-lg border border-[var(--nx-border)] px-4 py-2 text-[13px] font-medium text-[var(--nx-text)]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-[var(--nx-border)] text-[12px] font-medium text-[var(--nx-muted)]">
            <tr>
              <th className="px-5 py-3">Source</th>
              <th className="px-5 py-3">Type</th>
              <th className="px-5 py-3 text-right">Chunks</th>
              <th className="px-5 py-3">Status</th>
              <th className="px-5 py-3">Last Synced</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--nx-border)]">
            {sources.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-12 text-center text-[var(--nx-muted)]">
                  No knowledge sources indexed yet. Add a policy, FAQ, or URL above to ground Nexora AI responses.
                </td>
              </tr>
            ) : (
              sources.map((src) => (
                <tr key={src.id} className="hover:bg-[var(--nx-surface-subtle)]/40">
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-[var(--nx-text)]">{src.title}</div>
                    <div className="text-[11px] font-mono text-[var(--nx-muted)]">
                      {src.url || src.fileName || `hash:${src.contentHash}`}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-[var(--nx-muted)] capitalize">{src.type}</td>
                  <td className="px-5 py-3.5 text-right tabular-nums text-[var(--nx-text)]">{src.chunkCount}</td>
                  <td className="px-5 py-3.5 text-[var(--nx-text)] capitalize">{src.status}</td>
                  <td className="px-5 py-3.5 text-[12px] text-[var(--nx-muted)] tabular-nums">
                    {new Date(src.lastSyncedAt).toLocaleDateString()}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSync(src.id)}
                        aria-label="Re-sync source"
                        className="rounded-md p-1.5 text-[var(--nx-muted)] hover:text-[#7F54B3]"
                      >
                        <RefreshCw className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(src.id)}
                        aria-label="Delete source"
                        className="rounded-md p-1.5 text-[var(--nx-muted)] hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {gaps.length > 0 && (
        <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6">
          <h2 className="text-[16px] font-semibold text-[var(--nx-text)]">Detected Knowledge Gaps</h2>
          <p className="mt-0.5 text-[12px] text-[var(--nx-muted)]">
            Questions where Nexora had insufficient verified website knowledge.
          </p>
          <div className="mt-4 divide-y divide-[var(--nx-border)]">
            {gaps.map((g) => (
              <div key={g.id} className="flex items-center justify-between gap-4 py-3 text-[13px]">
                <div>
                  <div className="font-medium text-[var(--nx-text)]">{g.query}</div>
                  <div className="text-[12px] text-[var(--nx-muted)] tabular-nums">
                    Asked {g.count}× · {g.status}
                  </div>
                </div>
                {g.status === 'open' && (
                  <button
                    type="button"
                    onClick={() => handleResolveGap(g.id)}
                    className="rounded-lg border border-[var(--nx-border)] px-3 py-1.5 text-[12px] font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)]"
                  >
                    Mark resolved
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
