import {
  AgentId,
  AgentRunState,
  AuditLog,
  DatasetAnalysis,
  ResearchDocument,
  ResearchProject,
  WorkspaceTab,
} from '../types/research';

export type WorkspaceMilestoneStatus = 'todo' | 'in_progress' | 'done' | 'delayed';

export interface WorkspaceMilestone {
  id: string;
  title: string;
  dueDate: string;
  status: WorkspaceMilestoneStatus;
  ownerAgent: AgentId;
}

export type WorkspaceCollaboratorRole = 'owner' | 'editor' | 'viewer';

export interface WorkspaceCollaborator {
  email: string;
  name?: string;
  role: WorkspaceCollaboratorRole;
}

export interface WorkspaceNote {
  id: string;
  author: string;
  createdAt: string;
  content: string;
}

export interface WorkspaceMeta {
  startDate: string;
  targetDate: string;
  subQuestions: string[];
  scope: string;
  milestones: WorkspaceMilestone[];
  collaborators: WorkspaceCollaborator[];
  notes: WorkspaceNote[];
}

export interface LifecycleStage {
  order: number;
  key: string;
  label: string;
  tab: WorkspaceTab;
  agentId?: AgentId;
  completed: boolean;
  detail: string;
}

export interface ProjectProgressBreakdown {
  percent: number;
  completedSteps: number;
  totalSteps: number;
  stages: LifecycleStage[];
}

export interface WorkspaceOverviewMetrics {
  totalProjects: number;
  activeProjects: number;
  completedProjects: number;
  archivedProjects: number;
  pendingTasks: number;
  totalReports: number;
  approvedReports: number;
  totalMilestones: number;
  doneMilestones: number;
  activeProgress: number;
  recentActivityCount: number;
}

export const EMPTY_WORKSPACE_META: WorkspaceMeta = {
  startDate: '',
  targetDate: '',
  subQuestions: [],
  scope: '',
  milestones: [],
  collaborators: [],
  notes: [],
};

const VALID_MILESTONE_STATUSES = new Set<WorkspaceMilestoneStatus>([
  'todo',
  'in_progress',
  'done',
  'delayed',
]);

const VALID_COLLAB_ROLES = new Set<WorkspaceCollaboratorRole>([
  'owner',
  'editor',
  'viewer',
]);

const VALID_AGENT_IDS = new Set<AgentId>([
  'lead',
  'literature',
  'data',
  'hypothesis',
  'experiment',
  'critic',
  'report',
]);

export function createWorkspaceId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function getWorkspaceMeta(
  leadAgent: AgentRunState | undefined,
  ownerEmail?: string,
  ownerName?: string
): WorkspaceMeta {
  const raw = (leadAgent?.outputData as Record<string, unknown> | undefined)?.workspaceMeta;
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const startDate = typeof obj.startDate === 'string' ? obj.startDate : '';
  const targetDate = typeof obj.targetDate === 'string' ? obj.targetDate : '';
  const scope = typeof obj.scope === 'string' ? obj.scope : '';

  const subQuestions = Array.isArray(obj.subQuestions)
    ? obj.subQuestions.filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
    : [];

  const milestones: WorkspaceMilestone[] = Array.isArray(obj.milestones)
    ? obj.milestones
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
        .map((m, idx) => ({
          id: typeof m.id === 'string' && m.id ? m.id : `ms-${idx}`,
          title: typeof m.title === 'string' ? m.title.trim() : '',
          dueDate: typeof m.dueDate === 'string' ? m.dueDate : '',
          status: VALID_MILESTONE_STATUSES.has(m.status as WorkspaceMilestoneStatus)
            ? (m.status as WorkspaceMilestoneStatus)
            : 'todo',
          ownerAgent: VALID_AGENT_IDS.has(m.ownerAgent as AgentId)
            ? (m.ownerAgent as AgentId)
            : 'lead',
        }))
        .filter((m) => m.title.length > 0)
    : [];

  const collaborators: WorkspaceCollaborator[] = Array.isArray(obj.collaborators)
    ? obj.collaborators
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .map((c) => ({
          email: typeof c.email === 'string' ? c.email.trim() : '',
          name: typeof c.name === 'string' ? c.name.trim() : undefined,
          role: VALID_COLLAB_ROLES.has(c.role as WorkspaceCollaboratorRole)
            ? (c.role as WorkspaceCollaboratorRole)
            : 'viewer',
        }))
        .filter((c) => c.email.length > 0)
    : [];

  if (collaborators.length === 0 && ownerEmail && ownerEmail.trim().length > 0) {
    collaborators.push({
      email: ownerEmail.trim(),
      name: ownerName?.trim() || 'Project Owner',
      role: 'owner',
    });
  }

  const notes: WorkspaceNote[] = Array.isArray(obj.notes)
    ? obj.notes
        .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === 'object'))
        .map((n, idx) => ({
          id: typeof n.id === 'string' && n.id ? n.id : `note-${idx}`,
          author: typeof n.author === 'string' && n.author.trim() ? n.author.trim() : 'Researcher',
          createdAt: typeof n.createdAt === 'string' ? n.createdAt : '',
          content: typeof n.content === 'string' ? n.content.trim() : '',
        }))
        .filter((n) => n.content.length > 0)
    : [];

  return {
    startDate,
    targetDate,
    subQuestions,
    scope,
    milestones,
    collaborators,
    notes,
  };
}

