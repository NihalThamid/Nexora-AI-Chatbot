import { Maximize2, Mic, Minimize2, RotateCcw, Send, ShoppingCart, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { apiRequest, streamChatMessage } from '../api';
import type { CartState, ChatMessage, ChatMessageCard, ProductRecord, WidgetSettings } from '../types';

interface ChatWidgetProps {
  settings: WidgetSettings;
  botId?: string;
  sessionId: string;
  open: boolean;
  onToggleOpen: (next: boolean) => void;
  onCartChange: (cart: CartState) => void;
  onConversationUpdated: () => Promise<void>;
  inlinePreview?: boolean;
}

export function ChatWidget({
  settings,
  botId,
  sessionId,
  open,
  onToggleOpen,
  onCartChange,
  onConversationUpdated,
  inlinePreview = false,
}: ChatWidgetProps) {
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [activeTool, setActiveTool] = useState<string>('');
  const [expanded, setExpanded] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [listening, setListening] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, streamingText, activeTool]);

  const radiusClass =
    settings.borderRadius === 'sharp'
      ? 'rounded-md'
      : settings.borderRadius === 'soft'
      ? 'rounded-3xl'
      : 'rounded-2xl';

  const fontSizeClass =
    settings.fontSize === 'sm' ? 'text-[12px]' : settings.fontSize === 'lg' ? 'text-[15px]' : 'text-[13px]';

  const isDarkWidget = settings.themeMode === 'dark';

  const headerStyle: React.CSSProperties =
    settings.headerStyle === 'gradient'
      ? { background: `linear-gradient(135deg, ${settings.primaryColor}, ${settings.secondaryColor})`, color: '#ffffff' }
      : settings.headerStyle === 'minimal'
      ? { background: isDarkWidget ? '#1E182B' : '#FFFFFF', color: isDarkWidget ? '#F2EEF7' : '#24212B', borderBottom: '1px solid rgba(127,84,179,0.2)' }
      : { background: settings.primaryColor, color: '#ffffff' };

  const handleReset = () => {
    setConversationId(undefined);
    setMessages([]);
    setStreamingText('');
    setActiveTool('');
    setErrorMsg('');
  };

  const handleAddToCartFromCard = async (productId: string) => {
    try {
      const cart = await apiRequest<CartState>(`/cart/${sessionId}/add`, {
        method: 'POST',
        body: JSON.stringify({ productId, quantity: 1 }),
      });
      onCartChange(cart);
      setMessages((prev) => [
        ...prev,
        {
          id: `local_${Date.now()}`,
          conversationId: conversationId || 'local',
          role: 'system',
          content: `Added item to cart. Current total: $${cart.total.toFixed(2)} (${cart.items.reduce((s, i) => s + i.quantity, 0)} item(s)).`,
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add item to cart.');
    }
  };

  const speakText = (text: string) => {
    if (!settings.enableTTS || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const utt = new SpeechSynthesisUtterance(text.replace(/[*_`#]/g, ''));
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utt);
  };

  const handleVoiceInput = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; start: () => void } }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; start: () => void } }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setErrorMsg('Voice input is not supported in this browser.');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    setListening(true);
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript || '';
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || streaming) return;
    setInput('');
    setErrorMsg('');
    setStreaming(true);
    setStreamingText('');
    setActiveTool('');

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      conversationId: conversationId || 'pending',
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);

    await streamChatMessage(
      {
        conversationId,
        botId,
        message: trimmed,
        visitorPage: '/shop',
        sessionId,
      },
      {
        onMeta: (info) => setConversationId(info.conversationId),
        onTool: (info) => setActiveTool(`Running ${info.name} — ${info.summary}`),
        onDelta: (chunk) => setStreamingText((prev) => prev + chunk),
        onDonePaused: (notice, cid) => {
          setConversationId(cid);
          setStreaming(false);
          setStreamingText('');
          setActiveTool('');
          setMessages((prev) => [
            ...prev,
            {
              id: `sys_${Date.now()}`,
              conversationId: cid,
              role: 'system',
              content: notice,
              createdAt: new Date().toISOString(),
            },
          ]);
          void onConversationUpdated();
        },
        onComplete: (payload) => {
          setConversationId(payload.conversationId);
          setStreaming(false);
          setStreamingText('');
          setActiveTool('');
          setMessages((prev) => [...prev, payload.message]);
          onCartChange(payload.cart);
          speakText(payload.message.content);
          void onConversationUpdated();
        },
        onError: (msg) => {
          setStreaming(false);
          setStreamingText('');
          setActiveTool('');
          setErrorMsg(msg);
        },
      }
    );
  };

  const renderCard = (card: ChatMessageCard, idx: number) => {
    if (card.type === 'product_list' && Array.isArray(card.data)) {
      const products = card.data as ProductRecord[];
      return (
        <div key={idx} className="mt-2 space-y-2">
          {products.map((p) => (
            <div
              key={p.id}
              className={`flex gap-3 rounded-xl border p-2.5 ${
                isDarkWidget ? 'border-[#332949] bg-[#1E182B]' : 'border-[#E9E4EF] bg-white'
              }`}
            >
              {p.imageUrl && (
                <img
                  src={p.imageUrl}
                  alt={p.name}
                  referrerPolicy="no-referrer"
                  className="h-14 w-16 shrink-0 rounded-lg object-cover"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12px] font-semibold">{p.name}</div>
                <div className="text-[11px] opacity-75 tabular-nums">
                  ${p.salePrice ?? p.price} · {p.stockQty} in stock
                </div>
                <button
                  type="button"
                  onClick={() => handleAddToCartFromCard(p.id)}
                  className="mt-1 inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-white"
                  style={{ backgroundColor: settings.primaryColor }}
                >
                  <ShoppingCart className="h-3 w-3" />
                  Add to cart
                </button>
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (card.type === 'product_comparison' && Array.isArray(card.data)) {
      const products = card.data as ProductRecord[];
      return (
        <div
          key={idx}
          className={`mt-2 overflow-x-auto rounded-xl border p-2.5 text-[11px] ${
            isDarkWidget ? 'border-[#332949] bg-[#1E182B]' : 'border-[#E9E4EF] bg-white'
          }`}
        >
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-current/10">
                <th className="py-1 pr-2 font-medium">Spec</th>
                {products.map((p) => (
                  <th key={p.id} className="py-1 pr-2 font-semibold">{p.name.split(' ')[0]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-current/10">
                <td className="py-1 pr-2 opacity-70">Price</td>
                {products.map((p) => (
                  <td key={p.id} className="py-1 pr-2 tabular-nums font-medium">${p.salePrice ?? p.price}</td>
                ))}
              </tr>
              <tr>
                <td className="py-1 pr-2 opacity-70">RAM</td>
                {products.map((p) => (
                  <td key={p.id} className="py-1 pr-2">{p.specs.RAM || '—'}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      );
    }

    if (card.type === 'lead_captured' || card.type === 'booking_request' || card.type === 'order_status' || card.type === 'action_notice' || card.type === 'cart_summary') {
      return (
        <div
          key={idx}
          className={`mt-2 rounded-xl border p-2.5 text-[11px] ${
            isDarkWidget ? 'border-[#3E3259] bg-[#241C35]' : 'border-[#E9E4EF] bg-[#F7F2FC]'
          }`}
        >
          <div className="font-semibold">{card.title || card.type.replace(/_/g, ' ')}</div>
          <div className="mt-0.5 opacity-80">
            {card.type === 'booking_request'
              ? 'Status: requested (pending calendar provider confirmation).'
              : card.type === 'lead_captured'
              ? 'Lead securely recorded with consent.'
              : card.type === 'cart_summary'
              ? `Cart total updated: $${((card.data as CartState)?.total || 0).toFixed(2)}`
              : card.type === 'order_status'
              ? 'Identity verified before displaying order record.'
              : 'Please confirm to proceed with this action.'}
          </div>
        </div>
      );
    }

    return null;
  };

  const panelBody = (
    <div
      className={`flex flex-col overflow-hidden border shadow-2xl ${radiusClass} ${
        isDarkWidget ? 'border-[#332949] bg-[#171321] text-[#F2EEF7]' : 'border-[#E9E4EF] bg-white text-[#24212B]'
      }`}
      style={
        inlinePreview
          ? { width: '100%', maxWidth: '400px', height: '560px' }
          : {
              width: expanded ? 'min(680px, calc(100vw - 32px))' : `min(${settings.widthPx}px, calc(100vw - 32px))`,
              height: expanded ? 'min(760px, calc(100vh - 48px))' : `min(${settings.heightPx}px, calc(100vh - 110px))`,
            }
      }
      role="dialog"
      aria-label={settings.brandName}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3.5" style={headerStyle}>
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={settings.avatarUrl || '/src/assets/images/nexora_avatar_1798065914775.jpg'}
            alt={settings.brandName}
            referrerPolicy="no-referrer"
            className="h-8 w-8 rounded-full object-cover border border-white/25 bg-white"
          />
          <div className="min-w-0">
            <div className="truncate text-[14px] font-semibold leading-tight">{settings.brandName}</div>
            <div className="truncate text-[11px] opacity-85">AI Sales & Support Agent</div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            aria-label="New conversation"
            className="rounded-md p-1.5 opacity-85 hover:bg-black/10 hover:opacity-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          {!inlinePreview && (
            <>
              <button
                type="button"
                onClick={() => setExpanded((e) => !e)}
                aria-label={expanded ? 'Exit fullscreen' : 'Expand chat'}
                className="rounded-md p-1.5 opacity-85 hover:bg-black/10 hover:opacity-100"
              >
                {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => onToggleOpen(false)}
                aria-label="Minimize chat"
                className="rounded-md p-1.5 opacity-85 hover:bg-black/10 hover:opacity-100"
              >
                <X className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </div>

      <div ref={scrollRef} className={`flex-1 overflow-y-auto p-4 space-y-3 ${fontSizeClass}`}>
        {messages.length === 0 && !streaming && (
          <div className="space-y-4 py-3">
            <div>
              <h3 className="text-[16px] font-semibold">{settings.welcomeTitle}</h3>
              <p className="mt-1 text-[12px] opacity-75">{settings.welcomeSubtitle}</p>
            </div>
            <div className="space-y-1.5">
              {settings.suggestedPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className={`block w-full rounded-xl border px-3 py-2 text-left text-[12px] transition-colors ${
                    isDarkWidget
                      ? 'border-[#332949] hover:bg-[#231B33]'
                      : 'border-[#E9E4EF] hover:bg-[#F7F2FC]'
                  }`}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
            <div
              className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 leading-relaxed ${
                msg.role === 'user'
                  ? 'text-white'
                  : msg.role === 'system'
                  ? 'text-[11px] italic opacity-80 bg-transparent px-1'
                  : settings.bubbleStyle === 'outlined'
                  ? isDarkWidget
                    ? 'border border-[#3E3259] bg-transparent'
                    : 'border border-[#E9E4EF] bg-transparent'
                  : isDarkWidget
                  ? 'bg-[#231B33]'
                  : 'bg-[#F7F2FC]'
              }`}
              style={msg.role === 'user' ? { backgroundColor: settings.primaryColor } : undefined}
            >
              {msg.role === 'assistant' ? <ReactMarkdown>{msg.content}</ReactMarkdown> : msg.content}
            </div>
            {msg.cards?.map((c, i) => renderCard(c, i))}
            {msg.citations && msg.citations.length > 0 && (
              <div className="mt-1 px-1 text-[10px] opacity-70">
                Verified sources: {msg.citations.map((c) => c.sourceTitle).join(' · ')}
              </div>
            )}
            {msg.toolCalls && msg.toolCalls.length > 0 && (
              <div className="mt-0.5 px-1 font-mono text-[10px] opacity-65">
                {msg.toolCalls.map((t) => `${t.name}`).join(', ')}
              </div>
            )}
            {msg.role === 'assistant' && settings.enableTTS && (
              <button
                type="button"
                onClick={() => speakText(msg.content)}
                className="mt-1 inline-flex items-center gap-1 px-1 text-[10px] opacity-70 hover:opacity-100"
              >
                <Volume2 className="h-3 w-3" /> Read aloud
              </button>
            )}
          </div>
        ))}

        {streaming && (
          <div className="flex flex-col items-start space-y-1">
            {activeTool && <div className="px-1 font-mono text-[11px] opacity-75">{activeTool}</div>}
            <div
              className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 leading-relaxed ${
                isDarkWidget ? 'bg-[#231B33]' : 'bg-[#F7F2FC]'
              }`}
            >
              {streamingText ? <ReactMarkdown>{streamingText}</ReactMarkdown> : <span className="opacity-70">Thinking...</span>}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[12px] text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
            {errorMsg}
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className={`flex items-center gap-2 border-t p-3 ${
          isDarkWidget ? 'border-[#332949]' : 'border-[#E9E4EF]'
        }`}
      >
        {settings.enableVoiceInput && (
          <button
            type="button"
            onClick={handleVoiceInput}
            aria-label="Voice input"
            className={`rounded-lg p-2 transition-colors ${
              listening ? 'bg-[#7F54B3] text-white' : 'opacity-70 hover:opacity-100'
            }`}
          >
            <Mic className="h-4 w-4" />
          </button>
        )}
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about products, policies, or orders..."
          className={`flex-1 rounded-lg border px-3 py-2 text-[13px] outline-none ${
            isDarkWidget
              ? 'border-[#332949] bg-[#1E182B] text-white placeholder:text-[#8E84A2]'
              : 'border-[#E9E4EF] bg-[#F9F8FB] text-[#24212B]'
          }`}
        />
        <button
          type="submit"
          disabled={streaming || !input.trim()}
          aria-label="Send message"
          className="rounded-lg p-2 text-white disabled:opacity-40"
          style={{ backgroundColor: settings.primaryColor }}
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );

  if (inlinePreview) return panelBody;

  const sideClass = settings.launcherPosition === 'bottom-left' ? 'left-5' : 'right-5';

  return (
    <div className={`fixed bottom-5 ${sideClass} z-50 flex flex-col items-end gap-3`}>
      {open && panelBody}
      {!open && (
        <button
          type="button"
          onClick={() => onToggleOpen(true)}
          aria-label="Open Nexora AI Chatbot"
          className="flex h-14 w-14 items-center justify-center rounded-full text-white shadow-xl transition-transform hover:scale-105"
          style={{ backgroundColor: settings.primaryColor }}
        >
          <img
            src={settings.avatarUrl || '/src/assets/images/nexora_avatar_1798065914775.jpg'}
            alt="Chat"
            referrerPolicy="no-referrer"
            className="h-11 w-11 rounded-full object-cover"
          />
        </button>
      )}
    </div>
  );
}
