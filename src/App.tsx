import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  Database,
  Download,
  FileText,
  FlaskConical,
  FolderKanban,
  HelpCircle,
  LayoutDashboard,
  Lightbulb,
  Loader2,
  LogOut,
  Menu,
  MessageSquare,
  Play,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { auth, formatFirestoreUserMessage, googleProvider, testConnection, wakeFirestoreNetwork } from './lib/firebase';
import {
  buildProjectChatContext,
  extractUploadedTextContext,
  formatDatasetAnalysisForPrompt,
  getPrimaryDatasetAnalysis,
} from './lib/contextBuilder';
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GROQ_MODEL,
  DEFAULT_OLLAMA_MODEL,
  hasSavedAIProviderConfig,
  loadAIProviderConfig,
  saveAIProviderConfig,
} from './lib/aiProviders';
import {
  addAuditLog,
  approveProjectReport,
  createDemoProject,
  createProject,
  deleteDocument,
  deleteProject,
  ensureUserProfile,
  listAgents,
  listAuditLogs,
  listDocuments,
  listMessages,
  listProjects,
  saveDocument,
  saveMessage,
  setProjectArchiveStatus,
  syncProjectPipelineResult,
  updateAgentState,
  updateDocumentAnalysis,
  updateProjectBrief,
  updateUserSettings,
} from './services/firestoreService';
import {
  AgentId,
  AgentRunState,
  AuditLog,
  ChatMessage,
  DatasetAnalysis,
  LiteratureSource,
  ResearchDocument,
  ResearchProject,
  SEVEN_AGENTS,
  UserProfile,
  WorkspaceTab,
} from './types/research';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingAuth } from './components/LandingAuth';
import { ActivityMonitor } from './components/ActivityMonitor';
import { AgentControlCenter } from './components/AgentControlCenter';
import { DocumentManagerModule } from './components/DocumentManagerModule';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { ResearchChatPanel } from './components/ResearchChatPanel';
import { PandaChatWidget } from './components/PandaChatWidget';
import { ReportCenter } from './components/ReportCenter';
import { SettingsPanel } from './components/LibraryAndSettings';
import { ResearchWorkspaceModule } from './components/ResearchWorkspaceModule';
import { NewProjectModal } from './components/NewProjectModal';
import { MainDashboard } from './components/MainDashboard';
import { HelpSupportModal } from './components/HelpSupportModal';
import { LiteratureReviewModule } from './components/LiteratureReviewModule';
import { HypothesisLabModule } from './components/HypothesisLabModule';
import { ExperimentPlannerModule } from './components/ExperimentPlannerModule';
import { StructuredHypothesis } from './lib/hypothesisLabEngine';
import { ExperimentRunRecord } from './lib/experimentPlannerEngine';
import { ReferenceItem, ReportVersionSnapshot } from './lib/reportsEngine';
import { EMPTY_WORKSPACE_META, WorkspaceMeta } from './lib/workspaceEngine';
import { ensureDraftStatusBanner } from './lib/agentOrchestration';
import {
  NotificationBell,
  NotificationToast,
  ResearchNotification,
} from './components/NotificationCenter';

interface NavEntry {
  key: string;
  tab: WorkspaceTab;
  agentId?: AgentId;
  label: string;
  icon: React.ReactNode;
}

