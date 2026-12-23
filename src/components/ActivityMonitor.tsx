import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Download,
  FileText,
  Filter,
  FlaskConical,
  GitBranch,
  History,
  Lightbulb,
  Loader2,
  RotateCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Square,
  Timer,
  X,
  XCircle,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AgentId,
  AgentRunState,
  AuditLog,
  ResearchDocument,
  ResearchProject,
  SEVEN_AGENTS,
  WorkspaceTab,
} from '../types/research';
import { ResearchNotification } from './NotificationCenter';
import { WorkflowGraph } from './WorkflowGraph';

interface ActivityMonitorProps {
  projects: ResearchProject[];
  activeProject: ResearchProject | null;
  agents: AgentRunState[];
  documents: ResearchDocument[];
  auditLogs: AuditLog[];
  notifications: ResearchNotification[];
  runningPipeline: boolean;
  runningAgentId: AgentId | null;
  selectedAgentId: AgentId;
  onSelectAgent: (id: AgentId) => void;
  onRetryAgent: (agentId: AgentId, instruction?: string) => Promise<void>;
  onStopAgent: (agentId: AgentId) => Promise<void>;
  onOpenReport: () => void;
  onMarkNotificationRead: (id: string) => void;
  onClearNotifications: () => void;
  onNavigate: (tab: WorkspaceTab) => void;
}

type MonitorTaskStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
type DateFilterKey = 'all' | 'today' | '7d' | '30d';
type ErrorTypeKey = 'all' | 'error' | 'warning' | 'api' | 'file' | 'dataset' | 'info';
type SectionViewKey =
  | 'all'
  | 'live'
  | 'history'
  | 'tasks'
  | 'agents'
  | 'errors'
  | 'timing'
  | 'notifications'
  | 'workflow'
  | 'analytics';

const DARK_TOOLTIP_STYLE = {
  backgroundColor: 'rgba(10, 18, 40, 0.96)',
  borderColor: 'rgba(56, 189, 248, 0.35)',
  borderRadius: 10,
  color: '#f8fafc',
  fontSize: 12,
  boxShadow: '0 10px 30px -10px rgba(0,0,0,0.85)',
};

