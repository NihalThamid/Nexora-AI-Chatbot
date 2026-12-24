import type { BootstrapPayload, CartState, ChatMessage } from './types';

export async function apiRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    throw new Error((data && (data.error || data.message)) || `Request failed (${res.status})`);
  }
  return data as T;
}

export function fetchBootstrap(): Promise<BootstrapPayload> {
  return apiRequest<BootstrapPayload>('/bootstrap');
}

export interface StreamChatCallbacks {
  onMeta?: (info: { conversationId: string; humanTakeover: boolean }) => void;
  onDelta?: (text: string) => void;
  onTool?: (info: { name: string; status: string; summary: string }) => void;
  onComplete?: (payload: { conversationId: string; message: ChatMessage; cart: CartState; modelUsed: string }) => void;
  onDonePaused?: (notice: string, conversationId: string) => void;
  onError?: (message: string) => void;
}

export async function streamChatMessage(
  body: {
    conversationId?: string;
    botId?: string;
    message: string;
    visitorPage?: string;
    sessionId: string;
    confirmAction?: boolean;
  },
  callbacks: StreamChatCallbacks
): Promise<void> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    let message = `Chat request failed (${res.status})`;
    try {
      const parsed = JSON.parse(errText);
      message = parsed.error || message;
    } catch {
      // ignore
    }
    callbacks.onError?.(message);
    return;
  }

  const reader = res.body?.getReader();
  if (!reader) {
    callbacks.onError?.('Streaming response unavailable.');
    return;
  }

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() || '';

    for (const frame of frames) {
      const lines = frame.split('\n');
      let eventType = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) eventType = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      try {
        const payload = JSON.parse(dataStr);
        if (eventType === 'meta') callbacks.onMeta?.(payload);
        else if (eventType === 'delta') callbacks.onDelta?.(payload.text || '');
        else if (eventType === 'tool') callbacks.onTool?.(payload);
        else if (eventType === 'complete') callbacks.onComplete?.(payload);
        else if (eventType === 'done' && payload.pausedNotice) {
          callbacks.onDonePaused?.(payload.pausedNotice, payload.conversationId);
        } else if (eventType === 'error') {
          callbacks.onError?.(payload.error || 'AI generation failed.');
        }
      } catch {
        // ignore malformed chunk
      }
    }
  }
}
