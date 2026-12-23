import {
  AgentDefinition,
  AgentId,
  AgentRunState,
  AuditLog,
  ResearchDocument,
  SEVEN_AGENTS,
} from '../types/research';

export type DerivedStatusKey =
  | 'idle'
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'needs_review';

export interface DerivedAgentStatus {
  key: DerivedStatusKey;
  label: string;
  shortLabel: string;
  progress: number;
}

export interface AgentMetricPair {
  primaryValue: string;
  primaryLabel: string;
  secondaryValue: string;
  secondaryLabel: string;
}

export interface TaskRow {
  id: string;
  agentId: AgentId;
  agentOrder: number;
  agentName: string;
  agentShortName: string;
  objective: string;
  priority: 'Critical' | 'High' | 'Standard';
  stageWindow: string;
  progress: number;
  status: DerivedStatusKey;
  statusLabel: string;
  attempt: number;
  durationMs: number;
}

export interface CommunicationEntry {
  id: string;
  fromAgent: string;
  toAgent: string;
  transferType: string;
  payloadSummary: string;
  responseStatus: string;
  timestamp: unknown;
  source: 'handoff' | 'audit';
}

export interface AlertItem {
  id: string;
  severity: 'error' | 'warning' | 'info';
  source: string;
  agentId?: AgentId;
  title: string;
  message: string;
  recommendation?: string;
  actionType?: 'retry' | 'upload' | 'review';
}

export interface AgentPerfMetric {
  agentId: AgentId;
  shortName: string;
  name: string;
  durationSec: number;
  estTokens: number;
  tasksCompleted: number;
  failedCount: number;
  attempt: number;
  progress: number;
  status: DerivedStatusKey;
}

export function estimateTokensFromText(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.round(text.length / 4));
}

export function estimateAgentTokens(state: AgentRunState | undefined): number {
  if (!state) return 0;
  const summaryLen = state.summary?.length ?? 0;
  let outputLen = 0;
  try {
    outputLen = JSON.stringify(state.outputData ?? {}).length;
  } catch {
    outputLen = 0;
  }
  if (summaryLen === 0 && outputLen <= 2) return 0;
  return estimateTokensFromText(state.summary || '') + Math.round(outputLen / 4);
}

export function deriveAgentStatus(
  def: AgentDefinition,
  state: AgentRunState | undefined,
  byId: Map<AgentId, AgentRunState>
): DerivedAgentStatus {
  const raw = state?.status ?? 'waiting';
  const hasOutput = Boolean(
    state && (state.summary || Object.keys(state.outputData ?? {}).length > 0)
  );

  if (raw === 'running') {
    const revAttempt = (state?.attempt ?? 1) > 1;
    return {
      key: 'running',
      label: revAttempt ? 'Running (Revision)' : 'Running',
      shortLabel: 'Running',
      progress: revAttempt ? 75 : 62,
    };
  }

  if (raw === 'completed' || raw === 'approved') {
    return {
      key: 'completed',
      label: raw === 'approved' ? 'Completed · Approved' : 'Completed',
      shortLabel: 'Completed',
      progress: 100,
    };
  }

  if (raw === 'revision_required') {
    return {
      key: 'needs_review',
      label: 'Needs Review',
      shortLabel: 'Needs Review',
      progress: hasOutput ? 85 : 40,
    };
  }

  if (raw === 'failed') {
    return {
      key: 'failed',
      label: 'Failed',
      shortLabel: 'Failed',
      progress: hasOutput ? 70 : 15,
    };
  }

  const depsReady =
    def.dependsOn.length === 0 ||
    def.dependsOn.every((depId) => {
      const depStatus = byId.get(depId)?.status;
      return depStatus === 'completed' || depStatus === 'approved';
    });

  if (depsReady) {
    return {
      key: 'pending',
      label: 'Idle · Ready',
      shortLabel: 'Pending',
      progress: 0,
    };
  }

  return {
    key: 'idle',
    label: 'Idle',
    shortLabel: 'Idle',
    progress: 0,
  };
}