export function mergeWorkspaceMeta(
  leadOutputData: Record<string, unknown> | undefined,
  patch: Partial<WorkspaceMeta>,
  current: WorkspaceMeta
): Record<string, unknown> {
  const nextMeta: WorkspaceMeta = {
    startDate: patch.startDate ?? current.startDate,
    targetDate: patch.targetDate ?? current.targetDate,
    subQuestions: patch.subQuestions ?? current.subQuestions,
    scope: patch.scope ?? current.scope,
    milestones: patch.milestones ?? current.milestones,
    collaborators: patch.collaborators ?? current.collaborators,
    notes: patch.notes ?? current.notes,
  };
  return {
    ...(leadOutputData ?? {}),
    workspaceMeta: nextMeta,
  };
}

export function isMilestoneOverdue(
  milestone: WorkspaceMilestone,
  todayIso: string = new Date().toISOString().slice(0, 10)
): boolean {
  if (!milestone.dueDate || milestone.status === 'done') return false;
  return milestone.dueDate < todayIso;
}

export function computeSummaryProjectProgress(project: ResearchProject): number {
  let done = 0;
  const total = 5;
  if (project.researchQuestion.trim().length > 10) done += 1;
  if (project.objectives.trim().length > 0 || project.targetVariable.trim().length > 0) done += 1;
  if (['running', 'completed', 'revision_required', 'approved'].includes(project.status)) done += 1;
  if (project.reportMarkdown.trim().length > 0) done += 1;
  if (project.humanApproved || project.status === 'approved') done += 1;
  return Math.round((done / total) * 100);
}

function isAgentDone(agent: AgentRunState | undefined): boolean {
  return Boolean(agent && (agent.status === 'completed' || agent.status === 'approved'));
}

