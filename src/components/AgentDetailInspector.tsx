import { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  ExternalLink,
  FileText,
  FlaskConical,
  Lightbulb,
  Loader2,
  Play,
  RotateCcw,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import { AgentId, AgentRunState, AuditLog, SEVEN_AGENTS } from '../types/research';
import { deriveAgentStatus, getAssignedTaskText } from '../lib/controlCenterMetrics';

interface AgentDetailInspectorProps {
  open: boolean;
  initialTab: 'output' | 'logs' | 'payload';
  agentId: AgentId;
  agents: AgentRunState[];
  auditLogs: AuditLog[];
  projectTitle?: string;
  runningPipeline: boolean;
  runningAgentId: AgentId | null;
  onClose: () => void;
  onSelectAgent: (id: AgentId) => void;
  onRerunAgent: (agentId: AgentId, revisionInstruction?: string) => Promise<void>;
  onStopAgent: (agentId: AgentId) => Promise<void>;
  onReviewAgent: (
    agentId: AgentId,
    decision: 'approved' | 'revision_required',
    note?: string
  ) => Promise<void>;
}

const DARK_PROSE_CLASS =
  'text-sm text-slate-200 leading-relaxed space-y-3 ' +
  '[&_h1]:font-display [&_h1]:text-lg [&_h1]:font-bold [&_h1]:text-white [&_h1]:mt-2 ' +
  '[&_h2]:font-display [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-sky-200 [&_h2]:mt-4 [&_h2]:pb-1.5 [&_h2]:border-b [&_h2]:border-white/10 ' +
  '[&_h3]:font-display [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-white [&_h3]:mt-3 ' +
  '[&_p]:text-slate-200 [&_ul]:list-disc [&_ul]:ml-5 [&_ol]:list-decimal [&_ol]:ml-5 [&_li]:text-slate-300 ' +
  '[&_table]:w-full [&_table]:border-collapse [&_table]:text-xs [&_table]:my-3 ' +
  '[&_th]:text-left [&_th]:bg-white/[0.06] [&_th]:text-sky-200 [&_th]:px-3 [&_th]:py-2 [&_th]:border [&_th]:border-white/10 ' +
  '[&_td]:px-3 [&_td]:py-2 [&_td]:border [&_td]:border-white/10 [&_td]:text-slate-300 ' +
  '[&_a]:text-sky-300 [&_a]:underline [&_code]:font-mono [&_code]:text-xs [&_code]:bg-white/10 [&_code]:text-sky-200 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded';

function getIcon(id: AgentId, cls = 'w-5 h-5') {
  switch (id) {
    case 'lead':
      return <Bot className={cls} />;
    case 'literature':
      return <BookOpen className={cls} />;
    case 'data':
      return <BarChart3 className={cls} />;
    case 'hypothesis':
      return <Lightbulb className={cls} />;
    case 'experiment':
      return <FlaskConical className={cls} />;
    case 'critic':
      return <ShieldCheck className={cls} />;
    case 'report':
      return <FileText className={cls} />;
  }
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return '—';
  try {
    if (
      typeof ts === 'object' &&
      ts !== null &&
      'toDate' in ts &&
      typeof (ts as { toDate: () => Date }).toDate === 'function'
    ) {
      return (ts as { toDate: () => Date }).toDate().toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    }
    if (ts instanceof Date) {
      return ts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
    if (typeof ts === 'string' || typeof ts === 'number') {
      return new Date(ts).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  } catch {
    return '—';
  }
  return '—';
}

export function AgentDetailInspector({
  open,
  initialTab,
  agentId,
  agents,
  auditLogs,
  projectTitle,
  runningPipeline,
  runningAgentId,
  onClose,
  onSelectAgent,
  onRerunAgent,
  onStopAgent,
  onReviewAgent,
}: AgentDetailInspectorProps) {
  const [view, setView] = useState<'output' | 'logs' | 'payload'>(initialTab);
  const [lastInitialTab, setLastInitialTab] = useState(initialTab);
  const [lastAgentId, setLastAgentId] = useState(agentId);
  const [instruction, setInstruction] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [logScope, setLogScope] = useState<'agent' | 'all'>('agent');

  if (initialTab !== lastInitialTab || agentId !== lastAgentId) {
    setLastInitialTab(initialTab);
    setLastAgentId(agentId);
    setView(initialTab);
  }

  const byId = useMemo(() => new Map(agents.map((a) => [a.agentId, a])), [agents]);
  const def = SEVEN_AGENTS.find((d) => d.id === agentId) ?? SEVEN_AGENTS[0];
  const active = byId.get(def.id);
  const derived = deriveAgentStatus(def, active, byId);
  const out = (active?.outputData ?? {}) as Record<string, unknown>;
  const isAnyRunning = runningPipeline || runningAgentId !== null;
  const isThisRunning =
    runningAgentId === def.id || (runningPipeline && active?.status === 'running');
  const hasOutput = Boolean(active && (active.summary || Object.keys(out).length > 0));
  const assignedTask = getAssignedTaskText(def, byId, projectTitle);
  const downstreamAgents = SEVEN_AGENTS.filter((a) => a.dependsOn.includes(def.id));

  const incompleteDeps = useMemo(
    () =>
      def.dependsOn.filter((depId) => {
        const s = byId.get(depId)?.status;
        return s !== 'completed' && s !== 'approved';
      }),
    [def.dependsOn, byId]
  );

  const filteredLogs = useMemo(() => {
    if (logScope === 'all') return auditLogs;
    return auditLogs.filter((l) => l.agentId === def.id);
  }, [auditLogs, def.id, logScope]);

  if (!open) return null;

  const statusColor =
    derived.key === 'running'
      ? 'text-sky-300'
      : derived.key === 'completed'
        ? 'text-emerald-300'
        : derived.key === 'failed'
          ? 'text-rose-300'
          : derived.key === 'needs_review'
            ? 'text-amber-300'
            : 'text-slate-300';

  const statusIcon =
    derived.key === 'running' ? (
      <Loader2 className="w-3.5 h-3.5 animate-spin" />
    ) : derived.key === 'completed' ? (
      <CheckCircle2 className="w-3.5 h-3.5" />
    ) : derived.key === 'failed' ? (
      <XCircle className="w-3.5 h-3.5" />
    ) : derived.key === 'needs_review' ? (
      <AlertTriangle className="w-3.5 h-3.5" />
    ) : (
      <Clock className="w-3.5 h-3.5" />
    );

  const handleRerun = async () => {
    await onRerunAgent(def.id, instruction.trim() || undefined);
    setInstruction('');
  };

  const handleStop = async () => {
    setStopping(true);
    try {
      await onStopAgent(runningAgentId ?? def.id);
    } finally {
      setStopping(false);
    }
  };

  const handleReview = async (decision: 'approved' | 'revision_required') => {
    setReviewing(true);
    try {
      await onReviewAgent(def.id, decision, instruction.trim() || undefined);
      if (decision === 'revision_required') setInstruction('');
    } finally {
      setReviewing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#020612]/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`${def.name} Inspector`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl h-full bg-[#070f22] border-l border-sky-400/25 flex flex-col shadow-2xl rx-feed-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-white/10 flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#701C3A] text-white flex items-center justify-center shrink-0">
              {getIcon(def.id)}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400 tabular-nums">
                <span>Agent {String(def.order).padStart(2, '0')}</span>
                <span aria-hidden="true">·</span>
                <span>Attempt {active?.attempt ?? 0}</span>
                {active && active.durationMs > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{(active.durationMs / 1000).toFixed(1)}s</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className={`inline-flex items-center gap-1 font-sans font-semibold ${statusColor}`}>
                  {statusIcon}
                  {derived.label}
                </span>
              </div>
              <h2 className="font-display text-lg font-bold text-white truncate mt-0.5">
                {def.name}
              </h2>
              <p className="text-xs text-slate-300 mt-0.5 line-clamp-2">{def.role}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Agent Quick Switcher */}
        <div className="px-6 py-2 border-b border-white/10 flex items-center gap-1.5 overflow-x-auto shrink-0">
          {SEVEN_AGENTS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => onSelectAgent(a.id)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                a.id === def.id
                  ? 'bg-sky-500/25 text-sky-200 border border-sky-400/40'
                  : 'text-slate-400 hover:text-white hover:bg-white/5 border border-transparent'
              }`}
            >
              {a.order}. {a.shortName}
            </button>
          ))}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Task & Guidance */}
          <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold text-sky-300">Assigned Task</p>
                <p className="text-xs sm:text-sm text-slate-100 mt-1 leading-relaxed">
                  {assignedTask}
                </p>
              </div>
              <span className={`font-mono text-sm font-bold tabular-nums shrink-0 ${statusColor}`}>
                {derived.progress}%
              </span>
            </div>

            {incompleteDeps.length > 0 && !isThisRunning && (
              <div className="flex items-start gap-2 text-[11px] text-indigo-200">
                <ShieldAlert className="w-3.5 h-3.5 text-indigo-300 shrink-0 mt-0.5" />
                <span>
                  Upstream agents still incomplete: {incompleteDeps.join(', ')}. You can still run{' '}
                  {def.shortName} manually using the current brief and documents.
                </span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                placeholder={`Optional guidance or revision note for ${def.shortName}...`}
                className="flex-1 px-3 py-2 text-xs text-white placeholder:text-slate-400 bg-[#040a18] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
              />
              {isThisRunning ? (
                <button
                  type="button"
                  disabled={stopping}
                  onClick={handleStop}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#701C3A] hover:bg-[#e11d74] rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {stopping ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Square className="w-3.5 h-3.5 fill-current" />}
                  Stop {def.shortName}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isAnyRunning}
                  onClick={handleRerun}
                  className="rx-neon-btn inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  {hasOutput ? `Re-run ${def.shortName}` : `Start ${def.shortName}`}
                </button>
              )}
            </div>
          </div>

          {/* Error Panel */}
          {(active?.errorMessage || derived.key === 'failed') && (
            <div className="p-4 rounded-xl bg-[#701C3A]/35 border border-rose-500/45 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <XCircle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-rose-200">Execution Error</p>
                  <p className="text-xs text-rose-100/90 mt-1 break-words">
                    {active?.errorMessage || 'Stopped unexpectedly without valid output.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isAnyRunning}
                onClick={handleRerun}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600/80 hover:bg-rose-500 rounded-md whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry Agent
              </button>
            </div>
          )}

          {/* View Tabs + Human Review */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="inline-flex p-1 bg-white/[0.04] border border-white/10 rounded-lg">
              <button
                type="button"
                onClick={() => setView('output')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                  view === 'output' ? 'bg-sky-500/25 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Output Preview
              </button>
              <button
                type="button"
                onClick={() => setView('logs')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                  view === 'logs' ? 'bg-sky-500/25 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <ScrollText className="w-3.5 h-3.5" />
                Logs ({auditLogs.filter((l) => l.agentId === def.id).length})
              </button>
              <button
                type="button"
                onClick={() => setView('payload')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                  view === 'payload' ? 'bg-sky-500/25 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                JSON Bus
              </button>
            </div>

            {hasOutput && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isAnyRunning || reviewing || active?.status === 'approved'}
                  onClick={() => handleReview('approved')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-200 bg-emerald-500/15 border border-emerald-400/35 rounded-lg hover:bg-emerald-500/25 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  {active?.status === 'approved' ? 'Approved' : 'Approve'}
                </button>
                <button
                  type="button"
                  disabled={isAnyRunning || reviewing}
                  onClick={() => handleReview('revision_required')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-200 bg-amber-500/15 border border-amber-400/35 rounded-lg hover:bg-amber-500/25 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Request Revision
                </button>
              </div>
            )}
          </div>

          {/* Content */}
          {view === 'logs' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-300">
                  {logScope === 'agent' ? `${def.shortName} Event Log` : 'All Agents Event Log'}
                </p>
                <div className="inline-flex p-0.5 bg-white/[0.04] border border-white/10 rounded-md">
                  <button
                    type="button"
                    onClick={() => setLogScope('agent')}
                    className={`px-2.5 py-1 text-[11px] rounded cursor-pointer ${
                      logScope === 'agent' ? 'bg-sky-500/25 text-sky-200' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    This Agent
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogScope('all')}
                    className={`px-2.5 py-1 text-[11px] rounded cursor-pointer ${
                      logScope === 'all' ? 'bg-sky-500/25 text-sky-200' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    All Agents
                  </button>
                </div>
              </div>

              {filteredLogs.length === 0 ? (
                <div className="py-10 text-center border border-dashed border-white/15 rounded-lg text-xs text-slate-400">
                  No logs recorded yet for this scope.
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredLogs.map((log) => (
                    <div
                      key={log.logId}
                      className="p-3 rounded-lg bg-[#040a18]/90 border border-white/10"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-sky-300">{log.status.replace('_', ' ')}</span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="font-semibold text-white truncate">{log.action}</span>
                        </div>
                        <span className="font-mono text-slate-400 tabular-nums">
                          {formatTimestamp(log.createdAt)}
                        </span>
                      </div>
                      {log.detail && (
                        <p className="text-xs text-slate-300 mt-1.5 leading-relaxed break-words">
                          {log.detail}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : view === 'payload' ? (
            <div className="space-y-3">
              <div className="p-3 bg-white/[0.03] border border-white/10 rounded-lg text-xs text-slate-300 flex flex-wrap items-center gap-2">
                <span className="font-semibold text-white">Handoff:</span>
                <span>
                  {def.dependsOn.length > 0
                    ? def.dependsOn
                        .map((id) => SEVEN_AGENTS.find((a) => a.id === id)?.shortName ?? id)
                        .join(' + ')
                    : 'Project Brief & Files'}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-500" />
                <span className="font-mono text-sky-300 font-semibold">{def.shortName}</span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  {downstreamAgents.length > 0
                    ? downstreamAgents.map((a) => a.shortName).join(' & ')
                    : 'Human Approval Gate'}
                </span>
              </div>
              <pre className="text-[11px] font-mono text-sky-100 bg-[#040a18] border border-sky-400/20 rounded-lg p-4 overflow-auto max-h-[480px] leading-relaxed">
                {JSON.stringify(
                  {
                    agentId: def.id,
                    status: derived.label,
                    progressPercent: derived.progress,
                    attempt: active?.attempt ?? 0,
                    durationMs: active?.durationMs ?? 0,
                    summary: active?.summary ?? '',
                    errorMessage: active?.errorMessage ?? '',
                    outputData: out,
                  },
                  null,
                  2
                )}
              </pre>
            </div>
          ) : !hasOutput ? (
            <div className="py-12 text-center border border-dashed border-white/15 rounded-lg">
              <p className="text-sm font-medium text-white">No output recorded yet</p>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                Expected output: {def.expectedOutput}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {active?.summary && (
                <div className="p-4 rounded-lg bg-white/[0.03] border border-white/10">
                  <h3 className="text-xs font-semibold text-sky-300 mb-1.5">Executive Summary</h3>
                  <p className="text-sm text-slate-100 leading-relaxed">{active.summary}</p>
                </div>
              )}

              {def.id === 'lead' && Array.isArray(out.subtasks) && (
                <div className="overflow-x-auto border border-white/10 rounded-lg">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-white/[0.06] border-b border-white/10">
                        <th className="text-left py-2.5 px-3 text-sky-200">Agent</th>
                        <th className="text-left py-2.5 px-3 text-sky-200">Objective</th>
                        <th className="text-left py-2.5 px-3 text-sky-200">Expected Output</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(out.subtasks as Array<{ agent?: string; objective?: string; expectedOutput?: string }>).map((t, idx) => (
                        <tr key={idx} className="border-b border-white/10 last:border-0">
                          <td className="py-2.5 px-3 font-medium text-white whitespace-nowrap">{t.agent}</td>
                          <td className="py-2.5 px-3 text-slate-200">{t.objective}</td>
                          <td className="py-2.5 px-3 text-slate-400">{t.expectedOutput}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {def.id === 'literature' && (
                <>
                  {Array.isArray(out.researchGaps) && out.researchGaps.length > 0 && (
                    <div className="p-4 bg-[#2563EB]/12 border border-sky-400/30 rounded-lg">
                      <h3 className="text-xs font-semibold text-sky-200 mb-2">
                        Identified Research Gaps ({out.researchGaps.length})
                      </h3>
                      <ul className="list-disc ml-5 space-y-1 text-xs text-slate-200">
                        {(out.researchGaps as string[]).map((gap, i) => (
                          <li key={i}>{gap}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {typeof out.reviewMarkdown === 'string' && (
                    <div className={DARK_PROSE_CLASS}>
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{out.reviewMarkdown}</ReactMarkdown>
                    </div>
                  )}
                  {Array.isArray(out.sources) && out.sources.length > 0 && (
                    <div className="border-t border-white/10 pt-3">
                      <h3 className="text-xs font-semibold text-slate-300 mb-2">
                        Grounded Sources ({out.sources.length})
                      </h3>
                      <ul className="space-y-1.5">
                        {(out.sources as Array<{ title: string; url: string }>).map((src, i) => (
                          <li key={i} className="flex items-center gap-2 text-xs">
                            <ExternalLink className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sky-300 hover:underline truncate"
                            >
                              {src.title || src.url}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}

              {def.id === 'data' && (
                <div className="space-y-3">
                  {Array.isArray(out.keyFindings) && (
                    <ul className="list-disc ml-5 space-y-1 text-sm text-slate-200">
                      {(out.keyFindings as string[]).map((f, i) => (
                        <li key={i}>{f}</li>
                      ))}
                    </ul>
                  )}
                  {typeof out.statisticalInterpretation === 'string' && (
                    <p className="text-sm text-slate-200 leading-relaxed">
                      {out.statisticalInterpretation}
                    </p>
                  )}
                </div>
              )}

              {def.id === 'hypothesis' && Array.isArray(out.hypotheses) && (
                <div className="space-y-3">
                  {(
                    out.hypotheses as Array<{
                      id?: string;
                      title?: string;
                      nullHypothesis?: string;
                      alternativeHypothesis?: string;
                      rationale?: string;
                    }>
                  ).map((h, i) => (
                    <div key={i} className="p-3.5 border border-sky-400/20 rounded-lg bg-[#040a18]/75">
                      <p className="text-xs font-mono text-sky-300">{h.id || `H${i + 1}`}</p>
                      <h4 className="font-display text-sm font-semibold text-white mt-0.5">{h.title}</h4>
                      <p className="text-xs text-slate-200 mt-1.5">
                        <strong className="text-sky-200">H₀:</strong> {h.nullHypothesis}
                      </p>
                      <p className="text-xs text-slate-200 mt-1">
                        <strong className="text-rose-300">H₁:</strong> {h.alternativeHypothesis}
                      </p>
                      <p className="text-xs text-slate-400 mt-1.5">{h.rationale}</p>
                    </div>
                  ))}
                </div>
              )}

              {def.id === 'experiment' && (
                <div className="space-y-3 text-sm text-slate-200">
                  {Array.isArray(out.modelsAndBaselines) && (
                    <p>
                      <strong className="text-sky-300">Models:</strong>{' '}
                      {(out.modelsAndBaselines as string[]).join(' · ')}
                    </p>
                  )}
                  {typeof out.splitAndLeakageStrategy === 'string' && (
                    <p>
                      <strong className="text-sky-300">Leakage Guard:</strong>{' '}
                      {out.splitAndLeakageStrategy}
                    </p>
                  )}
                  {Array.isArray(out.procedureSteps) && (
                    <ol className="list-decimal ml-5 space-y-1 text-xs sm:text-sm">
                      {(out.procedureSteps as string[]).map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  )}
                </div>
              )}

              {def.id === 'critic' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-5 text-xs text-slate-300">
                    <span>
                      Verdict: <strong className="text-white">{String(out.verdict ?? 'pending')}</strong>
                    </span>
                    <span>
                      Leakage:{' '}
                      <strong className={out.leakageCheckPassed ? 'text-emerald-300' : 'text-amber-300'}>
                        {out.leakageCheckPassed ? 'Passed' : 'Review advised'}
                      </strong>
                    </span>
                    <span>
                      Grounding:{' '}
                      <strong className={out.sourceAlignmentChecked ? 'text-emerald-300' : 'text-amber-300'}>
                        {out.sourceAlignmentChecked ? 'Checked' : 'Verify sources'}
                      </strong>
                    </span>
                  </div>
                  {Array.isArray(out.warnings) && out.warnings.length > 0 && (
                    <div className="overflow-x-auto border border-white/10 rounded-lg">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-white/[0.06] border-b border-white/10">
                            <th className="text-left py-2 px-3 text-sky-200">Severity</th>
                            <th className="text-left py-2 px-3 text-sky-200">Area</th>
                            <th className="text-left py-2 px-3 text-sky-200">Issue & Recommendation</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(out.warnings as Array<{ severity: string; area: string; issue: string; recommendation: string }>).map((w, i) => (
                            <tr key={i} className="border-b border-white/10 last:border-0">
                              <td className="py-2 px-3 font-mono text-amber-300">{w.severity}</td>
                              <td className="py-2 px-3 text-white">{w.area}</td>
                              <td className="py-2 px-3 text-slate-200">
                                <p>{w.issue}</p>
                                <p className="text-slate-400 mt-0.5">Fix: {w.recommendation}</p>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {def.id === 'report' && typeof out.reportMarkdown === 'string' && (
                <div className={`${DARK_PROSE_CLASS} p-4 rounded-lg bg-[#040a18] border border-white/10`}>
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {out.reportMarkdown.slice(0, 8000)}
                  </ReactMarkdown>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
