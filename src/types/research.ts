export type AgentId =
  | 'lead'
  | 'literature'
  | 'data'
  | 'hypothesis'
  | 'experiment'
  | 'critic'
  | 'report';

export type AgentStatus =
  | 'waiting'
  | 'running'
  | 'completed'
  | 'revision_required'
  | 'approved'
  | 'failed';

export type ProjectStatus =
  | 'draft'
  | 'running'
  | 'completed'
  | 'revision_required'
  | 'approved'
  | 'archived'
  | 'failed';

export type CitationStyle = 'APA' | 'IEEE' | 'Vancouver';
export type ReasoningDepth = 'low' | 'medium' | 'high';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  citationStyle: CitationStyle;
  reasoningDepth: ReasoningDepth;
  autoValidate: boolean;
  maxRevisions: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AgentDefinition {
  id: AgentId;
  order: number;
  name: string;
  shortName: string;
  role: string;
  expectedOutput: string;
  dependsOn: AgentId[];
  parallelGroup?: string;
}

export const SEVEN_AGENTS: AgentDefinition[] = [
  {
    id: 'lead',
    order: 1,
    name: 'Research Lead Agent',
    shortName: 'Lead',
    role: 'Central coordinator. Decomposes the research question into subtasks, routes execution, and integrates outputs.',
    expectedOutput: 'Research plan, task assignments, variable scope, and workflow status.',
    dependsOn: [],
  },
  {
    id: 'literature',
    order: 2,
    name: 'Literature Research Agent',
    shortName: 'Literature',
    role: 'Discovers real academic papers via web search grounding, summarizes methods, and identifies research gaps.',
    expectedOutput: 'Literature review, grounded source list with URLs, and gap analysis.',
    dependsOn: ['lead'],
    parallelGroup: 'evidence',
  },
  {
    id: 'data',
    order: 3,
    name: 'Data Analysis Agent',
    shortName: 'Data',
    role: 'Inspects uploaded datasets, flags missing or duplicate values, and computes descriptive stats, correlations, and OLS regression.',
    expectedOutput: 'Cleaned-data summary, descriptive statistics, correlations, OLS table, and patterns.',
    dependsOn: ['lead'],
    parallelGroup: 'evidence',
  },
  {
    id: 'hypothesis',
    order: 4,
    name: 'Hypothesis Generation Agent',
    shortName: 'Hypothesis',
    role: 'Synthesizes literature and empirical dataset findings into testable null/alternative hypotheses.',
    expectedOutput: 'Candidate hypotheses, rationale, variables, and fact-vs-proposal distinctions.',
    dependsOn: ['literature', 'data'],
  },
  {
    id: 'experiment',
    order: 5,
    name: 'Experiment Planning Agent',
    shortName: 'Experiment',
    role: 'Designs a rigorous methodology, baseline/candidate models, split strategy, and evaluation metrics.',
    expectedOutput: 'Structured experiment design, variables, procedure, and expected observations.',
    dependsOn: ['hypothesis'],
  },
  {
    id: 'critic',
    order: 6,
    name: 'Validation & Critical Review Agent',
    shortName: 'Critic',
    role: 'Audits evidence, statistical significance, data leakage risks, source alignment, and methodological limitations.',
    expectedOutput: 'Validation verdict, warnings, limitations, and targeted revision requests.',
    dependsOn: ['experiment'],
  },
  {
    id: 'report',
    order: 7,
    name: 'Scientific Writing & Reporting Agent',
    shortName: 'Report',
    role: 'Compiles reviewed outputs into a structured, evidence-linked research paper ready for human approval and export.',
    expectedOutput: 'Complete report in Markdown, PDF, and DOCX formats.',
    dependsOn: ['critic'],
  },
];

export interface LiteratureSource {
  title: string;
  url: string;
  authors?: string;
  year?: string;
  finding?: string;
  relevance?: string;
}