export function computeProjectProgress(
  project: ResearchProject | null,
  agents: AgentRunState[],
  documents: ResearchDocument[],
  primaryAnalysis: DatasetAnalysis | null
): ProjectProgressBreakdown {
  if (!project) {
    return { percent: 0, completedSteps: 0, totalSteps: 11, stages: [] };
  }

  const byId = new Map(agents.map((a) => [a.agentId, a]));
  const litAgent = byId.get('literature');
  const dataAgent = byId.get('data');
  const hypAgent = byId.get('hypothesis');
  const expAgent = byId.get('experiment');
  const criticAgent = byId.get('critic');

  const litSources = Array.isArray(litAgent?.outputData?.sources)
    ? litAgent!.outputData.sources.length
    : 0;
  const savedHyps = Array.isArray(hypAgent?.outputData?.savedHypotheses)
    ? hypAgent!.outputData.savedHypotheses.length
    : 0;
  const expRuns = Array.isArray(expAgent?.outputData?.experimentRuns)
    ? expAgent!.outputData.experimentRuns.length
    : 0;
  const csvDocs = documents.filter((d) => d.fileType === 'csv');
  const reportWords = project.reportMarkdown.trim()
    ? project.reportMarkdown.trim().split(/\s+/).length
    : 0;

  const stages: LifecycleStage[] = [
    {
      order: 1,
      key: 'brief',
      label: 'Research Brief',
      tab: 'library',
      completed: project.researchQuestion.trim().length > 10,
      detail: project.researchQuestion.trim().length > 10 ? 'Question defined' : 'Add research question',
    },
    {
      order: 2,
      key: 'docs',
      label: 'Documents',
      tab: 'data',
      completed: documents.length > 0,
      detail: documents.length > 0 ? `${documents.length} uploaded` : 'No files uploaded',
    },
    {
      order: 3,
      key: 'literature',
      label: 'Literature Review',
      tab: 'literature',
      completed: isAgentDone(litAgent) || litSources > 0,
      detail: litSources > 0 ? `${litSources} sources cited` : isAgentDone(litAgent) ? 'Completed' : 'Pending',
    },
    {
      order: 4,
      key: 'dataset',
      label: 'Dataset Check',
      tab: 'data',
      completed: csvDocs.some((d) => d.rowCount > 0),
      detail: primaryAnalysis ? `${primaryAnalysis.rowCount} rows` : 'Upload CSV dataset',
    },
    {
      order: 5,
      key: 'analytics',
      label: 'Data Analysis',
      tab: 'analytics',
      completed: isAgentDone(dataAgent) || Boolean(primaryAnalysis && primaryAnalysis.descriptiveStats.length > 0),
      detail: primaryAnalysis
        ? `${primaryAnalysis.numericColumns.length} numeric cols`
        : isAgentDone(dataAgent)
          ? 'Completed'
          : 'Pending',
    },
    {
      order: 6,
      key: 'hypothesis',
      label: 'Hypothesis Lab',
      tab: 'hypothesis',
      completed: isAgentDone(hypAgent) || savedHyps > 0,
      detail: savedHyps > 0 ? `${savedHyps} saved` : isAgentDone(hypAgent) ? 'Completed' : 'Pending',
    },
    {
      order: 7,
      key: 'experiment',
      label: 'Experiments',
      tab: 'experiment',
      completed: isAgentDone(expAgent) || expRuns > 0,
      detail: expRuns > 0 ? `${expRuns} run(s)` : isAgentDone(expAgent) ? 'Planned' : 'Pending',
    },
    {
      order: 8,
      key: 'validation',
      label: 'Validation Audit',
      tab: 'agents',
      agentId: 'critic',
      completed: isAgentDone(criticAgent),
      detail: criticAgent ? criticAgent.status.replace('_', ' ') : 'Waiting',
    },
    {
      order: 9,
      key: 'report',
      label: 'Report Draft',
      tab: 'reports',
      completed: reportWords > 0,
      detail: reportWords > 0 ? `${reportWords.toLocaleString()} words` : 'No draft yet',
    },
    {
      order: 10,
      key: 'approval',
      label: 'Human Approval',
      tab: 'reports',
      completed: project.humanApproved,
      detail: project.humanApproved ? 'Approved' : 'Awaiting sign-off',
    },
    {
      order: 11,
      key: 'export',
      label: 'Publication Ready',
      tab: 'reports',
      completed: project.humanApproved && reportWords > 0,
      detail: project.humanApproved && reportWords > 0 ? 'Ready to export' : 'Locked until approved',
    },
  ];

  const completedSteps = stages.filter((s) => s.completed).length;
  return {
    percent: Math.round((completedSteps / stages.length) * 100),
    completedSteps,
    totalSteps: stages.length,
    stages,
  };
}

