import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  FlaskConical,
  Lightbulb,
  Loader2,
  MessageSquareText,
  Play,
  RotateCcw,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Square,
  Upload,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  AgentId,
  AgentRunState,
  AuditLog,
  ResearchDocument,
  SEVEN_AGENTS,
  UserProfile,
} from '../types/research';
import {
  buildAlerts,
  buildCommunicationLogs,
  buildPerformanceMetrics,
  buildTaskRows,
  deriveAgentStatus,
  DerivedStatusKey,
  findFirstFailedAgent,
  findNextRunnableAgent,
  getAssignedTaskText,
  getRealAgentMetrics,
} from '../lib/controlCenterMetrics';
import { ParticleBackdrop } from './ParticleBackdrop';
import { CircularProgress } from './CircularProgress';
import { AgentNetworkMap } from './AgentNetworkMap';
import { AgentDetailInspector, formatTimestamp } from './AgentDetailInspector';
import { ControlCenterBottomModules } from './ControlCenterBottomModules';

interface Props {
  agents: AgentRunState[];
  auditLogs: AuditLog[];
  documents?: ResearchDocument[];
  profile?: UserProfile | null;
  selectedAgentId: AgentId;
  projectTitle?: string;
  humanApproved?: boolean;
  revisionCount?: number;
  onSelectAgent: (id: AgentId) => void;
  onRerunAgent: (agentId: AgentId, revisionInstruction?: string) => Promise<void>;
  onStopAgent: (agentId: AgentId) => Promise<void>;
  onStartPipeline?: () => void;
  onSaveSettings?: (
    updates: Pick<
      UserProfile,
      'citationStyle' | 'reasoningDepth' | 'autoValidate' | 'maxRevisions' | 'displayName'
    >
  ) => Promise<void>;
  onReviewAgent: (
    agentId: AgentId,
    decision: 'approved' | 'revision_required',
    note?: string
  ) => Promise<void>;
  onOpenReport?: () => void;
  onOpenData?: () => void;
  runningPipeline: boolean;
  runningAgentId: AgentId | null;
}

function getAgentIcon(id: AgentId, className = 'w-4 h-4') {
  switch (id) {
    case 'lead':
      return <Bot className={className} />;
    case 'literature':
      return <BookOpen className={className} />;
    case 'data':
      return <BarChart3 className={className} />;
    case 'hypothesis':
      return <Lightbulb className={className} />;
    case 'experiment':
      return <FlaskConical className={className} />;
    case 'critic':
      return <ShieldCheck className={className} />;
    case 'report':
      return <FileText className={className} />;
  }
}

function getRingColor(key: DerivedStatusKey): string {
  switch (key) {
    case 'running':
      return '#38bdf8';
    case 'completed':
      return '#34d399';
    case 'failed':
      return '#f43f5e';
    case 'needs_review':
      return '#fbbf24';
    case 'pending':
      return '#818cf8';
    default:
      return '#64748b';
  }
}

function getStatusTextClass(key: DerivedStatusKey): string {
  switch (key) {
    case 'running':
      return 'text-sky-300';
    case 'completed':
      return 'text-emerald-300';
    case 'failed':
      return 'text-rose-300';
    case 'needs_review':
      return 'text-amber-300';
    case 'pending':
      return 'text-indigo-200';
    default:
      return 'text-slate-400';
  }
}

function getStatusIcon(key: DerivedStatusKey) {
  switch (key) {
    case 'running':
      return <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />;
    case 'completed':
      return <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />;
    case 'failed':
      return <XCircle className="w-3.5 h-3.5 shrink-0" />;
    case 'needs_review':
      return <AlertTriangle className="w-3.5 h-3.5 shrink-0" />;
    default:
      return <Clock className="w-3.5 h-3.5 shrink-0" />;
  }
}

