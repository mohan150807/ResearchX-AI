import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Bot,
  CheckCircle2,
  FileText,
  FolderKanban,
  Loader2,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AgentId,
  AgentRunState,
  AuditLog,
  DatasetAnalysis,
  ResearchDocument,
  ResearchProject,
  SEVEN_AGENTS,
  WorkspaceTab,
} from '../types/research';
import { ResearchNotification } from './NotificationCenter';

interface MainDashboardProps {
  userName: string;
  projects: ResearchProject[];
  activeProject: ResearchProject | null;
  agents: AgentRunState[];
  documents: ResearchDocument[];
  primaryAnalysis: DatasetAnalysis | null;
  auditLogs: AuditLog[];
  notifications: ResearchNotification[];
  citedSourcesCount: number;
  chatMessagesCount: number;
  runningPipeline: boolean;
  runningAgentId: AgentId | null;
  globalSearchQuery: string;
  onSelectProject: (projectId: string) => void;
  onOpenNewProject: () => void;
  onLoadDemo: () => void;
  onRunPipeline: () => void;
  onNavigate: (tab: WorkspaceTab) => void;
  onEditProject: (
    projectId: string,
    updates: Pick<ResearchProject, 'title' | 'domain' | 'researchQuestion' | 'objectives' | 'constraints'>
  ) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onMarkNotificationRead: (id: string) => void;
  onClearNotifications: () => void;
}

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
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatTime(val: unknown): string {
  const ms = toMillis(val);
  if (ms === null) return 'Just now';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

const DARK_TOOLTIP_STYLE = {
  backgroundColor: 'rgba(10, 18, 40, 0.95)',
  borderColor: 'rgba(56, 189, 248, 0.35)',
  borderRadius: 10,
  color: '#f8fafc',
  fontSize: 12,
  boxShadow: '0 10px 30px -10px rgba(0,0,0,0.8)',
};

export function MainDashboard({
  userName,
  projects,
  activeProject,
  agents,
  documents,
  primaryAnalysis,
  auditLogs,
  notifications,
  citedSourcesCount,
  chatMessagesCount,
  runningPipeline,
  runningAgentId,
  globalSearchQuery,
  onSelectProject,
  onOpenNewProject,
  onLoadDemo,
  onRunPipeline,
  onNavigate,
  onEditProject,
  onDeleteProject,
  onMarkNotificationRead,
  onClearNotifications,
}: MainDashboardProps) {
  const [projectSearch, setProjectSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingProject, setEditingProject] = useState<ResearchProject | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editDraft, setEditDraft] = useState({
    title: '',
    domain: '',
    researchQuestion: '',
    objectives: '',
    constraints: '',
  });

  const combinedSearch = (projectSearch || globalSearchQuery).trim().toLowerCase();

  const filteredProjects = useMemo(() => {
    if (!combinedSearch) return projects;
    return projects.filter(
      (p) =>
        p.title.toLowerCase().includes(combinedSearch) ||
        p.domain.toLowerCase().includes(combinedSearch) ||
        p.researchQuestion.toLowerCase().includes(combinedSearch) ||
        p.status.toLowerCase().includes(combinedSearch)
    );
  }, [projects, combinedSearch]);

  const reportsGeneratedCount = useMemo(
    () => projects.filter((p) => (p.reportMarkdown || '').trim().length > 0).length,
    [projects]
  );

  const completedAgentsCount = useMemo(
    () => agents.filter((a) => a.status === 'completed' || a.status === 'approved').length,
    [agents]
  );

  const runningAgentsCount = useMemo(
    () => agents.filter((a) => a.status === 'running').length,
    [agents]
  );

  const needsReviewCount = useMemo(
    () => agents.filter((a) => a.status === 'revision_required' || a.status === 'failed').length,
    [agents]
  );

  const projectsOverTimeData = useMemo(() => {
    const map = new Map<string, number>();
    const sorted = [...projects].sort((a, b) => (toMillis(a.createdAt) ?? 0) - (toMillis(b.createdAt) ?? 0));
    for (const p of sorted) {
      const ms = toMillis(p.createdAt);
      const key =
        ms !== null
          ? new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
          : 'Recent';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    let cumulative = 0;
    return Array.from(map.entries()).map(([date, created]) => {
      cumulative += created;
      return { date, created, total: cumulative };
    });
  }, [projects]);

  const agentExecutionData = useMemo(
    () =>
      SEVEN_AGENTS.map((def) => {
        const state = agents.find((a) => a.agentId === def.id);
        const seconds = state?.durationMs ? Number((state.durationMs / 1000).toFixed(1)) : 0;
        return {
          name: def.shortName,
          seconds,
        };
      }),
    [agents]
  );

  const taskStatusPieData = useMemo(() => {
    const counts = {
      Completed: 0,
      Running: 0,
      'Needs Review': 0,
      Failed: 0,
      Idle: 0,
    };
    for (const def of SEVEN_AGENTS) {
      const st = agents.find((a) => a.agentId === def.id)?.status ?? 'waiting';
      if (st === 'completed' || st === 'approved') counts.Completed += 1;
      else if (st === 'running') counts.Running += 1;
      else if (st === 'revision_required') counts['Needs Review'] += 1;
      else if (st === 'failed') counts.Failed += 1;
      else counts.Idle += 1;
    }
    return [
      { name: 'Completed', value: counts.Completed, color: '#10b981' },
      { name: 'Running', value: counts.Running, color: '#38bdf8' },
      { name: 'Needs Review', value: counts['Needs Review'], color: '#f59e0b' },
      { name: 'Failed', value: counts.Failed, color: '#e11d74' },
      { name: 'Idle', value: counts.Idle, color: '#475569' },
    ].filter((item) => item.value > 0);
  }, [agents]);

  const researchArtifactsData = useMemo(
    () => [
      { metric: 'Docs', count: documents.length, fill: '#2563EB' },
      { metric: 'Citations', count: citedSourcesCount, fill: '#38BDF8' },
      { metric: 'Chats', count: chatMessagesCount, fill: '#6366f1' },
      { metric: 'Events', count: auditLogs.length, fill: '#9d174d' },
      { metric: 'Reports', count: reportsGeneratedCount, fill: '#e11d74' },
    ],
    [documents.length, citedSourcesCount, chatMessagesCount, auditLogs.length, reportsGeneratedCount]
  );

  const startEdit = (p: ResearchProject) => {
    setEditingProject(p);
    setEditDraft({
      title: p.title,
      domain: p.domain,
      researchQuestion: p.researchQuestion,
      objectives: p.objectives,
      constraints: p.constraints,
    });
  };

  const submitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProject || !editDraft.title.trim() || !editDraft.researchQuestion.trim()) return;
    setSavingEdit(true);
    try {
      await onEditProject(editingProject.projectId, {
        title: editDraft.title.trim(),
        domain: editDraft.domain.trim() || 'General Science',
        researchQuestion: editDraft.researchQuestion.trim(),
        objectives: editDraft.objectives.trim(),
        constraints: editDraft.constraints.trim(),
      });
      setEditingProject(null);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async (projectId: string) => {
    setDeletingId(projectId);
    try {
      await onDeleteProject(projectId);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const firstName = userName.trim().split(/\s+/)[0] || 'Researcher';

  return (
    <div className="relative space-y-6 text-slate-100 rx-dark-scroll">
      {/* 1. Futuristic Animated Holographic Welcome Banner */}
      <section className="rx-glass-panel rx-card-enter relative overflow-hidden rounded-2xl p-6 md:p-8 border border-sky-400/25">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-20 w-80 h-80 rounded-full bg-[#2563EB]/30 blur-3xl rx-aurora-blue"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 left-1/4 w-72 h-72 rounded-full bg-[#e11d74]/22 blur-3xl rx-aurora-maroon"
        />
        {/* Sweeping holographic scan line */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-sky-400/80 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[#e11d74]/70 to-transparent"
        />

        {/* Subtle ornamental neural waveform SVG */}
        <svg
          aria-hidden="true"
          viewBox="0 0 600 110"
          className="pointer-events-none hidden lg:block absolute right-4 bottom-0 w-[440px] h-28 rx-wave-glow opacity-60"
          fill="none"
        >
          <defs>
            <linearGradient id="rxNeonWave" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#38BDF8" stopOpacity="0" />
              <stop offset="45%" stopColor="#38BDF8" stopOpacity="0.85" />
              <stop offset="80%" stopColor="#e11d74" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#e11d74" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M0 78 C 80 78, 120 26, 200 50 C 280 74, 320 18, 400 44 C 480 70, 520 28, 600 32"
            stroke="url(#rxNeonWave)"
            strokeWidth="2"
          />
          <path
            d="M0 88 C 90 66, 150 96, 230 64 C 310 32, 370 92, 460 56 C 530 30, 565 72, 600 62"
            stroke="url(#rxNeonWave)"
            strokeWidth="1.2"
            opacity="0.55"
          />
        </svg>

        <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="max-w-2xl">
            <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
              Welcome back,{' '}
              <span className="bg-gradient-to-r from-sky-300 via-blue-400 to-rose-400 bg-clip-text text-transparent">
                {firstName}
              </span>
              !
            </h1>
            <p className="text-sm text-slate-300 mt-2 leading-relaxed">
              Your intelligent multi-agent research command center is active.
              {activeProject ? (
                <>
                  {' '}
                  Focused on <span className="text-sky-200 font-medium">{activeProject.title}</span>.
                </>
              ) : (
                ' Create a research project or load the demonstration cohort to engage all seven AI agents.'
              )}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-300 mt-4 tabular-nums">
              <span className="font-medium text-emerald-300">{completedAgentsCount} / 7 completed</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="font-medium text-sky-300">{runningAgentsCount} running</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="font-medium text-rose-300">{needsReviewCount} needing attention</span>
              {primaryAnalysis?.regression && (
                <>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="font-mono text-sky-300">
                    OLS R² = {primaryAnalysis.regression.rSquared.toFixed(3)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {activeProject ? (
              <button
                type="button"
                disabled={runningPipeline || runningAgentId !== null}
                onClick={onRunPipeline}
                className="rx-neon-btn inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white rounded-xl disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {runningPipeline ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
                <span>{runningPipeline ? 'Running Pipeline...' : 'Run Seven-Agent Pipeline'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onLoadDemo}
                className="rx-neon-btn inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>Load Demo Project</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenNewProject}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-white/[0.08] border border-sky-300/25 rounded-xl hover:bg-white/[0.14] hover:border-sky-300/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4 text-sky-300" />
              <span>New Research</span>
            </button>
          </div>
        </div>
      </section>

      {/* 2. Animated Glass Research Statistics Cards */}
      <section aria-label="Research Statistics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Total Projects',
            value: projects.length,
            sub: 'Research projects created',
            numColor: 'text-white',
            halo: 'from-[#2563EB]/25',
            iconWrap: 'bg-[#2563EB]/20 text-sky-300 border border-sky-400/25',
            icon: <FolderKanban className="w-5 h-5" />,
          },
          {
            label: 'AI Agents',
            value: 7,
            sub: 'Specialized agents configured',
            numColor: 'text-sky-300',
            halo: 'from-sky-400/25',
            iconWrap: 'bg-sky-400/15 text-sky-300 border border-sky-400/30',
            icon: <Bot className="w-5 h-5" />,
          },
          {
            label: 'Documents',
            value: documents.length,
            sub: 'Uploaded research files',
            numColor: 'text-white',
            halo: 'from-indigo-500/25',
            iconWrap: 'bg-indigo-500/20 text-indigo-300 border border-indigo-400/25',
            icon: <Upload className="w-5 h-5" />,
          },
          {
            label: 'Reports',
            value: reportsGeneratedCount,
            sub: 'Generated research reports',
            numColor: 'text-rose-300',
            halo: 'from-[#e11d74]/25',
            iconWrap: 'bg-[#701C3A]/45 text-rose-300 border border-[#e11d74]/35',
            icon: <FileText className="w-5 h-5" />,
          },
        ].map((stat, idx) => (
          <div
            key={stat.label}
            style={{ animationDelay: `${idx * 65}ms` }}
            className="rx-glass-card rx-card-enter relative overflow-hidden rounded-2xl p-5 flex items-start justify-between gap-3"
          >
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute -top-10 -right-10 w-28 h-28 rounded-full bg-gradient-to-br ${stat.halo} to-transparent blur-2xl`}
            />
            <div className="relative">
              <p className="text-xs font-medium text-slate-400">{stat.label}</p>
              <p className={`font-mono text-3xl font-bold tabular-nums mt-1.5 ${stat.numColor}`}>
                {stat.value}
              </p>
              <p className="text-xs text-slate-400 mt-1">{stat.sub}</p>
            </div>
            <div
              className={`relative w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${stat.iconWrap}`}
            >
              {stat.icon}
            </div>
          </div>
        ))}
      </section>

      {/* 3. Quick Action Panel */}
      <section aria-label="Quick Actions" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            title: 'New Research',
            desc: 'Create a research project.',
            iconWrap: 'bg-[#2563EB]/25 text-sky-300 border border-sky-400/30',
            icon: <Plus className="w-5 h-5" />,
            action: onOpenNewProject,
          },
          {
            title: 'Open Chatbot',
            desc: 'Ask research questions.',
            iconWrap: 'bg-sky-500/20 text-sky-200 border border-sky-400/25',
            icon: <MessageSquare className="w-5 h-5" />,
            action: () => onNavigate('chat'),
          },
          {
            title: 'Upload Documents',
            desc: 'Upload PDF research papers.',
            iconWrap: 'bg-[#701C3A]/55 text-rose-200 border border-[#e11d74]/35',
            icon: <Upload className="w-5 h-5" />,
            action: () => onNavigate('data'),
          },
          {
            title: 'Analyze Dataset',
            desc: 'Process CSV and Excel files.',
            iconWrap: 'bg-gradient-to-br from-[#2563EB]/30 to-[#701C3A]/40 text-white border border-sky-300/25',
            icon: <BarChart3 className="w-5 h-5" />,
            action: () => onNavigate('analytics'),
          },
        ].map((item, idx) => (
          <button
            key={item.title}
            type="button"
            style={{ animationDelay: `${220 + idx * 50}ms` }}
            onClick={item.action}
            className="rx-glass-card rx-card-enter text-left p-5 rounded-2xl cursor-pointer"
          >
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${item.iconWrap}`}>
              {item.icon}
            </div>
            <h3 className="font-display text-sm font-bold text-white">{item.title}</h3>
            <p className="text-xs text-slate-400 mt-1">{item.desc}</p>
          </button>
        ))}
      </section>

      {/* 5. Research Project Management Glass Table */}
      <section aria-label="Research Project Management" className="rx-glass-panel rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-white">
              Research Project Management
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Create, open, edit, and organize your scientific research workspaces.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={projectSearch}
                onChange={(e) => setProjectSearch(e.target.value)}
                placeholder="Filter projects..."
                className="pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 bg-white/[0.06] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40 focus:border-sky-400 w-48"
              />
            </div>
            <button
              type="button"
              onClick={onOpenNewProject}
              className="rx-neon-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create New Research</span>
            </button>
          </div>
        </div>

        {projects.length === 0 ? (
          <div className="p-10 text-center">
            <FolderKanban className="w-9 h-9 text-sky-400/50 mx-auto mb-3" />
            <h3 className="font-display text-sm font-semibold text-white">
              No research projects created yet
            </h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto mt-1 mb-5">
              Start a custom study (diabetes prediction, brain tumor detection, crop disease classification, or climate modeling) or load the demonstration cohort.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={onLoadDemo}
                className="rx-neon-btn px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer"
              >
                Load Demonstration Project
              </button>
              <button
                type="button"
                onClick={onOpenNewProject}
                className="px-4 py-2 text-xs font-medium text-white bg-white/[0.08] border border-white/15 rounded-lg hover:bg-white/[0.14] transition-colors cursor-pointer"
              >
                Create Blank Project
              </button>
            </div>
          </div>
        ) : filteredProjects.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No projects match &ldquo;{combinedSearch}&rdquo;.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-white/[0.03] border-b border-white/10 text-[11px] font-semibold text-slate-400">
                  <th className="py-3 px-5">Project</th>
                  <th className="py-3 px-4 whitespace-nowrap">Category</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 whitespace-nowrap">Created</th>
                  <th className="py-3 px-4 whitespace-nowrap">Last Updated</th>
                  <th className="py-3 px-5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-xs">
                {filteredProjects.map((project) => {
                  const isActive = activeProject?.projectId === project.projectId;
                  const confirming = confirmDeleteId === project.projectId;
                  const statusLabel = project.status.replace('_', ' ');
                  const statusColor =
                    project.status === 'approved' || project.status === 'completed'
                      ? 'text-emerald-300'
                      : project.status === 'running'
                        ? 'text-sky-300'
                        : project.status === 'failed'
                          ? 'text-rose-300'
                          : project.status === 'revision_required'
                            ? 'text-amber-300'
                            : 'text-slate-300';

                  return (
                    <tr
                      key={project.projectId}
                      className={`hover:bg-sky-400/[0.06] transition-colors ${
                        isActive ? 'bg-[#2563EB]/12' : ''
                      }`}
                    >
                      <td className="py-3.5 px-5 min-w-[260px] max-w-md">
                        <p className="font-semibold text-white truncate">
                          {project.title}
                          {isActive && (
                            <span className="ml-2 text-[11px] font-normal text-sky-300">Active</span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          {project.researchQuestion}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-slate-300 whitespace-nowrap">{project.domain}</td>
                      <td className={`py-3.5 px-4 font-semibold capitalize whitespace-nowrap ${statusColor}`}>
                        {statusLabel}
                      </td>
                      <td className="py-3.5 px-4 text-slate-400 font-mono tabular-nums whitespace-nowrap">
                        {formatDate(project.createdAt)}
                      </td>
                      <td className="py-3.5 px-4 text-slate-400 font-mono tabular-nums whitespace-nowrap">
                        {formatDate(project.updatedAt)}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {confirming ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingId === project.projectId}
                              onClick={() => handleConfirmDelete(project.projectId)}
                              className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#e11d74] rounded hover:bg-[#be185d] disabled:opacity-50 cursor-pointer"
                            >
                              {deletingId === project.projectId ? 'Deleting...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-[11px] font-medium text-slate-200 border border-white/20 rounded hover:bg-white/10 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onSelectProject(project.projectId)}
                              className="px-2.5 py-1 text-[11px] font-semibold text-sky-200 bg-[#2563EB]/25 border border-sky-400/25 rounded hover:bg-[#2563EB]/45 transition-colors cursor-pointer"
                            >
                              Open Project
                            </button>
                            <button
                              type="button"
                              onClick={() => startEdit(project)}
                              title="Edit project"
                              aria-label={`Edit ${project.title}`}
                              className="p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(project.projectId)}
                              title="Delete project"
                              aria-label={`Delete ${project.title}`}
                              className="p-1.5 text-slate-400 hover:text-rose-300 hover:bg-[#701C3A]/45 rounded transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 6. Animated Interactive Research Analytics & Charts */}
      <section aria-label="Research Analytics" className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Chart 1: Projects Created Over Time */}
        <div className="rx-glass-panel rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="font-display text-sm font-bold text-white">
                Research Projects Created Over Time
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">Cumulative workspace count by creation date</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-xs font-medium text-sky-300 hover:underline whitespace-nowrap cursor-pointer"
            >
              Full Analytics
            </button>
          </div>
          {projectsOverTimeData.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400">
              Create your first project to chart research growth over time.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={projectsOverTimeData} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="rxNeonProjFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#38BDF8" stopOpacity={0.45} />
                      <stop offset="55%" stopColor="#2563EB" stopOpacity={0.18} />
                      <stop offset="100%" stopColor="#701C3A" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={{ stroke: 'rgba(148,163,184,0.2)' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={{ stroke: 'rgba(148,163,184,0.2)' }} />
                  <Tooltip contentStyle={DARK_TOOLTIP_STYLE} />
                  <Area
                    type="monotone"
                    dataKey="total"
                    name="Total Projects"
                    stroke="#38BDF8"
                    strokeWidth={2.5}
                    fill="url(#rxNeonProjFill)"
                    isAnimationActive={true}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Chart 2: Completed vs Pending Tasks */}
        <div className="rx-glass-panel rounded-2xl p-5">
          <div className="mb-4">
            <h2 className="font-display text-sm font-bold text-white">
              Completed vs Pending Agent Tasks
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">Live task status breakdown across all seven agents</p>
          </div>
          <div className="h-56 flex flex-col sm:flex-row items-center gap-4">
            <div className="w-full sm:w-1/2 h-48 sm:h-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={taskStatusPieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={44}
                    outerRadius={74}
                    paddingAngle={4}
                    stroke="rgba(5,10,24,0.8)"
                    strokeWidth={2}
                    isAnimationActive={true}
                  >
                    {taskStatusPieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={DARK_TOOLTIP_STYLE} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="w-full sm:w-1/2 space-y-2.5 text-xs">
              {taskStatusPieData.map((entry) => (
                <li key={entry.name} className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-slate-300">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: entry.color }}
                    />
                    {entry.name}
                  </span>
                  <span className="font-mono font-semibold text-white tabular-nums">
                    {entry.value} / 7
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Chart 3: Agent Execution Statistics */}
        <div className="rx-glass-panel rounded-2xl p-5">
          <div className="mb-4">
            <h2 className="font-display text-sm font-bold text-white">
              Agent Execution Statistics
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Measured execution duration (seconds) for the active project
            </p>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={agentExecutionData} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="rxNeonBar" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#38BDF8" />
                    <stop offset="60%" stopColor="#2563EB" />
                    <stop offset="100%" stopColor="#701C3A" />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={{ stroke: 'rgba(148,163,184,0.2)' }} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={{ stroke: 'rgba(148,163,184,0.2)' }} />
                <Tooltip contentStyle={DARK_TOOLTIP_STYLE} />
                <Bar dataKey="seconds" name="Duration (s)" fill="url(#rxNeonBar)" radius={[6, 6, 0, 0]} isAnimationActive={true} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 4: Document, Citation & Report Pipeline */}
        <div className="rx-glass-panel rounded-2xl p-5">
          <div className="mb-4">
            <h2 className="font-display text-sm font-bold text-white">
              Document &amp; Report Pipeline Metrics
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Processed research files, citations, audit events, and generated reports
            </p>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={researchArtifactsData} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                <XAxis dataKey="metric" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={{ stroke: 'rgba(148,163,184,0.2)' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={{ stroke: 'rgba(148,163,184,0.2)' }} />
                <Tooltip contentStyle={DARK_TOOLTIP_STYLE} />
                <Bar dataKey="count" name="Count" radius={[6, 6, 0, 0]} isAnimationActive={true}>
                  {researchArtifactsData.map((entry) => (
                    <Cell key={entry.metric} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* 7. Activity Timeline & Notifications Glass Split */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rx-glass-panel rounded-2xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-sky-400" />
              <h2 className="font-display text-sm font-bold text-white">
                Research Activity Timeline
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('workflow')}
              className="text-xs font-medium text-sky-300 hover:underline cursor-pointer"
            >
              View All
            </button>
          </div>

          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No agent activity recorded yet. Run the seven-agent pipeline or upload a dataset to populate this timeline.
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.06] max-h-80 overflow-y-auto">
              {auditLogs.slice(0, 12).map((log) => {
                const stColor =
                  log.status === 'completed' || log.status === 'approved'
                    ? 'text-emerald-300'
                    : log.status === 'running'
                      ? 'text-sky-300'
                      : log.status === 'failed'
                        ? 'text-rose-300'
                        : 'text-amber-300';
                return (
                  <li key={log.logId} className="px-5 py-3.5 flex items-start justify-between gap-3 hover:bg-white/[0.03] transition-colors">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">
                        {log.action}
                        <span className={`ml-2 text-[11px] font-medium capitalize ${stColor}`}>
                          {log.status.replace('_', ' ')}
                        </span>
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">{log.detail}</p>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                      {formatTime(log.createdAt)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="rx-glass-panel rounded-2xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#fb7185]" />
              <h2 className="font-display text-sm font-bold text-white">
                Notifications &amp; Alerts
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
              No active alerts. You will be notified here when agents finish tasks, documents process, reports are ready, or approvals are requested.
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.06] max-h-80 overflow-y-auto">
              {notifications.slice(0, 10).map((note) => {
                const icon =
                  note.severity === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : note.severity === 'warning' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  ) : note.severity === 'error' ? (
                    <XCircle className="w-4 h-4 text-[#fb7185] shrink-0 mt-0.5" />
                  ) : (
                    <Bell className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                  );
                return (
                  <li key={note.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onMarkNotificationRead(note.id);
                        if (note.targetTab) onNavigate(note.targetTab);
                      }}
                      className={`w-full text-left px-5 py-3.5 flex items-start gap-3 hover:bg-white/[0.04] transition-colors cursor-pointer ${
                        note.read ? 'opacity-65' : ''
                      }`}
                    >
                      {icon}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-white truncate">{note.title}</p>
                          <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                            {note.timestamp}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">{note.message}</p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* Dark Glass Edit Project Modal */}
      {editingProject && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#030712]/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Research Project"
          onClick={() => setEditingProject(null)}
        >
          <form
            onSubmit={submitEdit}
            onClick={(e) => e.stopPropagation()}
            className="rx-glass-panel w-full max-w-xl rounded-2xl overflow-hidden border border-sky-400/35"
          >
            <div className="px-6 py-4 border-b border-white/10 bg-gradient-to-r from-[#0c1d45]/80 to-[#4a1026]/80 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-white">Edit Research Project</h2>
              <button
                type="button"
                onClick={() => setEditingProject(null)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
                aria-label="Close edit modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Project Title</label>
                  <input
                    type="text"
                    required
                    value={editDraft.title}
                    onChange={(e) => setEditDraft((prev) => ({ ...prev, title: e.target.value }))}
                    className="w-full px-3 py-2 text-sm text-white bg-white/[0.06] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40 focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Category / Domain</label>
                  <input
                    type="text"
                    value={editDraft.domain}
                    onChange={(e) => setEditDraft((prev) => ({ ...prev, domain: e.target.value }))}
                    className="w-full px-3 py-2 text-sm text-white bg-white/[0.06] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40 focus:border-sky-400"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Research Description / Question</label>
                <textarea
                  required
                  rows={3}
                  value={editDraft.researchQuestion}
                  onChange={(e) => setEditDraft((prev) => ({ ...prev, researchQuestion: e.target.value }))}
                  className="w-full px-3 py-2 text-sm text-white bg-white/[0.06] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40 focus:border-sky-400"
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Objectives</label>
                  <input
                    type="text"
                    value={editDraft.objectives}
                    onChange={(e) => setEditDraft((prev) => ({ ...prev, objectives: e.target.value }))}
                    className="w-full px-3 py-2 text-sm text-white bg-white/[0.06] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40 focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Constraints / Scope</label>
                  <input
                    type="text"
                    value={editDraft.constraints}
                    onChange={(e) => setEditDraft((prev) => ({ ...prev, constraints: e.target.value }))}
                    className="w-full px-3 py-2 text-sm text-white bg-white/[0.06] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40 focus:border-sky-400"
                  />
                </div>
              </div>
            </div>
            <div className="px-6 py-3.5 bg-white/[0.03] border-t border-white/10 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingProject(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-300 bg-white/[0.06] border border-white/15 rounded-lg hover:bg-white/[0.12] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {savingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