export function computeWorkspaceOverview(
  projects: ResearchProject[],
  activeAgents: AgentRunState[],
  activeMeta: WorkspaceMeta,
  activeProgress: number,
  auditLogs: AuditLog[]
): WorkspaceOverviewMetrics {
  const archivedProjects = projects.filter((p) => p.status === 'archived').length;
  const completedProjects = projects.filter(
    (p) => p.status === 'approved' || (p.status === 'completed' && p.humanApproved)
  ).length;
  const activeProjects = projects.filter((p) => p.status !== 'archived' && p.status !== 'approved').length;

  const pendingAgentTasks = activeAgents.filter(
    (a) => a.status === 'waiting' || a.status === 'revision_required' || a.status === 'failed'
  ).length;
  const pendingMilestones = activeMeta.milestones.filter((m) => m.status !== 'done').length;

  return {
    totalProjects: projects.length,
    activeProjects,
    completedProjects,
    archivedProjects,
    pendingTasks: pendingAgentTasks + pendingMilestones,
    totalReports: projects.filter((p) => p.reportMarkdown.trim().length > 0).length,
    approvedReports: projects.filter((p) => p.humanApproved || p.status === 'approved').length,
    totalMilestones: activeMeta.milestones.length,
    doneMilestones: activeMeta.milestones.filter((m) => m.status === 'done').length,
    activeProgress,
    recentActivityCount: auditLogs.length,
  };
}

export type WorkspaceStatusFilter = 'all' | 'active' | 'completed' | 'approved' | 'archived';
export type WorkspaceSortOption = 'recent' | 'title' | 'revisions' | 'status';

export function filterWorkspaceProjects(
  projects: ResearchProject[],
  search: string,
  statusFilter: WorkspaceStatusFilter,
  domainFilter: string,
  sortBy: WorkspaceSortOption
): ResearchProject[] {
  const q = search.trim().toLowerCase();
  const filtered = projects.filter((p) => {
    const matchText =
      !q ||
      p.title.toLowerCase().includes(q) ||
      p.domain.toLowerCase().includes(q) ||
      p.researchQuestion.toLowerCase().includes(q) ||
      p.objectives.toLowerCase().includes(q);
    if (!matchText) return false;
    if (domainFilter !== 'all' && p.domain !== domainFilter) return false;
    if (statusFilter === 'active') return p.status !== 'archived' && p.status !== 'approved';
    if (statusFilter === 'completed') return p.status === 'completed' || p.status === 'approved';
    if (statusFilter === 'approved') return p.humanApproved || p.status === 'approved';
    if (statusFilter === 'archived') return p.status === 'archived';
    return true;
  });

  if (sortBy === 'title') {
    return [...filtered].sort((a, b) => a.title.localeCompare(b.title));
  }
  if (sortBy === 'revisions') {
    return [...filtered].sort((a, b) => (b.revisionCount || 0) - (a.revisionCount || 0));
  }
  if (sortBy === 'status') {
    return [...filtered].sort((a, b) => a.status.localeCompare(b.status));
  }
  return filtered;
}

export function getProjectDomains(projects: ResearchProject[]): string[] {
  const set = new Set<string>();
  for (const p of projects) {
    if (p.domain && p.domain.trim()) set.add(p.domain.trim());
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function formatWorkspaceTimestamp(ts: unknown): string {
  if (!ts) return '—';
  let date: Date | null = null;
  if (ts instanceof Date) {
    date = ts;
  } else if (typeof ts === 'string' || typeof ts === 'number') {
    const parsed = new Date(ts);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  } else if (typeof ts === 'object') {
    const rec = ts as { toDate?: () => Date; seconds?: number };
    if (typeof rec.toDate === 'function') {
      date = rec.toDate();
    } else if (typeof rec.seconds === 'number') {
      date = new Date(rec.seconds * 1000);
    }
  }
  if (!date || Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
