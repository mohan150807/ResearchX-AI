import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { loadAIProviderConfig } from '../lib/aiProviders';
import {
  ArrowRight,
  BarChart3,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Send,
  Sparkles,
  User,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AgentRunState,
  ChatMessage,
  DatasetAnalysis,
  WorkspaceTab,
} from '../types/research';

export const PANDA_AVATAR_SRC = '/assets/aistudio/Screenshot_2026-12-22_172812_e3915c2c.png';

interface Props {
  messages: ChatMessage[];
  projectContext: string;
  projectTitle: string;
  analysis?: DatasetAnalysis | null;
  agents?: AgentRunState[];
  onSaveMessage: (role: 'user' | 'assistant', content: string) => Promise<void>;
  onNavigate?: (tab: WorkspaceTab) => void;
}

const SUGGESTIONS = [
  'Summarize the strongest statistical predictors and their p-values.',
  'What methodological limitations or leakage risks did the Critic flag?',
  'Which hypotheses remain unverified proposals needing controlled testing?',
  'Compare the literature findings and research gaps with our dataset results.',
];

function formatMessageTime(value: unknown): string {
  if (!value) return 'Just now';
  try {
    if (typeof value === 'object' && value !== null) {
      const rec = value as { toDate?: () => Date; toMillis?: () => number; seconds?: number };
      if (typeof rec.toDate === 'function') {
        const d = rec.toDate();
        if (d instanceof Date && !Number.isNaN(d.getTime())) {
          return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        }
      }
      if (typeof rec.toMillis === 'function') {
        const ms = rec.toMillis();
        if (typeof ms === 'number' && !Number.isNaN(ms)) {
          return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        }
      }
      if (typeof rec.seconds === 'number') {
        return new Date(rec.seconds * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }
    }
    if (value instanceof Date) {
      return value.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    if (typeof value === 'number') {
      return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    if (typeof value === 'string') {
      const parsed = Date.parse(value);
      if (!Number.isNaN(parsed)) {
        return new Date(parsed).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }
    }
  } catch {
    // fallback
  }
  return 'Saved';
}

function NeuralInferenceCard({
  analysis,
  agents,
  onNavigate,
}: {
  analysis?: DatasetAnalysis | null;
  agents?: AgentRunState[];
  onNavigate?: (tab: WorkspaceTab) => void;
}) {
  const reg = analysis?.regression ?? null;
  const chartData = useMemo(() => {
    if (!reg?.fittedSample?.length) return [];
    return reg.fittedSample.slice(0, 28).map((pt, idx) => ({
      idx: idx + 1,
      actual: Number(pt.actual.toFixed(2)),
      predicted: Number(pt.predicted.toFixed(2)),
    }));
  }, [reg]);

  const sources = useMemo(() => {
    const lit = agents?.find((a) => a.agentId === 'literature');
    const raw = lit?.outputData?.sources;
    return Array.isArray(raw) ? (raw as Array<{ title: string; url: string }>).slice(0, 4) : [];
  }, [agents]);

  const completedAgents = useMemo(
    () => (agents ?? []).filter((a) => a.status === 'completed' || a.status === 'approved').length,
    [agents]
  );

  if (!reg && sources.length === 0 && completedAgents === 0) return null;

  return (
    <div className="mt-4 space-y-3">
      {/* Main Embedded Visualization Panel mirroring the dark inference layout */}
      {reg && chartData.length > 0 && (
        <div className="rounded-xl border border-cyan-500/25 bg-[#060f26] p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <p className="text-xs font-semibold text-cyan-200">
              Empirical Model Fit — {reg.target} (OLS)
            </p>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
              >
                <BarChart3 className="w-3 h-3" />
                Full Analytics
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
            <div className="md:col-span-8 h-40">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
                  <defs>
                    <linearGradient id="rx-chat-actual" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#22d3ee" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="rx-chat-pred" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#a855f7" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#a855f7" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="idx" stroke="#475569" fontSize={10} tickLine={false} axisLine={false} />
                  <YAxis stroke="#475569" fontSize={10} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid #334155',
                      borderRadius: '8px',
                      fontSize: '11px',
                      color: '#f8fafc',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="actual"
                    name="Actual"
                    stroke="#22d3ee"
                    strokeWidth={2}
                    fill="url(#rx-chat-actual)"
                  />
                  <Area
                    type="monotone"
                    dataKey="predicted"
                    name="Predicted"
                    stroke="#c084fc"
                    strokeWidth={1.8}
                    fill="url(#rx-chat-pred)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <div className="md:col-span-4 space-y-2">
              <div className="rounded-lg border border-slate-700/80 bg-[#0b1633] px-3 py-2.5 text-center">
                <p className="text-[10px] font-mono text-slate-400">Model Fit (R² / Adj R²)</p>
                <p className="font-mono text-sm font-semibold text-cyan-300 tabular-nums mt-0.5">
                  {reg.rSquared.toFixed(3)} / {reg.adjRSquared.toFixed(3)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-700/80 bg-[#0b1633] px-3 py-2.5 text-center">
                <p className="text-[10px] font-mono text-slate-400">RMSE · Sample Size</p>
                <p className="font-mono text-sm font-semibold text-purple-300 tabular-nums mt-0.5">
                  {reg.rmse.toFixed(2)} · n = {reg.n}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Lower Split Inference Cards: Agent Snapshot + Grounded Citations */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-700/70 bg-[#081229] p-3.5">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] font-semibold text-slate-200">
              Seven-Agent Status
            </span>
            <span className="text-[11px] font-mono text-emerald-400 tabular-nums">
              {completedAgents} / 7 ready
            </span>
          </div>
          <div className="flex items-center gap-1.5 mb-2">
            {(agents ?? []).map((a) => (
              <span
                key={a.agentId}
                title={`${a.agentName}: ${a.status}`}
                className={`h-2 flex-1 rounded-full ${
                  a.status === 'completed' || a.status === 'approved'
                    ? 'bg-emerald-400'
                    : a.status === 'running'
                      ? 'bg-cyan-400'
                      : a.status === 'revision_required'
                        ? 'bg-amber-400'
                        : a.status === 'failed'
                          ? 'bg-rose-400'
                          : 'bg-slate-700'
                }`}
              />
            ))}
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('agents')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
            >
              Inspect Agents <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="rounded-xl border border-slate-700/70 bg-[#081229] p-3.5">
          <p className="text-[11px] font-semibold text-slate-200 mb-2">
            Grounded Sources ({sources.length})
          </p>
          {sources.length === 0 ? (
            <p className="text-[11px] text-slate-400">
              Run the Literature agent to attach verified URL citations here.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {sources.map((src, i) => (
                <li key={i} className="flex items-center gap-1.5 text-[11px]">
                  <ExternalLink className="w-3 h-3 text-cyan-400 shrink-0" />
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-cyan-300 hover:underline truncate"
                  >
                    {src.title || src.url}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

export function ResearchChatPanel({
  messages,
  projectContext,
  projectTitle,
  analysis,
  agents,
  onSaveMessage,
  onNavigate,
}: Props) {
  const [input, setInput] = useState('');
  const [streamingText, setStreamingText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingText]);

  const sendQuestion = async (question: string) => {
    const clean = question.trim();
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
          history: messages.slice(-10).map((m) => ({ role: m.role, content: m.content })),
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

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    sendQuestion(input);
  };

  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.messageId;

  return (
    <div
      className="rounded-2xl border border-slate-800 overflow-hidden flex flex-col h-[calc(100vh-172px)] min-h-[560px] text-slate-100 relative shadow-xl"
      style={{
        background:
          'radial-gradient(ellipse 65% 45% at 15% 10%, rgba(14,165,233,0.14) 0%, transparent 65%), radial-gradient(ellipse 55% 45% at 88% 85%, rgba(168,85,247,0.14) 0%, transparent 65%), linear-gradient(180deg, #050b1a 0%, #070e22 100%)',
      }}
    >
      {/* Top Dark Inference Header with Panda Mascot Avatar */}
      <div className="px-5 py-3.5 border-b border-slate-800/90 bg-[#08122b]/90 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-white p-0.5 border-2 border-cyan-400/70 shadow-[0_0_16px_rgba(34,211,238,0.35)] shrink-0 overflow-hidden">
            <img
              src={PANDA_AVATAR_SRC}
              alt="ResearchX AI Panda Assistant"
              className="w-full h-full object-cover object-top rounded-full"
            />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
              <span>ResearchX AI</span>
              <span className="bg-gradient-to-r from-cyan-400 to-purple-400 bg-clip-text text-transparent">
                Panda Assistant
              </span>
            </h2>
            <p className="text-[11px] text-slate-400 truncate">
              Project-grounded inference across 7 agents · {projectTitle}
            </p>
          </div>
        </div>
        <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-mono text-cyan-300 bg-cyan-950/60 border border-cyan-500/30 rounded-md px-2.5 py-1 shrink-0">
          <Sparkles className="w-3 h-3" />
          Live Context Ready
        </span>
      </div>

      {/* Stacked Dark Inference Messages Feed */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
        {messages.length === 0 && !streamingText ? (
          <div className="max-w-2xl mx-auto py-6 flex flex-col items-center text-center">
            {/* Hero Panda Mascot Card */}
            <div className="relative mb-5 rx-animate-float">
              <div className="absolute -inset-3 rounded-3xl bg-gradient-to-r from-cyan-500/25 via-blue-500/20 to-purple-500/25 blur-xl" />
              <div className="relative rounded-2xl bg-white p-2 border border-cyan-300/60 shadow-[0_0_32px_rgba(34,211,238,0.28)]">
                <img
                  src={PANDA_AVATAR_SRC}
                  alt="Hello! I'm your ResearchX AI Chat Assistant"
                  className="w-60 sm:w-72 h-auto object-contain rounded-xl"
                />
              </div>
            </div>

            <h3 className="font-display text-lg font-bold text-white mb-1.5">
              Ask your ResearchX AI Panda Assistant
            </h3>
            <p className="text-xs sm:text-sm text-slate-400 max-w-lg mb-6">
              Query your uploaded PDFs, exact OLS regression coefficients, literature gaps,
              hypotheses, and Critic verification notes in one unified inference view.
            </p>

            <div className="grid sm:grid-cols-2 gap-2.5 w-full text-left">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => sendQuestion(s)}
                  className="p-3.5 text-xs text-slate-200 bg-[#0c1733]/90 border border-slate-700/80 rounded-xl hover:border-cyan-400/60 hover:bg-[#102046] transition-colors cursor-pointer"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-w-4xl mx-auto space-y-4">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.messageId}
                  className={`rounded-xl border p-4 sm:p-5 ${
                    isUser
                      ? 'bg-[#0c162e]/90 border-slate-700/75'
                      : 'bg-[#0a142a]/95 border-cyan-500/25 shadow-[0_8px_30px_rgba(2,6,23,0.45)]'
                  }`}
                >
                  {/* Sender Header Row (matching reference pic 2) */}
                  <div className="flex items-center justify-between gap-3 mb-2.5">
                    <div className="flex items-center gap-2.5">
                      {isUser ? (
                        <div className="w-7 h-7 rounded-md bg-blue-600/25 border border-blue-400/40 flex items-center justify-center shrink-0">
                          <User className="w-3.5 h-3.5 text-cyan-300" />
                        </div>
                      ) : (
                        <div className="w-7 h-7 rounded-full bg-white p-0.5 border border-cyan-400/70 overflow-hidden shrink-0">
                          <img
                            src={PANDA_AVATAR_SRC}
                            alt="ResearchX AI"
                            className="w-full h-full object-cover object-top rounded-full"
                          />
                        </div>
                      )}
                      <span
                        className={`text-xs font-semibold ${
                          isUser ? 'text-slate-100' : 'text-cyan-300'
                        }`}
                      >
                        {isUser ? 'You' : 'ResearchX AI Assistant'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {!isUser && (
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard?.writeText(msg.content);
                            setCopiedId(msg.messageId);
                            window.setTimeout(() => setCopiedId(null), 1600);
                          }}
                          className="text-slate-500 hover:text-cyan-300 transition-colors cursor-pointer"
                          aria-label="Copy response"
                        >
                          {copiedId === msg.messageId ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {formatMessageTime(msg.createdAt)}
                      </span>
                    </div>
                  </div>

                  {/* Message Body */}
                  {isUser ? (
                    <p className="text-sm text-slate-100 leading-relaxed whitespace-pre-wrap pl-9">
                      {msg.content}
                    </p>
                  ) : (
                    <div className="pl-9">
                      <div className="text-sm text-slate-200 leading-relaxed space-y-2.5 [&_strong]:text-white [&_a]:text-cyan-300 [&_a]:underline [&_code]:font-mono [&_code]:text-xs [&_code]:bg-slate-800/90 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_ul]:list-disc [&_ul]:ml-5 [&_ol]:list-decimal [&_ol]:ml-5 [&_h1]:text-base [&_h1]:font-bold [&_h1]:text-white [&_h2]:text-sm [&_h2]:font-bold [&_h2]:text-cyan-200 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-slate-100 [&_table]:w-full [&_table]:text-xs [&_th]:text-left [&_th]:p-2 [&_th]:bg-slate-800/70 [&_th]:border [&_th]:border-slate-700 [&_td]:p-2 [&_td]:border [&_td]:border-slate-800">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      </div>

                      {/* Attach rich embedded inference panel beneath the latest assistant message */}
                      {msg.messageId === lastAssistantId && (
                        <NeuralInferenceCard
                          analysis={analysis}
                          agents={agents}
                          onNavigate={onNavigate}
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {streamingText && (
              <div className="rounded-xl border border-cyan-500/35 bg-[#0a142a]/95 p-4 sm:p-5">
                <div className="flex items-center gap-2.5 mb-2.5">
                  <div className="w-7 h-7 rounded-full bg-white p-0.5 border border-cyan-400/70 overflow-hidden shrink-0">
                    <img
                      src={PANDA_AVATAR_SRC}
                      alt="ResearchX AI"
                      className="w-full h-full object-cover object-top rounded-full"
                    />
                  </div>
                  <span className="text-xs font-semibold text-cyan-300">
                    ResearchX AI Assistant
                  </span>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400 ml-1" />
                </div>
                <div className="pl-9 text-sm text-slate-200 leading-relaxed space-y-2 [&_strong]:text-white [&_code]:font-mono [&_code]:text-xs [&_code]:bg-slate-800/90 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded [&_ul]:list-disc [&_ul]:ml-5">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamingText}</ReactMarkdown>
                </div>
              </div>
            )}

            {loading && !streamingText && (
              <div className="rounded-xl border border-slate-700/70 bg-[#0a142a]/80 px-4 py-3 flex items-center gap-2.5 text-xs text-cyan-300">
                <Loader2 className="w-4 h-4 animate-spin" />
                Panda Assistant is analyzing project memory, citations, and model results...
              </div>
            )}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="mx-5 mb-2 px-3.5 py-2 text-xs text-rose-200 bg-rose-950/70 border border-rose-500/40 rounded-lg">
          {error}
        </div>
      )}

      {/* Dark Glowing Prompt Composer */}
      <form
        onSubmit={handleSubmit}
        className="p-4 border-t border-slate-800/90 bg-[#08122b]/95 flex items-center gap-2.5 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={loading}
          placeholder="Ask ResearchX Panda about your papers, OLS stats, hypotheses, or gaps..."
          className="flex-1 px-4 py-2.5 text-sm text-white placeholder:text-slate-400 bg-[#0d193d] border border-slate-700 rounded-xl focus:outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/20"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-cyan-400 via-blue-500 to-purple-500 hover:from-cyan-300 hover:via-blue-400 hover:to-purple-400 rounded-xl disabled:opacity-50 shadow-[0_0_20px_rgba(56,189,248,0.28)] transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          Send
        </button>
      </form>
    </div>
  );
}
