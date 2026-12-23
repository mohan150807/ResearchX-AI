import { useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Download,
  Edit3,
  FileText,
  FlaskConical,
  FolderKanban,
  FolderOpen,
  Lightbulb,
  Loader2,
  MessageSquarePlus,
  Play,
  Plus,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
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
import {
  computeProjectProgress,
  computeSummaryProjectProgress,
  computeWorkspaceOverview,
  createWorkspaceId,
  filterWorkspaceProjects,
  formatWorkspaceTimestamp,
  getProjectDomains,
  getWorkspaceMeta,
  isMilestoneOverdue,
  WorkspaceCollaborator,
  WorkspaceCollaboratorRole,
  WorkspaceMeta,
  WorkspaceMilestone,
  WorkspaceMilestoneStatus,
  WorkspaceNote,
  WorkspaceSortOption,
  WorkspaceStatusFilter,
} from '../lib/workspaceEngine';
import {
  exportReportDOCX,
  exportReportMarkdown,
  exportReportPDF,
} from '../lib/exportReport';
import { CircularProgress } from './CircularProgress';
import { ParticleBackdrop } from './ParticleBackdrop';

type StudioTab = 'projects' | 'brief' | 'hub' | 'timeline' | 'collab' | 'activity';

interface ResearchWorkspaceProps {
  projects: ResearchProject[];
  activeProject: ResearchProject | null;
  agents: AgentRunState[];
  documents: ResearchDocument[];
  auditLogs: AuditLog[];
  primaryAnalysis: DatasetAnalysis | null;
  authorName: string;
  ownerEmail: string;
  runningPipeline: boolean;
  runningAgentId: AgentId | null;
  onSelectProject: (projectId: string, openOverview?: boolean) => void;
  onCreateProject: (input: {
    title: string;
    domain: string;
    researchQuestion: string;
    objectives: string;
    constraints: string;
    workspaceMeta?: Partial<WorkspaceMeta>;
  }) => Promise<void>;
  onCreateDemo: () => Promise<void>;
  onEditProject: (
    projectId: string,
    updates: Pick<ResearchProject, 'title' | 'domain' | 'researchQuestion' | 'objectives' | 'constraints'>
  ) => Promise<void>;
  onDuplicateProject: (project: ResearchProject) => Promise<void>;
  onArchiveProject: (projectId: string, archive: boolean) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onPersistWorkspaceMeta: (meta: WorkspaceMeta) => Promise<void>;
  onRunPipeline: () => Promise<void>;
  onRerunAgent: (agentId: AgentId) => Promise<void>;
  onSelectAgent: (agentId: AgentId) => void;
  onNavigate: (tab: WorkspaceTab) => void;
}

const DOMAIN_SUGGESTIONS = [
  'Computer Science & AI',
  'Biomedical & Healthcare',
  'Data Science & Analytics',
  'Climate & Earth Science',
  'Materials Science',
  'Economics & Finance',
  'Education Research',
  'Social Sciences',
  'General Science',
];

const MILESTONE_LABELS: Record<WorkspaceMilestoneStatus, string> = {
  todo: 'To Do',
  in_progress: 'In Progress',
  done: 'Done',
  delayed: 'Delayed',
};

const ROLE_LABELS: Record<WorkspaceCollaboratorRole, string> = {
  owner: 'Owner',
  editor: 'Editor',
  viewer: 'Viewer',
};

function agentStatusPercent(status: AgentRunState['status']): number {
  switch (status) {
    case 'approved':
    case 'completed':
      return 100;
    case 'running':
      return 55;
    case 'revision_required':
      return 70;
    case 'failed':
      return 25;
    default:
      return 0;
  }
}

function agentStatusColor(status: AgentRunState['status']): string {
  switch (status) {
    case 'approved':
      return 'text-emerald-300';
    case 'completed':
      return 'text-sky-300';
    case 'running':
      return 'text-amber-300';
    case 'revision_required':
      return 'text-rose-300';
    case 'failed':
      return 'text-rose-400';
    default:
      return 'text-slate-400';
  }
}

function projectStatusColor(status: ResearchProject['status'], approved: boolean): string {
  if (approved || status === 'approved') return 'text-emerald-300';
  if (status === 'completed') return 'text-sky-300';
  if (status === 'running') return 'text-amber-300';
  if (status === 'revision_required' || status === 'failed') return 'text-rose-300';
  if (status === 'archived') return 'text-slate-500';
  return 'text-slate-300';
}

export function ResearchWorkspaceModule({
  projects,
  activeProject,
  agents,
  documents,
  auditLogs,
  primaryAnalysis,
  authorName,
  ownerEmail,
  runningPipeline,
  runningAgentId,
  onSelectProject,
  onCreateProject,
  onCreateDemo,
  onEditProject,
  onDuplicateProject,
  onArchiveProject,
  onDeleteProject,
  onPersistWorkspaceMeta,
  onRunPipeline,
  onRerunAgent,
  onSelectAgent,
  onNavigate,
}: ResearchWorkspaceProps) {
  const [studioTab, setStudioTab] = useState<StudioTab>('projects');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<WorkspaceStatusFilter>('all');
  const [domainFilter, setDomainFilter] = useState('all');
  const [sortBy, setSortBy] = useState<WorkspaceSortOption>('recent');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyProjectId, setBusyProjectId] = useState<string | null>(null);

  // Create project panel state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createTitle, setCreateTitle] = useState('');
  const [createDomain, setCreateDomain] = useState('Computer Science & AI');
  const [createQuestion, setCreateQuestion] = useState('');
  const [createObjectives, setCreateObjectives] = useState('');
  const [createConstraints, setCreateConstraints] = useState('');
  const [createStartDate, setCreateStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [createTargetDate, setCreateTargetDate] = useState('');
  const [createCollaborators, setCreateCollaborators] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Quick edit modal state
  const [editingProject, setEditingProject] = useState<ResearchProject | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDomain, setEditDomain] = useState('');
  const [editQuestion, setEditQuestion] = useState('');
  const [editObjectives, setEditObjectives] = useState('');
  const [editConstraints, setEditConstraints] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Brief / sub-questions / scope editor state synced cleanly when activeProject changes
  const byAgentId = useMemo(() => new Map(agents.map((a) => [a.agentId, a])), [agents]);
  const leadAgent = byAgentId.get('lead');
  const workspaceMeta = useMemo(
    () => getWorkspaceMeta(leadAgent, ownerEmail, authorName),
    [leadAgent, ownerEmail, authorName]
  );

  const [lastSyncedKey, setLastSyncedKey] = useState<string>('');
  const currentSyncKey = `${activeProject?.projectId ?? 'none'}:${JSON.stringify(workspaceMeta.subQuestions)}:${workspaceMeta.scope}:${workspaceMeta.startDate}:${workspaceMeta.targetDate}`;
  const [briefQuestion, setBriefQuestion] = useState(activeProject?.researchQuestion ?? '');
  const [briefObjectives, setBriefObjectives] = useState(activeProject?.objectives ?? '');
  const [briefConstraints, setBriefConstraints] = useState(activeProject?.constraints ?? '');
  const [briefScope, setBriefScope] = useState(workspaceMeta.scope);
  const [briefStartDate, setBriefStartDate] = useState(workspaceMeta.startDate);
  const [briefTargetDate, setBriefTargetDate] = useState(workspaceMeta.targetDate);
  const [briefSubQuestions, setBriefSubQuestions] = useState<string[]>(workspaceMeta.subQuestions);
  const [newSubQuestion, setNewSubQuestion] = useState('');
  const [savingBrief, setSavingBrief] = useState(false);
  const [briefSavedMsg, setBriefSavedMsg] = useState('');

  if (currentSyncKey !== lastSyncedKey) {
    setLastSyncedKey(currentSyncKey);
    setBriefQuestion(activeProject?.researchQuestion ?? '');
    setBriefObjectives(activeProject?.objectives ?? '');
    setBriefConstraints(activeProject?.constraints ?? '');
    setBriefScope(workspaceMeta.scope);
    setBriefStartDate(workspaceMeta.startDate);
    setBriefTargetDate(workspaceMeta.targetDate);
    setBriefSubQuestions(workspaceMeta.subQuestions);
  }

  // Timeline & milestones state
  const [msTitle, setMsTitle] = useState('');
  const [msDueDate, setMsDueDate] = useState('');
  const [msAgent, setMsAgent] = useState<AgentId>('lead');
  const [savingMeta, setSavingMeta] = useState(false);

  // Collaborators & notes state
  const [collabName, setCollabName] = useState('');
  const [collabEmail, setCollabEmail] = useState('');
  const [collabRole, setCollabRole] = useState<WorkspaceCollaboratorRole>('editor');
  const [noteInput, setNoteInput] = useState('');

  // Activity filter state
  const [activitySearch, setActivitySearch] = useState('');
  const [activityAgentFilter, setActivityAgentFilter] = useState('all');
  const [activityStatusFilter, setActivityStatusFilter] = useState('all');

  const progress = useMemo(
    () => computeProjectProgress(activeProject, agents, documents, primaryAnalysis),
    [activeProject, agents, documents, primaryAnalysis]
  );

  const overview = useMemo(
    () => computeWorkspaceOverview(projects, agents, workspaceMeta, progress.percent, auditLogs),
    [projects, agents, workspaceMeta, progress.percent, auditLogs]
  );

  const domains = useMemo(() => getProjectDomains(projects), [projects]);

  const filteredProjects = useMemo(
    () => filterWorkspaceProjects(projects, search, statusFilter, domainFilter, sortBy),
    [projects, search, statusFilter, domainFilter, sortBy]
  );

  // Hub real metrics
  const hubMetrics = useMemo(() => {
    const lit = byAgentId.get('literature');
    const hyp = byAgentId.get('hypothesis');
    const exp = byAgentId.get('experiment');
    const critic = byAgentId.get('critic');
    const report = byAgentId.get('report');

    const litSources = Array.isArray(lit?.outputData?.sources) ? lit!.outputData.sources.length : 0;
    const litGaps = Array.isArray(lit?.outputData?.researchGaps)
      ? lit!.outputData.researchGaps.length
      : 0;
    const savedHyps = Array.isArray(hyp?.outputData?.savedHypotheses)
      ? (hyp!.outputData.savedHypotheses as Array<{ status?: string }>)
      : [];
    const expRuns = Array.isArray(exp?.outputData?.experimentRuns)
      ? (exp!.outputData.experimentRuns as Array<{
          status?: string;
          bestModel?: string;
          primaryMetricName?: string;
          primaryMetricValue?: number | string;
        }>)
      : [];
    const completedRuns = expRuns.filter((r) => r.status === 'completed');
    const latestRun = completedRuns[0] ?? expRuns[0] ?? null;
    const reportVersions = Array.isArray(report?.outputData?.reportVersions)
      ? report!.outputData.reportVersions.length
      : 0;
    const reportWords = activeProject?.reportMarkdown.trim()
      ? activeProject.reportMarkdown.trim().split(/\s+/).length
      : 0;
    const docTypes = documents.reduce<Record<string, number>>((acc, d) => {
      acc[d.fileType.toUpperCase()] = (acc[d.fileType.toUpperCase()] || 0) + 1;
      return acc;
    }, {});

    return {
      lit,
      litSources,
      litGaps,
      hyp,
      hypTotal: savedHyps.length,
      hypApproved: savedHyps.filter((h) => h.status === 'approved').length,
      exp,
      expTotal: expRuns.length,
      expCompleted: completedRuns.length,
      latestRun,
      critic,
      reportVersions,
      reportWords,
      docTypes,
      csvCount: documents.filter((d) => d.fileType === 'csv').length,
    };
  }, [byAgentId, documents, activeProject]);

  const filteredActivity = useMemo(() => {
    const q = activitySearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (activityAgentFilter !== 'all' && log.agentId !== activityAgentFilter) return false;
      if (activityStatusFilter !== 'all' && log.status !== activityStatusFilter) return false;
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.detail.toLowerCase().includes(q) ||
        log.agentId.toLowerCase().includes(q) ||
        log.modelUsed.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, activitySearch, activityAgentFilter, activityStatusFilter]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');
    if (!createTitle.trim() || !createQuestion.trim()) {
      setCreateError('Please enter both a project title and a main research question.');
      return;
    }
    setCreating(true);
    try {
      const parsedCollabs: WorkspaceCollaborator[] = createCollaborators
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.includes('@'))
        .map((email) => ({ email, role: 'editor' as const }));
      const allCollabs: WorkspaceCollaborator[] = ownerEmail
        ? [{ email: ownerEmail, name: authorName, role: 'owner' }, ...parsedCollabs.filter((c) => c.email !== ownerEmail)]
        : parsedCollabs;

      await onCreateProject({
        title: createTitle.trim(),
        domain: createDomain.trim() || 'General Science',
        researchQuestion: createQuestion.trim(),
        objectives: createObjectives.trim(),
        constraints: createConstraints.trim(),
        workspaceMeta: {
          startDate: createStartDate,
          targetDate: createTargetDate,
          collaborators: allCollabs,
        },
      });
      setCreateTitle('');
      setCreateQuestion('');
      setCreateObjectives('');
      setCreateConstraints('');
      setCreateTargetDate('');
      setCreateCollaborators('');
      setShowCreateForm(false);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create project.');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (project: ResearchProject) => {
    setEditingProject(project);
    setEditTitle(project.title);
    setEditDomain(project.domain);
    setEditQuestion(project.researchQuestion);
    setEditObjectives(project.objectives);
    setEditConstraints(project.constraints);
  };

  const handleSaveEditModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProject || !editTitle.trim() || !editQuestion.trim()) return;
    setSavingEdit(true);
    try {
      await onEditProject(editingProject.projectId, {
        title: editTitle.trim(),
        domain: editDomain.trim() || 'General Science',
        researchQuestion: editQuestion.trim(),
        objectives: editObjectives.trim(),
        constraints: editConstraints.trim(),
      });
      setEditingProject(null);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSaveBriefAndMeta = async () => {
    if (!activeProject) return;
    setSavingBrief(true);
    setBriefSavedMsg('');
    try {
      await onEditProject(activeProject.projectId, {
        title: activeProject.title,
        domain: activeProject.domain,
        researchQuestion: briefQuestion.trim() || activeProject.researchQuestion,
        objectives: briefObjectives.trim(),
        constraints: briefConstraints.trim(),
      });
      await onPersistWorkspaceMeta({
        ...workspaceMeta,
        scope: briefScope.trim(),
        startDate: briefStartDate,
        targetDate: briefTargetDate,
        subQuestions: briefSubQuestions,
      });
      setBriefSavedMsg('Research brief, objectives, scope, and schedule saved.');
    } finally {
      setSavingBrief(false);
    }
  };

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !msTitle.trim()) return;
    setSavingMeta(true);
    try {
      const next: WorkspaceMilestone = {
        id: createWorkspaceId('ms'),
        title: msTitle.trim(),
        dueDate: msDueDate,
        status: 'todo',
        ownerAgent: msAgent,
      };
      await onPersistWorkspaceMeta({
        ...workspaceMeta,
        milestones: [...workspaceMeta.milestones, next],
      });
      setMsTitle('');
      setMsDueDate('');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleUpdateMilestoneStatus = async (id: string, status: WorkspaceMilestoneStatus) => {
    setSavingMeta(true);
    try {
      await onPersistWorkspaceMeta({
        ...workspaceMeta,
        milestones: workspaceMeta.milestones.map((m) => (m.id === id ? { ...m, status } : m)),
      });
    } finally {
      setSavingMeta(false);
    }
  };

  const handleDeleteMilestone = async (id: string) => {
    setSavingMeta(true);
    try {
      await onPersistWorkspaceMeta({
        ...workspaceMeta,
        milestones: workspaceMeta.milestones.filter((m) => m.id !== id),
      });
    } finally {
      setSavingMeta(false);
    }
  };

  const handleAddCollaborator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !collabEmail.trim()) return;
    setSavingMeta(true);
    try {
      const normalizedEmail = collabEmail.trim().toLowerCase();
      const exists = workspaceMeta.collaborators.some((c) => c.email.toLowerCase() === normalizedEmail);
      const next = exists
        ? workspaceMeta.collaborators.map((c) =>
            c.email.toLowerCase() === normalizedEmail
              ? { ...c, name: collabName.trim() || c.name, role: collabRole }
              : c
          )
        : [
            ...workspaceMeta.collaborators,
            { email: collabEmail.trim(), name: collabName.trim() || undefined, role: collabRole },
          ];
      await onPersistWorkspaceMeta({ ...workspaceMeta, collaborators: next });
      setCollabName('');
      setCollabEmail('');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleUpdateCollaboratorRole = async (email: string, role: WorkspaceCollaboratorRole) => {
    setSavingMeta(true);
    try {
      await onPersistWorkspaceMeta({
        ...workspaceMeta,
        collaborators: workspaceMeta.collaborators.map((c) => (c.email === email ? { ...c, role } : c)),
      });
    } finally {
      setSavingMeta(false);
    }
  };

  const handleRemoveCollaborator = async (email: string) => {
    setSavingMeta(true);
    try {
      await onPersistWorkspaceMeta({
        ...workspaceMeta,
        collaborators: workspaceMeta.collaborators.filter((c) => c.email !== email),
      });
    } finally {
      setSavingMeta(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !noteInput.trim()) return;
    setSavingMeta(true);
    try {
      const nextNote: WorkspaceNote = {
        id: createWorkspaceId('note'),
        author: authorName || 'Researcher',
        createdAt: new Date().toISOString(),
        content: noteInput.trim(),
      };
      await onPersistWorkspaceMeta({
        ...workspaceMeta,
        notes: [nextNote, ...workspaceMeta.notes],
      });
      setNoteInput('');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleDeleteNote = async (id: string) => {
    setSavingMeta(true);
    try {
      await onPersistWorkspaceMeta({
        ...workspaceMeta,
        notes: workspaceMeta.notes.filter((n) => n.id !== id),
      });
    } finally {
      setSavingMeta(false);
    }
  };

  const handleDuplicate = async (project: ResearchProject) => {
    setBusyProjectId(project.projectId);
    try {
      await onDuplicateProject(project);
    } finally {
      setBusyProjectId(null);
    }
  };

  const tabs: Array<{ id: StudioTab; label: string; icon: React.ReactNode }> = [
    { id: 'projects', label: 'My Projects', icon: <FolderKanban className="w-3.5 h-3.5" /> },
    { id: 'brief', label: 'Questions & Lifecycle', icon: <Lightbulb className="w-3.5 h-3.5" /> },
    { id: 'hub', label: 'Modules Hub', icon: <Bot className="w-3.5 h-3.5" /> },
    { id: 'timeline', label: 'Timeline & Milestones', icon: <Calendar className="w-3.5 h-3.5" /> },
    { id: 'collab', label: 'Collaboration & Notes', icon: <Users className="w-3.5 h-3.5" /> },
    { id: 'activity', label: 'Activity History', icon: <Activity className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="relative space-y-5 text-slate-100">
      {/* HERO HEADER + WORKSPACE OVERVIEW (Section 1) */}
      <section className="relative overflow-hidden rounded-2xl border border-sky-400/20 bg-gradient-to-br from-[#071024] via-[#0a1632] to-[#1a0b22] p-5 sm:p-6 shadow-[0_24px_60px_-28px_rgba(37,99,235,0.45)]">
        <ParticleBackdrop active={runningPipeline} />
        <div className="relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            <CircularProgress
              value={activeProject ? progress.percent : 0}
              size={64}
              strokeWidth={5}
              strokeColor={progress.percent >= 80 ? '#34d399' : '#38bdf8'}
              trackColor="rgba(148,163,184,0.16)"
              labelClassName="text-xs text-white"
            />
            <div className="min-w-0">
              <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-sky-300/85">
                Research Workspace · Central Project Hub
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white mt-1 truncate">
                {activeProject ? activeProject.title : 'Organize Your Scientific Research'}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300/90 mt-1 max-w-2xl line-clamp-2">
                {activeProject
                  ? `${activeProject.domain} · ${progress.completedSteps}/${progress.totalSteps} lifecycle stages complete${workspaceMeta.targetDate ? ` · Target ${workspaceMeta.targetDate}` : ''}`
                  : 'Create, organize, and track scientific projects across all 11 research stages and 7 coordinated AI agents.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setStudioTab('projects');
                setShowCreateForm((v) => !v);
              }}
              className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Research Project
            </button>
            <button
              type="button"
              onClick={onCreateDemo}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-sky-200 bg-white/[0.06] border border-sky-400/25 hover:bg-white/[0.11] rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              Load Demo
            </button>
            {activeProject && (
              <button
                type="button"
                disabled={runningPipeline || runningAgentId !== null}
                onClick={onRunPipeline}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-200 bg-[#701C3A]/45 border border-rose-400/35 hover:bg-[#701C3A]/65 rounded-lg disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
              >
                {runningPipeline ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                {runningPipeline ? 'Running...' : 'Run Pipeline'}
              </button>
            )}
          </div>
        </div>

        {/* Overview KPI Strip (Strict Real Data) */}
        <div className="relative z-10 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-5 pt-5 border-t border-white/10">
          {[
            { label: 'Total Projects', value: overview.totalProjects, accent: 'text-white', sub: `${overview.archivedProjects} archived` },
            { label: 'Active Projects', value: overview.activeProjects, accent: 'text-sky-300', sub: 'in progress' },
            { label: 'Completed', value: overview.completedProjects, accent: 'text-emerald-300', sub: 'approved' },
            { label: 'Pending Tasks', value: overview.pendingTasks, accent: 'text-amber-300', sub: 'agents & milestones' },
            { label: 'Reports Drafted', value: overview.totalReports, accent: 'text-rose-300', sub: `${overview.approvedReports} approved` },
            { label: 'Activity Logs', value: overview.recentActivityCount, accent: 'text-sky-200', sub: activeProject ? 'active project' : 'no selection' },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-xl border border-white/10 bg-[#050c1d]/70 px-3.5 py-3 backdrop-blur-sm"
            >
              <p className="text-[11px] font-medium text-slate-400 truncate">{kpi.label}</p>
              <p className={`font-mono text-2xl font-bold tabular-nums mt-0.5 ${kpi.accent}`}>
                {kpi.value}
              </p>
              <p className="text-[10px] text-slate-500 font-mono truncate">{kpi.sub}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Studio Tab Bar */}
      <nav
        aria-label="Research Workspace Sections"
        className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-white/10"
      >
        {tabs.map((t) => {
          const active = studioTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setStudioTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-[#2563EB]/90 to-[#701C3A]/90 text-white shadow-[0_0_20px_-6px_rgba(56,189,248,0.65)]'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          );
        })}
      </nav>

      {/* TAB 1: CREATE NEW PROJECT & MY RESEARCH PROJECTS (Sections 2 & 3) */}
      {studioTab === 'projects' && (
        <div className="space-y-5">
          {showCreateForm && (
            <form
              onSubmit={handleCreateSubmit}
              className="rounded-2xl border border-sky-400/25 bg-[#08132b]/90 p-5 sm:p-6 space-y-4 shadow-[0_20px_50px_-28px_rgba(37,99,235,0.6)]"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-white">Create New Research Project</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Define the scientific problem, domain, schedule, objectives, and collaborators.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-white/10 cursor-pointer"
                  aria-label="Close form"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {createError && (
                <p className="text-xs text-rose-200 bg-rose-950/60 border border-rose-500/40 rounded-lg px-3 py-2">
                  {createError}
                </p>
              )}

              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Project Title *</label>
                  <input
                    type="text"
                    required
                    value={createTitle}
                    onChange={(e) => setCreateTitle(e.target.value)}
                    placeholder="e.g., AI-Based Brain Tumor Detection Using MRI"
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Research Domain / Category</label>
                  <input
                    list="rx-domain-list"
                    value={createDomain}
                    onChange={(e) => setCreateDomain(e.target.value)}
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                  />
                  <datalist id="rx-domain-list">
                    {DOMAIN_SUGGESTIONS.map((d) => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Research Description & Core Question *
                </label>
                <textarea
                  required
                  rows={3}
                  value={createQuestion}
                  onChange={(e) => setCreateQuestion(e.target.value)}
                  placeholder="Describe the research problem and the testable question you want to investigate..."
                  className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                />
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Research Objectives</label>
                  <textarea
                    rows={2}
                    value={createObjectives}
                    onChange={(e) => setCreateObjectives(e.target.value)}
                    placeholder="Key goals, evaluation targets, or deliverables..."
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Constraints / Scope Notes</label>
                  <textarea
                    rows={2}
                    value={createConstraints}
                    onChange={(e) => setCreateConstraints(e.target.value)}
                    placeholder="Dataset limits, compute budget, ethics, or inclusion criteria..."
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Start Date</label>
                  <input
                    type="date"
                    value={createStartDate}
                    onChange={(e) => setCreateStartDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Target Completion Date</label>
                  <input
                    type="date"
                    value={createTargetDate}
                    onChange={(e) => setCreateTargetDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Collaborators (comma-separated emails)
                  </label>
                  <input
                    type="text"
                    value={createCollaborators}
                    onChange={(e) => setCreateCollaborators(e.target.value)}
                    placeholder="colleague@university.edu"
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white bg-white/[0.06] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  {creating ? 'Creating...' : 'Create Project'}
                </button>
              </div>
            </form>
          )}

          {/* Search, Filter & Sort Toolbar */}
          <div className="rounded-xl border border-white/10 bg-[#071024]/85 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-sky-300/60 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search projects by title, domain, or objective..."
                className="w-full pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-[#040a18] border border-white/10 rounded-lg">
                {(['all', 'active', 'completed', 'approved', 'archived'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md capitalize whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      statusFilter === status
                        ? 'bg-[#2563EB] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>

              <select
                value={domainFilter}
                onChange={(e) => setDomainFilter(e.target.value)}
                aria-label="Filter by domain"
                className="px-2.5 py-1.5 text-xs text-slate-200 bg-[#040a18] border border-sky-400/20 rounded-lg"
              >
                <option value="all">All domains</option>
                {domains.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as WorkspaceSortOption)}
                aria-label="Sort projects"
                className="px-2.5 py-1.5 text-xs text-slate-200 bg-[#040a18] border border-sky-400/20 rounded-lg"
              >
                <option value="recent">Most recent</option>
                <option value="title">Title (A–Z)</option>
                <option value="revisions">Most revisions</option>
                <option value="status">Status</option>
              </select>
            </div>
          </div>

          {/* Project Cards Grid */}
          {filteredProjects.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#071024]/75 py-14 px-6 text-center">
              <FolderKanban className="w-8 h-8 text-sky-400/60 mx-auto mb-3" />
              <p className="font-display text-base font-semibold text-white">
                {projects.length === 0 ? 'No research projects created yet' : 'No projects match this filter'}
              </p>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                {projects.length === 0
                  ? 'Start a blank project or load the reproducible student performance cohort to unlock all seven AI agents.'
                  : 'Try adjusting your search term, status filter, or domain selection.'}
              </p>
              {projects.length === 0 && (
                <div className="flex items-center justify-center gap-2.5 mt-5">
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(true)}
                    className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Create Project
                  </button>
                  <button
                    type="button"
                    onClick={onCreateDemo}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-sky-200 bg-white/[0.06] border border-sky-400/25 rounded-lg hover:bg-white/[0.11] cursor-pointer"
                  >
                    Load Demo
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredProjects.map((proj) => {
                const isActive = proj.projectId === activeProject?.projectId;
                const pct = isActive ? progress.percent : computeSummaryProjectProgress(proj);
                const words = proj.reportMarkdown.trim()
                  ? proj.reportMarkdown.trim().split(/\s+/).length
                  : 0;
                return (
                  <article
                    key={proj.projectId}
                    className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-all ${
                      isActive
                        ? 'border-sky-400/50 bg-gradient-to-br from-[#0b1838]/95 via-[#09142c]/95 to-[#1f0d24]/95 shadow-[0_18px_45px_-22px_rgba(56,189,248,0.5)]'
                        : 'border-white/10 bg-[#071024]/85 hover:border-sky-400/30'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-mono text-[11px] tabular-nums text-slate-400 truncate">
                            {proj.domain} ·{' '}
                            <span className={projectStatusColor(proj.status, proj.humanApproved)}>
                              {proj.humanApproved ? 'approved' : proj.status.replace('_', ' ')}
                            </span>
                            {proj.isDemo ? ' · demo' : ''}
                            {isActive ? ' · active' : ''}
                          </p>
                          <h3 className="font-display text-base font-bold text-white mt-1 line-clamp-2">
                            {proj.title}
                          </h3>
                        </div>
                        <CircularProgress
                          value={pct}
                          size={44}
                          strokeWidth={3.5}
                          strokeColor={proj.humanApproved ? '#34d399' : isActive ? '#38bdf8' : '#818cf8'}
                          trackColor="rgba(148,163,184,0.16)"
                        />
                      </div>

                      <p className="text-xs text-slate-300/90 line-clamp-2 leading-relaxed">
                        {proj.researchQuestion}
                      </p>

                      <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {proj.revisionCount} rev · {words > 0 ? `${words.toLocaleString()} words` : 'no report draft'}
                        {proj.targetVariable ? ` · target: ${proj.targetVariable}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectProject(proj.projectId, false);
                          setStudioTab('hub');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563EB]/90 hover:bg-[#2563EB] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        {isActive ? 'Open Hub' : 'Activate'}
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(proj)}
                          title="Edit project"
                          aria-label="Edit project"
                          className="p-1.5 text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] rounded-md cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyProjectId === proj.projectId}
                          onClick={() => handleDuplicate(proj)}
                          title="Duplicate project"
                          aria-label="Duplicate project"
                          className="p-1.5 text-slate-400 hover:text-white hover:bg-white/[0.06] rounded-md disabled:opacity-40 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onArchiveProject(proj.projectId, proj.status !== 'archived')}
                          title={proj.status === 'archived' ? 'Restore project' : 'Archive project'}
                          aria-label={proj.status === 'archived' ? 'Restore project' : 'Archive project'}
                          className="p-1.5 text-slate-400 hover:text-amber-300 hover:bg-white/[0.06] rounded-md cursor-pointer"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                        {confirmDeleteId === proj.projectId ? (
                          <div className="inline-flex items-center gap-1 ml-1">
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteProject(proj.projectId);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-1 text-[11px] font-semibold text-white bg-rose-600 rounded hover:bg-rose-500 cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-1 text-[11px] text-slate-400 hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(proj.projectId)}
                            title="Delete project"
                            aria-label="Delete project"
                            className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-white/[0.06] rounded-md cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: RESEARCH QUESTIONS, OBJECTIVES & 11-STAGE LIFECYCLE (Section 4) */}
      {studioTab === 'brief' && (
        !activeProject ? (
          <EmptyProjectNotice onCreate={() => { setStudioTab('projects'); setShowCreateForm(true); }} onDemo={onCreateDemo} />
        ) : (
          <div className="grid xl:grid-cols-12 gap-5">
            <div className="xl:col-span-7 rounded-2xl border border-sky-400/20 bg-[#071024]/90 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-white">Research Questions & Objectives</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Define the main problem, sub-questions, scope, objectives, and project dates.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingBrief}
                  onClick={handleSaveBriefAndMeta}
                  className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {savingBrief ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  {savingBrief ? 'Saving...' : 'Save Brief'}
                </button>
              </div>

              {briefSavedMsg && (
                <p className="text-xs text-emerald-200 bg-emerald-950/50 border border-emerald-500/35 rounded-lg px-3 py-2 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  {briefSavedMsg}
                </p>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Main Research Problem / Question</label>
                <textarea
                  rows={3}
                  value={briefQuestion}
                  onChange={(e) => setBriefQuestion(e.target.value)}
                  className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Research Objectives</label>
                  <textarea
                    rows={3}
                    value={briefObjectives}
                    onChange={(e) => setBriefObjectives(e.target.value)}
                    placeholder="Specific measurable goals..."
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Scope & Boundaries</label>
                  <textarea
                    rows={3}
                    value={briefScope}
                    onChange={(e) => setBriefScope(e.target.value)}
                    placeholder="Population, timeframe, exclusions, or domain boundaries..."
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Start Date</label>
                  <input
                    type="date"
                    value={briefStartDate}
                    onChange={(e) => setBriefStartDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Target Completion</label>
                  <input
                    type="date"
                    value={briefTargetDate}
                    onChange={(e) => setBriefTargetDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Constraints</label>
                  <input
                    type="text"
                    value={briefConstraints}
                    onChange={(e) => setBriefConstraints(e.target.value)}
                    placeholder="Budget, ethics, compute..."
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg"
                  />
                </div>
              </div>

              {/* Sub-Questions List */}
              <div className="pt-3 border-t border-white/10 space-y-2.5">
                <p className="text-xs font-semibold text-white">Sub-Questions</p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newSubQuestion}
                    onChange={(e) => setNewSubQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newSubQuestion.trim()) {
                        e.preventDefault();
                        setBriefSubQuestions((prev) => [...prev, newSubQuestion.trim()]);
                        setNewSubQuestion('');
                      }
                    }}
                    placeholder="Add a focused sub-question (press Enter or click Add)..."
                    className="flex-1 px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newSubQuestion.trim()) return;
                      setBriefSubQuestions((prev) => [...prev, newSubQuestion.trim()]);
                      setNewSubQuestion('');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-blue-500 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>

                {briefSubQuestions.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">No sub-questions recorded yet.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {briefSubQuestions.map((sq, idx) => (
                      <li
                        key={`${idx}-${sq.slice(0, 12)}`}
                        className="flex items-start justify-between gap-2 px-3 py-2 rounded-lg bg-[#040a18]/80 border border-white/10 text-xs text-slate-200"
                      >
                        <span className="min-w-0">
                          <span className="font-mono text-sky-400 mr-2">RQ{idx + 1}.</span>
                          {sq}
                        </span>
                        <button
                          type="button"
                          onClick={() => setBriefSubQuestions((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-500 hover:text-rose-400 shrink-0 cursor-pointer"
                          aria-label="Remove sub-question"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* 11-Stage Research Lifecycle Stepper */}
            <div className="xl:col-span-5 rounded-2xl border border-sky-400/20 bg-[#071024]/90 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold text-white">11-Stage Research Lifecycle</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Click any stage to jump straight to that project module.
                  </p>
                </div>
                <span className="font-mono text-sm font-bold text-sky-300 tabular-nums">
                  {progress.completedSteps}/{progress.totalSteps}
                </span>
              </div>

              <div className="space-y-2">
                {progress.stages.map((stage) => (
                  <button
                    key={stage.key}
                    type="button"
                    onClick={() => {
                      if (stage.agentId) onSelectAgent(stage.agentId);
                      onNavigate(stage.tab);
                    }}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      stage.completed
                        ? 'border-emerald-400/25 bg-emerald-950/20 hover:bg-emerald-950/35'
                        : 'border-white/10 bg-[#040a18]/70 hover:border-sky-400/35 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-full font-mono text-[11px] font-bold flex items-center justify-center shrink-0 ${
                          stage.completed
                            ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40'
                            : 'bg-white/[0.06] text-slate-400 border border-white/10'
                        }`}
                      >
                        {stage.completed ? <Check className="w-3.5 h-3.5" /> : stage.order}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{stage.label}</p>
                        <p className="font-mono text-[11px] text-slate-400 truncate">{stage.detail}</p>
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )
      )}

      {/* TAB 3: PROJECT MODULES HUB (Sections 5–12) */}
      {studioTab === 'hub' && (
        !activeProject ? (
          <EmptyProjectNotice onCreate={() => { setStudioTab('projects'); setShowCreateForm(true); }} onDemo={onCreateDemo} />
        ) : (
          <div className="space-y-5">
            <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
              {/* Section 5: Documents & Resources */}
              <HubCard
                icon={<Database className="w-4 h-4 text-sky-300" />}
                sectionTag="05 · Documents & Resources"
                title="Project Library"
                metric={`${documents.length}`}
                metricLabel="uploaded file(s)"
                detail={
                  Object.keys(hubMetrics.docTypes).length > 0
                    ? Object.entries(hubMetrics.docTypes)
                        .map(([k, v]) => `${v} ${k}`)
                        .join(' · ')
                    : 'No research papers or files uploaded yet.'
                }
                previewItems={documents.slice(0, 3).map((d) => `${d.name} (${d.fileType.toUpperCase()})`)}
                actionLabel="Open Document Management"
                onAction={() => onNavigate('data')}
              />

              {/* Section 6: Literature Review */}
              <HubCard
                icon={<BookOpen className="w-4 h-4 text-sky-300" />}
                sectionTag="06 · Literature Review"
                title="Sources & Gap Analysis"
                metric={`${hubMetrics.litSources}`}
                metricLabel="cited source(s)"
                detail={`${hubMetrics.litGaps} gap(s) · agent status: ${hubMetrics.lit?.status.replace('_', ' ') ?? 'waiting'}`}
                previewItems={
                  hubMetrics.lit?.summary ? [hubMetrics.lit.summary.slice(0, 140)] : []
                }
                actionLabel="Open Literature Review"
                onAction={() => onNavigate('literature')}
              />

              {/* Section 7: Dataset Management */}
              <HubCard
                icon={<BarChart3 className="w-4 h-4 text-emerald-300" />}
                sectionTag="07 · Dataset Management"
                title="CSV Quality & EDA"
                metric={primaryAnalysis ? primaryAnalysis.rowCount.toLocaleString() : '0'}
                metricLabel="rows indexed"
                detail={
                  primaryAnalysis
                    ? `${primaryAnalysis.columnCount} cols · ${primaryAnalysis.totalMissingCells} missing · ${primaryAnalysis.duplicateRows} dupes`
                    : `${hubMetrics.csvCount} CSV file(s) uploaded`
                }
                previewItems={
                  primaryAnalysis?.regression
                    ? [
                        `OLS R² = ${primaryAnalysis.regression.rSquared.toFixed(3)} · Adj R² = ${primaryAnalysis.regression.adjRSquared.toFixed(3)} · Target: ${primaryAnalysis.regression.target}`,
                      ]
                    : []
                }
                actionLabel="Open Data Analysis"
                onAction={() => onNavigate('analytics')}
              />

              {/* Section 8: Hypothesis Lab */}
              <HubCard
                icon={<Lightbulb className="w-4 h-4 text-amber-300" />}
                sectionTag="08 · Hypothesis Lab"
                title="Testable Predictions"
                metric={`${hubMetrics.hypTotal}`}
                metricLabel="saved hypothesis(es)"
                detail={`${hubMetrics.hypApproved} approved · agent: ${hubMetrics.hyp?.status.replace('_', ' ') ?? 'waiting'}`}
                previewItems={
                  hubMetrics.hyp?.summary ? [hubMetrics.hyp.summary.slice(0, 140)] : []
                }
                actionLabel="Open Hypothesis Lab"
                onAction={() => onNavigate('hypothesis')}
              />

              {/* Section 9: Experiment Planner */}
              <HubCard
                icon={<FlaskConical className="w-4 h-4 text-rose-300" />}
                sectionTag="09 · Experiment Planner"
                title="ML Runs & Protocols"
                metric={`${hubMetrics.expCompleted}/${hubMetrics.expTotal}`}
                metricLabel="completed runs"
                detail={
                  hubMetrics.latestRun
                    ? `Best: ${hubMetrics.latestRun.bestModel ?? 'Model'} (${hubMetrics.latestRun.primaryMetricName}: ${hubMetrics.latestRun.primaryMetricValue})`
                    : `No recorded runs yet · agent: ${hubMetrics.exp?.status.replace('_', ' ') ?? 'waiting'}`
                }
                previewItems={[]}
                actionLabel="Open Experiment Planner"
                onAction={() => onNavigate('experiment')}
              />

              {/* Section 11: Validation Center */}
              <HubCard
                icon={<ShieldCheck className="w-4 h-4 text-rose-300" />}
                sectionTag="11 · Validation Center"
                title="Critic Quality Audit"
                metric={hubMetrics.critic ? hubMetrics.critic.status.replace('_', ' ') : 'waiting'}
                metricLabel={`revisions: ${activeProject.revisionCount}`}
                detail={
                  hubMetrics.critic?.summary
                    ? hubMetrics.critic.summary.slice(0, 130)
                    : 'Run the Critic agent to audit evidence, leakage risks, and methodology.'
                }
                previewItems={[]}
                actionLabel="Inspect Critic Verdict"
                onAction={() => {
                  onSelectAgent('critic');
                  onNavigate('agents');
                }}
              />
            </div>

            {/* Section 12: Research Reports + Export Shortcuts */}
            <div className="rounded-2xl border border-sky-400/20 bg-gradient-to-r from-[#071024]/95 to-[#1a0b22]/90 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-rose-300/90">
                  12 · Research Reports
                </p>
                <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                  <FileText className="w-4 h-4 text-sky-300 shrink-0" />
                  <span className="truncate">{activeProject.reportTitle || activeProject.title}</span>
                </h3>
                <p className="font-mono text-xs text-slate-400 tabular-nums">
                  {hubMetrics.reportWords > 0
                    ? `${hubMetrics.reportWords.toLocaleString()} words`
                    : 'No report draft generated yet'}{' '}
                  · {activeProject.humanApproved ? 'Approved for export' : 'Draft / awaiting approval'} ·{' '}
                  {hubMetrics.reportVersions} snapshot(s)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {hubMetrics.reportWords > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        exportReportPDF(activeProject.reportTitle || activeProject.title, activeProject.reportMarkdown, {
                          author: authorName,
                          approved: activeProject.humanApproved,
                          domain: activeProject.domain,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-200 bg-white/[0.06] border border-sky-400/25 hover:bg-white/[0.11] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        exportReportDOCX(activeProject.reportTitle || activeProject.title, activeProject.reportMarkdown, {
                          author: authorName,
                          approved: activeProject.humanApproved,
                          domain: activeProject.domain,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-200 bg-white/[0.06] border border-sky-400/25 hover:bg-white/[0.11] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      DOCX
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        exportReportMarkdown(activeProject.reportTitle || activeProject.title, activeProject.reportMarkdown, {
                          author: authorName,
                          approved: activeProject.humanApproved,
                          domain: activeProject.domain,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-200 bg-white/[0.06] border border-sky-400/25 hover:bg-white/[0.11] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      MD
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open Reports Studio
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Section 10: AI Agent Assignment Table */}
            <div className="rounded-2xl border border-sky-400/20 bg-[#071024]/90 overflow-hidden">
              <div className="px-5 py-4 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-sky-300/85">
                    10 · AI Agent Assignment
                  </p>
                  <h3 className="font-display text-base font-bold text-white mt-0.5">
                    Seven-Agent Task Ownership
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('agents')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-200 bg-white/[0.06] border border-sky-400/25 hover:bg-white/[0.11] rounded-lg whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
                >
                  Open Agent Control Center
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[#040a18] text-slate-400 border-b border-white/10">
                      <th className="text-left py-2.5 px-5 font-semibold">Agent</th>
                      <th className="text-left py-2.5 px-4 font-semibold">Assigned Responsibility</th>
                      <th className="text-left py-2.5 px-4 font-semibold">Status</th>
                      <th className="text-left py-2.5 px-4 font-semibold">Progress</th>
                      <th className="text-right py-2.5 px-4 font-semibold">Attempts</th>
                      <th className="text-right py-2.5 px-5 font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {SEVEN_AGENTS.map((def) => {
                      const state = byAgentId.get(def.id);
                      const status = state?.status ?? 'waiting';
                      const pct = agentStatusPercent(status);
                      const isRunning = runningAgentId === def.id;
                      return (
                        <tr key={def.id} className="hover:bg-white/[0.03] transition-colors">
                          <td className="py-3 px-5 whitespace-nowrap">
                            <p className="font-semibold text-white">{def.name}</p>
                            <p className="font-mono text-[10px] text-slate-500">Stage 0{def.order}</p>
                          </td>
                          <td className="py-3 px-4 text-slate-300 max-w-md">
                            <p className="line-clamp-1">{def.expectedOutput}</p>
                          </td>
                          <td className={`py-3 px-4 font-mono capitalize whitespace-nowrap ${agentStatusColor(status)}`}>
                            {status.replace('_', ' ')}
                          </td>
                          <td className="py-3 px-4 min-w-[120px]">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    status === 'failed'
                                      ? 'bg-rose-500'
                                      : status === 'approved'
                                        ? 'bg-emerald-400'
                                        : 'bg-sky-400'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="font-mono text-[11px] tabular-nums text-slate-400 w-8 text-right">
                                {pct}%
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                            {state?.attempt ?? 0}
                          </td>
                          <td className="py-3 px-5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectAgent(def.id);
                                  onNavigate('agents');
                                }}
                                className="px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] rounded-md cursor-pointer"
                              >
                                Inspect
                              </button>
                              <button
                                type="button"
                                disabled={runningPipeline || runningAgentId !== null}
                                onClick={() => onRerunAgent(def.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-[#2563EB]/90 hover:bg-[#2563EB] disabled:opacity-40 rounded-md cursor-pointer"
                              >
                                {isRunning ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                                Run
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )
      )}

      {/* TAB 4: TIMELINE & MILESTONES (Section 13) */}
      {studioTab === 'timeline' && (
        !activeProject ? (
          <EmptyProjectNotice onCreate={() => { setStudioTab('projects'); setShowCreateForm(true); }} onDemo={onCreateDemo} />
        ) : (
          <div className="grid xl:grid-cols-12 gap-5">
            <form
              onSubmit={handleAddMilestone}
              className="xl:col-span-4 rounded-2xl border border-sky-400/20 bg-[#071024]/90 p-5 space-y-4 self-start"
            >
              <div>
                <h2 className="font-display text-base font-bold text-white">Add Milestone</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Track deadlines and agent ownership across your project schedule.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Milestone Title *</label>
                <input
                  type="text"
                  required
                  value={msTitle}
                  onChange={(e) => setMsTitle(e.target.value)}
                  placeholder="e.g., Complete literature synthesis"
                  className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Due Date</label>
                <input
                  type="date"
                  value={msDueDate}
                  onChange={(e) => setMsDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Assigned AI Agent</label>
                <select
                  value={msAgent}
                  onChange={(e) => setMsAgent(e.target.value as AgentId)}
                  className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg"
                >
                  {SEVEN_AGENTS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={savingMeta}
                className="rx-neon-btn w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Milestone
              </button>

              <div className="pt-4 border-t border-white/10 text-xs space-y-1 font-mono tabular-nums text-slate-400">
                <p>Start date: <span className="text-white">{workspaceMeta.startDate || 'Not set'}</span></p>
                <p>Target completion: <span className="text-white">{workspaceMeta.targetDate || 'Not set'}</span></p>
                <p>Completed: <span className="text-emerald-300">{overview.doneMilestones}/{overview.totalMilestones}</span></p>
              </div>
            </form>

            <div className="xl:col-span-8 rounded-2xl border border-sky-400/20 bg-[#071024]/90 p-5 space-y-3">
              <h2 className="font-display text-base font-bold text-white">Project Milestones</h2>
              {workspaceMeta.milestones.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  <Calendar className="w-7 h-7 text-sky-400/50 mx-auto mb-2" />
                  No milestones scheduled yet. Add your first research deadline on the left.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {workspaceMeta.milestones.map((m) => {
                    const overdue = isMilestoneOverdue(m);
                    const agentLabel = SEVEN_AGENTS.find((a) => a.id === m.ownerAgent)?.shortName ?? m.ownerAgent;
                    return (
                      <div
                        key={m.id}
                        className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          overdue
                            ? 'border-rose-500/40 bg-rose-950/20'
                            : m.status === 'done'
                              ? 'border-emerald-400/25 bg-emerald-950/15'
                              : 'border-white/10 bg-[#040a18]/75'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className={`text-sm font-semibold ${m.status === 'done' ? 'text-emerald-200 line-through' : 'text-white'}`}>
                            {m.title}
                          </p>
                          <p className="font-mono text-[11px] text-slate-400 mt-1 tabular-nums flex items-center gap-1.5 flex-wrap">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>{m.dueDate || 'No due date'}</span>
                            <span>·</span>
                            <span>Owner: {agentLabel}</span>
                            {overdue && <span className="text-rose-300 font-semibold">· Overdue</span>}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <select
                            value={m.status}
                            disabled={savingMeta}
                            onChange={(e) => handleUpdateMilestoneStatus(m.id, e.target.value as WorkspaceMilestoneStatus)}
                            aria-label={`Status for ${m.title}`}
                            className="px-2.5 py-1.5 text-xs text-white bg-[#08132b] border border-sky-400/25 rounded-lg"
                          >
                            {Object.entries(MILESTONE_LABELS).map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={savingMeta}
                            onClick={() => handleDeleteMilestone(m.id)}
                            aria-label={`Delete ${m.title}`}
                            className="p-1.5 text-slate-400 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )
      )}

      {/* TAB 5: COLLABORATION & NOTES (Section 14) */}
      {studioTab === 'collab' && (
        !activeProject ? (
          <EmptyProjectNotice onCreate={() => { setStudioTab('projects'); setShowCreateForm(true); }} onDemo={onCreateDemo} />
        ) : (
          <div className="grid xl:grid-cols-12 gap-5">
            {/* Collaborators */}
            <div className="xl:col-span-5 rounded-2xl border border-sky-400/20 bg-[#071024]/90 p-5 space-y-4 self-start">
              <div>
                <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-sky-300" />
                  Collaborators & Permissions
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Manage team roster and project permission levels.
                </p>
              </div>

              <form onSubmit={handleAddCollaborator} className="space-y-2.5">
                <input
                  type="text"
                  value={collabName}
                  onChange={(e) => setCollabName(e.target.value)}
                  placeholder="Collaborator name (optional)"
                  className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg"
                />
                <div className="flex gap-2">
                  <input
                    type="email"
                    required
                    value={collabEmail}
                    onChange={(e) => setCollabEmail(e.target.value)}
                    placeholder="researcher@institution.edu"
                    className="flex-1 px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg"
                  />
                  <select
                    value={collabRole}
                    onChange={(e) => setCollabRole(e.target.value as WorkspaceCollaboratorRole)}
                    className="px-2.5 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg"
                  >
                    {Object.entries(ROLE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={savingMeta}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-blue-500 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Add Collaborator
                </button>
              </form>

              <div className="divide-y divide-white/[0.06]">
                {workspaceMeta.collaborators.map((c) => (
                  <div key={c.email} className="py-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{c.name || c.email.split('@')[0]}</p>
                      <p className="font-mono text-[11px] text-slate-400 truncate">{c.email}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <select
                        value={c.role}
                        onChange={(e) => handleUpdateCollaboratorRole(c.email, e.target.value as WorkspaceCollaboratorRole)}
                        aria-label={`Role for ${c.email}`}
                        className="px-2 py-1 text-[11px] text-slate-200 bg-[#040a18] border border-sky-400/20 rounded-md"
                      >
                        {Object.entries(ROLE_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRemoveCollaborator(c.email)}
                        aria-label={`Remove ${c.email}`}
                        className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Project Notes & Feedback */}
            <div className="xl:col-span-7 rounded-2xl border border-sky-400/20 bg-[#071024]/90 p-5 space-y-4">
              <div>
                <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <MessageSquarePlus className="w-4 h-4 text-rose-300" />
                  Research Notes & Review Feedback
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Record observations, meeting decisions, and peer-review notes for this project.
                </p>
              </div>

              <form onSubmit={handleAddNote} className="space-y-2.5">
                <textarea
                  rows={3}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Write a research note, assumption check, or reviewer comment..."
                  className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                />
                <button
                  type="submit"
                  disabled={savingMeta || !noteInput.trim()}
                  className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Post Note
                </button>
              </form>

              {workspaceMeta.notes.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">No project notes recorded yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {workspaceMeta.notes.map((n) => (
                    <div
                      key={n.id}
                      className="rounded-xl border border-white/10 bg-[#040a18]/75 p-4 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                          <span className="text-sky-300 font-semibold">{n.author}</span> ·{' '}
                          {formatWorkspaceTimestamp(n.createdAt)}
                        </p>
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(n.id)}
                          aria-label="Delete note"
                          className="text-slate-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">{n.content}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )
      )}

      {/* TAB 6: ACTIVITY HISTORY (Section 15) */}
      {studioTab === 'activity' && (
        <div className="rounded-2xl border border-sky-400/20 bg-[#071024]/90 overflow-hidden">
          <div className="px-5 py-4 border-b border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-white">Activity History</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Real project audit log covering uploads, agent runs, revisions, and human approvals.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={activitySearch}
                  onChange={(e) => setActivitySearch(e.target.value)}
                  placeholder="Filter actions..."
                  className="pl-8 pr-3 py-1.5 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg"
                />
              </div>
              <select
                value={activityAgentFilter}
                onChange={(e) => setActivityAgentFilter(e.target.value)}
                aria-label="Filter logs by agent"
                className="px-2.5 py-1.5 text-xs text-slate-200 bg-[#040a18] border border-sky-400/20 rounded-lg"
              >
                <option value="all">All agents</option>
                {SEVEN_AGENTS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.shortName}
                  </option>
                ))}
              </select>
              <select
                value={activityStatusFilter}
                onChange={(e) => setActivityStatusFilter(e.target.value)}
                aria-label="Filter logs by status"
                className="px-2.5 py-1.5 text-xs text-slate-200 bg-[#040a18] border border-sky-400/20 rounded-lg"
              >
                <option value="all">All statuses</option>
                <option value="completed">Completed</option>
                <option value="approved">Approved</option>
                <option value="running">Running</option>
                <option value="revision_required">Revision required</option>
                <option value="failed">Failed</option>
              </select>
            </div>
          </div>

          {filteredActivity.length === 0 ? (
            <div className="py-14 px-6 text-center text-xs text-slate-400">
              {auditLogs.length === 0
                ? 'No activity recorded for this project yet.'
                : 'No activity entries match your filter.'}
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {filteredActivity.map((log) => (
                <div key={log.logId} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2 hover:bg-white/[0.02]">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold text-white">
                      {log.action}
                      <span className="font-mono text-[11px] font-normal text-sky-300/85 ml-2">
                        {log.agentId} · {log.status.replace('_', ' ')}
                      </span>
                    </p>
                    <p className="text-xs text-slate-300/90 leading-relaxed">{log.detail}</p>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap shrink-0 text-left sm:text-right">
                    <p>{formatWorkspaceTimestamp(log.createdAt)}</p>
                    <p>{log.modelUsed}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Quick Edit Project Modal */}
      {editingProject && (
        <div className="fixed inset-0 z-50 bg-[#030712]/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditModal}
            className="w-full max-w-xl rounded-2xl border border-sky-400/30 bg-[#08132b] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-lg font-bold text-white">Edit Research Project</h3>
              <button
                type="button"
                onClick={() => setEditingProject(null)}
                className="p-1.5 text-slate-400 hover:text-white rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Title *</label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Domain</label>
                <input
                  type="text"
                  value={editDomain}
                  onChange={(e) => setEditDomain(e.target.value)}
                  className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Research Question *</label>
              <textarea
                rows={3}
                required
                value={editQuestion}
                onChange={(e) => setEditQuestion(e.target.value)}
                className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Objectives</label>
              <textarea
                rows={2}
                value={editObjectives}
                onChange={(e) => setEditObjectives(e.target.value)}
                className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Constraints</label>
              <input
                type="text"
                value={editConstraints}
                onChange={(e) => setEditConstraints(e.target.value)}
                className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-sky-400/20 rounded-lg"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingProject(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white bg-white/[0.06] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {savingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

interface HubCardProps {
  icon: React.ReactNode;
  sectionTag: string;
  title: string;
  metric: string;
  metricLabel: string;
  detail: string;
  previewItems: string[];
  actionLabel: string;
  onAction: () => void;
}

function HubCard({
  icon,
  sectionTag,
  title,
  metric,
  metricLabel,
  detail,
  previewItems,
  actionLabel,
  onAction,
}: HubCardProps) {
  return (
    <article className="rounded-2xl border border-white/10 bg-[#071024]/90 p-5 flex flex-col justify-between gap-4 hover:border-sky-400/35 transition-colors">
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-slate-400 truncate">
            {sectionTag}
          </p>
          {icon}
        </div>
        <div>
          <h3 className="font-display text-sm font-bold text-white">{title}</h3>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="font-mono text-2xl font-bold text-sky-300 tabular-nums capitalize">
              {metric}
            </span>
            <span className="text-[11px] text-slate-400 truncate">{metricLabel}</span>
          </div>
        </div>
        <p className="text-xs text-slate-300/90 leading-relaxed">{detail}</p>
        {previewItems.length > 0 && (
          <ul className="space-y-1 pt-1 border-t border-white/[0.07]">
            {previewItems.map((item, idx) => (
              <li key={idx} className="text-[11px] font-mono text-slate-400 truncate">
                · {item}
              </li>
            ))}
          </ul>
        )}
      </div>
      <button
        type="button"
        onClick={onAction}
        className="w-full inline-flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-sky-200 bg-white/[0.05] hover:bg-[#2563EB]/25 border border-sky-400/20 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <span className="truncate">{actionLabel}</span>
        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
      </button>
    </article>
  );
}

function EmptyProjectNotice({ onCreate, onDemo }: { onCreate: () => void; onDemo: () => void }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#071024]/80 py-14 px-6 text-center space-y-4">
      <FolderKanban className="w-8 h-8 text-sky-400/60 mx-auto" />
      <div>
        <h3 className="font-display text-base font-bold text-white">Select or create a project first</h3>
        <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
          Activate a project to manage research questions, milestones, collaborators, notes, and module links.
        </p>
      </div>
      <div className="flex items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={onCreate}
          className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          New Project
        </button>
        <button
          type="button"
          onClick={onDemo}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-sky-200 bg-white/[0.06] border border-sky-400/25 rounded-lg cursor-pointer"
        >
          Load Demo
        </button>
      </div>
    </div>
  );
}