export function getAssignedTaskText(
  def: AgentDefinition,
  byId: Map<AgentId, AgentRunState>,
  projectTitle?: string
): string {
  const leadOut = byId.get('lead')?.outputData as Record<string, unknown> | undefined;
  const subtasks = Array.isArray(leadOut?.subtasks)
    ? (leadOut.subtasks as Array<{ agent?: string; objective?: string }>)
    : [];
  const matched = subtasks.find((t) => {
    const label = (t.agent ?? '').toLowerCase();
    return (
      label.includes(def.shortName.toLowerCase()) ||
      label.includes(def.id.toLowerCase()) ||
      def.name.toLowerCase().includes(label)
    );
  });
  if (matched?.objective && matched.objective.trim().length > 0) {
    return matched.objective.trim();
  }
  const suffix = projectTitle ? ` for "${projectTitle}"` : '';
  switch (def.id) {
    case 'lead':
      return `Coordinate workflow and decompose research question${suffix}.`;
    case 'literature':
      return `Read papers, ground academic citations, and map gaps${suffix}.`;
    case 'data':
      return 'Clean uploaded datasets and run descriptive, correlation, and OLS analysis.';
    case 'hypothesis':
      return 'Formulate testable H₀/H₁ hypotheses from literature and empirical evidence.';
    case 'experiment':
      return 'Design baselines, train/test split strategy, leakage guards, and metrics.';
    case 'critic':
      return 'Audit statistical rigor, citations, leakage risk, and limitations.';
    case 'report':
      return 'Compile approved evidence into a structured, exportable research report.';
  }
}

export function getRealAgentMetrics(
  agentId: AgentId,
  state: AgentRunState | undefined,
  documents: ResearchDocument[],
  auditLogs: AuditLog[]
): AgentMetricPair {
  const out = (state?.outputData ?? {}) as Record<string, unknown>;
  const agentLogs = auditLogs.filter((l) => l.agentId === agentId).length;
  const pdfCount = documents.filter((d) => d.fileType === 'pdf' || d.fileType === 'txt' || d.fileType === 'md').length;
  const csvDocs = documents.filter((d) => d.fileType === 'csv');
  const totalCsvRows = csvDocs.reduce((acc, d) => acc + (d.rowCount || 0), 0);

  switch (agentId) {
    case 'lead': {
      const subtasks = Array.isArray(out.subtasks) ? out.subtasks.length : 0;
      return {
        primaryValue: String(subtasks),
        primaryLabel: 'Subtasks planned',
        secondaryValue: String(agentLogs),
        secondaryLabel: 'Log events',
      };
    }
    case 'literature': {
      const sources = Array.isArray(out.sources) ? out.sources.length : 0;
      const gaps = Array.isArray(out.researchGaps) ? out.researchGaps.length : 0;
      return {
        primaryValue: String(sources > 0 ? sources : pdfCount),
        primaryLabel: sources > 0 ? 'Sources cited' : 'Papers uploaded',
        secondaryValue: String(gaps),
        secondaryLabel: 'Gaps identified',
      };
    }
    case 'data': {
      const findings = Array.isArray(out.keyFindings) ? out.keyFindings.length : 0;
      return {
        primaryValue: String(totalCsvRows),
        primaryLabel: 'Dataset rows',
        secondaryValue: String(findings),
        secondaryLabel: 'Findings extracted',
      };
    }
    case 'hypothesis': {
      const hyps = Array.isArray(out.hypotheses) ? out.hypotheses.length : 0;
      return {
        primaryValue: String(hyps),
        primaryLabel: 'Hypotheses drafted',
        secondaryValue: String(state?.attempt ?? 0),
        secondaryLabel: 'Iterations',
      };
    }
    case 'experiment': {
      const models = Array.isArray(out.modelsAndBaselines) ? out.modelsAndBaselines.length : 0;
      const steps = Array.isArray(out.procedureSteps) ? out.procedureSteps.length : 0;
      return {
        primaryValue: String(models),
        primaryLabel: 'Models/baselines',
        secondaryValue: String(steps),
        secondaryLabel: 'Protocol steps',
      };
    }
    case 'critic': {
      const warnings = Array.isArray(out.warnings) ? out.warnings.length : 0;
      const lims = Array.isArray(out.limitations) ? out.limitations.length : 0;
      return {
        primaryValue: String(warnings),
        primaryLabel: 'Warnings flagged',
        secondaryValue: String(lims),
        secondaryLabel: 'Limitations noted',
      };
    }
    case 'report': {
      const words = typeof out.wordCount === 'number' ? out.wordCount : 0;
      return {
        primaryValue: words > 0 ? words.toLocaleString() : '0',
        primaryLabel: 'Report words',
        secondaryValue: typeof out.citationStyle === 'string' ? out.citationStyle : 'APA',
        secondaryLabel: 'Citation style',
      };
    }
  }
}