const NAV_ITEMS: NavEntry[] = [
  { key: 'dashboard', tab: 'overview', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4 shrink-0" /> },
  { key: 'chat', tab: 'chat', label: 'AI Research Chatbot', icon: <MessageSquare className="w-4 h-4 shrink-0" /> },
  { key: 'agents', tab: 'agents', label: 'Agent Control Center', icon: <Bot className="w-4 h-4 shrink-0" /> },
  { key: 'workspace', tab: 'library', label: 'Research Workspace', icon: <FolderKanban className="w-4 h-4 shrink-0" /> },
  { key: 'literature', tab: 'literature', label: 'Literature Review', icon: <BookOpen className="w-4 h-4 shrink-0" /> },
  { key: 'documents', tab: 'data', label: 'Document Management', icon: <Database className="w-4 h-4 shrink-0" /> },
  { key: 'analytics', tab: 'analytics', label: 'Data Analysis', icon: <BarChart3 className="w-4 h-4 shrink-0" /> },
  { key: 'hypothesis', tab: 'hypothesis', label: 'Hypothesis Lab', icon: <Lightbulb className="w-4 h-4 shrink-0" /> },
  { key: 'experiment', tab: 'experiment', label: 'Experiment Planner', icon: <FlaskConical className="w-4 h-4 shrink-0" /> },
  { key: 'validation', tab: 'agents', agentId: 'critic', label: 'Validation Center', icon: <ShieldCheck className="w-4 h-4 shrink-0" /> },
  { key: 'reports', tab: 'reports', label: 'Reports', icon: <FileText className="w-4 h-4 shrink-0" /> },
  { key: 'activity', tab: 'workflow', label: 'Activity Monitor', icon: <Activity className="w-4 h-4 shrink-0" /> },
  { key: 'settings', tab: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4 shrink-0" /> },
];

function WorkspaceApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  const [projects, setProjects] = useState<ResearchProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [agents, setAgents] = useState<AgentRunState[]>([]);
  const [documents, setDocuments] = useState<ResearchDocument[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [guestMessages, setGuestMessages] = useState<ChatMessage[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loadingProject, setLoadingProject] = useState(false);

  const [tab, setTab] = useState<WorkspaceTab>('overview');
  const [selectedAgentId, setSelectedAgentId] = useState<AgentId>('lead');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  const [runningPipeline, setRunningPipeline] = useState(false);
  const [runningAgentId, setRunningAgentId] = useState<AgentId | null>(null);
  const [pipelineMessage, setPipelineMessage] = useState('');
  const [globalError, setGlobalError] = useState('');
  const [firestoreOffline, setFirestoreOffline] = useState(false);
  const [retryingConnection, setRetryingConnection] = useState(false);
  const [notifications, setNotifications] = useState<ResearchNotification[]>([]);
  const [toastNotification, setToastNotification] = useState<ResearchNotification | null>(null);
  const [importedHypothesis, setImportedHypothesis] = useState<StructuredHypothesis | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activePipelineAgentRef = useRef<AgentId | null>(null);

  const pushNotification = useCallback(
    (item: Omit<ResearchNotification, 'id' | 'timestamp' | 'read'>) => {
      const next: ResearchNotification = {
        ...item,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        read: false,
      };
      setNotifications((prev) => [next, ...prev].slice(0, 30));
      setToastNotification(next);
    },
    []
  );

  const activeProject = useMemo(
    () => projects.find((p) => p.projectId === activeProjectId) ?? null,
    [projects, activeProjectId]
  );

  const primaryDataset = useMemo(() => getPrimaryDatasetAnalysis(documents), [documents]);

  const chatContext = useMemo(
    () => (activeProject ? buildProjectChatContext(activeProject, agents, documents) : ''),
    [activeProject, agents, documents]
  );

  const citedSourcesCount = useMemo(() => {
    const lit = agents.find((a) => a.agentId === 'literature');
    const sources = lit?.outputData?.sources;
    return Array.isArray(sources) ? sources.length : 0;
  }, [agents]);

  const searchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return { projects: [] as ResearchProject[], agents: [] as typeof SEVEN_AGENTS };
    return {
      projects: projects
        .filter(
          (p) =>
            p.title.toLowerCase().includes(q) ||
            p.domain.toLowerCase().includes(q) ||
            p.researchQuestion.toLowerCase().includes(q)
        )
        .slice(0, 5),
      agents: SEVEN_AGENTS.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.shortName.toLowerCase().includes(q) ||
          a.role.toLowerCase().includes(q)
      ).slice(0, 4),
    };
  }, [globalSearch, projects]);

  const loadWorkspaceForUser = useCallback(async (currentUser: User) => {
    try {
      const prof = await ensureUserProfile(currentUser);
      setProfile(prof);
      const list = await listProjects(currentUser.uid);
      setProjects(list);
      if (list.length > 0) {
        setActiveProjectId((prev) => prev ?? list[0].projectId);
      }
      setGlobalError('');
      setFirestoreOffline(false);
    } catch (err) {
      const formatted = formatFirestoreUserMessage(err);
      setFirestoreOffline(formatted.isOffline);
      setGlobalError(formatted.message);
    }
  }, []);

  // Startup connection validation & auth listener
  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        await loadWorkspaceForUser(currentUser);
      } else {
        setProfile(null);
        setProjects([]);
        setActiveProjectId(null);
        setGlobalError('');
        setFirestoreOffline(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [loadWorkspaceForUser]);

  useEffect(() => {
    if (hasSavedAIProviderConfig()) return;
    let active = true;
    fetch('/api/providers/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { defaultProvider?: 'groq' | 'ollama' | 'gemini'; groqModel?: string; ollamaModel?: string; geminiModel?: string } | null) => {
        if (!active || !data?.defaultProvider || hasSavedAIProviderConfig()) return;
        const model =
          data.defaultProvider === 'groq'
            ? data.groqModel || DEFAULT_GROQ_MODEL
            : data.defaultProvider === 'ollama'
              ? data.ollamaModel || DEFAULT_OLLAMA_MODEL
              : data.geminiModel || DEFAULT_GEMINI_MODEL;
        saveAIProviderConfig({ provider: data.defaultProvider, model });
      })
      .catch(() => {
        // Ignore offline status check
      });
    return () => {
      active = false;
    };
  }, []);

  const loadProjectDetails = useCallback(
    async (uid: string, projectId: string) => {
      setLoadingProject(true);
      try {
        const [ag, docs, msgs, logs] = await Promise.all([
          listAgents(uid, projectId),
          listDocuments(uid, projectId),
          listMessages(uid, projectId),
          listAuditLogs(uid, projectId),
        ]);
        const sortedAgents = SEVEN_AGENTS.map(
          (def) =>
            ag.find((a) => a.agentId === def.id) ?? {
              agentId: def.id,
              projectId,
              ownerId: uid,
              agentName: def.name,
              role: def.role,
              status: 'waiting' as const,
              summary: '',
              outputData: {},
              errorMessage: '',
              durationMs: 0,
              attempt: 0,
              updatedAt: null,
            }
        );
        setAgents(sortedAgents);
        setDocuments(docs);
        setMessages(msgs);
        setAuditLogs(logs);
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : 'Failed to load project details.');
      } finally {
        setLoadingProject(false);
      }
    },
    []
  );

  useEffect(() => {
    if (user && activeProjectId) {
      loadProjectDetails(user.uid, activeProjectId);
    }
  }, [user, activeProjectId, loadProjectDetails]);

  const handleSignIn = async () => {
    setAuthError('');
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const refreshProjects = async (uid: string, selectId?: string) => {
    const list = await listProjects(uid);
    setProjects(list);
    if (selectId) setActiveProjectId(selectId);
  };

  const handleCreateProject = async (input: {
    title: string;
    domain: string;
    researchQuestion: string;
    objectives: string;
    constraints: string;
    workspaceMeta?: Partial<WorkspaceMeta>;
  }) => {
    if (!user) return;
    const created = await createProject(user.uid, input);
    if (input.workspaceMeta) {
      const mergedMeta: WorkspaceMeta = {
        ...EMPTY_WORKSPACE_META,
        ...input.workspaceMeta,
      };
      await updateAgentState(created.projectId, 'lead', {
        status: 'waiting',
        outputData: { workspaceMeta: mergedMeta },
      });
    }
    await refreshProjects(user.uid, created.projectId);
    await loadProjectDetails(user.uid, created.projectId);
    if (tab !== 'library') setTab('overview');
  };

  const handleCreateDemo = async () => {
    if (!user) return;
    setGlobalError('');
    try {
      const created = await createDemoProject(user.uid);
      await refreshProjects(user.uid, created.projectId);
      await loadProjectDetails(user.uid, created.projectId);
      setTab('overview');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to initialize demo project.');
    }
  };

  const handleRunPipeline = async () => {
    if (!user || !activeProject || runningPipeline) return;
    setRunningPipeline(true);
    setGlobalError('');
    setPipelineMessage('Starting ResearchX AI seven-agent pipeline...');
    if (tab !== 'agents') setTab('workflow');

    const datasetContext = formatDatasetAnalysisForPrompt(
      primaryDataset?.analysis ?? null,
      primaryDataset?.doc.name
    );
    const uploadedDocsContext = extractUploadedTextContext(documents);

    try {
      await syncProjectPipelineResult(activeProject.projectId, {
        status: 'running',
        revisionCount: activeProject.revisionCount,
      });
      setProjects((prev) =>
        prev.map((p) => (p.projectId === activeProject.projectId ? { ...p, status: 'running' } : p))
      );

      await addAuditLog(user.uid, activeProject.projectId, {
        agentId: 'lead',
        action: 'Pipeline Started',
        status: 'running',
        detail: `Initiated 7-agent run (${profile?.reasoningDepth ?? 'medium'} reasoning, auto-validate: ${profile?.autoValidate ?? true}).`,
        modelUsed: 'gemini-helium',
      });

      const controller = new AbortController();
      abortControllerRef.current = controller;
      activePipelineAgentRef.current = 'lead';

      const existingOutputs: Record<string, unknown> = {};
      for (const a of agents) {
        if (
          (a.status === 'completed' || a.status === 'approved') &&
          a.outputData &&
          Object.keys(a.outputData).length > 0
        ) {
          existingOutputs[a.agentId] = a.outputData;
        }
      }

      const providerCfg = loadAIProviderConfig();
      const resp = await fetch('/api/pipeline/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          brief: {
            title: activeProject.title,
            researchQuestion: activeProject.researchQuestion,
            objectives: activeProject.objectives,
            constraints: activeProject.constraints,
            domain: activeProject.domain,
            targetVariable: activeProject.targetVariable,
            predictorVariables: activeProject.predictorVariables,
          },
          datasetContext,
          uploadedDocsContext,
          existingOutputs,
          citationStyle: profile?.citationStyle ?? 'APA',
          reasoningDepth: profile?.reasoningDepth ?? 'medium',
          autoValidate: profile?.autoValidate ?? true,
          maxRevisions: profile?.maxRevisions ?? 1,
          aiProvider: providerCfg.provider,
          aiModel: providerCfg.model,
        }),
      });

      if (!resp.ok || !resp.body) {
        const errBody = await resp.json().catch(() => ({ error: 'Pipeline execution failed.' }));
        throw new Error(errBody.error || 'Pipeline execution failed.');
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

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

          if (eventName === 'agent') {
            const agentId = payload.agentId as AgentId;
            if (payload.message) setPipelineMessage(`${agentId.toUpperCase()}: ${payload.message}`);
            if (payload.status === 'failed') {
              const errMsg = String(payload.errorMessage || 'Agent execution failed.');
              setAgents((prev) =>
                prev.map((a) =>
                  a.agentId === agentId
                    ? {
                        ...a,
                        status: 'failed',
                        attempt: payload.attempt ?? a.attempt,
                        errorMessage: errMsg,
                      }
                    : a
                )
              );
              await updateAgentState(activeProject.projectId, agentId, {
                status: 'failed',
                errorMessage: errMsg,
                attempt: payload.attempt ?? 1,
              });
              await addAuditLog(user.uid, activeProject.projectId, {
                agentId,
                action:
                  payload.errorCategory === 'quota_exhausted'
                    ? 'Agent Failed — Quota Exhausted'
                    : payload.errorCategory === 'rate_limit'
                      ? 'Agent Failed — Rate Limited'
                      : 'Agent Execution Failed',
                status: 'failed',
                detail: errMsg.slice(0, 400),
                modelUsed: 'gemini-helium',
              });
            } else {
              setAgents((prev) =>
                prev.map((a) =>
                  a.agentId === agentId
                    ? {
                        ...a,
                        status: payload.status,
                        attempt: payload.attempt ?? a.attempt,
                        summary: payload.summary ?? a.summary,
                        outputData: payload.outputData ?? a.outputData,
                        durationMs: payload.durationMs ?? a.durationMs,
                        errorMessage: '',
                      }
                    : a
                )
              );
              if (payload.status === 'running') {
                activePipelineAgentRef.current = agentId;
                setSelectedAgentId(agentId);
              } else {
                await updateAgentState(activeProject.projectId, agentId, {
                  status: payload.status,
                  summary: payload.summary ?? '',
                  outputData: payload.outputData ?? {},
                  errorMessage: '',
                  durationMs: payload.durationMs ?? 0,
                  attempt: payload.attempt ?? 1,
                });
                await addAuditLog(user.uid, activeProject.projectId, {
                  agentId,
                  action: payload.status === 'revision_required' ? 'Validation Flagged Revision' : 'Agent Completed',
                  status: payload.status,
                  detail: (payload.summary ?? '').slice(0, 350),
                  modelUsed: payload.modelUsed ?? 'gemini-helium',
                });
              }
            }
          } else if (eventName === 'log') {
            setPipelineMessage(payload.detail || payload.action);
            await addAuditLog(user.uid, activeProject.projectId, {
              agentId: payload.agentId ?? 'critic',
              action: payload.action ?? 'Pipeline Event',
              status: payload.status ?? 'running',
              detail: payload.detail ?? '',
              modelUsed: 'gemini-helium',
            });
            if (
              payload.action === 'Revision Loop Triggered' ||
              payload.action === 'Automatic Error Recovery' ||
              payload.action === 'Quota Exhausted — Retries Stopped' ||
              payload.action === 'Paused — Upstream Evidence Missing'
            ) {
              pushNotification({
                title: payload.action,
                message: payload.detail || 'Workflow adjusted automatically.',
                severity: payload.status === 'failed' ? 'error' : 'warning',
                targetTab: 'agents',
              });
            }
          } else if (eventName === 'done') {
            const isPartial = Boolean(payload.partialFailure);
            const nextStatus =
              payload.status === 'failed'
                ? 'failed'
                : payload.status === 'revision_required' || isPartial
                  ? 'revision_required'
                  : 'completed';
            const nextMarkdown =
              typeof payload.reportMarkdown === 'string' && payload.reportMarkdown.trim().length > 0
                ? payload.reportMarkdown
                : activeProject.reportMarkdown;
            await syncProjectPipelineResult(activeProject.projectId, {
              status: nextStatus,
              revisionCount: payload.revisionCount ?? 0,
              reportTitle: payload.reportTitle ?? activeProject.title,
              reportMarkdown: nextMarkdown,
            });
            setProjects((prev) =>
              prev.map((p) =>
                p.projectId === activeProject.projectId
                  ? {
                      ...p,
                      status: nextStatus,
                      revisionCount: payload.revisionCount ?? 0,
                      reportTitle: payload.reportTitle ?? p.title,
                      reportMarkdown: nextMarkdown,
                    }
                  : p
              )
            );
            const failedNames = payload.failedAgents ? Object.keys(payload.failedAgents) : [];
            if (isPartial) {
              const reason =
                payload.haltedReason ||
                `Completed outputs were preserved. Retry failed agent(s) independently: ${failedNames.join(', ')}.`;
              setPipelineMessage(reason);
              setGlobalError(reason);
              pushNotification({
                title: `Partial Pipeline Run — ${failedNames.length} Agent(s) Need Retry`,
                message: reason.slice(0, 180),
                severity: 'warning',
                targetTab: 'agents',
              });
            } else if (nextStatus === 'revision_required') {
              setPipelineMessage('Pipeline completed with validation warnings. Review Critic notes and Draft report before approving.');
              pushNotification({
                title: 'Draft Ready — Validation Warnings Present',
                message: `"${activeProject.title}" completed with Critic revision flags. Review findings before approval.`,
                severity: 'warning',
                targetTab: 'reports',
              });
            } else {
              setPipelineMessage('Pipeline completed. Review draft report and approve in Report Center.');
              pushNotification({
                title: 'Pipeline Completed — Approval Needed',
                message: `"${activeProject.title}" finished all 7 agents. Review and approve draft in Report Center.`,
                severity: 'success',
                targetTab: 'reports',
              });
            }
          } else if (eventName === 'error') {
            throw new Error(payload.message || 'Pipeline encountered an error.');
          }
        }
      }

      const freshLogs = await listAuditLogs(user.uid, activeProject.projectId);
      setAuditLogs(freshLogs);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setPipelineMessage('Pipeline stopped safely. Completed agent outputs are preserved.');
        return;
      }
      const msg = err instanceof Error ? err.message : 'Pipeline execution failed.';
      const failedAgentId = activePipelineAgentRef.current;
      setGlobalError(msg);
      setPipelineMessage('');
      // Preserve every already-completed agent output; mark only the active failing agent as failed
      setAgents((prev) =>
        prev.map((a) =>
          failedAgentId && a.agentId === failedAgentId
            ? { ...a, status: 'failed', errorMessage: msg }
            : a.status === 'running'
              ? { ...a, status: 'waiting' }
              : a
        )
      );
      if (failedAgentId) {
        await updateAgentState(activeProject.projectId, failedAgentId, {
          status: 'failed',
          errorMessage: msg,
        });
      }
      await syncProjectPipelineResult(activeProject.projectId, {
        status: 'failed',
        revisionCount: activeProject.revisionCount,
      });
      setProjects((prev) =>
        prev.map((p) => (p.projectId === activeProject.projectId ? { ...p, status: 'failed' } : p))
      );
      await addAuditLog(user.uid, activeProject.projectId, {
        agentId: failedAgentId ?? 'lead',
        action: 'Pipeline Failed',
        status: 'failed',
        detail: msg.slice(0, 500),
        modelUsed: 'gemini-helium',
      });
      setAuditLogs(await listAuditLogs(user.uid, activeProject.projectId));
      pushNotification({
        title: 'Pipeline Failed',
        message: `${msg.slice(0, 140)} Completed agent outputs were preserved.`,
        severity: 'error',
        targetTab: 'agents',
      });
    } finally {
      abortControllerRef.current = null;
      activePipelineAgentRef.current = null;
      setRunningPipeline(false);
    }
  };

  const handleRerunAgent = async (agentId: AgentId, revisionInstruction?: string) => {
    if (!user || !activeProject || runningPipeline || runningAgentId) return;
    setRunningAgentId(agentId);
    setGlobalError('');

    const existingOutputs: Record<string, unknown> = {};
    for (const a of agents) {
      if (a.outputData && Object.keys(a.outputData).length > 0) {
        existingOutputs[a.agentId] = a.outputData;
      }
    }

    const nextAttempt = (agents.find((a) => a.agentId === agentId)?.attempt ?? 0) + 1;

    setAgents((prev) =>
      prev.map((a) => (a.agentId === agentId ? { ...a, status: 'running', errorMessage: '' } : a))
    );

    try {
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const providerCfg = loadAIProviderConfig();
      const resp = await fetch('/api/agent/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          agentId,
          brief: {
            title: activeProject.title,
            researchQuestion: activeProject.researchQuestion,
            objectives: activeProject.objectives,
            constraints: activeProject.constraints,
            domain: activeProject.domain,
            targetVariable: activeProject.targetVariable,
            predictorVariables: activeProject.predictorVariables,
          },
          datasetContext: formatDatasetAnalysisForPrompt(
            primaryDataset?.analysis ?? null,
            primaryDataset?.doc.name
          ),
          uploadedDocsContext: extractUploadedTextContext(documents),
          citationStyle: profile?.citationStyle ?? 'APA',
          reasoningDepth: profile?.reasoningDepth ?? 'medium',
          existingOutputs,
          revisionInstruction,
          aiProvider: providerCfg.provider,
          aiModel: providerCfg.model,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        const prefix = data.category === 'quota_exhausted' ? '[Quota Exhausted] ' : data.category === 'rate_limit' ? '[Rate Limited] ' : '';
        throw new Error(`${prefix}${data.error || 'Agent execution failed.'}`);
      }

      const status = agentId === 'critic' && data.verdict === 'revision_required' ? 'revision_required' : 'completed';
      await updateAgentState(activeProject.projectId, agentId, {
        status,
        summary: data.summary ?? '',
        outputData: data.outputData ?? {},
        errorMessage: '',
        durationMs: data.durationMs ?? 0,
        attempt: nextAttempt,
      });

      setAgents((prev) =>
        prev.map((a) =>
          a.agentId === agentId
            ? {
                ...a,
                status,
                summary: data.summary ?? '',
                outputData: data.outputData ?? {},
                errorMessage: '',
                durationMs: data.durationMs ?? 0,
                attempt: nextAttempt,
              }
            : a
        )
      );

      if (agentId === 'report' && typeof data.outputData?.reportMarkdown === 'string') {
        await syncProjectPipelineResult(activeProject.projectId, {
          status: 'completed',
          revisionCount: activeProject.revisionCount,
          reportTitle: activeProject.title,
          reportMarkdown: data.outputData.reportMarkdown,
        });
        setProjects((prev) =>
          prev.map((p) =>
            p.projectId === activeProject.projectId
              ? { ...p, reportMarkdown: data.outputData.reportMarkdown, status: 'completed' }
              : p
          )
        );
      }

      await addAuditLog(user.uid, activeProject.projectId, {
        agentId,
        action: revisionInstruction ? 'Manual Agent Revision' : 'Manual Agent Run',
        status,
        detail: (data.summary ?? '').slice(0, 350),
        modelUsed: data.modelUsed ?? providerCfg.model,
      });
      setAuditLogs(await listAuditLogs(user.uid, activeProject.projectId));
      pushNotification({
        title: `${SEVEN_AGENTS.find((a) => a.id === agentId)?.shortName ?? agentId} Agent Finished`,
        message:
          status === 'revision_required'
            ? 'Critic flagged items requiring revision.'
            : 'Output updated and ready for human review.',
        severity: status === 'revision_required' ? 'warning' : 'success',
        targetTab: 'agents',
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      const msg = err instanceof Error ? err.message : 'Agent run failed.';
      setGlobalError(msg);
      setAgents((prev) =>
        prev.map((a) => (a.agentId === agentId ? { ...a, status: 'failed', errorMessage: msg } : a))
      );
      await updateAgentState(activeProject.projectId, agentId, {
        status: 'failed',
        errorMessage: msg,
      });
      await addAuditLog(user.uid, activeProject.projectId, {
        agentId,
        action: 'Agent Execution Failed',
        status: 'failed',
        detail: msg.slice(0, 400),
        modelUsed: 'gemini-helium',
      });
      setAuditLogs(await listAuditLogs(user.uid, activeProject.projectId));
      pushNotification({
        title: `${SEVEN_AGENTS.find((a) => a.id === agentId)?.shortName ?? agentId} Agent Failed`,
        message: msg.slice(0, 140),
        severity: 'error',
        targetTab: 'agents',
      });
    } finally {
      abortControllerRef.current = null;
      setRunningAgentId(null);
    }
  };

  const handleStopExecution = async (requestedAgentId: AgentId) => {
    if (!user || !activeProject) return;
    const targetAgentId: AgentId = runningPipeline
      ? (activePipelineAgentRef.current ??
          agents.find((a) => a.status === 'running')?.agentId ??
          requestedAgentId)
      : (runningAgentId ?? requestedAgentId);
    const wasPipeline = runningPipeline;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    activePipelineAgentRef.current = null;
    setRunningPipeline(false);
    setRunningAgentId(null);

    const stopNote = wasPipeline
      ? 'Pipeline stopped safely by researcher. Previously completed agent outputs remain preserved.'
      : 'Agent run stopped safely by researcher before completion.';

    setAgents((prev) =>
      prev.map((a) =>
        a.agentId === targetAgentId && a.status === 'running'
          ? { ...a, status: 'revision_required', errorMessage: stopNote }
          : a.status === 'running'
            ? { ...a, status: 'waiting' }
            : a
      )
    );

    try {
      await updateAgentState(activeProject.projectId, targetAgentId, {
        status: 'revision_required',
        errorMessage: stopNote,
      });
      if (wasPipeline) {
        await syncProjectPipelineResult(activeProject.projectId, {
          status: 'revision_required',
          revisionCount: activeProject.revisionCount,
        });
        setProjects((prev) =>
          prev.map((p) =>
            p.projectId === activeProject.projectId ? { ...p, status: 'revision_required' } : p
          )
        );
      }
      await addAuditLog(user.uid, activeProject.projectId, {
        agentId: targetAgentId,
        action: wasPipeline ? 'Pipeline Stopped Safely' : 'Agent Stopped Safely',
        status: 'revision_required',
        detail: stopNote,
        modelUsed: 'human-researcher',
      });
      setAuditLogs(await listAuditLogs(user.uid, activeProject.projectId));
      pushNotification({
        title: wasPipeline ? 'Pipeline Stopped Safely' : 'Agent Stopped Safely',
        message: `${SEVEN_AGENTS.find((a) => a.id === targetAgentId)?.shortName ?? targetAgentId} marked as Needs Review. Prior outputs preserved.`,
        severity: 'warning',
        targetTab: 'agents',
      });
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to save stopped state.');
    }
  };

  const handleUploadDoc = async (payload: {
    name: string;
    fileType: 'csv' | 'pdf' | 'txt' | 'md' | 'json';
    sizeBytes: number;
    rowCount: number;
    columnNames: string[];
    extractedText: string;
    analysisMap: Record<string, unknown>;
  }) => {
    if (!user || !activeProject) return;
    const saved = await saveDocument(user.uid, activeProject.projectId, payload);
    setDocuments((prev) => [...prev, saved]);
    if (payload.fileType === 'csv') {
      const analysis = payload.analysisMap as unknown as DatasetAnalysis;
      if (analysis.regression) {
        await updateProjectBrief(activeProject.projectId, {
          targetVariable: analysis.regression.target,
          predictorVariables: analysis.regression.predictors,
        });
        setProjects((prev) =>
          prev.map((p) =>
            p.projectId === activeProject.projectId
              ? {
                  ...p,
                  targetVariable: analysis.regression!.target,
                  predictorVariables: analysis.regression!.predictors,
                }
              : p
          )
        );
      }
    }
    await addAuditLog(user.uid, activeProject.projectId, {
      agentId: 'data',
      action: `Uploaded ${payload.fileType.toUpperCase()}`,
      status: 'completed',
      detail: `${payload.name} (${payload.rowCount > 0 ? `${payload.rowCount} rows` : `${payload.sizeBytes} bytes`})`,
      modelUsed: payload.fileType === 'pdf' ? 'gemini-helium' : 'deterministic-stats-engine',
    });
    setAuditLogs(await listAuditLogs(user.uid, activeProject.projectId));
    pushNotification({
      title: `Uploaded ${payload.fileType.toUpperCase()} Material`,
      message: `${payload.name} is now indexed in project Research Memory.`,
      severity: 'info',
      targetTab: payload.fileType === 'csv' ? 'data' : 'literature',
    });
    return saved;
  };

  const handleUpdateDocumentAnalysis = async (
    docId: string,
    analysisMap: Record<string, unknown>
  ) => {
    if (!activeProject) return;
    await updateDocumentAnalysis(activeProject.projectId, docId, analysisMap);
    setDocuments((prev) =>
      prev.map((d) => (d.docId === docId ? { ...d, analysisMap } : d))
    );
  };

  const handleUpdateModelVars = async (
    docId: string,
    target: string,
    predictors: string[],
    analysis: DatasetAnalysis
  ) => {
    if (!activeProject) return;
    await updateDocumentAnalysis(activeProject.projectId, docId, analysis as unknown as Record<string, unknown>);
    await updateProjectBrief(activeProject.projectId, { targetVariable: target, predictorVariables: predictors });
    setDocuments((prev) =>
      prev.map((d) =>
        d.docId === docId ? { ...d, analysisMap: analysis as unknown as Record<string, unknown> } : d
      )
    );
    setProjects((prev) =>
      prev.map((p) =>
        p.projectId === activeProject.projectId
          ? { ...p, targetVariable: target, predictorVariables: predictors }
          : p
      )
    );
  };

  const handleDeleteDoc = async (docId: string) => {
    if (!activeProject) return;
    await deleteDocument(activeProject.projectId, docId);
    setDocuments((prev) => prev.filter((d) => d.docId !== docId));
  };

  const handleSaveMessage = async (role: 'user' | 'assistant', content: string) => {
    if (!user) return;
    if (!activeProject) {
      setGuestMessages((prev) => [
        ...prev,
        {
          messageId: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          projectId: 'workspace-general',
          ownerId: user.uid,
          role,
          content,
          createdAt: new Date(),
        },
      ]);
      return;
    }
    const saved = await saveMessage(user.uid, activeProject.projectId, role, content);
    setMessages((prev) => [...prev, saved]);
  };

  const handleSaveApproval = async (data: {
    reportTitle: string;
    reportMarkdown: string;
    humanNotes: string;
    approved: boolean;
  }) => {
    if (!user || !activeProject) return;
    const litSources = Array.isArray(agents.find((a) => a.agentId === 'literature')?.outputData?.sources)
      ? (agents.find((a) => a.agentId === 'literature')!.outputData.sources as unknown[]).length
      : undefined;
    const stampedMarkdown = ensureDraftStatusBanner(data.reportMarkdown, {
      approved: data.approved,
      author: profile?.displayName || user.displayName || 'Researcher',
      domain: activeProject.domain,
      sourceCount: data.approved ? undefined : litSources,
    });
    const stampedPayload = {
      ...data,
      reportMarkdown: stampedMarkdown,
    };
    await approveProjectReport(activeProject.projectId, stampedPayload);
    setProjects((prev) =>
      prev.map((p) =>
        p.projectId === activeProject.projectId
          ? {
              ...p,
              ...stampedPayload,
              humanApproved: data.approved,
              status: data.approved ? 'approved' : 'completed',
            }
          : p
      )
    );
    await addAuditLog(user.uid, activeProject.projectId, {
      agentId: 'report',
      action: data.approved ? 'Human Approved Report' : 'Report Draft Saved',
      status: data.approved ? 'approved' : 'completed',
      detail: data.approved ? 'Researcher approved final report for export.' : 'Updated report draft and notes.',
      modelUsed: 'human-reviewer',
    });
    setAuditLogs(await listAuditLogs(user.uid, activeProject.projectId));
    pushNotification({
      title: data.approved ? 'Final Report Approved' : 'Report Draft Saved',
      message: data.approved
        ? 'Your final report is approved and unlocked for PDF/DOCX export.'
        : 'Draft updates saved to Firestore.',
      severity: data.approved ? 'success' : 'info',
      targetTab: 'reports',
    });
  };

  const handleSaveSettings = async (
    updates: Pick<UserProfile, 'citationStyle' | 'reasoningDepth' | 'autoValidate' | 'maxRevisions' | 'displayName'>
  ) => {
    if (!user || !profile) return;
    await updateUserSettings(user.uid, updates);
    setProfile({ ...profile, ...updates });
  };

  const handleArchiveProject = async (projectId: string, archive: boolean) => {
    const nextStatus = archive ? 'archived' : 'draft';
    await setProjectArchiveStatus(projectId, nextStatus);
    setProjects((prev) => prev.map((p) => (p.projectId === projectId ? { ...p, status: nextStatus } : p)));
  };

  const handleDeleteProject = async (projectId: string) => {
    if (!user) return;
    await deleteProject(projectId);
    const remaining = projects.filter((p) => p.projectId !== projectId);
    setProjects(remaining);
    if (activeProjectId === projectId) {
      setActiveProjectId(remaining[0]?.projectId ?? null);
    }
  };

  const handleDuplicateProject = async (project: ResearchProject) => {
    if (!user) return;
    setGlobalError('');
    try {
      const cloned = await createProject(user.uid, {
        title: `${project.title} (Copy)`.slice(0, 200),
        researchQuestion: project.researchQuestion,
        objectives: project.objectives,
        constraints: project.constraints,
        domain: project.domain,
        targetVariable: project.targetVariable,
        predictorVariables: project.predictorVariables,
        isDemo: project.isDemo,
      });
      await refreshProjects(user.uid, cloned.projectId);
      setTab('overview');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to duplicate project.');
    }
  };

  const handleEditProject = async (
    projectId: string,
    updates: Pick<ResearchProject, 'title' | 'domain' | 'researchQuestion' | 'objectives' | 'constraints'>
  ) => {
    if (!user) return;
    setGlobalError('');
    try {
      await updateProjectBrief(projectId, updates);
      setProjects((prev) =>
        prev.map((p) => (p.projectId === projectId ? { ...p, ...updates } : p))
      );
      if (activeProjectId === projectId) {
        await addAuditLog(user.uid, projectId, {
          agentId: 'lead',
          action: 'Updated Project Brief',
          status: 'completed',
          detail: `Updated title, domain, or research brief for "${updates.title}".`,
          modelUsed: 'human-researcher',
        });
        setAuditLogs(await listAuditLogs(user.uid, projectId));
      }
      pushNotification({
        title: 'Project Updated',
        message: `"${updates.title}" changes were saved.`,
        severity: 'success',
        targetTab: 'overview',
      });
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to update project.');
      throw err;
    }
  };

  const handleReviewAgentFinding = async (
    agentId: AgentId,
    decision: 'approved' | 'revision_required',
    note?: string
  ) => {
    if (!user || !activeProject) return;
    const label = SEVEN_AGENTS.find((a) => a.id === agentId)?.shortName ?? agentId;
    await updateAgentState(activeProject.projectId, agentId, { status: decision });
    setAgents((prev) =>
      prev.map((a) => (a.agentId === agentId ? { ...a, status: decision } : a))
    );
    await addAuditLog(user.uid, activeProject.projectId, {
      agentId,
      action: decision === 'approved' ? 'Human Approved Finding' : 'Human Rejected — Revision Requested',
      status: decision,
      detail: note ? note.slice(0, 350) : `Researcher marked ${label} output as ${decision.replace('_', ' ')}.`,
      modelUsed: 'human-reviewer',
    });
    setAuditLogs(await listAuditLogs(user.uid, activeProject.projectId));
    pushNotification({
      title: decision === 'approved' ? `${label} Finding Approved` : `${label} Sent Back for Revision`,
      message:
        decision === 'approved'
          ? 'Human sign-off recorded in the audit log.'
          : 'You can enter revision guidance and re-run this agent.',
      severity: decision === 'approved' ? 'success' : 'warning',
      targetTab: 'agents',
    });
  };

  const handlePersistHypotheses = async (list: StructuredHypothesis[]) => {
    if (!user || !activeProject) return;
    const existing = agents.find((a) => a.agentId === 'hypothesis');
    const mergedOutputData = {
      ...(existing?.outputData ?? {}),
      savedHypotheses: list,
    };
    await updateAgentState(activeProject.projectId, 'hypothesis', {
      status: existing?.status ?? 'waiting',
      outputData: mergedOutputData,
    });
    setAgents((prev) =>
      prev.map((a) =>
        a.agentId === 'hypothesis' ? { ...a, outputData: mergedOutputData } : a
      )
    );
    await addAuditLog(user.uid, activeProject.projectId, {
      agentId: 'hypothesis',
      action: 'Updated Hypothesis Portfolio',
      status: 'completed',
      detail: `Saved ${list.length} hypothesis item(s) in Hypothesis Lab.`,
      modelUsed: 'human-researcher',
    });
    setAuditLogs(await listAuditLogs(user.uid, activeProject.projectId));
  };

  const handlePersistExperimentRuns = async (runsList: ExperimentRunRecord[]) => {
    if (!user || !activeProject) return;
    const compactRuns = runsList.slice(0, 12);
    const existing = agents.find((a) => a.agentId === 'experiment');
    const mergedOutputData = {
      ...(existing?.outputData ?? {}),
      experimentRuns: compactRuns,
    };
    await updateAgentState(activeProject.projectId, 'experiment', {
      status: existing?.status ?? 'waiting',
      outputData: mergedOutputData,
    });
    setAgents((prev) =>
      prev.map((a) =>
        a.agentId === 'experiment' ? { ...a, outputData: mergedOutputData } : a
      )
    );
    if (compactRuns[0]) {
      await addAuditLog(user.uid, activeProject.projectId, {
        agentId: 'experiment',
        action: compactRuns[0].status === 'completed' ? 'Experiment Run Recorded' : 'Experiment Run Failed',
        status: compactRuns[0].status === 'completed' ? 'completed' : 'failed',
        detail: `${compactRuns[0].title} — ${compactRuns[0].bestModel} (${compactRuns[0].primaryMetricName}: ${compactRuns[0].primaryMetricValue})`,
        modelUsed: 'in-browser-ml-engine',
      });
      setAuditLogs(await listAuditLogs(user.uid, activeProject.projectId));
    }
  };

  const handleSendExperimentToValidation = async (summary: string) => {
    setSelectedAgentId('critic');
    setTab('agents');
    await handleRerunAgent('critic', summary);
  };

  const handlePersistReportMeta = async (meta: {
    reportVersions: ReportVersionSnapshot[];
    customReferences: ReferenceItem[];
  }) => {
    if (!user || !activeProject) return;
    const existing = agents.find((a) => a.agentId === 'report');
    const mergedOutputData = {
      ...(existing?.outputData ?? {}),
      reportVersions: meta.reportVersions.slice(0, 10),
      customReferences: meta.customReferences,
    };
    await updateAgentState(activeProject.projectId, 'report', {
      status: existing?.status ?? 'waiting',
      outputData: mergedOutputData,
    });
    setAgents((prev) =>
      prev.map((a) =>
        a.agentId === 'report' ? { ...a, outputData: mergedOutputData } : a
      )
    );
  };

  const handlePersistWorkspaceMeta = async (meta: WorkspaceMeta) => {
    if (!user || !activeProject) return;
    const existing = agents.find((a) => a.agentId === 'lead');
    const mergedOutputData = {
      ...(existing?.outputData ?? {}),
      workspaceMeta: meta,
    };
    await updateAgentState(activeProject.projectId, 'lead', {
      status: existing?.status ?? 'waiting',
      outputData: mergedOutputData,
    });
    setAgents((prev) =>
      prev.map((a) =>
        a.agentId === 'lead' ? { ...a, outputData: mergedOutputData } : a
      )
    );
  };

  // --- Auth & Initial Loading Gate ---
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
          Initializing ResearchX AI workspace...
        </div>
      </div>
    );
  }

  if (!user) {
    return <LandingAuth onSignIn={handleSignIn} signingIn={signingIn} authError={authError} />;
  }

  const currentPageTitle =
    NAV_ITEMS.find((item) =>
      item.agentId ? tab === item.tab && selectedAgentId === item.agentId : tab === item.tab
    )?.label ?? 'Dashboard';

  const isNeonView =
    tab === 'overview' ||
    tab === 'chat' ||
    tab === 'literature' ||
    tab === 'data' ||
    tab === 'hypothesis' ||
    tab === 'experiment' ||
    tab === 'reports' ||
    tab === 'library' ||
    tab === 'agents' ||
    tab === 'workflow';

  return (
    <div
      className={`min-h-screen flex ${
        isNeonView ? 'bg-[#040916] rx-dark-scroll' : 'bg-[#f4f6fa]'
      }`}
    >
      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#030712]/70 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation — Futuristic Obsidian Navy + Blue/Maroon Neon */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-64 bg-gradient-to-b from-[#060c1f] via-[#070d20] to-[#130b1d] border-r border-sky-400/15 text-slate-200 flex flex-col shrink-0 transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Logo Header */}
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/10 shrink-0">
          <button
            type="button"
            onClick={() => {
              setTab('overview');
              setMobileMenuOpen(false);
            }}
            className="flex items-center gap-2.5 text-left cursor-pointer group"
          >
            <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#2563EB] to-[#e11d74] flex items-center justify-center shrink-0 shadow-[0_0_20px_-4px_rgba(56,189,248,0.75)] transition-transform duration-200 group-hover:scale-105">
              <svg viewBox="0 0 24 24" className="w-5 h-5 text-white" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M7 5h6a4 4 0 0 1 0 8H7V5Z" />
                <path d="M12 13l5 6" />
                <circle cx="17.5" cy="6.5" r="1.5" fill="currentColor" stroke="none" />
              </svg>
            </span>
            <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap">
              ResearchX{' '}
              <span className="bg-gradient-to-r from-sky-300 to-rose-400 bg-clip-text text-transparent">
                AI
              </span>
            </span>
          </button>
          <button
            type="button"
            className="lg:hidden p-1 text-slate-400 hover:text-white cursor-pointer"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Active Project Selector */}
        <div className="px-4 py-3 border-b border-white/10 shrink-0">
          <label className="block text-[11px] font-medium text-slate-400 mb-1.5">Active Project</label>
          <select
            value={activeProjectId ?? ''}
            onChange={(e) => {
              setActiveProjectId(e.target.value || null);
              setMobileMenuOpen(false);
            }}
            className="w-full px-2.5 py-1.5 text-xs font-medium text-white bg-white/[0.06] border border-sky-400/20 rounded-md truncate focus:outline-none focus:ring-2 focus:ring-sky-400/50"
          >
            {projects.length === 0 ? (
              <option value="" className="text-slate-900">
                No projects yet
              </option>
            ) : (
              projects.map((p) => (
                <option key={p.projectId} value={p.projectId} className="text-slate-900">
                  {p.title}
                </option>
              ))
            )}
          </select>
        </div>

        {/* 13 Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5" aria-label="Main Navigation">
          {NAV_ITEMS.map((item) => {
            const active = item.agentId
              ? tab === 'agents' && selectedAgentId === item.agentId
              : item.key === 'agents'
                ? tab === 'agents' &&
                  !['literature', 'critic'].includes(selectedAgentId)
                : tab === item.tab;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  if (item.agentId) {
                    setSelectedAgentId(item.agentId);
                  } else if (item.key === 'agents') {
                    setSelectedAgentId('lead');
                  }
                  setTab(item.tab);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg transition-all duration-150 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-[#2563EB] to-[#701C3A] text-white shadow-[0_6px_18px_-6px_rgba(37,99,235,0.75)]'
                    : 'text-slate-300 hover:bg-white/[0.08] hover:text-white hover:translate-x-0.5'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Sidebar Profile Footer */}
        <div className="p-3.5 border-t border-white/10 shrink-0 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setTab('settings');
              setMobileMenuOpen(false);
            }}
            className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-90 cursor-pointer"
          >
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#701C3A] to-[#e11d74] text-white text-xs font-semibold flex items-center justify-center shrink-0 shadow-[0_0_16px_-4px_rgba(225,29,116,0.7)]">
              {(profile?.displayName || user.displayName || 'R').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">
                {profile?.displayName || user.displayName || 'Researcher'}
              </p>
              <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
            </div>
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            title="Logout"
            aria-label="Logout"
            className="p-1.5 text-slate-400 hover:text-white hover:bg-[#e11d74]/40 rounded-md transition-colors shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="relative flex-1 flex flex-col min-w-0 overflow-x-hidden">
        {/* Moving Blue + Maroon Ambient Neon Backdrop (Dashboard & Chatbot) */}
        {isNeonView && (
          <div aria-hidden="true" className="pointer-events-none fixed inset-0 lg:left-64 z-0 overflow-hidden">
            <div className="absolute inset-0 bg-[#040916]" />
            <div className="absolute -inset-12 rx-grid-bg opacity-70" />
            <div className="absolute -top-36 -left-24 w-[520px] h-[520px] rounded-full bg-[#2563EB]/25 blur-[120px] rx-aurora-blue" />
            <div className="absolute top-1/3 -right-28 w-[500px] h-[500px] rounded-full bg-[#e11d74]/22 blur-[125px] rx-aurora-maroon" />
            <div className="absolute -bottom-40 left-1/3 w-[480px] h-[480px] rounded-full bg-[#701C3A]/30 blur-[130px] rx-aurora-blue" />
          </div>
        )}

        {/* Dashboard Header */}
        <header
          className={`sticky top-0 z-20 h-16 px-4 sm:px-6 flex items-center justify-between gap-4 border-b transition-colors ${
            isNeonView
              ? 'bg-[#070d20]/75 backdrop-blur-xl border-sky-400/15 text-white'
              : 'bg-white border-slate-200 text-[#111827]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className={`lg:hidden p-1.5 cursor-pointer ${
                isNeonView ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-[#111827]'
              }`}
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`font-display text-sm sm:text-base font-bold whitespace-nowrap shrink-0 ${
                  isNeonView ? 'text-white' : 'text-[#111827]'
                }`}
              >
                {currentPageTitle}
              </span>
              {activeProject && (
                <>
                  <span className={`hidden md:inline ${isNeonView ? 'text-slate-600' : 'text-slate-300'}`}>
                    /
                  </span>
                  <span
                    className={`text-xs font-medium truncate hidden md:inline max-w-[220px] ${
                      isNeonView ? 'text-sky-300/85' : 'text-slate-500'
                    }`}
                  >
                    {activeProject.title}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Search Bar */}
          <div className="relative hidden md:block flex-1 max-w-sm">
            <Search
              className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                isNeonView ? 'text-sky-300/60' : 'text-slate-400'
              }`}
            />
            <input
              type="search"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              placeholder="Search projects, domains, or agents..."
              aria-label="Search workspace"
              className={`w-full pl-9 pr-3 py-1.5 text-xs rounded-lg focus:outline-none focus:ring-2 transition-colors border ${
                isNeonView
                  ? 'text-white placeholder:text-slate-400 bg-white/[0.06] border-sky-400/20 focus:ring-sky-400/35 focus:border-sky-400'
                  : 'text-slate-900 bg-slate-50 border-slate-200 focus:ring-[#2563EB]/25 focus:border-[#2563EB]'
              }`}
            />
            {searchFocused && globalSearch.trim().length > 0 && (
              <div
                className={`absolute left-0 right-0 mt-1.5 rounded-lg shadow-2xl overflow-hidden z-50 border ${
                  isNeonView
                    ? 'bg-[#0a1329]/95 backdrop-blur-xl border-sky-400/25'
                    : 'bg-white border-slate-200'
                }`}
              >
                {searchResults.projects.length === 0 && searchResults.agents.length === 0 ? (
                  <p className={`px-3.5 py-3 text-xs ${isNeonView ? 'text-slate-400' : 'text-slate-500'}`}>
                    No matches found.
                  </p>
                ) : (
                  <div className={isNeonView ? 'divide-y divide-white/10' : 'divide-y divide-slate-100'}>
                    {searchResults.projects.length > 0 && (
                      <div className="p-1.5">
                        <p className="px-2 py-1 text-[10px] font-semibold text-slate-400">Projects</p>
                        {searchResults.projects.map((p) => (
                          <button
                            key={p.projectId}
                            type="button"
                            onClick={() => {
                              setActiveProjectId(p.projectId);
                              setTab('overview');
                              setGlobalSearch('');
                              setSearchFocused(false);
                            }}
                            className={`w-full text-left px-2.5 py-1.5 text-xs rounded cursor-pointer ${
                              isNeonView ? 'hover:bg-white/10' : 'hover:bg-slate-50'
                            }`}
                          >
                            <p className={`font-medium truncate ${isNeonView ? 'text-white' : 'text-[#111827]'}`}>
                              {p.title}
                            </p>
                            <p className={`text-[11px] truncate ${isNeonView ? 'text-slate-400' : 'text-slate-500'}`}>
                              {p.domain}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.agents.length > 0 && (
                      <div className="p-1.5">
                        <p className="px-2 py-1 text-[10px] font-semibold text-slate-400">AI Agents</p>
                        {searchResults.agents.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => {
                              setSelectedAgentId(a.id);
                              setTab('agents');
                              setGlobalSearch('');
                              setSearchFocused(false);
                            }}
                            className={`w-full text-left px-2.5 py-1.5 text-xs rounded cursor-pointer ${
                              isNeonView ? 'hover:bg-white/10' : 'hover:bg-slate-50'
                            }`}
                          >
                            <p className={`font-medium ${isNeonView ? 'text-white' : 'text-[#111827]'}`}>
                              {a.name}
                            </p>
                            <p className={`text-[11px] truncate ${isNeonView ? 'text-slate-400' : 'text-slate-500'}`}>
                              {a.role}
                            </p>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Action Controls: Notifications, Help, Profile, Primary CTA, Logout */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <NotificationBell
              dark={isNeonView}
              notifications={notifications}
              onMarkAllRead={() =>
                setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
              }
              onMarkRead={(id) =>
                setNotifications((prev) =>
                  prev.map((n) => (n.id === id ? { ...n, read: true } : n))
                )
              }
              onClearAll={() => setNotifications([])}
              onNavigate={(target) => setTab(target)}
            />
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              title="Help and Support"
              aria-label="Help and Support"
              className={`p-2 rounded-md transition-colors cursor-pointer ${
                isNeonView
                  ? 'text-slate-300 hover:text-white hover:bg-white/10'
                  : 'text-slate-600 hover:text-[#111827] hover:bg-slate-100'
              }`}
            >
              <HelpCircle className="w-4 h-4" />
            </button>
            <a
              href="/api/download-zip"
              download="researchx-ai.zip"
              title="Download Project ZIP"
              aria-label="Download Project ZIP"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isNeonView
                  ? 'text-cyan-300 hover:text-white hover:bg-white/10'
                  : 'text-blue-700 hover:text-blue-900 hover:bg-blue-50'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Download ZIP</span>
            </a>
            <button
              type="button"
              onClick={() => setTab('settings')}
              title="User Profile"
              aria-label="User Profile"
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isNeonView
                  ? 'text-slate-200 hover:bg-white/10'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <UserIcon className={`w-3.5 h-3.5 ${isNeonView ? 'text-sky-300' : 'text-slate-500'}`} />
              <span className="max-w-[96px] truncate">
                {(profile?.displayName || user.displayName || 'Researcher').split(/\s+/)[0]}
              </span>
            </button>
            {activeProject && (
              <button
                type="button"
                disabled={runningPipeline || runningAgentId !== null}
                onClick={handleRunPipeline}
                className={`${
                  isNeonView ? 'rx-neon-btn' : 'bg-[#2563EB] hover:bg-blue-700'
                } inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-md disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer`}
              >
                {runningPipeline ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{runningPipeline ? 'Running...' : 'Run Pipeline'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              title="Logout"
              aria-label="Logout"
              className={`hidden sm:inline-flex p-2 rounded-md transition-colors cursor-pointer ${
                isNeonView
                  ? 'text-slate-300 hover:text-rose-300 hover:bg-[#701C3A]/45'
                  : 'text-slate-500 hover:text-[#701C3A] hover:bg-rose-50'
              }`}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Live Status Banner (only when actively running or reporting error) */}
        {(pipelineMessage || globalError) && (
          <div className="relative z-10 px-6 pt-4 space-y-2">
            {pipelineMessage && (
              <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs font-medium text-blue-900 bg-blue-50 border border-blue-200 rounded-md">
                <span className="inline-flex items-center gap-2">
                  {runningPipeline && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                  {pipelineMessage}
                </span>
                {!runningPipeline && (
                  <button
                    type="button"
                    onClick={() => setPipelineMessage('')}
                    className="text-blue-700 hover:text-blue-900 cursor-pointer"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            )}
            {globalError && (
              <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-md">
                <span>{globalError}</span>
                <div className="flex items-center gap-3 shrink-0">
                  {firestoreOffline && user && (
                    <button
                      type="button"
                      disabled={retryingConnection}
                      onClick={async () => {
                        setRetryingConnection(true);
                        await wakeFirestoreNetwork();
                        await testConnection();
                        await loadWorkspaceForUser(user);
                        setRetryingConnection(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-rose-700 text-white hover:bg-rose-800 font-medium cursor-pointer disabled:opacity-60"
                    >
                      {retryingConnection && <Loader2 className="w-3 h-3 animate-spin" />}
                      Retry Connection
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setGlobalError('');
                      setFirestoreOffline(false);
                    }}
                    className="text-rose-700 hover:text-rose-900 font-medium cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Viewport Content */}
        <main
          className={`relative z-10 flex-1 w-full mx-auto ${
            tab === 'agents' || tab === 'hypothesis' || tab === 'experiment' || tab === 'reports' || tab === 'data' || tab === 'library'
              ? 'p-4 sm:p-5 max-w-[1680px]'
              : 'p-6 max-w-7xl'
          }`}
        >
          {tab === 'settings' && profile ? (
            <SettingsPanel
              profile={profile}
              projectsCount={projects.length}
              activeProject={activeProject}
              auditLogs={auditLogs}
              onSaveSettings={handleSaveSettings}
              onSignOut={handleSignOut}
            />
          ) : tab === 'library' ? (
            <ResearchWorkspaceModule
              projects={projects}
              activeProject={activeProject}
              agents={agents}
              documents={documents}
              auditLogs={auditLogs}
              primaryAnalysis={primaryDataset?.analysis ?? null}
              authorName={profile?.displayName || user.displayName || 'Researcher'}
              ownerEmail={user.email || ''}
              runningPipeline={runningPipeline}
              runningAgentId={runningAgentId}
              onSelectProject={(id, openOverview) => {
                setActiveProjectId(id);
                if (openOverview) setTab('overview');
              }}
              onCreateProject={handleCreateProject}
              onCreateDemo={handleCreateDemo}
              onEditProject={handleEditProject}
              onDuplicateProject={handleDuplicateProject}
              onArchiveProject={handleArchiveProject}
              onDeleteProject={handleDeleteProject}
              onPersistWorkspaceMeta={handlePersistWorkspaceMeta}
              onRunPipeline={handleRunPipeline}
              onRerunAgent={handleRerunAgent}
              onSelectAgent={(agentId) => setSelectedAgentId(agentId)}
              onNavigate={(target) => setTab(target)}
            />
          ) : tab === 'chat' ? (
            <ResearchChatPanel
              messages={activeProject ? messages : guestMessages}
              projectContext={
                activeProject
                  ? chatContext
                  : 'No research project is selected yet. Help the user brainstorm scientific research questions, explain the seven-agent ResearchX AI workflow, and guide them to upload PDFs or CSV datasets.'
              }
              projectTitle={activeProject?.title ?? 'General Research Assistant'}
              analysis={primaryDataset?.analysis ?? null}
              agents={agents}
              onSaveMessage={handleSaveMessage}
              onNavigate={(target) => setTab(target)}
            />
          ) : tab === 'overview' ? (
            <MainDashboard
              userName={profile?.displayName || user.displayName || 'Researcher'}
              projects={projects}
              activeProject={activeProject}
              agents={agents}
              documents={documents}
              primaryAnalysis={primaryDataset?.analysis ?? null}
              auditLogs={auditLogs}
              notifications={notifications}
              citedSourcesCount={citedSourcesCount}
              chatMessagesCount={messages.length}
              runningPipeline={runningPipeline}
              runningAgentId={runningAgentId}
              globalSearchQuery={globalSearch}
              onSelectProject={(id) => {
                setActiveProjectId(id);
                setTab('overview');
              }}
              onOpenNewProject={() => setNewModalOpen(true)}
              onLoadDemo={handleCreateDemo}
              onRunPipeline={handleRunPipeline}
              onNavigate={(target) => setTab(target)}
              onEditProject={handleEditProject}
              onDeleteProject={handleDeleteProject}
              onMarkNotificationRead={(id) =>
                setNotifications((prev) =>
                  prev.map((n) => (n.id === id ? { ...n, read: true } : n))
                )
              }
              onClearNotifications={() => setNotifications([])}
            />
          ) : tab === 'literature' ? (
            <LiteratureReviewModule
              activeProject={activeProject}
              documents={documents}
              literatureSources={
                Array.isArray(agents.find((a) => a.agentId === 'literature')?.outputData?.sources)
                  ? (agents.find((a) => a.agentId === 'literature')?.outputData?.sources as LiteratureSource[])
                  : []
              }
              literatureSummary={agents.find((a) => a.agentId === 'literature')?.summary ?? ''}
              defaultCitationStyle={profile?.citationStyle ?? 'APA'}
              onUploadDocument={handleUploadDoc}
              onUpdateDocumentAnalysis={handleUpdateDocumentAnalysis}
              onDeleteDocument={handleDeleteDoc}
              onRunLiteratureAgent={() => handleRerunAgent('literature')}
              runningLiteratureAgent={runningAgentId === 'literature' || runningPipeline}
              onOpenNewProject={() => setNewModalOpen(true)}
              onLoadDemo={handleCreateDemo}
              onSendToReport={async (markdown) => {
                if (!activeProject) return;
                const combined = activeProject.reportMarkdown
                  ? `${activeProject.reportMarkdown}\n\n---\n\n${markdown}`
                  : markdown;
                await syncProjectPipelineResult(activeProject.projectId, {
                  status: activeProject.status,
                  revisionCount: activeProject.revisionCount,
                  reportMarkdown: combined,
                });
                setProjects((prev) =>
                  prev.map((p) =>
                    p.projectId === activeProject.projectId ? { ...p, reportMarkdown: combined } : p
                  )
                );
                setTab('reports');
              }}
            />
          ) : tab === 'workflow' ? (
            <ActivityMonitor
              projects={projects}
              activeProject={activeProject}
              agents={agents}
              documents={documents}
              auditLogs={auditLogs}
              notifications={notifications}
              runningPipeline={runningPipeline}
              runningAgentId={runningAgentId}
              selectedAgentId={selectedAgentId}
              onSelectAgent={(id) => {
                setSelectedAgentId(id);
                setTab('agents');
              }}
              onRetryAgent={handleRerunAgent}
              onStopAgent={handleStopExecution}
              onOpenReport={() => setTab('reports')}
              onMarkNotificationRead={(id) =>
                setNotifications((prev) =>
                  prev.map((n) => (n.id === id ? { ...n, read: true } : n))
                )
              }
              onClearNotifications={() => setNotifications([])}
              onNavigate={(target) => setTab(target)}
            />
          ) : tab === 'hypothesis' ? (
            <HypothesisLabModule
              project={activeProject}
              agents={agents}
              documents={documents}
              authorName={profile?.displayName || user.displayName || 'Researcher'}
              runningAgent={runningAgentId === 'hypothesis' || runningPipeline}
              onRunHypothesisAgent={(guidance) => handleRerunAgent('hypothesis', guidance)}
              onPersistHypotheses={handlePersistHypotheses}
              onSendToExperimentPlanner={(hyp) => {
                setImportedHypothesis(hyp);
                setTab('experiment');
                pushNotification({
                  title: 'Hypothesis Sent to Experiment Planner',
                  message: `"${hyp.id}: ${hyp.title}" preloaded for hold-out testing.`,
                  severity: 'info',
                  targetTab: 'experiment',
                });
              }}
              onOpenNewProject={() => setNewModalOpen(true)}
              onLoadDemo={handleCreateDemo}
            />
          ) : tab === 'experiment' ? (
            <ExperimentPlannerModule
              project={activeProject}
              agents={agents}
              documents={documents}
              authorName={profile?.displayName || user.displayName || 'Researcher'}
              importedHypothesis={importedHypothesis}
              runningAgent={runningAgentId === 'experiment' || runningPipeline}
              onRunExperimentAgent={(guidance) => handleRerunAgent('experiment', guidance)}
              onPersistRuns={handlePersistExperimentRuns}
              onUploadDocument={async (payload) => {
                await handleUploadDoc(payload);
              }}
              onSendToValidation={handleSendExperimentToValidation}
              onOpenDataLab={() => setTab('data')}
              onOpenNewProject={() => setNewModalOpen(true)}
              onLoadDemo={handleCreateDemo}
            />
          ) : !activeProject ? (
            /* Empty Workspace State */
            <div className="bg-white border border-slate-200 rounded-lg p-12 text-center max-w-2xl mx-auto mt-8">
              <h1 className="font-display text-2xl font-bold text-slate-900 mb-3">
                Welcome to your ResearchX AI Workspace
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed mb-7">
                Create a custom scientific research project or load the reproducible demonstration
                cohort (Predicting Student Academic Performance Using ML, n = 120) to run all seven
                coordinated AI agents end to end.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handleCreateDemo}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors cursor-pointer"
                >
                  Load Demonstration Project
                </button>
                <button
                  type="button"
                  onClick={() => setNewModalOpen(true)}
                  className="px-5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Create Blank Project
                </button>
                <button
                  type="button"
                  onClick={() => setTab('chat')}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-[#0b1633] rounded-md hover:bg-[#132452] transition-colors cursor-pointer"
                >
                  Open Panda AI Chatbot
                </button>
              </div>
            </div>
          ) : loadingProject ? (
            <div className="py-20 flex items-center justify-center gap-2.5 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
              Loading project workspace...
            </div>
          ) : (
            <>
              {tab === 'agents' && (
                <AgentControlCenter
                  agents={agents}
                  auditLogs={auditLogs}
                  documents={documents}
                  profile={profile}
                  selectedAgentId={selectedAgentId}
                  projectTitle={activeProject.title}
                  humanApproved={activeProject.humanApproved}
                  revisionCount={activeProject.revisionCount}
                  onSelectAgent={setSelectedAgentId}
                  onRerunAgent={handleRerunAgent}
                  onStopAgent={handleStopExecution}
                  onStartPipeline={handleRunPipeline}
                  onSaveSettings={handleSaveSettings}
                  onReviewAgent={handleReviewAgentFinding}
                  onOpenReport={() => setTab('reports')}
                  onOpenData={() => setTab('data')}
                  runningPipeline={runningPipeline}
                  runningAgentId={runningAgentId}
                />
              )}

              {tab === 'data' && (
                <DocumentManagerModule
                  projectTitle={activeProject.title}
                  documents={documents}
                  targetVariable={activeProject.targetVariable}
                  predictorVariables={activeProject.predictorVariables}
                  onUploadDocument={async (payload) => {
                    await handleUploadDoc(payload);
                  }}
                  onUpdateDocumentAnalysis={handleUpdateDocumentAnalysis}
                  onUpdateModelVariables={handleUpdateModelVars}
                  onDeleteDocument={handleDeleteDoc}
                  onNavigate={(target) => setTab(target)}
                />
              )}

              {tab === 'analytics' && (
                <AnalyticsDashboard
                  analysis={primaryDataset?.analysis ?? null}
                  csvText={primaryDataset?.doc.extractedText ?? ''}
                  targetVariable={activeProject.targetVariable}
                  predictorVariables={activeProject.predictorVariables}
                  agents={agents}
                  projects={projects}
                  documentsCount={documents.length}
                  onGoToData={() => setTab('data')}
                />
              )}

              {tab === 'reports' && (
                <ReportCenter
                  project={activeProject}
                  projects={projects}
                  agents={agents}
                  documents={documents}
                  auditLogs={auditLogs}
                  primaryAnalysis={primaryDataset?.analysis ?? null}
                  authorName={profile?.displayName || user.displayName || 'Researcher'}
                  defaultCitationStyle={profile?.citationStyle ?? 'APA'}
                  onSelectProject={(id) => setActiveProjectId(id)}
                  onSaveApproval={handleSaveApproval}
                  onPersistReportMeta={handlePersistReportMeta}
                  onGenerateReport={() => handleRerunAgent('report')}
                  generating={runningAgentId === 'report' || runningPipeline}
                />
              )}
            </>
          )}
        </main>
      </div>

      <NewProjectModal
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        onCreate={handleCreateProject}
        onCreateDemo={handleCreateDemo}
      />
      <HelpSupportModal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        onNavigate={(target) => setTab(target)}
      />
      <NotificationToast
        notification={toastNotification}
        onDismiss={() => setToastNotification(null)}
        onNavigate={(target) => setTab(target)}
      />
      {tab !== 'chat' && (
        <PandaChatWidget
          messages={activeProject ? messages : guestMessages}
          projectContext={
            activeProject
              ? chatContext
              : 'No research project is selected yet. Help the user brainstorm scientific research questions, explain the seven-agent ResearchX AI workflow, and guide them to upload PDFs or CSV datasets.'
          }
          projectTitle={activeProject?.title ?? 'General Research Assistant'}
          onSaveMessage={handleSaveMessage}
          onExpandFullChat={() => setTab('chat')}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