export interface AgentRunState {
  agentId: AgentId;
  projectId: string;
  ownerId: string;
  agentName: string;
  role: string;
  status: AgentStatus;
  summary: string;
  outputData: Record<string, unknown>;
  errorMessage: string;
  durationMs: number;
  attempt: number;
  updatedAt: unknown;
}

export interface ResearchProject {
  projectId: string;
  ownerId: string;
  title: string;
  researchQuestion: string;
  objectives: string;
  constraints: string;
  domain: string;
  status: ProjectStatus;
  targetVariable: string;
  predictorVariables: string[];
  revisionCount: number;
  humanApproved: boolean;
  approvedAt?: unknown;
  reportTitle: string;
  reportMarkdown: string;
  humanNotes: string;
  isDemo: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface DescriptiveStat {
  column: string;
  n: number;
  missing: number;
  mean: number;
  sd: number;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  skewness: number;
  histogram: Array<{ bin: string; count: number }>;
}

export interface CorrelationEntry {
  colX: string;
  colY: string;
  r: number;
  n: number;
  pValue: number;
}

export interface RegressionCoefficient {
  term: string;
  coef: number;
  stdErr: number;
  tStat: number;
  pValue: number;
  ciLow: number;
  ciHigh: number;
}

export interface RegressionResult {
  target: string;
  predictors: string[];
  n: number;
  dfModel: number;
  dfResid: number;
  rSquared: number;
  adjRSquared: number;
  fStat: number;
  fPValue: number;
  rmse: number;
  mae: number;
  durbinWatson: number;
  coefficients: RegressionCoefficient[];
  fittedSample: Array<{ actual: number; predicted: number; residual: number }>;
}

export interface DatasetAnalysis {
  rowCount: number;
  columnCount: number;
  duplicateRows: number;
  totalMissingCells: number;
  numericColumns: string[];
  categoricalColumns: string[];
  descriptiveStats: DescriptiveStat[];
  correlations: CorrelationEntry[];
  regression: RegressionResult | null;
  previewRows: Array<Record<string, string | number>>;
  notes: string[];
}

export interface ResearchDocument {
  docId: string;
  projectId: string;
  ownerId: string;
  name: string;
  fileType: 'csv' | 'pdf' | 'txt' | 'md' | 'json';
  sizeBytes: number;
  rowCount: number;
  columnNames: string[];
  extractedText: string;
  analysisMap: DatasetAnalysis | Record<string, unknown>;
  createdAt: unknown;
}

export interface ChatMessage {
  messageId: string;
  projectId: string;
  ownerId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: unknown;
}

export interface AuditLog {
  logId: string;
  projectId: string;
  ownerId: string;
  agentId: string;
  action: string;
  status: string;
  detail: string;
  modelUsed: string;
  createdAt: unknown;
}

export interface LiteratureGapItem {
  category: 'Limited datasets' | 'Low generalization' | 'Missing comparisons' | 'Unexplored methods' | 'Other';
  description: string;
  evidenceNote: string;
}

export interface LiteraturePaperAnalysis {
  analyzedAt: string;
  topic: string;
  title: string;
  authors: string[];
  year: string;
  abstract: string;
  keywords: string[];
  venue: string;
  doi: string;
  objectives: string;
  methodsSummary: string;
  datasetSummary: string;
  resultsSummary: string;
  conclusions: string;
  algorithms: string[];
  experimentalSetup: string;
  evaluationMetrics: string[];
  reportedPerformance: string;
  limitations: string;
  gaps: LiteratureGapItem[];
  verifiedReference?: boolean;
  sourceCitationUrl?: string;
}

export type WorkspaceTab =
  | 'overview'
  | 'literature'
  | 'hypothesis'
  | 'experiment'
  | 'workflow'
  | 'agents'
  | 'data'
  | 'analytics'
  | 'chat'
  | 'reports'
  | 'library'
  | 'settings';
