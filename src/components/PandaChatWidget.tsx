import { FormEvent, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Loader2, Maximize2, Send, X } from 'lucide-react';
import { ChatMessage } from '../types/research';
import { PANDA_AVATAR_SRC } from './ResearchChatPanel';
import { loadAIProviderConfig } from '../lib/aiProviders';

interface Props {
  messages: ChatMessage[];
  projectContext: string;
  projectTitle: string;
  onSaveMessage: (role: 'user' | 'assistant', content: string) => Promise<void>;
  onExpandFullChat: () => void;
}

export function PandaChatWidget({
  messages,
  projectContext,
  projectTitle,
  onSaveMessage,
  onExpandFullChat,
}: Props) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [streamingText, setStreamingText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, messages.length, streamingText]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = input.trim();
    if (!clean || loading) return;
    setError('');
    setInput('');
    setLoading(true);
    setStreamingText('');

    try {
      await onSaveMessage('user', clean);
      const providerCfg = loadAIProviderConfig();
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: clean,
          history: messages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
          projectContext,
          aiProvider: providerCfg.provider,
          aiModel: providerCfg.model,
        }),
      });
      if (!resp.ok || !resp.body) {
        const errData = await resp.json().catch(() => ({ error: 'Chat request failed.' }));
        throw new Error(errData.error || 'Chat request failed.');
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullAssistant = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';
        for (const rawEvent of events) {
          const lines = rawEvent.split('\n');
          const eventName = lines.find((l) => l.startsWith('event:'))?.slice(6).trim();
          const dataStr = lines.find((l) => l.startsWith('data:'))?.slice(5).trim();
          if (!dataStr) continue;
          const payload = JSON.parse(dataStr);
          if (eventName === 'delta' && payload.text) {
            fullAssistant += payload.text;
            setStreamingText(fullAssistant);
          } else if (eventName === 'error') {
            throw new Error(payload.message || 'Streaming error.');
          }
        }
      }

      if (fullAssistant.trim()) {
        await onSaveMessage('assistant', fullAssistant.trim());
      }
      setStreamingText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete response.');
      setStreamingText('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-3">
      {open && (
        <div
          className="w-[min(390px,calc(100vw-2rem))] h-[500px] max-h-[calc(100vh-120px)] rounded-2xl border border-cyan-500/35 shadow-[0_18px_50px_rgba(2,6,23,0.65)] flex flex-col overflow-hidden text-slate-100"
          style={{
            background:
              'radial-gradient(circle at top right, rgba(168,85,247,0.16), transparent 45%), #060d20',
          }}
        >
          {/* Drawer Header */}
          <div className="px-4 py-3 border-b border-slate-800 bg-[#09132d] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-white p-0.5 border border-cyan-400/70 overflow-hidden shrink-0">
                <img
                  src={PANDA_AVATAR_SRC}
                  alt="ResearchX Panda"
                  className="w-full h-full object-cover object-top rounded-full"
                />
              </div>
              <div className="min-w-0">
                <p className="font-display text-xs font-bold text-white truncate">
                  ResearchX Panda Assistant
                </p>
                <p className="text-[10px] text-slate-400 truncate">{projectTitle}</p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onExpandFullChat();
                }}
                title="Open full chat inference view"
                aria-label="Open full chat"
                className="p-1.5 text-slate-400 hover:text-cyan-300 rounded-md cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close assistant"
                className="p-1.5 text-slate-400 hover:text-white rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Drawer Body */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
            {messages.length === 0 && !streamingText ? (
              <div className="py-4 flex flex-col items-center text-center">
                <div className="bg-white rounded-2xl p-1.5 border border-cyan-300/60 shadow-[0_0_24px_rgba(34,211,238,0.25)] mb-3">
                  <img
                    src={PANDA_AVATAR_SRC}
                    alt="Hello! I'm your ResearchX AI Chat Assistant"
                    className="w-40 h-auto object-contain rounded-xl"
                  />
                </div>
                <p className="text-xs font-medium text-white">Hi! Need help with your research?</p>
                <p className="text-[11px] text-slate-400 mt-1 max-w-[260px]">
                  Ask about uploaded papers, OLS results, hypotheses, or any of the seven agents.
                </p>
              </div>
            ) : (
              <>
                {messages.slice(-12).map((msg) => (
                  <div
                    key={msg.messageId}
                    className={`rounded-xl border px-3 py-2.5 text-xs ${
                      msg.role === 'user'
                        ? 'bg-[#0e1b3d] border-slate-700 text-slate-100 ml-6'
                        : 'bg-[#0a142a] border-cyan-500/25 text-slate-200 mr-4'
                    }`}
                  >
                    <p
                      className={`text-[10px] font-semibold mb-1 ${
                        msg.role === 'user' ? 'text-slate-400' : 'text-cyan-300'
                      }`}
                    >
                      {msg.role === 'user' ? 'You' : 'ResearchX Panda'}
                    </p>
                    <div className="leading-relaxed [&_strong]:text-white [&_ul]:list-disc [&_ul]:ml-4 [&_code]:bg-slate-800 [&_code]:px-1 [&_code]:rounded">
                      {msg.role === 'user' ? (
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      ) : (
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      )}
                    </div>
                  </div>
                ))}
                {streamingText && (
                  <div className="rounded-xl border border-cyan-500/35 bg-[#0a142a] px-3 py-2.5 text-xs text-slate-200 mr-4">
                    <p className="text-[10px] font-semibold text-cyan-300 mb-1 flex items-center gap-1">
                      ResearchX Panda <Loader2 className="w-3 h-3 animate-spin" />
                    </p>
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamingText}</ReactMarkdown>
                  </div>
                )}
                {loading && !streamingText && (
                  <div className="flex items-center gap-1.5 text-[11px] text-cyan-300 px-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Thinking...
                  </div>
                )}
              </>
            )}
            <div ref={bottomRef} />
          </div>

          {error && (
            <p className="mx-3 mb-2 text-[11px] text-rose-200 bg-rose-950/70 border border-rose-500/40 rounded px-2.5 py-1.5">
              {error}
            </p>
          )}

          {/* Drawer Input */}
          <form onSubmit={handleSubmit} className="p-3 border-t border-slate-800 bg-[#09132d] flex items-center gap-2 shrink-0">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading}
              placeholder="Ask ResearchX Panda..."
              className="flex-1 px-3 py-2 text-xs text-white placeholder:text-slate-400 bg-[#0d193d] border border-slate-700 rounded-lg focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send message"
              className="p-2 rounded-lg text-white bg-gradient-to-r from-cyan-400 to-purple-500 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* Floating Panda Launcher Button */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={open ? 'Close ResearchX Panda Chatbot' : 'Open ResearchX Panda Chatbot'}
        className="group flex items-center gap-2.5 pl-1 pr-3.5 py-1 rounded-full bg-[#060f2b] border border-cyan-400/60 shadow-[0_8px_28px_rgba(34,211,238,0.32)] hover:border-cyan-300 transition-all cursor-pointer"
      >
        <div className="w-11 h-11 rounded-full bg-white p-0.5 border border-cyan-300 overflow-hidden shrink-0">
          <img
            src={PANDA_AVATAR_SRC}
            alt="ResearchX AI Panda Chatbot"
            className="w-full h-full object-cover object-top rounded-full"
          />
        </div>
        <span className="text-xs font-semibold text-white whitespace-nowrap">
          {open ? 'Close Chat' : 'Panda AI Chat'}
        </span>
      </button>
    </div>
  );
}