export function buildTaskRows(
  byId: Map<AgentId, AgentRunState>,
  projectTitle?: string
): TaskRow[] {
  const priorityMap: Record<AgentId, 'Critical' | 'High' | 'Standard'> = {
    lead: 'Critical',
    literature: 'High',
    data: 'High',
    hypothesis: 'Critical',
    experiment: 'High',
    critic: 'Critical',
    report: 'Standard',
  };
  const windowMap: Record<AgentId, string> = {
    lead: 'Stage 1 · Entry',
    literature: 'Stage 2 · Parallel',
    data: 'Stage 2 · Parallel',
    hypothesis: 'Stage 3 · Synthesis',
    experiment: 'Stage 4 · Design',
    critic: 'Stage 5 · Gate',
    report: 'Stage 6 · Export',
  };

  return SEVEN_AGENTS.map((def) => {
    const state = byId.get(def.id);
    const derived = deriveAgentStatus(def, state, byId);
    return {
      id: `task-${def.id}`,
      agentId: def.id,
      agentOrder: def.order,
      agentName: def.name,
      agentShortName: def.shortName,
      objective: getAssignedTaskText(def, byId, projectTitle),
      priority: priorityMap[def.id],
      stageWindow: windowMap[def.id],
      progress: derived.progress,
      status: derived.key,
      statusLabel: derived.shortLabel,
      attempt: state?.attempt ?? 0,
      durationMs: state?.durationMs ?? 0,
    };
  });
}

export function buildCommunicationLogs(
  byId: Map<AgentId, AgentRunState>,
  auditLogs: AuditLog[]
): CommunicationEntry[] {
  const entries: CommunicationEntry[] = [];

  for (const def of SEVEN_AGENTS) {
    const state = byId.get(def.id);
    if (!state || (!state.summary && Object.keys(state.outputData ?? {}).length === 0)) {
      continue;
    }
    const downstreams = SEVEN_AGENTS.filter((a) => a.dependsOn.includes(def.id));
    const toLabel =
      downstreams.length > 0
        ? downstreams.map((d) => d.shortName).join(' & ')
        : 'Human Approval Gate';
    entries.push({
      id: `handoff-${def.id}`,
      fromAgent: def.shortName,
      toAgent: toLabel,
      transferType: def.id === 'critic' ? 'Validation Verdict' : 'Structured Output Payload',
      payloadSummary: (state.summary || def.expectedOutput).slice(0, 220),
      responseStatus: state.status,
      timestamp: state.updatedAt,
      source: 'handoff',
    });
  }

  for (const log of auditLogs.slice(0, 25)) {
    const agentDef = SEVEN_AGENTS.find((a) => a.id === log.agentId);
    const fromLabel = log.modelUsed?.startsWith('human')
      ? 'Researcher'
      : agentDef?.shortName ?? log.agentId;
    const toLabel = log.modelUsed?.startsWith('human')
      ? agentDef?.shortName ?? 'Pipeline'
      : agentDef
        ? SEVEN_AGENTS.filter((a) => a.dependsOn.includes(agentDef.id))
            .map((a) => a.shortName)
            .join(' & ') || 'Researcher'
        : 'Control Center';

    entries.push({
      id: `audit-${log.logId}`,
      fromAgent: fromLabel,
      toAgent: toLabel,
      transferType: log.action,
      payloadSummary: log.detail || 'Event recorded.',
      responseStatus: log.status,
      timestamp: log.createdAt,
      source: 'audit',
    });
  }

  return entries;
}