function toMillis(val: unknown): number | null {
  if (!val) return null;
  if (typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof (val as { seconds?: number }).seconds === 'number') {
    return (val as { seconds: number }).seconds * 1000;
  }
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function formatDate(val: unknown): string {
  const ms = toMillis(val);
  if (ms === null) return '—';
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatTime(val: unknown): string {
  const ms = toMillis(val);
  if (ms === null) return '—';
  return new Date(ms).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getAgentIcon(id: AgentId, className = 'w-4 h-4') {
  switch (id) {
    case 'lead':
      return <Bot className={className} />;
    case 'literature':
      return <BookOpen className={className} />;
    case 'data':
      return <Database className={className} />;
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

function agentShortLabel(agentId: string): string {
  return SEVEN_AGENTS.find((a) => a.id === agentId)?.name ?? agentId;
}

function mapLogToTaskStatus(log: AuditLog): MonitorTaskStatus {
  const action = log.action.toLowerCase();
  const detail = log.detail.toLowerCase();
  if (action.includes('stopped') || action.includes('cancel') || detail.includes('stopped safely')) {
    return 'cancelled';
  }
  if (log.status === 'failed') return 'failed';
  if (log.status === 'running') return 'running';
  if (log.status === 'completed' || log.status === 'approved') return 'completed';
  return 'pending';
}

function mapAgentToTaskStatus(agent: AgentRunState | undefined): MonitorTaskStatus {
  if (!agent) return 'pending';
  const err = (agent.errorMessage || '').toLowerCase();
  if (agent.status === 'running') return 'running';
  if (agent.status === 'completed' || agent.status === 'approved') return 'completed';
  if (agent.status === 'failed') return 'failed';
  if (
    agent.status === 'revision_required' &&
    (err.includes('stopped safely') || err.includes('cancel'))
  ) {
    return 'cancelled';
  }
  return 'pending';
}

function classifyLogCategory(log: AuditLog): Exclude<ErrorTypeKey, 'all'> {
  const text = `${log.action} ${log.detail}`.toLowerCase();
  if (log.status === 'failed') {
    if (text.includes('api') || text.includes('fetch') || text.includes('network') || text.includes('timeout')) {
      return 'api';
    }
    if (text.includes('file') || text.includes('pdf') || text.includes('extract') || text.includes('unsupported')) {
      return 'file';
    }
    if (text.includes('dataset') || text.includes('csv') || text.includes('missing')) {
      return 'dataset';
    }
    return 'error';
  }
  if (
    log.status === 'revision_required' ||
    text.includes('warning') ||
    text.includes('stopped') ||
    text.includes('revision') ||
    text.includes('retry')
  ) {
    return 'warning';
  }
  if (text.includes('dataset') || text.includes('csv')) return 'dataset';
  if (text.includes('pdf') || text.includes('upload') || text.includes('extract')) return 'file';
  return 'info';
}

function statusStyle(status: MonitorTaskStatus) {
  switch (status) {
    case 'running':
      return {
        label: 'Running',
        cls: 'text-sky-300 border-sky-400/45 bg-sky-500/15',
        bar: 'from-[#2563EB] to-sky-400',
        progress: 65,
        icon: <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />,
      };
    case 'completed':
      return {
        label: 'Completed',
        cls: 'text-emerald-300 border-emerald-400/35 bg-emerald-500/12',
        bar: 'from-emerald-500 to-sky-400',
        progress: 100,
        icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
      };
    case 'failed':
      return {
        label: 'Failed',
        cls: 'text-rose-300 border-rose-500/45 bg-rose-500/15',
        bar: 'from-[#701C3A] to-rose-500',
        progress: 100,
        icon: <XCircle className="w-3.5 h-3.5 shrink-0" />,
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        cls: 'text-amber-300 border-amber-400/40 bg-amber-500/12',
        bar: 'from-amber-500 to-[#701C3A]',
        progress: 50,
        icon: <Square className="w-3 h-3 shrink-0" />,
      };
    default:
      return {
        label: 'Pending',
        cls: 'text-slate-300 border-slate-500/35 bg-slate-500/10',
        bar: 'from-slate-600 to-indigo-400',
        progress: 10,
        icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
      };
  }
}

export function ActivityMonitor({
  projects,
  activeProject,
  agents,
  documents,
  auditLogs,
  notifications,
  runningPipeline,
  runningAgentId,
  selectedAgentId,
  onSelectAgent,
  onRetryAgent,
  onStopAgent,
  onOpenReport,
  onMarkNotificationRead,
  onClearNotifications,
  onNavigate,
}: ActivityMonitorProps) {
  const [sectionView, setSectionView] = useState<SectionViewKey>('all');
  const [workflowMode, setWorkflowMode] = useState<'timeline' | 'graph'>('timeline');
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  // Section 10: Search & Filtering state
  const [searchQuery, setSearchQuery] = useState('');
  const [agentFilter, setAgentFilter] = useState<string>('all');
  const [projectFilter, setProjectFilter] = useState<string>(activeProject?.projectId ?? 'all');
  const [statusFilter, setStatusFilter] = useState<'all' | MonitorTaskStatus>('all');
  const [dateFilter, setDateFilter] = useState<DateFilterKey>('all');
  const [errorTypeFilter, setErrorTypeFilter] = useState<ErrorTypeKey>('all');

  const projectNameById = useMemo(
    () => new Map(projects.map((p) => [p.projectId, p.title])),
    [projects]
  );

  const agentById = useMemo(() => new Map(agents.map((a) => [a.agentId, a])), [agents]);

  // Enrich audit logs with real derived status/category
  const enrichedLogs = useMemo(
    () =>
      auditLogs.map((log) => ({
        ...log,
        projectName: projectNameById.get(log.projectId) ?? activeProject?.title ?? 'Workspace',
        agentLabel: agentShortLabel(log.agentId),
        taskStatus: mapLogToTaskStatus(log),
        category: classifyLogCategory(log),
        timeMs: toMillis(log.createdAt) ?? 0,
      })),
    [auditLogs, projectNameById, activeProject?.title]
  );

  // Apply Section 10 filters
  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = Date.now();
    return enrichedLogs.filter((log) => {
      if (agentFilter !== 'all' && log.agentId !== agentFilter) return false;
      if (projectFilter !== 'all' && log.projectId !== projectFilter) return false;
      if (statusFilter !== 'all' && log.taskStatus !== statusFilter) return false;
      if (errorTypeFilter !== 'all') {
        if (errorTypeFilter === 'error' && log.taskStatus !== 'failed') return false;
        if (errorTypeFilter === 'warning' && log.category !== 'warning') return false;
        if (
          ['api', 'file', 'dataset', 'info'].includes(errorTypeFilter) &&
          log.category !== errorTypeFilter
        ) {
          return false;
        }
      }
      if (dateFilter !== 'all' && log.timeMs > 0) {
        const diffDays = (now - log.timeMs) / (1000 * 60 * 60 * 24);
        if (dateFilter === 'today' && diffDays > 1) return false;
        if (dateFilter === '7d' && diffDays > 7) return false;
        if (dateFilter === '30d' && diffDays > 30) return false;
      }
      if (!q) return true;
      return (
        log.agentLabel.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.detail.toLowerCase().includes(q) ||
        log.projectName.toLowerCase().includes(q) ||
        log.modelUsed.toLowerCase().includes(q)
      );
    });
  }, [enrichedLogs, searchQuery, agentFilter, projectFilter, statusFilter, dateFilter, errorTypeFilter]);

  // Section 3: Task Execution Tracking counts
  const taskCounts = useMemo(() => {
    const counts: Record<MonitorTaskStatus, number> = {
      pending: 0,
      running: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
    };
    for (const def of SEVEN_AGENTS) {
      counts[mapAgentToTaskStatus(agentById.get(def.id))] += 1;
    }
    return counts;
  }, [agentById]);

  // Section 5: Real Error & Warning Diagnostics (includes real missing-dataset / failed agent checks)
  const errorAndWarningItems = useMemo(() => {
    const items: Array<{
      id: string;
      severity: 'error' | 'warning';
      type: string;
      source: string;
      message: string;
      timestamp: string;
    }> = [];

    // Failed or stopped/flagged agents
    for (const def of SEVEN_AGENTS) {
      const a = agentById.get(def.id);
      if (a?.status === 'failed' || (a?.errorMessage && a.errorMessage.trim().length > 0)) {
        items.push({
          id: `agent-err-${def.id}`,
          severity: a.status === 'failed' ? 'error' : 'warning',
          type: a.status === 'failed' ? 'Agent Execution Error' : 'Execution Warning',
          source: def.name,
          message: a.errorMessage || 'Agent execution failed without returning output.',
          timestamp: a.updatedAt ? `${formatDate(a.updatedAt)} · ${formatTime(a.updatedAt)}` : 'Active session',
        });
      }
    }

    // Real missing dataset warning when user has a project without CSV
    const hasCsv = documents.some((d) => d.fileType === 'csv');
    if (activeProject && !hasCsv) {
      items.push({
        id: 'missing-dataset-warning',
        severity: 'warning',
        type: 'Missing Dataset',
        source: 'Data Analysis Agent',
        message: 'No CSV dataset is currently uploaded for this project. Upload a dataset in Document Management for empirical statistics and regression.',
        timestamp: 'Current project check',
      });
    }

    // Real extraction or unsupported content warnings from audit logs
    for (const log of enrichedLogs) {
      if (log.taskStatus === 'failed' || log.category === 'warning' || log.category === 'api') {
        items.push({
          id: `log-${log.logId}`,
          severity: log.taskStatus === 'failed' ? 'error' : 'warning',
          type:
            log.category === 'api'
              ? 'API Request Issue'
              : log.category === 'file'
                ? 'Document Extraction'
                : log.category === 'dataset'
                  ? 'Dataset Warning'
                  : log.taskStatus === 'failed'
                    ? 'Agent Error'
                    : 'Warning / Revision',
          source: log.agentLabel,
          message: `${log.action}${log.detail ? ` — ${log.detail}` : ''}`,
          timestamp: `${formatDate(log.createdAt)} · ${formatTime(log.createdAt)}`,
        });
      }
    }

    return items;
  }, [agentById, documents, activeProject, enrichedLogs]);

  // Section 6: Execution Time Monitoring metrics
  const timingStats = useMemo(() => {
    const entries = SEVEN_AGENTS.map((def) => {
      const a = agentById.get(def.id);
      const ms = Math.max(0, a?.durationMs ?? 0);
      return {
        id: def.id,
        name: def.shortName,
        fullName: def.name,
        seconds: Number((ms / 1000).toFixed(2)),
        ms,
        attempt: a?.attempt ?? 0,
      };
    });
    const activeEntries = entries.filter((e) => e.ms > 0);
    const totalMs = activeEntries.reduce((sum, e) => sum + e.ms, 0);
    const avgMs = activeEntries.length > 0 ? totalMs / activeEntries.length : 0;
    const slowest =
      activeEntries.length > 0
        ? activeEntries.reduce((a, b) => (b.ms > a.ms ? b : a))
        : null;
    const fastest =
      activeEntries.length > 0
        ? activeEntries.reduce((a, b) => (b.ms < a.ms ? b : a))
        : null;
    return { entries, totalMs, avgMs, slowest, fastest };
  }, [agentById]);

  // Section 9: System Performance Analytics (strictly derived from real state)
  const performanceMetrics = useMemo(() => {
    const totalTasks = enrichedLogs.length;
    const completedTasks = enrichedLogs.filter((l) => l.taskStatus === 'completed').length;
    const failedTasks = enrichedLogs.filter((l) => l.taskStatus === 'failed').length;
    const outcomeDenom = completedTasks + failedTasks;
    const successRate = outcomeDenom > 0 ? (completedTasks / outcomeDenom) * 100 : 0;
    const failureRate = outcomeDenom > 0 ? (failedTasks / outcomeDenom) * 100 : 0;

    const apiUsageMap = new Map<string, number>();
    for (const l of enrichedLogs) {
      const key = l.modelUsed || 'system';
      apiUsageMap.set(key, (apiUsageMap.get(key) ?? 0) + 1);
    }
    const apiUsageData = Array.from(apiUsageMap.entries()).map(([engine, calls], idx) => ({
      engine,
      calls,
      fill: idx % 3 === 0 ? '#38BDF8' : idx % 3 === 1 ? '#2563EB' : '#e11d74',
    }));

    const totalDocBytes = documents.reduce((sum, d) => sum + Math.max(0, d.sizeBytes), 0);
    const totalRows = documents.reduce((sum, d) => sum + Math.max(0, d.rowCount), 0);
    const geminiCalls = enrichedLogs.filter((l) =>
      (l.modelUsed || '').toLowerCase().includes('gemini')
    ).length;

    return {
      totalTasks,
      completedTasks,
      failedTasks,
      successRate,
      failureRate,
      apiUsageData,
      geminiCalls,
      totalDocBytes,
      totalRows,
    };
  }, [enrichedLogs, documents]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    agentFilter !== 'all' ||
    projectFilter !== 'all' ||
    statusFilter !== 'all' ||
    dateFilter !== 'all' ||
    errorTypeFilter !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setAgentFilter('all');
    setProjectFilter('all');
    setStatusFilter('all');
    setDateFilter('all');
    setErrorTypeFilter('all');
  };

  const exportHistoryCSV = () => {
    const header = ['Date', 'Time', 'Project', 'Agent', 'Task / Action', 'Status', 'Engine', 'Detail'];
    const rows = filteredLogs.map((l) => [
      formatDate(l.createdAt),
      formatTime(l.createdAt),
      `"${l.projectName.replace(/"/g, '""')}"`,
      `"${l.agentLabel.replace(/"/g, '""')}"`,
      `"${l.action.replace(/"/g, '""')}"`,
      l.taskStatus,
      l.modelUsed,
      `"${l.detail.replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'researchx_activity_history.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const showSection = (key: SectionViewKey) => sectionView === 'all' || sectionView === key;
  const busy = runningPipeline || runningAgentId !== null;

  const sectionTabs: Array<{ id: SectionViewKey; label: string }> = [
    { id: 'all', label: 'All 10 Sections' },
    { id: 'live', label: 'Live Feed' },
    { id: 'agents', label: 'Agent Tracking' },
    { id: 'tasks', label: 'Task Tracking' },
    { id: 'history', label: 'History' },
    { id: 'errors', label: `Errors (${errorAndWarningItems.length})` },
    { id: 'timing', label: 'Exec Time' },
    { id: 'notifications', label: `Alerts (${notifications.length})` },
    { id: 'workflow', label: 'Workflow' },
    { id: 'analytics', label: 'Performance' },
  ];

  return (
    <div className="space-y-6 rx-card-enter text-slate-100">
      {/* Header & Section Switcher */}
      <section className="rx-glass-panel rounded-2xl p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Activity className="w-5 h-5 text-sky-400" />
              <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                Activity Monitor &amp; Agent Tracking
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              Real-time monitoring for all seven AI agents, execution history, timing telemetry, errors, workflow stages, and system performance.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {busy && (
              <button
                type="button"
                onClick={() => onStopAgent(runningAgentId ?? 'lead')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-100 bg-[#701C3A]/85 hover:bg-[#e11d74] border border-rose-400/40 rounded-lg transition-colors cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Safe Stop
              </button>
            )}
            <button
              type="button"
              onClick={exportHistoryCSV}
              disabled={filteredLogs.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 rounded-lg disabled:opacity-45 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-sky-300" />
              Export CSV
            </button>
          </div>
        </div>

        {/* Section Filter Bar */}
        <div className="flex flex-wrap gap-1.5 pt-3 border-t border-white/10">
          {sectionTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSectionView(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                sectionView === t.id
                  ? 'bg-gradient-to-r from-[#2563EB] to-[#701C3A] text-white'
                  : 'text-slate-300 bg-white/[0.04] hover:bg-white/[0.1] border border-white/10'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      {/* 10. Search and Filtering Bar */}
      <section aria-label="Search and Filtering" className="rx-glass-panel rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300">
            <Filter className="w-3.5 h-3.5" />
            10. Search &amp; Filtering
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-300 hover:text-rose-200 cursor-pointer"
            >
              <X className="w-3 h-3" />
              Clear filters ({filteredLogs.length} / {enrichedLogs.length} shown)
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search task, agent, project, or error..."
              className="w-full pl-8 pr-3 py-2 text-xs text-white placeholder:text-slate-400 bg-white/[0.06] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
            />
          </div>
          <select
            aria-label="Filter by agent"
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="px-2.5 py-2 text-xs text-white bg-[#0a1329] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
          >
            <option value="all">All Agents</option>
            {SEVEN_AGENTS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="px-2.5 py-2 text-xs text-white bg-[#0a1329] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.projectId} value={p.projectId}>
                {p.title}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by task status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | MonitorTaskStatus)}
            className="px-2.5 py-2 text-xs text-white bg-[#0a1329] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="running">Running</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Filter by date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as DateFilterKey)}
              className="px-2 py-2 text-xs text-white bg-[#0a1329] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
            >
              <option value="all">Any Date</option>
              <option value="today">Today</option>
              <option value="7d">7 Days</option>
              <option value="30d">30 Days</option>
            </select>
            <select
              aria-label="Filter by error type"
              value={errorTypeFilter}
              onChange={(e) => setErrorTypeFilter(e.target.value as ErrorTypeKey)}
              className="px-2 py-2 text-xs text-white bg-[#0a1329] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
            >
              <option value="all">All Types</option>
              <option value="error">Errors</option>
              <option value="warning">Warnings</option>
              <option value="api">API Issues</option>
              <option value="file">File/Extract</option>
              <option value="dataset">Datasets</option>
            </select>
          </div>
        </div>
      </section>

      {/* 4. Agent Activity Tracking (Moved from Main Dashboard) */}
      {showSection('agents') && (
        <section aria-label="Agent Activity Tracking" className="rx-glass-panel rounded-2xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
            <div>
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Bot className="w-4 h-4 text-sky-400" />
                4. Agent Activity Tracking
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Live state, latest task, execution status, and last activity time for all seven specialized agents.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('agents')}
              className="text-xs font-semibold text-sky-300 hover:underline whitespace-nowrap cursor-pointer"
            >
              Open Agent Control Center
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {SEVEN_AGENTS.map((def) => {
              const state = agentById.get(def.id);
              const taskStatus = mapAgentToTaskStatus(state);
              const st = statusStyle(taskStatus);
              const latestLog = enrichedLogs.find((l) => l.agentId === def.id);
              const latestTask =
                latestLog?.action ||
                (state?.summary ? state.summary.slice(0, 90) : def.expectedOutput);
              const lastActive = latestLog?.createdAt ?? state?.updatedAt;

              return (
                <article
                  key={def.id}
                  className="rx-glass-card rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="w-9 h-9 rounded-lg bg-gradient-to-br from-[#2563EB]/85 to-[#701C3A]/85 text-white flex items-center justify-center shrink-0">
                        {getAgentIcon(def.id, 'w-4 h-4')}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded border whitespace-nowrap ${st.cls}`}
                      >
                        {st.icon}
                        {st.label}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-slate-400 mt-3 tabular-nums">
                      Agent {def.order} · Attempt {state?.attempt ?? 0}
                    </p>
                    <h3 className="font-display text-sm font-bold text-white mt-0.5">{def.name}</h3>
                    <p className="text-xs text-slate-300 mt-1.5 line-clamp-2 leading-relaxed">
                      {latestTask}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-white/10 space-y-2.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                      <span>Last activity</span>
                      <span className="font-mono text-slate-200">
                        {lastActive ? formatTime(lastActive) : 'Not run yet'}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className={`h-full origin-left bg-gradient-to-r ${st.bar} transition-transform duration-500 ${
                          taskStatus === 'running' ? 'rx-shimmer-track' : ''
                        }`}
                        style={{ transform: `scaleX(${Math.max(0.04, st.progress / 100)})` }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectAgent(def.id)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-sky-300 hover:text-sky-200 cursor-pointer"
                      >
                        Inspect <ArrowRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onRetryAgent(def.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-white/[0.07] hover:bg-white/[0.14] border border-white/15 rounded-md disabled:opacity-45 cursor-pointer"
                      >
                        <RotateCw className="w-3 h-3" />
                        {state?.attempt ? 'Retry' : 'Start'}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* 1. Live Activity Feed & 7. Notifications and Alerts */}
      {(showSection('live') || showSection('notifications')) && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {showSection('live') && (
            <div
              className={`${
                showSection('notifications') ? 'lg:col-span-7' : 'lg:col-span-12'
              } rx-glass-panel rounded-2xl overflow-hidden flex flex-col`}
            >
              <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      busy ? 'bg-sky-400 animate-pulse' : 'bg-emerald-400'
                    }`}
                  />
                  <h2 className="font-display text-sm font-bold text-white">
                    1. Live Activity Feed
                  </h2>
                </div>
                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {busy ? 'Streaming active' : `${filteredLogs.length} events`}
                </span>
              </div>
              {filteredLogs.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No live activity events match the current filter. Run an agent or upload a file to see events appear in real time.
                </div>
              ) : (
                <ul className="divide-y divide-white/[0.06] max-h-80 overflow-y-auto">
                  {filteredLogs.slice(0, 15).map((log) => {
                    const st = statusStyle(log.taskStatus);
                    return (
                      <li
                        key={log.logId}
                        className="px-5 py-3 flex items-start justify-between gap-3 hover:bg-white/[0.03]"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-md bg-white/[0.06] text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
                            {SEVEN_AGENTS.some((a) => a.id === log.agentId) ? (
                              getAgentIcon(log.agentId as AgentId, 'w-3.5 h-3.5')
                            ) : (
                              <Activity className="w-3.5 h-3.5" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white">
                              {log.agentLabel}{' '}
                              <span className="font-normal text-slate-300">— {log.action}</span>
                            </p>
                            {log.detail && (
                              <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">
                                {log.detail}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border ${st.cls}`}
                          >
                            {st.label}
                          </span>
                          <p className="text-[10px] font-mono text-slate-500 mt-1 tabular-nums">
                            {formatTime(log.createdAt)}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {showSection('notifications') && (
            <div
              className={`${
                showSection('live') ? 'lg:col-span-5' : 'lg:col-span-12'
              } rx-glass-panel rounded-2xl overflow-hidden flex flex-col`}
            >
              <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-rose-400" />
                  <h2 className="font-display text-sm font-bold text-white">
                    7. Notifications &amp; Alerts
                  </h2>
                </div>
                {notifications.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearNotifications}
                    className="text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>
              {notifications.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No alerts yet. Completed tasks, failed agents, approval requests, and generated reports will alert you here.
                </div>
              ) : (
                <ul className="divide-y divide-white/[0.06] max-h-80 overflow-y-auto">
                  {notifications.map((note) => (
                    <li key={note.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onMarkNotificationRead(note.id);
                          if (note.targetTab) onNavigate(note.targetTab);
                        }}
                        className={`w-full text-left px-5 py-3 flex items-start gap-2.5 hover:bg-white/[0.04] cursor-pointer ${
                          note.read ? 'opacity-65' : ''
                        }`}
                      >
                        {note.severity === 'success' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        ) : note.severity === 'warning' ? (
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        ) : note.severity === 'error' ? (
                          <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                        ) : (
                          <Bell className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-white truncate">{note.title}</p>
                            <span className="text-[10px] font-mono text-slate-400 shrink-0">
                              {note.timestamp}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 mt-0.5">{note.message}</p>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}

      {/* 3. Task Execution Tracking */}
      {showSection('tasks') && (
        <section aria-label="Task Execution Tracking" className="rx-glass-panel rounded-2xl p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-bold text-white">
              3. Task Execution Tracking
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Track every agent stage across Pending, Running, Completed, Failed, and Cancelled states.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {(
              [
                { key: 'pending', label: 'Pending', color: 'text-slate-200', dot: 'bg-slate-400' },
                { key: 'running', label: 'Running', color: 'text-sky-300', dot: 'bg-sky-400 animate-pulse' },
                { key: 'completed', label: 'Completed', color: 'text-emerald-300', dot: 'bg-emerald-400' },
                { key: 'failed', label: 'Failed', color: 'text-rose-300', dot: 'bg-rose-500' },
                { key: 'cancelled', label: 'Cancelled', color: 'text-amber-300', dot: 'bg-amber-400' },
              ] as const
            ).map((item) => (
              <div
                key={item.key}
                className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10"
              >
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <span className={`w-2 h-2 rounded-full ${item.dot}`} />
                  {item.label}
                </div>
                <p className={`font-mono text-2xl font-bold tabular-nums mt-1 ${item.color}`}>
                  {taskCounts[item.key]}
                </p>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto border border-white/10 rounded-xl">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-white/[0.05] border-b border-white/10 text-slate-300">
                  <th className="text-left py-2.5 px-4 font-semibold">Agent Task</th>
                  <th className="text-left py-2.5 px-3 font-semibold">Dependencies</th>
                  <th className="text-left py-2.5 px-3 font-semibold">Status</th>
                  <th className="text-left py-2.5 px-3 font-semibold w-40">Progress</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Attempts</th>
                  <th className="text-right py-2.5 px-4 font-semibold">Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {SEVEN_AGENTS.map((def) => {
                  const s = agentById.get(def.id);
                  const ts = mapAgentToTaskStatus(s);
                  const st = statusStyle(ts);
                  return (
                    <tr key={def.id} className="hover:bg-white/[0.03]">
                      <td className="py-3 px-4 font-medium text-white whitespace-nowrap">
                        {def.order}. {def.name}
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-400 whitespace-nowrap">
                        {def.dependsOn.length === 0 ? 'Project Brief' : def.dependsOn.join(', ')}
                      </td>
                      <td className="py-3 px-3">
                        <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded border whitespace-nowrap ${st.cls}`}>
                          {st.icon}
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                            <div
                              className={`h-full origin-left bg-gradient-to-r ${st.bar}`}
                              style={{ transform: `scaleX(${Math.max(0.04, st.progress / 100)})` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] text-slate-300 tabular-nums w-8 text-right">
                            {st.progress}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-200 tabular-nums">
                        {s?.attempt ?? 0}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {ts === 'running' ? (
                          <button
                            type="button"
                            onClick={() => onStopAgent(def.id)}
                            className="px-2.5 py-1 text-[11px] font-semibold text-rose-100 bg-[#701C3A]/80 hover:bg-[#e11d74] rounded cursor-pointer"
                          >
                            Stop
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onRetryAgent(def.id)}
                            className="px-2.5 py-1 text-[11px] font-medium text-sky-200 bg-[#2563EB]/25 hover:bg-[#2563EB]/45 border border-sky-400/25 rounded disabled:opacity-45 cursor-pointer"
                          >
                            {s?.attempt ? 'Re-run' : 'Start'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 2. Activity History */}
      {showSection('history') && (
        <section aria-label="Activity History" className="rx-glass-panel rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <History className="w-4 h-4 text-sky-400" />
                2. Activity History ({filteredLogs.length})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Stored research actions with date, time, agent name, project, task, and result. Click any row to inspect details.
              </p>
            </div>
          </div>
          {filteredLogs.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              No historical activities match your current filters.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-[#0b1530] border-b border-white/10 text-slate-300">
                  <tr>
                    <th className="text-left py-2.5 px-4 font-semibold">Date &amp; Time</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Agent</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Project</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Task</th>
                    <th className="text-left py-2.5 px-3 font-semibold">Result</th>
                    <th className="text-left py-2.5 px-4 font-semibold">Engine</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filteredLogs.map((log) => {
                    const st = statusStyle(log.taskStatus);
                    const expanded = expandedLogId === log.logId;
                    return (
                      <tr
                        key={log.logId}
                        onClick={() => setExpandedLogId(expanded ? null : log.logId)}
                        className="hover:bg-white/[0.04] cursor-pointer"
                      >
                        <td className="py-2.5 px-4 font-mono text-slate-300 whitespace-nowrap tabular-nums">
                          {formatDate(log.createdAt)} · {formatTime(log.createdAt)}
                        </td>
                        <td className="py-2.5 px-3 text-white font-medium whitespace-nowrap">
                          {log.agentLabel}
                        </td>
                        <td className="py-2.5 px-3 text-slate-300 max-w-[160px] truncate">
                          {log.projectName}
                        </td>
                        <td className="py-2.5 px-3 text-slate-200 max-w-[260px]">
                          <p className="truncate font-medium">{log.action}</p>
                          {expanded && log.detail && (
                            <p className="text-[11px] text-slate-400 mt-1 whitespace-normal leading-relaxed">
                              {log.detail}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border ${st.cls}`}>
                            {st.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-400 whitespace-nowrap">
                          {log.modelUsed || 'system'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* 5. Error & Warning Logs + 6. Execution Time Monitoring */}
      {(showSection('errors') || showSection('timing')) && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {showSection('errors') && (
            <div
              className={`${
                showSection('timing') ? 'lg:col-span-6' : 'lg:col-span-12'
              } rx-glass-panel rounded-2xl overflow-hidden flex flex-col`}
            >
              <div className="px-5 py-4 border-b border-white/10 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-400" />
                <h2 className="font-display text-sm font-bold text-white">
                  5. Error &amp; Warning Logs ({errorAndWarningItems.length})
                </h2>
              </div>
              {errorAndWarningItems.length === 0 ? (
                <div className="p-8 text-center text-xs text-emerald-300/90">
                  No active errors or warnings detected across API calls, uploaded files, datasets, or agent executions.
                </div>
              ) : (
                <ul className="divide-y divide-white/[0.06] max-h-80 overflow-y-auto">
                  {errorAndWarningItems.map((item) => (
                    <li key={item.id} className="px-5 py-3.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                            item.severity === 'error' ? 'text-rose-300' : 'text-amber-300'
                          }`}
                        >
                          {item.severity === 'error' ? (
                            <XCircle className="w-3.5 h-3.5" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          )}
                          {item.type} · {item.source}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {item.timestamp}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed break-words">
                        {item.message}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {showSection('timing') && (
            <div
              className={`${
                showSection('errors') ? 'lg:col-span-6' : 'lg:col-span-12'
              } rx-glass-panel rounded-2xl p-5 flex flex-col gap-4`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Timer className="w-4 h-4 text-sky-400" />
                  <h2 className="font-display text-sm font-bold text-white">
                    6. Execution Time Monitoring
                  </h2>
                </div>
                <span className="text-xs font-mono text-sky-300 tabular-nums">
                  Total: {(timingStats.totalMs / 1000).toFixed(1)}s
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-xs">
                <div className="p-2.5 rounded-lg bg-white/[0.04] border border-white/10">
                  <p className="text-[10px] text-slate-400">Avg Stage</p>
                  <p className="font-mono font-bold text-white tabular-nums mt-0.5">
                    {(timingStats.avgMs / 1000).toFixed(2)}s
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-white/[0.04] border border-white/10">
                  <p className="text-[10px] text-slate-400">Fastest</p>
                  <p className="font-mono font-bold text-emerald-300 tabular-nums mt-0.5 truncate">
                    {timingStats.fastest ? `${timingStats.fastest.name} ${timingStats.fastest.seconds}s` : '—'}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-white/[0.04] border border-white/10">
                  <p className="text-[10px] text-slate-400">Slowest</p>
                  <p className="font-mono font-bold text-rose-300 tabular-nums mt-0.5 truncate">
                    {timingStats.slowest ? `${timingStats.slowest.name} ${timingStats.slowest.seconds}s` : '—'}
                  </p>
                </div>
              </div>

              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={timingStats.entries} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                    <defs>
                      <linearGradient id="rxTimingGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#38BDF8" />
                        <stop offset="65%" stopColor="#2563EB" />
                        <stop offset="100%" stopColor="#701C3A" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <Tooltip contentStyle={DARK_TOOLTIP_STYLE} />
                    <Bar dataKey="seconds" name="Duration (s)" fill="url(#rxTimingGrad)" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </section>
      )}

      {/* 8. Workflow Execution History */}
      {showSection('workflow') && (
        <section aria-label="Workflow Execution History" className="rx-glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-sky-400" />
                8. Workflow Execution History
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Sequence of all seven agents showing recorded start/finish events, duration, and dependency flow.
              </p>
            </div>
            <div className="inline-flex p-1 bg-white/[0.05] border border-white/10 rounded-lg self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setWorkflowMode('timeline')}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  workflowMode === 'timeline'
                    ? 'bg-gradient-to-r from-[#2563EB] to-[#701C3A] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Stage Timeline
              </button>
              <button
                type="button"
                onClick={() => setWorkflowMode('graph')}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  workflowMode === 'graph'
                    ? 'bg-gradient-to-r from-[#2563EB] to-[#701C3A] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Dependency Graph
              </button>
            </div>
          </div>

          {workflowMode === 'graph' ? (
            <div className="rounded-xl bg-white p-3">
              <WorkflowGraph
                agents={agents}
                humanApproved={Boolean(activeProject?.humanApproved)}
                revisionCount={activeProject?.revisionCount ?? 0}
                selectedAgentId={selectedAgentId}
                onSelectAgent={onSelectAgent}
                onOpenReport={onOpenReport}
              />
            </div>
          ) : (
            <ol className="relative space-y-3 border-l border-sky-400/25 ml-3 pl-5">
              {SEVEN_AGENTS.map((def) => {
                const state = agentById.get(def.id);
                const ts = mapAgentToTaskStatus(state);
                const st = statusStyle(ts);
                const agentLogs = enrichedLogs
                  .filter((l) => l.agentId === def.id)
                  .sort((a, b) => a.timeMs - b.timeMs);
                const startedAt = agentLogs[0]?.createdAt;
                const finishedAt =
                  agentLogs.length > 0 ? agentLogs[agentLogs.length - 1].createdAt : state?.updatedAt;

                return (
                  <li key={def.id} className="relative p-3.5 rounded-xl bg-white/[0.04] border border-white/10">
                    <span
                      className={`w-3 h-3 rounded-full absolute -left-[27px] top-4 border-2 border-[#070d20] ${
                        ts === 'completed'
                          ? 'bg-emerald-400'
                          : ts === 'running'
                            ? 'bg-sky-400 animate-pulse'
                            : ts === 'failed'
                              ? 'bg-rose-500'
                              : ts === 'cancelled'
                                ? 'bg-amber-400'
                                : 'bg-slate-500'
                      }`}
                    />
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="font-display text-sm font-semibold text-white">
                          Stage {def.order}: {def.name}
                        </p>
                        <p className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                          Started: {startedAt ? formatTime(startedAt) : '—'} · Finished:{' '}
                          {finishedAt ? formatTime(finishedAt) : '—'} · Duration:{' '}
                          {state?.durationMs ? `${(state.durationMs / 1000).toFixed(2)}s` : '—'}
                        </p>
                      </div>
                      <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded border self-start sm:self-auto ${st.cls}`}>
                        {st.icon}
                        {st.label}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      )}

      {/* 9. System Performance Analytics */}
      {showSection('analytics') && (
        <section aria-label="System Performance Analytics" className="rx-glass-panel rounded-2xl p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Cpu className="w-4 h-4 text-sky-400" />
              9. System Performance Analytics
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Real execution throughput, reliability rates, API/engine calls, and indexed workspace resource consumption.
            </p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Total Tasks', value: performanceMetrics.totalTasks, color: 'text-white' },
              {
                label: 'Success Rate',
                value: `${performanceMetrics.successRate.toFixed(0)}%`,
                color: 'text-emerald-300',
              },
              {
                label: 'Failure Rate',
                value: `${performanceMetrics.failureRate.toFixed(0)}%`,
                color: performanceMetrics.failureRate > 0 ? 'text-rose-300' : 'text-slate-200',
              },
              {
                label: 'Avg Exec Time',
                value: `${(timingStats.avgMs / 1000).toFixed(2)}s`,
                color: 'text-sky-300',
              },
              {
                label: 'AI API Calls',
                value: performanceMetrics.geminiCalls,
                color: 'text-indigo-200',
              },
              {
                label: 'Data Footprint',
                value: formatBytes(performanceMetrics.totalDocBytes),
                color: 'text-rose-200',
              },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10"
              >
                <p className="text-[11px] text-slate-400">{kpi.label}</p>
                <p className={`font-mono text-xl font-bold tabular-nums mt-1 ${kpi.color}`}>
                  {kpi.value}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10">
              <h3 className="text-xs font-semibold text-slate-200 mb-3 flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-sky-400" />
                API &amp; Engine Usage Breakdown
              </h3>
              {performanceMetrics.apiUsageData.length === 0 ? (
                <div className="h-44 flex items-center justify-center text-xs text-slate-400">
                  No API or engine calls recorded yet.
                </div>
              ) : (
                <div className="h-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={performanceMetrics.apiUsageData} margin={{ top: 4, right: 12, left: -18, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                      <XAxis dataKey="engine" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                      <Tooltip contentStyle={DARK_TOOLTIP_STYLE} />
                      <Bar dataKey="calls" name="Events" radius={[6, 6, 0, 0]}>
                        {performanceMetrics.apiUsageData.map((entry) => (
                          <Cell key={entry.engine} fill={entry.fill} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 flex flex-col justify-between gap-3">
              <h3 className="text-xs font-semibold text-slate-200">Workspace Resource Consumption</h3>
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                  <span className="text-slate-400">Uploaded Research Files</span>
                  <span className="font-mono text-white font-semibold tabular-nums">
                    {documents.length} files ({formatBytes(performanceMetrics.totalDocBytes)})
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                  <span className="text-slate-400">Indexed Dataset Rows</span>
                  <span className="font-mono text-sky-300 font-semibold tabular-nums">
                    {performanceMetrics.totalRows.toLocaleString()} rows
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                  <span className="text-slate-400">Active Projects Tracked</span>
                  <span className="font-mono text-white font-semibold tabular-nums">
                    {projects.length}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Cumulative Workflow Runtime</span>
                  <span className="font-mono text-emerald-300 font-semibold tabular-nums">
                    {(timingStats.totalMs / 1000).toFixed(2)}s
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