export function AgentControlCenter({
  agents,
  auditLogs,
  documents = [],
  profile = null,
  selectedAgentId,
  projectTitle,
  humanApproved = false,
  revisionCount = 0,
  onSelectAgent,
  onRerunAgent,
  onStopAgent,
  onStartPipeline,
  onSaveSettings,
  onReviewAgent,
  onOpenReport,
  onOpenData,
  runningPipeline,
  runningAgentId,
}: Props) {
  const [rightTab, setRightTab] = useState<'activity' | 'comms' | 'alerts' | 'approvals'>('activity');
  const [activityFilter, setActivityFilter] = useState<'all' | 'selected' | 'errors'>('all');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<'output' | 'logs' | 'payload'>('output');
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [reviewingId, setReviewingId] = useState<AgentId | null>(null);
  const [autoFocusRunning, setAutoFocusRunning] = useState<boolean>(() => {
    try {
      return localStorage.getItem('rx_acc_autofocus') !== 'false';
    } catch {
      return true;
    }
  });

  const byId = useMemo(() => new Map(agents.map((a) => [a.agentId, a])), [agents]);

  useEffect(() => {
    if (autoFocusRunning && runningAgentId) {
      onSelectAgent(runningAgentId);
    }
  }, [autoFocusRunning, runningAgentId, onSelectAgent]);

  const statusCounts = useMemo(() => {
    const counts = { running: 0, idle: 0, completed: 0, failed: 0, needs_review: 0 };
    for (const def of SEVEN_AGENTS) {
      const k = deriveAgentStatus(def, byId.get(def.id), byId).key;
      if (k === 'pending' || k === 'idle') counts.idle += 1;
      else counts[k] += 1;
    }
    return counts;
  }, [byId]);

  const overallProgress = useMemo(() => {
    const sum = SEVEN_AGENTS.reduce(
      (acc, d) => acc + deriveAgentStatus(d, byId.get(d.id), byId).progress,
      0
    );
    return Math.round(sum / SEVEN_AGENTS.length);
  }, [byId]);

  const taskRows = useMemo(() => buildTaskRows(byId, projectTitle), [byId, projectTitle]);
  const commLogs = useMemo(() => buildCommunicationLogs(byId, auditLogs), [byId, auditLogs]);
  const alerts = useMemo(() => buildAlerts(byId, auditLogs, documents), [byId, auditLogs, documents]);
  const perfMetrics = useMemo(() => buildPerformanceMetrics(byId, auditLogs), [byId, auditLogs]);
  const nextRunnable = useMemo(() => findNextRunnableAgent(byId), [byId]);
  const firstFailed = useMemo(() => findFirstFailedAgent(byId), [byId]);

  const errorAlertsCount = alerts.filter((a) => a.severity === 'error' || a.severity === 'warning').length;
  const isAnyRunning = runningPipeline || runningAgentId !== null;

  const filteredActivity = useMemo(() => {
    if (activityFilter === 'selected') {
      return auditLogs.filter((l) => l.agentId === selectedAgentId);
    }
    if (activityFilter === 'errors') {
      return auditLogs.filter((l) => l.status === 'failed' || l.status === 'revision_required');
    }
    return auditLogs;
  }, [auditLogs, activityFilter, selectedAgentId]);

  const reviewableAgents = useMemo(
    () =>
      SEVEN_AGENTS.filter((def) => {
        const s = byId.get(def.id);
        return Boolean(s && (s.summary || Object.keys(s.outputData ?? {}).length > 0));
      }),
    [byId]
  );

  const openInspector = (id: AgentId, tab: 'output' | 'logs' | 'payload' = 'output') => {
    onSelectAgent(id);
    setInspectorTab(tab);
    setInspectorOpen(true);
  };

  const handleStopClick = async () => {
    if (runningPipeline && !confirmStop) {
      setConfirmStop(true);
      return;
    }
    setStopping(true);
    try {
      await onStopAgent(runningAgentId ?? selectedAgentId);
      setConfirmStop(false);
    } finally {
      setStopping(false);
    }
  };

  const handleToggleAutoFocus = (next: boolean) => {
    setAutoFocusRunning(next);
    try {
      localStorage.setItem('rx_acc_autofocus', String(next));
    } catch {
      // Ignore storage errors
    }
  };

  const handleQuickReview = async (agentId: AgentId, decision: 'approved' | 'revision_required') => {
    setReviewingId(agentId);
    try {
      await onReviewAgent(agentId, decision);
    } finally {
      setReviewingId(null);
    }
  };

  return (
    <div className="relative space-y-5 rx-card-enter pb-6">
      {/* Subtle Moving Particle Field */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 lg:left-64 top-16 z-0 overflow-hidden opacity-75"
      >
        <ParticleBackdrop active={isAnyRunning} />
      </div>

      {/* Command Bar & Agent Controls (Module 10) */}
      <section className="relative z-10 rx-glass-panel rounded-xl p-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              Agent Control Center
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              {projectTitle ? `${projectTitle} · ` : ''}
              Live orchestration monitor for all seven specialized research agents.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isAnyRunning && (
              <button
                type="button"
                disabled={stopping}
                onClick={handleStopClick}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-100 bg-[#701C3A]/90 hover:bg-[#e11d74] border border-rose-400/45 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                {stopping ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Square className="w-3.5 h-3.5 fill-current" />
                )}
                {runningPipeline && confirmStop ? 'Confirm Safe Stop' : 'Pause / Stop'}
              </button>
            )}
            {confirmStop && runningPipeline && (
              <button
                type="button"
                onClick={() => setConfirmStop(false)}
                className="px-3 py-2 text-xs font-medium text-slate-200 bg-white/[0.08] hover:bg-white/[0.14] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                Keep Running
              </button>
            )}
            {!isAnyRunning && firstFailed && (
              <button
                type="button"
                onClick={() => onRerunAgent(firstFailed)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-100 bg-[#701C3A]/75 hover:bg-[#e11d74] border border-rose-400/40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry Failed
              </button>
            )}
            {!isAnyRunning && nextRunnable && statusCounts.completed > 0 && statusCounts.completed < 7 && (
              <button
                type="button"
                onClick={() => onRerunAgent(nextRunnable)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-sky-100 bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Resume {SEVEN_AGENTS.find((a) => a.id === nextRunnable)?.shortName}
              </button>
            )}
            {onStartPipeline && (
              <button
                type="button"
                disabled={isAnyRunning}
                onClick={onStartPipeline}
                className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {runningPipeline ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                {runningPipeline ? 'Pipeline Running...' : 'Start All 7 Agents'}
              </button>
            )}
          </div>
        </div>

        {confirmStop && runningPipeline && (
          <div className="mt-4 flex items-start gap-2.5 p-3 rounded-lg bg-[#701C3A]/35 border border-rose-400/40 text-xs text-rose-100">
            <ShieldAlert className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Stopping aborts the in-flight request and marks the active agent as <strong>Needs Review</strong>. All previously completed outputs remain saved so you can safely resume later.
            </p>
          </div>
        )}

        {/* Five Status Readouts + Overall Readiness */}
        <div className="mt-4 pt-4 border-t border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-lg font-bold text-sky-300 tabular-nums">
                {statusCounts.running}
              </span>
              <span className="text-slate-400">Running</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-lg font-bold text-slate-200 tabular-nums">
                {statusCounts.idle}
              </span>
              <span className="text-slate-400">Idle</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-lg font-bold text-emerald-300 tabular-nums">
                {statusCounts.completed}
              </span>
              <span className="text-slate-400">Completed</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-lg font-bold text-amber-300 tabular-nums">
                {statusCounts.needs_review}
              </span>
              <span className="text-slate-400">Needs Review</span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-lg font-bold text-rose-300 tabular-nums">
                {statusCounts.failed}
              </span>
              <span className="text-slate-400">Failed</span>
            </div>
          </div>

          <div className="lg:w-64 shrink-0">
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="text-slate-300 font-medium">Pipeline Progress</span>
              <span className="font-mono font-semibold text-sky-300 tabular-nums">
                {overallProgress}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className={`h-full origin-left bg-gradient-to-r from-[#2563EB] via-sky-400 to-emerald-400 transition-transform duration-500 ${
                  isAnyRunning ? 'rx-shimmer-track' : ''
                }`}
                style={{ transform: `scaleX(${Math.max(0.01, overallProgress / 100)})` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Main 3-Column Command Center: Left Cards | Center Network Map | Right Ops Feed */}
      <div className="relative z-10 grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left: Module 1 — Seven Agent Overview Cards */}
        <div className="xl:col-span-3 space-y-3">
          {SEVEN_AGENTS.map((def) => {
            const state = byId.get(def.id);
            const derived = deriveAgentStatus(def, state, byId);
            const metrics = getRealAgentMetrics(def.id, state, documents, auditLogs);
            const taskText = getAssignedTaskText(def, byId, projectTitle);
            const isSelected = def.id === selectedAgentId;

            const animClass =
              derived.key === 'running'
                ? 'rx-pulse-running border-sky-400/70'
                : derived.key === 'failed'
                  ? 'rx-glow-failed border-rose-500/70'
                  : isSelected
                    ? 'border-sky-400/65 shadow-[0_0_24px_-8px_rgba(56,189,248,0.55)]'
                    : 'border-white/10';

            return (
              <div
                key={def.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectAgent(def.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectAgent(def.id);
                  }
                }}
                className={`rx-glass-card rounded-xl p-3.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${animClass}`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                        derived.key === 'running'
                          ? 'bg-sky-500/25 border-sky-400/60 text-sky-200'
                          : derived.key === 'failed'
                            ? 'bg-[#701C3A]/60 border-rose-400/60 text-rose-200'
                            : isSelected
                              ? 'bg-gradient-to-br from-[#2563EB] to-[#701C3A] border-sky-300/40 text-white'
                              : 'bg-white/[0.06] border-white/10 text-sky-300'
                      }`}
                    >
                      {getAgentIcon(def.id)}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[10px] font-mono text-slate-400 tabular-nums">
                        Agent {String(def.order).padStart(2, '0')}
                        {state && state.durationMs > 0
                          ? ` · ${(state.durationMs / 1000).toFixed(1)}s`
                          : ''}
                      </p>
                      <h3 className="font-display text-xs font-semibold text-white truncate">
                        {def.name.replace(' Agent', '')}
                      </h3>
                      <p
                        className={`inline-flex items-center gap-1 text-[10px] font-medium mt-0.5 ${getStatusTextClass(
                          derived.key
                        )}`}
                      >
                        {getStatusIcon(derived.key)}
                        {derived.shortLabel}
                      </p>
                    </div>
                  </div>

                  <CircularProgress
                    value={derived.progress}
                    size={42}
                    strokeWidth={3.5}
                    strokeColor={getRingColor(derived.key)}
                    labelClassName={getStatusTextClass(derived.key)}
                  />
                </div>

                <p className="text-[11px] text-slate-300 mt-2 line-clamp-2 leading-snug">
                  {taskText}
                </p>

                {/* Real Metric Pair */}
                <div className="mt-2.5 pt-2 border-t border-white/10 grid grid-cols-2 gap-2 text-[11px]">
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-white tabular-nums">
                      {metrics.primaryValue}
                    </span>{' '}
                    <span className="text-slate-400 text-[10px]">{metrics.primaryLabel}</span>
                  </div>
                  <div className="min-w-0 text-right">
                    <span className="font-mono font-bold text-sky-200 tabular-nums">
                      {metrics.secondaryValue}
                    </span>{' '}
                    <span className="text-slate-400 text-[10px]">{metrics.secondaryLabel}</span>
                  </div>
                </div>

                {state?.errorMessage && (
                  <p className="mt-1.5 text-[10px] text-rose-300 truncate">
                    {state.errorMessage}
                  </p>
                )}

                {/* Card Quick Actions */}
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openInspector(def.id, 'output');
                    }}
                    className="flex-1 py-1 px-2 text-[11px] font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 rounded-md whitespace-nowrap cursor-pointer transition-colors"
                  >
                    View Details
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openInspector(def.id, 'logs');
                    }}
                    className="flex-1 py-1 px-2 text-[11px] font-medium text-sky-200 bg-sky-500/12 hover:bg-sky-500/25 border border-sky-400/25 rounded-md whitespace-nowrap cursor-pointer transition-colors"
                  >
                    View Logs
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Center: Module 2 — Live Seven-Agent Network Map */}
        <div className="xl:col-span-5">
          <AgentNetworkMap
            agents={agents}
            selectedAgentId={selectedAgentId}
            humanApproved={humanApproved}
            revisionCount={revisionCount}
            runningPipeline={runningPipeline}
            onSelectAgent={(id) => {
              onSelectAgent(id);
            }}
            onOpenReport={() => onOpenReport?.()}
          />
        </div>

        {/* Right: Modules 4, 9, 7, 8 — Live Activity, Comm Logs, Alerts, Approvals */}
        <div className="xl:col-span-4 rx-glass-panel rounded-xl p-4 flex flex-col min-h-[760px]">
          <div className="grid grid-cols-4 gap-1 p-1 bg-white/[0.04] border border-white/10 rounded-lg mb-4 shrink-0">
            <button
              type="button"
              onClick={() => setRightTab('activity')}
              className={`inline-flex items-center justify-center gap-1 py-1.5 px-1.5 text-[11px] font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                rightTab === 'activity'
                  ? 'bg-gradient-to-r from-[#2563EB] to-[#701C3A] text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Activity className="w-3 h-3 shrink-0" />
              <span className="truncate">Activity</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab('comms')}
              className={`inline-flex items-center justify-center gap-1 py-1.5 px-1.5 text-[11px] font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                rightTab === 'comms'
                  ? 'bg-gradient-to-r from-[#2563EB] to-[#701C3A] text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <MessageSquareText className="w-3 h-3 shrink-0" />
              <span className="truncate">Comms</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab('alerts')}
              className={`inline-flex items-center justify-center gap-1 py-1.5 px-1.5 text-[11px] font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                rightTab === 'alerts'
                  ? 'bg-gradient-to-r from-[#2563EB] to-[#701C3A] text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span className="truncate">
                Alerts{errorAlertsCount > 0 ? ` (${errorAlertsCount})` : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab('approvals')}
              className={`inline-flex items-center justify-center gap-1 py-1.5 px-1.5 text-[11px] font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                rightTab === 'approvals'
                  ? 'bg-gradient-to-r from-[#2563EB] to-[#701C3A] text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <UserCheck className="w-3 h-3 shrink-0" />
              <span className="truncate">Approve</span>
            </button>
          </div>

          {/* Module 4: Live Activity Monitor */}
          {rightTab === 'activity' && (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="font-display text-sm font-semibold text-white">
                  Live Activity Monitor
                </h2>
                <div className="inline-flex p-0.5 bg-white/[0.04] border border-white/10 rounded-md">
                  {(
                    [
                      ['all', 'All'],
                      ['selected', 'Selected'],
                      ['errors', 'Issues'],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setActivityFilter(k)}
                      className={`px-2 py-0.5 text-[10px] font-medium rounded cursor-pointer ${
                        activityFilter === k ? 'bg-sky-500/25 text-sky-200' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {filteredActivity.length === 0 ? (
                  <div className="py-12 text-center border border-dashed border-white/15 rounded-lg text-xs text-slate-400">
                    <ScrollText className="w-5 h-5 mx-auto mb-2 text-slate-500" />
                    No live activity events yet. Run an agent or the full pipeline to stream real execution events.
                  </div>
                ) : (
                  filteredActivity.map((log) => (
                    <div
                      key={log.logId}
                      className="p-3 rounded-lg bg-[#040a18]/80 border border-white/10 rx-feed-enter"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                        <span
                          className={
                            log.status === 'failed'
                              ? 'text-rose-300'
                              : log.status === 'revision_required'
                                ? 'text-amber-300'
                                : log.status === 'running'
                                  ? 'text-sky-300'
                                  : 'text-emerald-300'
                          }
                        >
                          {log.agentId} · {log.status.replace('_', ' ')}
                        </span>
                        <span className="text-slate-500 tabular-nums">
                          {formatTimestamp(log.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-white mt-1">{log.action}</p>
                      {log.detail && (
                        <p className="text-[11px] text-slate-300 mt-1 line-clamp-2 leading-relaxed">
                          {log.detail}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Module 9: Agent Communication Logs */}
          {rightTab === 'comms' && (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="mb-3">
                <h2 className="font-display text-sm font-semibold text-white">
                  Agent Communication Logs
                </h2>
                <p className="text-[11px] text-slate-400">
                  Tracks sender, recipient, transferred payload summary, and response status.
                </p>
              </div>
              <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                {commLogs.length === 0 ? (
                  <div className="py-12 text-center border border-dashed border-white/15 rounded-lg text-xs text-slate-400">
                    No inter-agent handoffs recorded yet.
                  </div>
                ) : (
                  commLogs.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-3 rounded-lg bg-[#040a18]/80 border border-white/10 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="inline-flex items-center gap-1.5 font-mono text-sky-200 font-semibold">
                          <span>{entry.fromAgent}</span>
                          <ArrowRight className="w-3 h-3 text-slate-500" />
                          <span className="text-emerald-200">{entry.toAgent}</span>
                        </span>
                        <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                          {entry.responseStatus.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-[11px] font-medium text-white">{entry.transferType}</p>
                      <p className="text-[11px] text-slate-300 leading-relaxed line-clamp-3">
                        {entry.payloadSummary}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Module 7: Error & Alert Management */}
          {rightTab === 'alerts' && (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="mb-3">
                <h2 className="font-display text-sm font-semibold text-white">
                  Error & Alert Management
                </h2>
                <p className="text-[11px] text-slate-400">
                  Failed runs, validation warnings, and missing input files.
                </p>
              </div>
              <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                {alerts.length === 0 ? (
                  <div className="py-12 text-center border border-dashed border-emerald-400/25 rounded-lg text-xs text-emerald-200">
                    <CheckCircle2 className="w-5 h-5 mx-auto mb-2 text-emerald-300" />
                    No active errors or warnings detected.
                  </div>
                ) : (
                  alerts.map((alert) => (
                    <div
                      key={alert.id}
                      className={`p-3.5 rounded-lg border space-y-1.5 ${
                        alert.severity === 'error'
                          ? 'bg-[#701C3A]/30 border-rose-500/45 rx-glow-failed'
                          : alert.severity === 'warning'
                            ? 'bg-amber-500/10 border-amber-400/35'
                            : 'bg-sky-500/10 border-sky-400/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                        <span
                          className={
                            alert.severity === 'error'
                              ? 'text-rose-300'
                              : alert.severity === 'warning'
                                ? 'text-amber-300'
                                : 'text-sky-300'
                          }
                        >
                          {alert.severity.toUpperCase()} · {alert.source}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-white">{alert.title}</p>
                      <p className="text-[11px] text-slate-200 leading-relaxed">{alert.message}</p>
                      {alert.recommendation && (
                        <p className="text-[11px] text-slate-400">Tip: {alert.recommendation}</p>
                      )}
                      <div className="pt-1 flex items-center gap-2">
                        {alert.actionType === 'retry' && alert.agentId && (
                          <button
                            type="button"
                            disabled={isAnyRunning}
                            onClick={() => onRerunAgent(alert.agentId!)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-rose-600/80 hover:bg-rose-500 rounded cursor-pointer disabled:opacity-40"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Retry Agent
                          </button>
                        )}
                        {alert.actionType === 'review' && alert.agentId && (
                          <button
                            type="button"
                            onClick={() => openInspector(alert.agentId!, 'output')}
                            className="px-2.5 py-1 text-[11px] font-medium text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 rounded cursor-pointer"
                          >
                            Inspect Output
                          </button>
                        )}
                        {alert.actionType === 'upload' && onOpenData && (
                          <button
                            type="button"
                            onClick={onOpenData}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 rounded cursor-pointer"
                          >
                            <Upload className="w-3 h-3" />
                            Upload Files
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Module 8: Human Approval Center */}
          {rightTab === 'approvals' && (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="mb-3">
                <h2 className="font-display text-sm font-semibold text-white">
                  Human Approval Center
                </h2>
                <p className="text-[11px] text-slate-400">
                  Review agent outputs and approve or request revisions before report export.
                </p>
              </div>
              <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                {reviewableAgents.length === 0 ? (
                  <div className="py-12 text-center border border-dashed border-white/15 rounded-lg text-xs text-slate-400">
                    No agent outputs are ready for review yet.
                  </div>
                ) : (
                  reviewableAgents.map((def) => {
                    const state = byId.get(def.id);
                    const isApproved = state?.status === 'approved';
                    const isBusy = reviewingId === def.id || isAnyRunning;
                    return (
                      <div
                        key={def.id}
                        className="p-3.5 rounded-lg bg-[#040a18]/80 border border-white/10 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-xs font-semibold text-white">
                            {def.order}. {def.shortName}
                          </span>
                          <span
                            className={`text-[10px] font-mono ${
                              isApproved
                                ? 'text-emerald-300'
                                : state?.status === 'revision_required'
                                  ? 'text-amber-300'
                                  : 'text-sky-300'
                            }`}
                          >
                            {isApproved ? 'Approved' : state?.status.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-300 line-clamp-2">
                          {state?.summary || 'Structured output available for review.'}
                        </p>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openInspector(def.id, 'output')}
                            className="px-2.5 py-1 text-[11px] text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] rounded cursor-pointer"
                          >
                            Review
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || isApproved}
                            onClick={() => handleQuickReview(def.id, 'approved')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 rounded cursor-pointer disabled:opacity-45"
                          >
                            <Check className="w-3 h-3" />
                            {isApproved ? 'Signed Off' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleQuickReview(def.id, 'revision_required')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 rounded cursor-pointer disabled:opacity-45"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Revise
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}

                {onOpenReport && (
                  <button
                    type="button"
                    onClick={onOpenReport}
                    className="w-full mt-2 py-2.5 px-3 rounded-lg border border-sky-400/35 bg-sky-500/12 hover:bg-sky-500/22 text-xs font-semibold text-sky-200 transition-colors cursor-pointer"
                  >
                    Open Final Report Approval & Export →
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom: Modules 5 (Performance Analytics), 3 (Task Management), 6 (Automation Settings) */}
      <div className="relative z-10">
        <ControlCenterBottomModules
          perfMetrics={perfMetrics}
          taskRows={taskRows}
          documentsCount={documents.length}
          profile={profile}
          runningAny={isAnyRunning}
          onSaveSettings={onSaveSettings}
          onInspectAgent={(id, t) => openInspector(id, t)}
          onRerunAgent={(id) => onRerunAgent(id)}
          autoFocusRunning={autoFocusRunning}
          onToggleAutoFocusRunning={handleToggleAutoFocus}
        />
      </div>

      {/* Slide-over Inspector Drawer for Deep Agent Details & Logs */}
      <AgentDetailInspector
        open={inspectorOpen}
        initialTab={inspectorTab}
        agentId={selectedAgentId}
        agents={agents}
        auditLogs={auditLogs}
        projectTitle={projectTitle}
        runningPipeline={runningPipeline}
        runningAgentId={runningAgentId}
        onClose={() => setInspectorOpen(false)}
        onSelectAgent={onSelectAgent}
        onRerunAgent={onRerunAgent}
        onStopAgent={onStopAgent}
        onReviewAgent={onReviewAgent}
      />
    </div>
  );
}