export function buildAlerts(
  byId: Map<AgentId, AgentRunState>,
  auditLogs: AuditLog[],
  documents: ResearchDocument[]
): AlertItem[] {
  const alerts: AlertItem[] = [];

  for (const def of SEVEN_AGENTS) {
    const state = byId.get(def.id);
    if (state?.status === 'failed' || state?.errorMessage) {
      alerts.push({
        id: `err-agent-${def.id}`,
        severity: 'error',
        source: def.shortName,
        agentId: def.id,
        title: `${def.name} failed`,
        message: state.errorMessage || 'Execution stopped without returning valid output.',
        recommendation: 'Inspect logs and retry the agent or adjust guidance.',
        actionType: 'retry',
      });
    } else if (state?.status === 'revision_required') {
      alerts.push({
        id: `warn-rev-${def.id}`,
        severity: 'warning',
        source: def.shortName,
        agentId: def.id,
        title: `${def.shortName} requires review`,
        message: state.summary?.slice(0, 180) || 'Flagged for revision before downstream sign-off.',
        recommendation: 'Review output in Approval Center and approve or re-run with edits.',
        actionType: 'review',
      });
    }
  }

  const criticOut = byId.get('critic')?.outputData as Record<string, unknown> | undefined;
  const warnings = Array.isArray(criticOut?.warnings)
    ? (criticOut.warnings as Array<{
        severity?: string;
        area?: string;
        issue?: string;
        recommendation?: string;
      }>)
    : [];
  warnings.forEach((w, idx) => {
    alerts.push({
      id: `critic-warn-${idx}`,
      severity: w.severity === 'high' ? 'error' : 'warning',
      source: `Validation · ${w.area || 'Audit'}`,
      agentId: 'critic',
      title: w.area ? `Validation warning: ${w.area}` : 'Validation warning',
      message: w.issue || 'Quality check flagged an issue.',
      recommendation: w.recommendation,
      actionType: 'review',
    });
  });

  if (documents.length === 0) {
    alerts.push({
      id: 'missing-docs',
      severity: 'info',
      source: 'Documents',
      title: 'No source documents uploaded',
      message: 'Upload research PDFs or a CSV dataset for empirical OLS regression and grounded paper analysis.',
      recommendation: 'Open Document Management or load a sample dataset.',
      actionType: 'upload',
    });
  } else if (!documents.some((d) => d.fileType === 'csv')) {
    alerts.push({
      id: 'missing-csv',
      severity: 'info',
      source: 'Data Analysis',
      title: 'No CSV dataset attached',
      message: 'Data Analysis Agent performs strongest when a tabular CSV dataset is uploaded.',
      recommendation: 'Add a CSV file in Document Management if running quantitative analysis.',
      actionType: 'upload',
    });
  }

  for (const log of auditLogs) {
    if (log.status === 'failed' && !alerts.some((a) => a.message === log.detail)) {
      alerts.push({
        id: `log-fail-${log.logId}`,
        severity: 'error',
        source: `Log · ${log.agentId}`,
        agentId: SEVEN_AGENTS.some((a) => a.id === log.agentId)
          ? (log.agentId as AgentId)
          : undefined,
        title: log.action,
        message: log.detail || 'Recorded failure event.',
        actionType: 'retry',
      });
    }
  }

  return alerts;
}

export function buildPerformanceMetrics(
  byId: Map<AgentId, AgentRunState>,
  auditLogs: AuditLog[]
): AgentPerfMetric[] {
  return SEVEN_AGENTS.map((def) => {
    const state = byId.get(def.id);
    const derived = deriveAgentStatus(def, state, byId);
    const agentLogs = auditLogs.filter((l) => l.agentId === def.id);
    const failedCount =
      agentLogs.filter((l) => l.status === 'failed').length ||
      (state?.status === 'failed' ? 1 : 0);
    const completedCount =
      agentLogs.filter((l) => l.status === 'completed' || l.status === 'approved').length ||
      (state?.status === 'completed' || state?.status === 'approved' ? 1 : 0);
    return {
      agentId: def.id,
      shortName: def.shortName,
      name: def.name,
      durationSec: Number(((state?.durationMs ?? 0) / 1000).toFixed(2)),
      estTokens: estimateAgentTokens(state),
      tasksCompleted: completedCount,
      failedCount,
      attempt: state?.attempt ?? 0,
      progress: derived.progress,
      status: derived.key,
    };
  });
}

export function findNextRunnableAgent(
  byId: Map<AgentId, AgentRunState>
): AgentId | null {
  for (const def of SEVEN_AGENTS) {
    const status = byId.get(def.id)?.status ?? 'waiting';
    if (status === 'completed' || status === 'approved' || status === 'running') {
      continue;
    }
    const depsOk = def.dependsOn.every((depId) => {
      const ds = byId.get(depId)?.status;
      return ds === 'completed' || ds === 'approved';
    });
    if (depsOk) return def.id;
  }
  return null;
}

export function findFirstFailedAgent(
  byId: Map<AgentId, AgentRunState>
): AgentId | null {
  for (const def of SEVEN_AGENTS) {
    if (byId.get(def.id)?.status === 'failed') return def.id;
  }
  return null;
}
