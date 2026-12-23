import { useEffect, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Database,
  Download,
  FileDown,
  FlaskConical,
  History,
  Loader2,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AgentRunState,
  DatasetAnalysis,
  ResearchDocument,
  ResearchProject,
} from '../types/research';
import {
  AlgorithmId,
  buildExperimentReportMarkdown,
  detectTargetMode,
  executeExperimentRun,
  ExperimentHyperparameters,
  ExperimentRunRecord,
  TaskMode,
} from '../lib/experimentPlannerEngine';
import {
  extractHypothesesFromAgent,
  StructuredHypothesis,
} from '../lib/hypothesisLabEngine';
import { analyzeCSVText } from '../lib/statsEngine';
import {
  exportReportDOCX,
  exportReportMarkdown,
  exportReportPDF,
} from '../lib/exportReport';
import { ParticleBackdrop } from './ParticleBackdrop';
import { CircularProgress } from './CircularProgress';

interface ExperimentPlannerProps {
  project: ResearchProject | null;
  agents: AgentRunState[];
  documents: ResearchDocument[];
  authorName: string;
  importedHypothesis: StructuredHypothesis | null;
  runningAgent: boolean;
  onRunExperimentAgent: (guidance?: string) => Promise<void>;
  onPersistRuns: (runs: ExperimentRunRecord[]) => Promise<void>;
  onUploadDocument: (payload: {
    name: string;
    fileType: 'csv' | 'pdf' | 'txt' | 'md' | 'json';
    sizeBytes: number;
    rowCount: number;
    columnNames: string[];
    extractedText: string;
    analysisMap: Record<string, unknown>;
  }) => Promise<void>;
  onSendToValidation: (summary: string) => Promise<void>;
  onOpenDataLab: () => void;
  onOpenNewProject: () => void;
  onLoadDemo: () => void;
}

type StudioArea = 'setup' | 'config' | 'workflow' | 'monitor' | 'results';

interface AlgorithmOption {
  id: AlgorithmId;
  name: string;
  family: string;
  description: string;
}

const REGRESSION_ALGOS: AlgorithmOption[] = [
  { id: 'mean_baseline', name: 'Mean Baseline', family: 'Benchmark', description: 'Constant training mean reference.' },
  { id: 'ols', name: 'OLS Linear Regression', family: 'Linear', description: 'Ordinary least squares interpretable fit.' },
  { id: 'ridge', name: 'Ridge Regression (L2)', family: 'Regularized', description: 'L2-penalized regression reducing variance.' },
  { id: 'random_forest', name: 'Random Forest (25 trees)', family: 'Ensemble', description: 'Bootstrapped decision tree ensemble.' },
];

const CLASSIFICATION_ALGOS: AlgorithmOption[] = [
  { id: 'logistic_regression', name: 'Logistic Regression (L2)', family: 'Linear', description: 'Gradient-descent L2 binary classifier.' },
  { id: 'decision_stump', name: 'Decision Tree Stump', family: 'Tree Rule', description: 'Single optimal threshold split baseline.' },
];

const WORKFLOW_STAGES = [
  { id: 'inspect', label: 'Inspect Dataset', desc: 'Verify schema, row count & missing values' },
  { id: 'clean', label: 'Clean & Preprocess', desc: 'Drop incomplete rows; align numeric features' },
  { id: 'split', label: 'Hold-out Split', desc: 'Deterministic seeded train/test partition' },
  { id: 'train', label: 'Train Selected Models', desc: 'Fit scaling & models on train split only' },
  { id: 'eval', label: 'Evaluate Metrics', desc: 'Score unseen test rows with target metric' },
  { id: 'compare', label: 'Compare & Test H₀/H₁', desc: 'Rank models against baseline benchmark' },
  { id: 'validate', label: 'Send to Validation', desc: 'Hand off results to Critical Review Agent' },
];

function splitCsvInput(val: string): string[] {
  return val
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function stripRunForPersistence(run: ExperimentRunRecord): ExperimentRunRecord {
  if (!run.regressionResult) return run;
  return {
    ...run,
    regressionResult: {
      ...run.regressionResult,
      predictionsSample: run.regressionResult.predictionsSample.slice(0, 20),
    },
  };
}

export function ExperimentPlannerModule({
  project,
  agents,
  documents,
  authorName,
  importedHypothesis,
  runningAgent,
  onRunExperimentAgent,
  onPersistRuns,
  onUploadDocument,
  onSendToValidation,
  onOpenDataLab,
  onOpenNewProject,
  onLoadDemo,
}: ExperimentPlannerProps) {
  const byId = useMemo(() => new Map(agents.map((a) => [a.agentId, a])), [agents]);
  const expAgent = byId.get('experiment');
  const hypAgent = byId.get('hypothesis');
  const litAgent = byId.get('literature');

  const availableHypotheses = useMemo(() => {
    const list = extractHypothesesFromAgent(hypAgent, litAgent, project, documents);
    if (importedHypothesis && !list.some((h) => h.id === importedHypothesis.id)) {
      return [importedHypothesis, ...list];
    }
    return list;
  }, [hypAgent, litAgent, project, documents, importedHypothesis]);

  const csvDocuments = useMemo(
    () => documents.filter((d) => d.fileType === 'csv' && d.extractedText.trim().length > 0),
    [documents]
  );

  const persistedRuns = useMemo<ExperimentRunRecord[]>(() => {
    const out = (expAgent?.outputData ?? {}) as Record<string, unknown>;
    return Array.isArray(out.experimentRuns) ? (out.experimentRuns as ExperimentRunRecord[]) : [];
  }, [expAgent]);

  const [runs, setRuns] = useState<ExperimentRunRecord[]>(persistedRuns);
  const [lastProjectId, setLastProjectId] = useState<string | undefined>(project?.projectId);
  const [lastExpUpdated, setLastExpUpdated] = useState<unknown>(expAgent?.updatedAt);

  if (project?.projectId !== lastProjectId || expAgent?.updatedAt !== lastExpUpdated) {
    setLastProjectId(project?.projectId);
    setLastExpUpdated(expAgent?.updatedAt);
    setRuns(persistedRuns);
  }

  const [activeArea, setActiveArea] = useState<StudioArea>('setup');

  // Setup (Modules 1 & 2)
  const [experimentTitle, setExperimentTitle] = useState(
    importedHypothesis ? `Test: ${importedHypothesis.title}` : project ? `${project.title} — Benchmark` : 'New Experiment'
  );
  const [objective, setObjective] = useState(
    project?.objectives || 'Compare baseline and regularized models under a strict leakage-free hold-out split.'
  );
  const [researchQuestion, setResearchQuestion] = useState(
    importedHypothesis?.researchQuestion || project?.researchQuestion || ''
  );
  const [expectedOutcome, setExpectedOutcome] = useState(
    importedHypothesis?.alternativeHypothesis || 'Regularized or ensemble models will outperform the baseline on unseen test rows.'
  );
  const [testingCriteria, setTestingCriteria] = useState(
    'Evaluate strictly on unseen hold-out test split with fixed random seed; verify train-test generalization gap.'
  );
  const [selectedHypothesisId, setSelectedHypothesisId] = useState<string>(
    importedHypothesis?.id || availableHypotheses[0]?.id || ''
  );
  const [lastImportedId, setLastImportedId] = useState<string | undefined>(importedHypothesis?.id);

  // Dataset & Variable config (Modules 3 & 4)
  const [selectedDocId, setSelectedDocId] = useState<string>(csvDocuments[0]?.docId ?? '');
  const selectedDoc = csvDocuments.find((d) => d.docId === selectedDocId) ?? csvDocuments[0] ?? null;

  const datasetPreview = useMemo(() => {
    if (!selectedDoc) return { columns: [] as string[], rows: [] as Array<Record<string, unknown>>, analysis: null as DatasetAnalysis | null };
    const parsed = Papa.parse<Record<string, unknown>>(selectedDoc.extractedText, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: true,
      preview: 6,
    });
    const columns = (parsed.meta.fields ?? selectedDoc.columnNames ?? []).filter(Boolean);
    const analysis = (selectedDoc.analysisMap && Object.keys(selectedDoc.analysisMap).length > 0
      ? (selectedDoc.analysisMap as unknown as DatasetAnalysis)
      : null);
    return { columns, rows: parsed.data ?? [], analysis };
  }, [selectedDoc]);

  const numericColumns = useMemo(() => {
    if (datasetPreview.analysis?.numericColumns?.length) return datasetPreview.analysis.numericColumns;
    return datasetPreview.columns;
  }, [datasetPreview]);

  const [target, setTarget] = useState<string>(
    project?.targetVariable || datasetPreview.analysis?.regression?.target || numericColumns[numericColumns.length - 1] || ''
  );
  const [predictors, setPredictors] = useState<string[]>(
    project?.predictorVariables?.length
      ? project.predictorVariables
      : datasetPreview.analysis?.regression?.predictors?.length
        ? datasetPreview.analysis.regression.predictors
        : numericColumns.slice(0, Math.min(4, Math.max(0, numericColumns.length - 1)))
  );
  const [controlsText, setControlsText] = useState('Dataset split ratio, Random seed, Feature scaling (train only)');
  const [confoundersText, setConfoundersText] = useState('');

  // Auto-align variables when imported hypothesis changes
  useEffect(() => {
    if (importedHypothesis && importedHypothesis.id !== lastImportedId) {
      setLastImportedId(importedHypothesis.id);
      setSelectedHypothesisId(importedHypothesis.id);
      setExperimentTitle(`Test: ${importedHypothesis.title}`.slice(0, 120));
      if (importedHypothesis.researchQuestion) setResearchQuestion(importedHypothesis.researchQuestion);
      if (importedHypothesis.alternativeHypothesis) setExpectedOutcome(importedHypothesis.alternativeHypothesis);
      if (importedHypothesis.controlVars.length > 0) setControlsText(importedHypothesis.controlVars.join(', '));
      const matchedTarget = importedHypothesis.dependentVars.find((v) => datasetPreview.columns.includes(v));
      if (matchedTarget) setTarget(matchedTarget);
      const matchedPreds = importedHypothesis.independentVars.filter(
        (v) => datasetPreview.columns.includes(v) && v !== (matchedTarget ?? target)
      );
      if (matchedPreds.length > 0) setPredictors(matchedPreds);
    }
  }, [importedHypothesis, lastImportedId, datasetPreview.columns, target]);

  // Keep target/predictors synced when dataset changes
  const handleSelectDataset = (docId: string) => {
    setSelectedDocId(docId);
    const nextDoc = csvDocuments.find((d) => d.docId === docId);
    if (!nextDoc) return;
    const analysis = nextDoc.analysisMap as unknown as DatasetAnalysis | undefined;
    const cols = analysis?.numericColumns?.length ? analysis.numericColumns : nextDoc.columnNames;
    const nextTarget = analysis?.regression?.target || cols[cols.length - 1] || '';
    const nextPreds = analysis?.regression?.predictors?.length
      ? analysis.regression.predictors
      : cols.filter((c) => c !== nextTarget).slice(0, 5);
    setTarget(nextTarget);
    setPredictors(nextPreds);
  };

  // Detect regression vs binary classification
  const detectedMode: TaskMode = useMemo(() => {
    if (!selectedDoc || !target) return 'regression';
    return detectTargetMode(selectedDoc.extractedText, target);
  }, [selectedDoc, target]);

  const [selectedAlgorithms, setSelectedAlgorithms] = useState<AlgorithmId[]>([
    'mean_baseline',
    'ols',
    'ridge',
    'random_forest',
  ]);
  const [primaryMetricName, setPrimaryMetricName] = useState<string>('R²');

  useEffect(() => {
    if (detectedMode === 'classification') {
      setSelectedAlgorithms((prev) =>
        prev.some((a) => a === 'logistic_regression' || a === 'decision_stump')
          ? prev.filter((a) => a === 'logistic_regression' || a === 'decision_stump')
          : ['logistic_regression', 'decision_stump']
      );
      setPrimaryMetricName((prev) => (['Accuracy', 'F1-score', 'ROC-AUC'].includes(prev) ? prev : 'ROC-AUC'));
    } else {
      setSelectedAlgorithms((prev) =>
        prev.some((a) => ['mean_baseline', 'ols', 'ridge', 'random_forest'].includes(a))
          ? prev.filter((a) => ['mean_baseline', 'ols', 'ridge', 'random_forest'].includes(a))
          : ['mean_baseline', 'ols', 'ridge', 'random_forest']
      );
      setPrimaryMetricName((prev) => (['R²', 'RMSE', 'MAE'].includes(prev) ? prev : 'R²'));
    }
  }, [detectedMode]);

  const [hyperparams, setHyperparams] = useState<ExperimentHyperparameters>({
    testSplitPct: 20,
    seed: 42,
    learningRate: 0.1,
    epochs: 160,
    batchSize: 32,
    ridgeLambda: 1.0,
    treesCount: 25,
  });

  // Execution state (Module 9)
  const [isExecuting, setIsExecuting] = useState(false);
  const [stageIndex, setStageIndex] = useState<number>(-1);
  const [liveProgress, setLiveProgress] = useState<number>(0);
  const [liveLogs, setLiveLogs] = useState<string[]>([]);
  const [activeRunId, setActiveRunId] = useState<string>(runs[0]?.id ?? '');
  const [uploadingCsv, setUploadingCsv] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [sentToValidation, setSentToValidation] = useState(false);
  const [sendingValidation, setSendingValidation] = useState(false);
  const [savingHistory, setSavingHistory] = useState(false);
  const cancelRef = useRef(false);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const activeHypothesis = useMemo(
    () => availableHypotheses.find((h) => h.id === selectedHypothesisId) ?? availableHypotheses[0] ?? null,
    [availableHypotheses, selectedHypothesisId]
  );

  const displayedRun = useMemo(
    () => runs.find((r) => r.id === activeRunId) ?? runs[0] ?? null,
    [runs, activeRunId]
  );

  const handleTogglePredictor = (col: string) => {
    setPredictors((prev) => (prev.includes(col) ? prev.filter((p) => p !== col) : [...prev, col]));
  };

  const handleToggleAlgorithm = (id: AlgorithmId) => {
    setSelectedAlgorithms((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return prev;
        return prev.filter((a) => a !== id);
      }
      return [...prev, id];
    });
  };

  const handleCsvUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadError('');
    setUploadingCsv(true);
    try {
      const text = await file.text();
      const { columns, analysis } = analyzeCSVText(text);
      await onUploadDocument({
        name: file.name,
        fileType: 'csv',
        sizeBytes: file.size,
        rowCount: analysis.rowCount,
        columnNames: columns,
        extractedText: text,
        analysisMap: analysis as unknown as Record<string, unknown>,
      });
      setLiveLogs((prev) => [`Uploaded CSV "${file.name}" (${analysis.rowCount} rows, ${columns.length} columns).`, ...prev]);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to parse CSV file.');
    } finally {
      setUploadingCsv(false);
    }
  };

  const clearTimers = () => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
  };

  const handleCancelExecution = () => {
    cancelRef.current = true;
    clearTimers();
    setIsExecuting(false);
    setLiveLogs((prev) => [...prev, `[${new Date().toLocaleTimeString()}] Execution cancelled by researcher.`]);
  };

  const handleResetExecution = () => {
    clearTimers();
    setIsExecuting(false);
    setStageIndex(-1);
    setLiveProgress(0);
    setLiveLogs([]);
  };

  const handleRunExperiment = () => {
    if (!selectedDoc || !target || predictors.length === 0 || isExecuting) return;
    cancelRef.current = false;
    clearTimers();
    setActiveArea('monitor');
    setIsExecuting(true);
    setStageIndex(0);
    setLiveProgress(12);
    setSentToValidation(false);
    const ts = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setLiveLogs([
      `[${ts()}] Inspecting dataset "${selectedDoc.name}" (mode: ${detectedMode})...`,
    ]);

    const stages = [
      { delay: 220, idx: 1, pct: 28, msg: `Cleaning rows & aligning ${predictors.length} predictor(s) against "${target}".` },
      { delay: 460, idx: 2, pct: 46, msg: `Partitioning hold-out split (${100 - hyperparams.testSplitPct}/${hyperparams.testSplitPct}, seed=${hyperparams.seed}).` },
      { delay: 720, idx: 3, pct: 68, msg: `Training ${selectedAlgorithms.length} selected algorithm(s) strictly on training split...` },
      { delay: 980, idx: 4, pct: 86, msg: `Evaluating unseen test rows using primary metric "${primaryMetricName}".` },
    ];

    stages.forEach((s) => {
      const id = window.setTimeout(() => {
        if (cancelRef.current) return;
        setStageIndex(s.idx);
        setLiveProgress(s.pct);
        setLiveLogs((prev) => [...prev, `[${ts()}] ${s.msg}`]);
      }, s.delay);
      timersRef.current.push(id);
    });

    const finalTimer = window.setTimeout(async () => {
      if (cancelRef.current) return;
      const result = executeExperimentRun({
        title: experimentTitle.trim() || `${selectedDoc.name} Benchmark`,
        csvText: selectedDoc.extractedText,
        datasetName: selectedDoc.name,
        mode: detectedMode,
        target,
        predictors: predictors.filter((p) => p !== target),
        controls: splitCsvInput(controlsText),
        confounders: splitCsvInput(confoundersText),
        hypothesisId: activeHypothesis?.id ?? '',
        hypothesisH0: activeHypothesis?.nullHypothesis ?? '',
        hypothesisH1: activeHypothesis?.alternativeHypothesis ?? '',
        selectedAlgorithms,
        hyperparameters: hyperparams,
        primaryMetricName,
      });

      setStageIndex(result.status === 'completed' ? 5 : 4);
      setLiveProgress(100);
      setLiveLogs((prev) => [...prev, ...result.logs.map((l) => `[${ts()}] ${l}`)]);
      setIsExecuting(false);

      const nextRuns = [result, ...runs].slice(0, 12);
      setRuns(nextRuns);
      setActiveRunId(result.id);

      setSavingHistory(true);
      try {
        await onPersistRuns(nextRuns.map(stripRunForPersistence));
      } finally {
        setSavingHistory(false);
      }

      if (result.status === 'completed') {
        setActiveArea('results');
      }
    }, 1220);
    timersRef.current.push(finalTimer);
  };

  const handleDeleteRun = async (id: string) => {
    const next = runs.filter((r) => r.id !== id);
    setRuns(next);
    if (activeRunId === id) setActiveRunId(next[0]?.id ?? '');
    await onPersistRuns(next.map(stripRunForPersistence));
  };

  const handleExport = async (format: 'pdf' | 'docx' | 'md') => {
    if (!project || !displayedRun) return;
    const md = buildExperimentReportMarkdown(project.title, displayedRun, runs);
    const meta = { author: authorName, domain: project.domain, approved: false };
    if (format === 'pdf') exportReportPDF(`Experiment_${displayedRun.title}`, md, meta);
    else if (format === 'docx') await exportReportDOCX(`Experiment_${displayedRun.title}`, md, meta);
    else exportReportMarkdown(`Experiment_${displayedRun.title}`, md);
  };

  const handleSendFindingsToCritic = async () => {
    if (!displayedRun || sendingValidation) return;
    setSendingValidation(true);
    try {
      const summary = [
        `Review real hold-out experiment "${displayedRun.title}" on "${displayedRun.datasetName}" (n=${displayedRun.rowCountUsed}, train=${displayedRun.trainRows}, test=${displayedRun.testRows}, seed=${displayedRun.hyperparameters.seed}).`,
        `Target: ${displayedRun.target}. Predictors: ${displayedRun.predictors.join(', ')}.`,
        `Best model: ${displayedRun.bestModel} (${displayedRun.primaryMetricName}: ${displayedRun.primaryMetricValue}).`,
        displayedRun.hypothesisH0 ? `H0: ${displayedRun.hypothesisH0}` : '',
        displayedRun.hypothesisH1 ? `H1: ${displayedRun.hypothesisH1}` : '',
        displayedRun.confounders.length ? `Confounders noted: ${displayedRun.confounders.join(', ')}.` : '',
        'Check for overfitting, sample size limitations, leakage risks, and whether H0 can be rejected responsibly.',
      ]
        .filter(Boolean)
        .join(' ');
      await onSendToValidation(summary);
      setSentToValidation(true);
      setStageIndex(6);
    } finally {
      setSendingValidation(false);
    }
  };

  const chartData = useMemo<Array<Record<string, string | number>>>(() => {
    if (!displayedRun) return [];
    if (displayedRun.regressionResult) {
      return displayedRun.regressionResult.models.map((m) => ({
        name: m.model.replace(' (25 trees)', '').replace(' Regression', ''),
        fullName: m.model,
        'Test R²': Number(m.testR2.toFixed(3)),
        'Train R²': Number(m.trainR2.toFixed(3)),
        'Test RMSE': Number(m.testRMSE.toFixed(3)),
        'Test MAE': Number(m.testMAE.toFixed(3)),
      }));
    }
    if (displayedRun.classificationModels) {
      return displayedRun.classificationModels.map((m) => ({
        name: m.model.replace(' (L2)', ''),
        fullName: m.model,
        Accuracy: Number(m.accuracy.toFixed(3)),
        Precision: Number(m.precision.toFixed(3)),
        Recall: Number(m.recall.toFixed(3)),
        'F1-score': Number(m.f1.toFixed(3)),
        'ROC-AUC': Number(m.rocAuc.toFixed(3)),
      }));
    }
    return [];
  }, [displayedRun]);

  const missingCellCount = datasetPreview.analysis?.totalMissingCells ?? 0;
  const duplicateRowCount = datasetPreview.analysis?.duplicateRows ?? 0;

  if (!project) {
    return (
      <div className="relative overflow-hidden rounded-2xl border border-sky-400/20 bg-[#070f24]/85 p-10 text-center max-w-2xl mx-auto mt-8 backdrop-blur-xl">
        <ParticleBackdrop />
        <div className="relative z-10">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#701C3A] flex items-center justify-center mx-auto mb-4 shadow-[0_0_24px_-6px_rgba(56,189,248,0.65)]">
            <FlaskConical className="w-6 h-6 text-white" />
          </div>
          <h1 className="font-display text-2xl font-bold text-white mb-2">Experiment Planner</h1>
          <p className="text-sm text-slate-300 leading-relaxed mb-6">
            Select or create a research project to configure variables, execute real hold-out machine learning benchmarks, inspect workflow stages, and export reproducible experiment reports.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onLoadDemo}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-[#2563EB] to-[#701C3A] rounded-lg hover:opacity-95 whitespace-nowrap cursor-pointer"
            >
              Load Demonstration Project
            </button>
            <button
              type="button"
              onClick={onOpenNewProject}
              className="px-5 py-2.5 text-sm font-medium text-slate-200 bg-white/[0.06] border border-white/15 rounded-lg hover:bg-white/[0.12] whitespace-nowrap cursor-pointer"
            >
              Create Blank Project
            </button>
          </div>
        </div>
      </div>
    );
  }

  const algosList = detectedMode === 'classification' ? CLASSIFICATION_ALGOS : REGRESSION_ALGOS;
  const metricOptions = detectedMode === 'classification' ? ['ROC-AUC', 'F1-score', 'Accuracy'] : ['R²', 'RMSE', 'MAE'];

  const areas: Array<{ id: StudioArea; label: string; meta: string }> = [
    { id: 'setup', label: '1. Setup & Hypothesis', meta: activeHypothesis ? activeHypothesis.id : 'Custom' },
    { id: 'config', label: '2. Config Studio', meta: `${predictors.length} IV · ${selectedAlgorithms.length} algos` },
    { id: 'workflow', label: '3. Workflow Builder', meta: '7 stages' },
    { id: 'monitor', label: '4. Execution Monitor', meta: isExecuting ? `${liveProgress}%` : displayedRun?.status ?? 'Ready' },
    { id: 'results', label: '5. Results & Reports', meta: `${runs.length} runs` },
  ];

  return (
    <div className="relative space-y-5">
      <div className="relative overflow-hidden rounded-2xl border border-sky-400/20 bg-gradient-to-br from-[#071026]/92 via-[#09142e]/90 to-[#1a0b1e]/90 backdrop-blur-xl">
        <ParticleBackdrop active={isExecuting} />
        <div className="relative z-10 p-5 sm:p-6">
          {/* Header Row */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 mb-1">
                <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#2563EB] to-[#e11d74] flex items-center justify-center shrink-0 shadow-[0_0_20px_-4px_rgba(56,189,248,0.65)]">
                  <FlaskConical className="w-4 h-4 text-white" />
                </span>
                <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                  Experiment Planner
                </h1>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
                {project.title} · Real in-browser hold-out ML execution · {detectedMode === 'classification' ? 'Binary Classification' : 'Continuous Regression'} · {csvDocuments.length} CSV dataset{csvDocuments.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={runningAgent}
                onClick={() =>
                  onRunExperimentAgent(
                    activeHypothesis
                      ? `Design an experiment testing hypothesis ${activeHypothesis.id}: H0="${activeHypothesis.nullHypothesis}" vs H1="${activeHypothesis.alternativeHypothesis}" on target "${target}".`
                      : undefined
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-sky-200 bg-sky-500/10 border border-sky-400/25 rounded-lg hover:bg-sky-500/20 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {runningAgent ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {runningAgent ? 'Drafting AI Plan...' : 'AI Experiment Plan'}
              </button>
              <button
                type="button"
                disabled={!selectedDoc || !target || predictors.length === 0 || isExecuting}
                onClick={handleRunExperiment}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563EB] to-[#701C3A] rounded-lg hover:opacity-95 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer ${isExecuting ? 'rx-pulse-running' : ''}`}
              >
                {isExecuting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                {isExecuting ? 'Running Experiment...' : 'Run Real Experiment'}
              </button>
            </div>
          </div>

          {/* 5 Area Navigation Tabs */}
          <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {areas.map((area) => {
              const active = activeArea === area.id;
              return (
                <button
                  key={area.id}
                  type="button"
                  onClick={() => setActiveArea(area.id)}
                  className={`text-left px-3 py-2.5 rounded-xl border transition-all cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-[#2563EB]/30 to-[#701C3A]/35 border-sky-400/50 text-white shadow-[0_0_20px_-8px_rgba(56,189,248,0.65)]'
                      : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.07] hover:text-white'
                  }`}
                >
                  <p className="text-xs font-semibold truncate">{area.label}</p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-400 truncate mt-0.5">{area.meta}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Missing Dataset Callout */}
      {csvDocuments.length === 0 && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-950/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rx-glow-failed">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-rose-100">No CSV dataset attached yet</p>
              <p className="text-xs text-rose-200/80">
                Upload a CSV file here or in Document Management to execute real hold-out machine learning experiments.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600/80 rounded-lg hover:bg-rose-600 whitespace-nowrap cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              {uploadingCsv ? 'Uploading...' : 'Upload CSV'}
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => handleCsvUpload(e.target.files?.[0])}
              />
            </label>
            <button
              type="button"
              onClick={onOpenDataLab}
              className="px-3 py-1.5 text-xs font-medium text-rose-100 bg-white/[0.06] border border-white/15 rounded-lg hover:bg-white/[0.12] whitespace-nowrap cursor-pointer"
            >
              Open Data Lab
            </button>
          </div>
        </div>
      )}

      {/* AREA 1: Experiment Setup & Hypothesis Selection (Modules 1 & 2) */}
      {activeArea === 'setup' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-4">
            <div>
              <h2 className="font-display text-base font-bold text-white">Module 1 · Experiment Objective</h2>
              <p className="text-xs text-slate-400">Define what this experiment tests, expected outcomes, and pass criteria.</p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">Experiment Title</label>
                <input
                  type="text"
                  value={experimentTitle}
                  onChange={(e) => setExperimentTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs text-white bg-white/[0.05] border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">Research Question</label>
                <textarea
                  rows={2}
                  value={researchQuestion}
                  onChange={(e) => setResearchQuestion(e.target.value)}
                  className="w-full px-3 py-2 text-xs text-white bg-white/[0.05] border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">Objective</label>
                <textarea
                  rows={2}
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  className="w-full px-3 py-2 text-xs text-white bg-white/[0.05] border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">Expected Outcome</label>
                  <textarea
                    rows={2}
                    value={expectedOutcome}
                    onChange={(e) => setExpectedOutcome(e.target.value)}
                    className="w-full px-3 py-2 text-xs text-white bg-white/[0.05] border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">Testing Criteria</label>
                  <textarea
                    rows={2}
                    value={testingCriteria}
                    onChange={(e) => setTestingCriteria(e.target.value)}
                    className="w-full px-3 py-2 text-xs text-white bg-white/[0.05] border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>
            </div>

            {expAgent?.summary && (
              <div className="rounded-xl border border-sky-400/20 bg-sky-950/25 p-3.5">
                <p className="text-[11px] font-semibold text-sky-300 mb-1">Latest Experiment Agent Guidance</p>
                <p className="text-xs text-slate-200 leading-relaxed">{expAgent.summary}</p>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setActiveArea('config')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-blue-600 whitespace-nowrap cursor-pointer"
              >
                Continue to Config Studio
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </section>

          <section className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-4">
            <div>
              <h2 className="font-display text-base font-bold text-white">Module 2 · Hypothesis Selection</h2>
              <p className="text-xs text-slate-400">Import directly from Hypothesis Lab or choose a generated pair.</p>
            </div>

            {availableHypotheses.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 p-5 text-center">
                <p className="text-xs text-slate-300 mb-1">No hypotheses saved yet.</p>
                <p className="text-[11px] text-slate-400">
                  Run the Hypothesis Lab and click "Send to Experiment Planner" to prefill H₀/H₁ and variables here.
                </p>
              </div>
            ) : (
              <>
                <select
                  value={activeHypothesis?.id ?? ''}
                  onChange={(e) => {
                    const next = availableHypotheses.find((h) => h.id === e.target.value);
                    if (!next) return;
                    setSelectedHypothesisId(next.id);
                    setExperimentTitle(`Test: ${next.title}`.slice(0, 120));
                    setExpectedOutcome(next.alternativeHypothesis);
                    if (next.controlVars.length > 0) setControlsText(next.controlVars.join(', '));
                    const matchedTarget = next.dependentVars.find((v) => datasetPreview.columns.includes(v));
                    if (matchedTarget) setTarget(matchedTarget);
                    const matchedPreds = next.independentVars.filter(
                      (v) => datasetPreview.columns.includes(v) && v !== (matchedTarget ?? target)
                    );
                    if (matchedPreds.length > 0) setPredictors(matchedPreds);
                  }}
                  className="w-full px-3 py-2 text-xs text-white bg-white/[0.06] border border-sky-400/25 rounded-lg focus:outline-none focus:border-sky-400"
                >
                  {availableHypotheses.map((h) => (
                    <option key={h.id} value={h.id} className="text-slate-900">
                      {h.id} — {h.title} ({h.status})
                    </option>
                  ))}
                </select>

                {activeHypothesis && (
                  <div className="space-y-2.5 text-xs">
                    <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                      <p className="text-[11px] font-semibold text-slate-300 mb-0.5">H₀ · Null Hypothesis</p>
                      <p className="text-slate-100 leading-relaxed">{activeHypothesis.nullHypothesis}</p>
                    </div>
                    <div className="rounded-xl bg-sky-500/10 border border-sky-400/25 p-3">
                      <p className="text-[11px] font-semibold text-sky-300 mb-0.5">H₁ · Alternative Hypothesis</p>
                      <p className="text-white leading-relaxed">{activeHypothesis.alternativeHypothesis}</p>
                    </div>
                    <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3 space-y-1">
                      <p className="text-[11px] text-slate-400">
                        <span className="text-slate-200 font-medium">IV:</span> {activeHypothesis.independentVars.join(', ') || 'None mapped'}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        <span className="text-slate-200 font-medium">DV:</span> {activeHypothesis.dependentVars.join(', ') || 'None mapped'}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        <span className="text-slate-200 font-medium">Controls:</span> {activeHypothesis.controlVars.join(', ') || 'Standard split'}
                      </p>
                    </div>
                    {activeHypothesis.supportingEvidence.length > 0 && (
                      <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                        <p className="text-[11px] font-semibold text-slate-300 mb-1">Supporting Evidence</p>
                        <ul className="space-y-1 text-[11px] text-slate-300">
                          {activeHypothesis.supportingEvidence.slice(0, 3).map((ev, i) => (
                            <li key={i} className="truncate">· {ev}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {/* AREA 2: Configuration Studio (Modules 3, 4, 5, 6 & 8) */}
      {activeArea === 'config' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Dataset Management (Module 4) */}
          <section className="xl:col-span-6 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <Database className="w-4 h-4 text-sky-400" />
                  Module 4 · Dataset Management
                </h2>
                <p className="text-xs text-slate-400">Select an uploaded CSV, verify quality, and preview sample rows.</p>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-200 bg-sky-500/10 border border-sky-400/25 rounded-lg hover:bg-sky-500/20 whitespace-nowrap cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                {uploadingCsv ? 'Parsing...' : 'Upload CSV'}
                <input
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => handleCsvUpload(e.target.files?.[0])}
                />
              </label>
            </div>

            {uploadError && <p className="text-xs text-rose-300">{uploadError}</p>}

            <select
              value={selectedDoc?.docId ?? ''}
              onChange={(e) => handleSelectDataset(e.target.value)}
              className="w-full px-3 py-2 text-xs text-white bg-white/[0.06] border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
            >
              {csvDocuments.length === 0 ? (
                <option value="" className="text-slate-900">No CSV uploaded</option>
              ) : (
                csvDocuments.map((d) => (
                  <option key={d.docId} value={d.docId} className="text-slate-900">
                    {d.name} ({d.rowCount} rows · {d.columnNames.length} cols)
                  </option>
                ))
              )}
            </select>

            {selectedDoc && (
              <>
                <div className="grid grid-cols-3 gap-2.5 text-xs">
                  <div className="rounded-lg bg-white/[0.04] border border-white/10 p-2.5">
                    <p className="text-[10px] text-slate-400">Rows</p>
                    <p className="font-mono tabular-nums font-bold text-white text-sm">{selectedDoc.rowCount}</p>
                  </div>
                  <div className="rounded-lg bg-white/[0.04] border border-white/10 p-2.5">
                    <p className="text-[10px] text-slate-400">Missing Cells</p>
                    <p className={`font-mono tabular-nums font-bold text-sm ${missingCellCount > 0 ? 'text-amber-300' : 'text-emerald-300'}`}>
                      {missingCellCount}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/[0.04] border border-white/10 p-2.5">
                    <p className="text-[10px] text-slate-400">Duplicates</p>
                    <p className={`font-mono tabular-nums font-bold text-sm ${duplicateRowCount > 0 ? 'text-amber-300' : 'text-emerald-300'}`}>
                      {duplicateRowCount}
                    </p>
                  </div>
                </div>

                {datasetPreview.rows.length > 0 && (
                  <div className="overflow-x-auto rounded-xl border border-white/10">
                    <table className="w-full text-[11px] font-mono tabular-nums">
                      <thead className="bg-white/[0.06] text-slate-300">
                        <tr>
                          {datasetPreview.columns.slice(0, 6).map((col) => (
                            <th key={col} className="px-2.5 py-1.5 text-left font-semibold whitespace-nowrap">{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5 text-slate-300">
                        {datasetPreview.rows.slice(0, 4).map((row, idx) => (
                          <tr key={idx}>
                            {datasetPreview.columns.slice(0, 6).map((col) => (
                              <td key={col} className="px-2.5 py-1.5 whitespace-nowrap">{String(row[col] ?? '—')}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}

            {/* Variable Configuration (Module 3) */}
            <div className="pt-2 border-t border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-white">Module 3 · Variable Configuration</h3>
                <span className="text-[11px] font-mono text-sky-300">
                  Mode: {detectedMode === 'classification' ? 'Binary Classification' : 'Regression'}
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">Dependent Variable (Target / Y)</label>
                <select
                  value={target}
                  onChange={(e) => {
                    const nextTarget = e.target.value;
                    setTarget(nextTarget);
                    setPredictors((prev) => prev.filter((p) => p !== nextTarget));
                  }}
                  className="w-full px-3 py-2 text-xs text-white bg-white/[0.06] border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
                >
                  {datasetPreview.columns.map((col) => (
                    <option key={col} value={col} className="text-slate-900">{col}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1.5">
                  Independent Variables (Predictors / X · {predictors.length} selected)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {datasetPreview.columns
                    .filter((c) => c !== target)
                    .map((col) => {
                      const active = predictors.includes(col);
                      return (
                        <button
                          key={col}
                          type="button"
                          onClick={() => handleTogglePredictor(col)}
                          className={`px-2.5 py-1 text-[11px] font-mono rounded-md border transition-colors cursor-pointer ${
                            active
                              ? 'bg-sky-500/20 border-sky-400/50 text-sky-100'
                              : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
                          }`}
                        >
                          {col}
                        </button>
                      );
                    })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">Control Variables</label>
                  <input
                    type="text"
                    value={controlsText}
                    onChange={(e) => setControlsText(e.target.value)}
                    placeholder="Comma-separated"
                    className="w-full px-3 py-1.5 text-xs text-white bg-white/[0.05] border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-300 mb-1">Potential Confounders</label>
                  <input
                    type="text"
                    value={confoundersText}
                    onChange={(e) => setConfoundersText(e.target.value)}
                    placeholder="e.g. Selection bias, cohort year"
                    className="w-full px-3 py-1.5 text-xs text-white bg-white/[0.05] border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Algorithms, Hyperparameters & Metrics (Modules 5, 6 & 8) */}
          <section className="xl:col-span-6 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-4">
            <div>
              <h2 className="font-display text-base font-bold text-white">Module 5 · Algorithm & Method Selection</h2>
              <p className="text-xs text-slate-400">
                Auto-matched for {detectedMode === 'classification' ? 'binary classification' : 'continuous regression'}. All models run deterministically in-browser.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {algosList.map((algo) => {
                const checked = selectedAlgorithms.includes(algo.id);
                return (
                  <button
                    key={algo.id}
                    type="button"
                    onClick={() => handleToggleAlgorithm(algo.id)}
                    className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      checked
                        ? 'bg-sky-500/15 border-sky-400/50 text-white'
                        : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-semibold">{algo.name}</span>
                      <span className="text-[10px] font-mono text-sky-300">{algo.family}</span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug">{algo.description}</p>
                  </button>
                );
              })}
            </div>

            <div className="pt-3 border-t border-white/10 space-y-3">
              <h3 className="font-display text-sm font-bold text-white">Module 6 · Parameter Configuration</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Test Split (%)</label>
                  <input
                    type="number"
                    min={10}
                    max={40}
                    value={hyperparams.testSplitPct}
                    onChange={(e) => setHyperparams((p) => ({ ...p, testSplitPct: Number(e.target.value) || 20 }))}
                    className="w-full px-2.5 py-1.5 font-mono tabular-nums text-white bg-white/[0.05] border border-white/15 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Random Seed</label>
                  <input
                    type="number"
                    value={hyperparams.seed}
                    onChange={(e) => setHyperparams((p) => ({ ...p, seed: Number(e.target.value) || 42 }))}
                    className="w-full px-2.5 py-1.5 font-mono tabular-nums text-white bg-white/[0.05] border border-white/15 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Learning Rate</label>
                  <input
                    type="number"
                    step={0.01}
                    min={0.005}
                    max={1}
                    value={hyperparams.learningRate}
                    onChange={(e) => setHyperparams((p) => ({ ...p, learningRate: Number(e.target.value) || 0.1 }))}
                    className="w-full px-2.5 py-1.5 font-mono tabular-nums text-white bg-white/[0.05] border border-white/15 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Epochs</label>
                  <input
                    type="number"
                    min={20}
                    max={600}
                    value={hyperparams.epochs}
                    onChange={(e) => setHyperparams((p) => ({ ...p, epochs: Number(e.target.value) || 160 }))}
                    className="w-full px-2.5 py-1.5 font-mono tabular-nums text-white bg-white/[0.05] border border-white/15 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Batch Size</label>
                  <input
                    type="number"
                    min={8}
                    max={256}
                    value={hyperparams.batchSize}
                    onChange={(e) => setHyperparams((p) => ({ ...p, batchSize: Number(e.target.value) || 32 }))}
                    className="w-full px-2.5 py-1.5 font-mono tabular-nums text-white bg-white/[0.05] border border-white/15 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Ridge λ</label>
                  <input
                    type="number"
                    step={0.1}
                    min={0.1}
                    value={hyperparams.ridgeLambda}
                    onChange={(e) => setHyperparams((p) => ({ ...p, ridgeLambda: Number(e.target.value) || 1 }))}
                    className="w-full px-2.5 py-1.5 font-mono tabular-nums text-white bg-white/[0.05] border border-white/15 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">RF Trees</label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={hyperparams.treesCount}
                    onChange={(e) => setHyperparams((p) => ({ ...p, treesCount: Number(e.target.value) || 25 }))}
                    className="w-full px-2.5 py-1.5 font-mono tabular-nums text-white bg-white/[0.05] border border-white/15 rounded-lg"
                  />
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-white/10 space-y-2.5">
              <h3 className="font-display text-sm font-bold text-white">Module 8 · Evaluation Metrics</h3>
              <div className="flex flex-wrap gap-2">
                {metricOptions.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPrimaryMetricName(m)}
                    className={`px-3 py-1.5 text-xs font-mono rounded-lg border cursor-pointer ${
                      primaryMetricName === m
                        ? 'bg-gradient-to-r from-[#2563EB] to-[#701C3A] border-sky-400/50 text-white'
                        : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white'
                    }`}
                  >
                    Primary: {m}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-400">
                {detectedMode === 'classification'
                  ? 'Also tracks Accuracy, Precision, Recall, F1-score, ROC-AUC, and confusion counts (TP/FP/TN/FN).'
                  : 'Also tracks Train R², Test R², Test RMSE, Test MAE, and Train–Test Overfit Gap.'}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setActiveArea('workflow')}
                className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/[0.06] border border-white/15 rounded-lg hover:bg-white/[0.12] whitespace-nowrap cursor-pointer"
              >
                Preview Workflow
              </button>
              <button
                type="button"
                disabled={!selectedDoc || !target || predictors.length === 0 || isExecuting}
                onClick={handleRunExperiment}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563EB] to-[#701C3A] rounded-lg hover:opacity-95 disabled:opacity-45 whitespace-nowrap cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Execute Experiment
              </button>
            </div>
          </section>
        </div>
      )}

      {/* AREA 3: Workflow Builder (Module 7) */}
      {activeArea === 'workflow' && (
        <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-white">Module 7 · Experiment Workflow Designer</h2>
              <p className="text-xs text-slate-400">
                Live pipeline map reflecting leakage prevention, model training, hypothesis comparison, and Validation Agent handoff.
              </p>
            </div>
            <button
              type="button"
              disabled={!selectedDoc || !target || predictors.length === 0 || isExecuting}
              onClick={handleRunExperiment}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-blue-600 disabled:opacity-45 whitespace-nowrap cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Run This Pipeline
            </button>
          </div>

          <div className="relative overflow-x-auto pb-2">
            <div className="flex items-stretch gap-3 min-w-[920px]">
              {WORKFLOW_STAGES.map((stage, idx) => {
                const isDone = stageIndex > idx || (!isExecuting && displayedRun?.status === 'completed' && idx <= 5) || (sentToValidation && idx === 6);
                const isActive = isExecuting && stageIndex === idx;
                const isFailed = !isExecuting && displayedRun?.status === 'failed' && idx === 4;
                return (
                  <div key={stage.id} className="flex items-center flex-1">
                    <div
                      className={`w-full rounded-xl border p-3.5 transition-all ${
                        isActive
                          ? 'bg-sky-500/15 border-sky-400 rx-pulse-running'
                          : isFailed
                            ? 'bg-rose-950/50 border-rose-500 rx-glow-failed'
                            : isDone
                              ? 'bg-emerald-500/10 border-emerald-400/40'
                              : 'bg-white/[0.03] border-white/10'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">0{idx + 1}</span>
                        {isDone ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        ) : isActive ? (
                          <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin" />
                        ) : isFailed ? (
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                        ) : (
                          <span className="w-2 h-2 rounded-full bg-slate-600" />
                        )}
                      </div>
                      <p className="text-xs font-semibold text-white leading-snug">{stage.label}</p>
                      <p className="text-[11px] text-slate-400 mt-1 leading-snug">{stage.desc}</p>
                    </div>
                    {idx < WORKFLOW_STAGES.length - 1 && (
                      <svg width="26" height="16" viewBox="0 0 26 16" className="shrink-0" aria-hidden="true">
                        <line
                          x1="0"
                          y1="8"
                          x2="22"
                          y2="8"
                          stroke={isDone || isActive ? '#38bdf8' : 'rgba(148,163,184,0.3)'}
                          strokeWidth="2"
                          className={isActive || isDone ? 'rx-edge-animated' : ''}
                        />
                        <polygon
                          points="20,4 26,8 20,12"
                          fill={isDone || isActive ? '#38bdf8' : 'rgba(148,163,184,0.3)'}
                        />
                      </svg>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5">
              <p className="text-[11px] text-slate-400 mb-1">Dataset Input</p>
              <p className="font-semibold text-white truncate">{selectedDoc?.name || 'None selected'}</p>
              <p className="font-mono text-[11px] text-slate-400 mt-0.5 tabular-nums">
                {selectedDoc ? `${selectedDoc.rowCount} rows · ${100 - hyperparams.testSplitPct}/${hyperparams.testSplitPct} split` : 'Upload CSV first'}
              </p>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5">
              <p className="text-[11px] text-slate-400 mb-1">Selected Models</p>
              <p className="font-semibold text-white">{selectedAlgorithms.length} algorithm(s)</p>
              <p className="font-mono text-[11px] text-slate-400 mt-0.5">
                Primary metric: {primaryMetricName} · Seed {hyperparams.seed}
              </p>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5">
              <p className="text-[11px] text-slate-400 mb-1">Hypothesis Target</p>
              <p className="font-semibold text-white truncate">{activeHypothesis ? `${activeHypothesis.id}: ${activeHypothesis.title}` : 'Exploratory run'}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">Target DV: {target || '—'}</p>
            </div>
          </div>
        </section>
      )}

      {/* AREA 4: Execution Monitor (Module 9) */}
      {activeArea === 'monitor' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 flex flex-col items-center justify-center text-center space-y-4">
            <h2 className="font-display text-base font-bold text-white">Module 9 · Live Execution Monitor</h2>
            <CircularProgress
              value={isExecuting ? liveProgress : displayedRun?.status === 'completed' ? 100 : displayedRun?.status === 'failed' ? 100 : 0}
              size={116}
              strokeWidth={7}
              strokeColor={displayedRun?.status === 'failed' && !isExecuting ? '#f43f5e' : '#38bdf8'}
              labelClassName="text-white text-base"
            />
            <p className="text-xs text-slate-300">
              {isExecuting
                ? WORKFLOW_STAGES[Math.max(0, Math.min(stageIndex, 6))].label
                : displayedRun?.status === 'completed'
                  ? `Completed in ${displayedRun.durationMs}ms · Best: ${displayedRun.bestModel}`
                  : displayedRun?.status === 'failed'
                    ? 'Execution failed — review log diagnostics.'
                    : 'Ready to execute real in-browser hold-out models.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {!isExecuting ? (
                <button
                  type="button"
                  disabled={!selectedDoc || !target || predictors.length === 0}
                  onClick={handleRunExperiment}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563EB] to-[#701C3A] rounded-lg hover:opacity-95 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Run Experiment
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCancelExecution}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 rounded-lg hover:bg-rose-700 whitespace-nowrap cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={handleResetExecution}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-white/[0.06] border border-white/15 rounded-lg hover:bg-white/[0.12] whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            </div>
          </section>

          <section className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#040916]/90 backdrop-blur-xl p-5 flex flex-col">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-sm font-bold text-white">Real-Time Execution Log</h3>
              <span className="text-[11px] font-mono text-slate-400">
                {savingHistory ? 'Syncing to Firestore...' : `${liveLogs.length || displayedRun?.logs.length || 0} entries`}
              </span>
            </div>
            <div className="flex-1 min-h-[220px] max-h-[340px] overflow-y-auto rounded-xl border border-white/10 bg-black/40 p-3 font-mono text-[11px] space-y-1.5 text-slate-200">
              {(liveLogs.length > 0 ? liveLogs : displayedRun?.logs ?? []).length === 0 ? (
                <p className="text-slate-500">No execution logs yet. Click "Run Experiment" to begin.</p>
              ) : (
                (liveLogs.length > 0 ? liveLogs : displayedRun?.logs ?? []).map((line, i) => (
                  <p
                    key={i}
                    className={`rx-feed-enter leading-relaxed ${
                      line.toLowerCase().includes('abort') || line.toLowerCase().includes('fail')
                        ? 'text-rose-300'
                        : line.toLowerCase().includes('completed')
                          ? 'text-emerald-300'
                          : 'text-slate-200'
                    }`}
                  >
                    {line}
                  </p>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* AREA 5: Results, History & Reports (Modules 10, 11 & 12) */}
      {activeArea === 'results' && (
        <div className="space-y-5">
          {!displayedRun ? (
            <div className="rounded-2xl border border-white/10 bg-[#071026]/85 p-10 text-center">
              <BarChart3 className="w-8 h-8 text-sky-400 mx-auto mb-3 opacity-80" />
              <p className="text-sm font-semibold text-white mb-1">No experiment results yet</p>
              <p className="text-xs text-slate-400 mb-4">
                Run a real hold-out experiment on an uploaded CSV dataset to inspect model comparisons, metrics, and exportable reports.
              </p>
              <button
                type="button"
                disabled={!selectedDoc}
                onClick={handleRunExperiment}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-blue-600 disabled:opacity-45 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Run First Experiment
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Comparison Chart & Table (Module 10) */}
              <section className="xl:col-span-8 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-white">Module 10 · Results & Model Comparison</h2>
                    <p className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                      {displayedRun.title} · {displayedRun.datasetName} · n={displayedRun.rowCountUsed} (train {displayedRun.trainRows} / test {displayedRun.testRows})
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[10px] text-slate-400">Best Model ({displayedRun.primaryMetricName})</p>
                    <p className="text-sm font-bold text-sky-300 font-mono tabular-nums">
                      {displayedRun.bestModel} · {displayedRun.primaryMetricValue}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-sky-400/20 bg-sky-950/20 px-3.5 py-2.5 text-[11px] text-sky-200 leading-relaxed">
                  {displayedRun.leakageCheckNote}
                </div>

                {chartData.length > 0 && (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ top: 10, right: 16, left: -12, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                        <XAxis dataKey="name" tick={{ fill: '#cbd5e1', fontSize: 11 }} />
                        <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#071026',
                            border: '1px solid rgba(56,189,248,0.35)',
                            borderRadius: '10px',
                            fontSize: '11px',
                            color: '#f8fafc',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px', color: '#cbd5e1' }} />
                        {displayedRun.mode === 'regression' ? (
                          <>
                            <Bar dataKey="Test R²" fill="#38bdf8" radius={[6, 6, 0, 0]}>
                              {chartData.map((entry, idx) => (
                                <Cell
                                  key={idx}
                                  fill={entry.fullName === displayedRun.bestModel ? '#38bdf8' : '#2563eb'}
                                />
                              ))}
                            </Bar>
                            <Bar dataKey="Train R²" fill="#701C3A" radius={[6, 6, 0, 0]} />
                          </>
                        ) : (
                          <>
                            <Bar dataKey="ROC-AUC" fill="#38bdf8" radius={[6, 6, 0, 0]} />
                            <Bar dataKey="F1-score" fill="#e11d74" radius={[6, 6, 0, 0]} />
                            <Bar dataKey="Accuracy" fill="#6366f1" radius={[6, 6, 0, 0]} />
                          </>
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}

                {/* Metrics Table */}
                <div className="overflow-x-auto rounded-xl border border-white/10">
                  {displayedRun.regressionResult ? (
                    <table className="w-full text-xs font-mono tabular-nums">
                      <thead className="bg-white/[0.06] text-slate-300 text-[11px]">
                        <tr>
                          <th className="px-3 py-2 text-left">Model</th>
                          <th className="px-3 py-2 text-right">Train R²</th>
                          <th className="px-3 py-2 text-right">Test R²</th>
                          <th className="px-3 py-2 text-right">RMSE</th>
                          <th className="px-3 py-2 text-right">MAE</th>
                          <th className="px-3 py-2 text-right">Gap</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5 text-slate-200">
                        {displayedRun.regressionResult.models.map((m) => {
                          const isBest = m.model === displayedRun.bestModel;
                          return (
                            <tr key={m.model} className={isBest ? 'bg-sky-500/10' : ''}>
                              <td className="px-3 py-2 font-sans font-medium text-white whitespace-nowrap">
                                {m.model} {isBest && <span className="text-[10px] text-sky-300 ml-1">★ Best</span>}
                              </td>
                              <td className="px-3 py-2 text-right">{m.trainR2.toFixed(3)}</td>
                              <td className="px-3 py-2 text-right text-sky-300 font-semibold">{m.testR2.toFixed(3)}</td>
                              <td className="px-3 py-2 text-right">{m.testRMSE.toFixed(3)}</td>
                              <td className="px-3 py-2 text-right">{m.testMAE.toFixed(3)}</td>
                              <td className={`px-3 py-2 text-right ${m.overfitGap > 0.2 ? 'text-rose-300' : 'text-slate-300'}`}>
                                {m.overfitGap.toFixed(3)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : displayedRun.classificationModels ? (
                    <table className="w-full text-xs font-mono tabular-nums">
                      <thead className="bg-white/[0.06] text-slate-300 text-[11px]">
                        <tr>
                          <th className="px-3 py-2 text-left">Model</th>
                          <th className="px-3 py-2 text-right">Accuracy</th>
                          <th className="px-3 py-2 text-right">Precision</th>
                          <th className="px-3 py-2 text-right">Recall</th>
                          <th className="px-3 py-2 text-right">F1</th>
                          <th className="px-3 py-2 text-right">ROC-AUC</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5 text-slate-200">
                        {displayedRun.classificationModels.map((m) => {
                          const isBest = m.model === displayedRun.bestModel;
                          return (
                            <tr key={m.model} className={isBest ? 'bg-sky-500/10' : ''}>
                              <td className="px-3 py-2 font-sans font-medium text-white whitespace-nowrap">
                                {m.model} {isBest && <span className="text-[10px] text-sky-300 ml-1">★ Best</span>}
                              </td>
                              <td className="px-3 py-2 text-right">{m.accuracy.toFixed(3)}</td>
                              <td className="px-3 py-2 text-right">{m.precision.toFixed(3)}</td>
                              <td className="px-3 py-2 text-right">{m.recall.toFixed(3)}</td>
                              <td className="px-3 py-2 text-right">{m.f1.toFixed(3)}</td>
                              <td className="px-3 py-2 text-right text-sky-300 font-semibold">{m.rocAuc.toFixed(3)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : null}
                </div>

                {/* Module 12: Report Export & Validation Handoff */}
                <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-slate-400 mr-1">Module 12 · Export:</span>
                    <button
                      type="button"
                      onClick={() => handleExport('pdf')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-white/[0.06] border border-white/15 rounded-lg hover:bg-white/[0.12] whitespace-nowrap cursor-pointer"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExport('docx')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-white/[0.06] border border-white/15 rounded-lg hover:bg-white/[0.12] whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      DOCX
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExport('md')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-white/10 rounded-lg hover:bg-white/[0.1] whitespace-nowrap cursor-pointer"
                    >
                      MD
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={sendingValidation || displayedRun.status === 'failed'}
                    onClick={handleSendFindingsToCritic}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563EB] to-[#701C3A] rounded-lg hover:opacity-95 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                  >
                    {sendingValidation ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    )}
                    {sentToValidation ? 'Sent to Validation Agent' : 'Send Findings to Validation Agent'}
                  </button>
                </div>
              </section>

              {/* History Panel (Module 11) */}
              <section className="xl:col-span-4 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                    <History className="w-4 h-4 text-sky-400" />
                    Module 11 · Run History
                  </h2>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">{runs.length}/12</span>
                </div>

                <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
                  {runs.map((r) => {
                    const active = r.id === displayedRun.id;
                    return (
                      <div
                        key={r.id}
                        className={`rounded-xl border p-3 transition-colors ${
                          active
                            ? 'bg-sky-500/12 border-sky-400/45'
                            : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.06]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveRunId(r.id)}
                          className="w-full text-left cursor-pointer"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-white truncate">{r.title}</p>
                            <span className={`font-mono text-[10px] shrink-0 ${r.status === 'failed' ? 'text-rose-300' : 'text-emerald-300'}`}>
                              {r.status}
                            </span>
                          </div>
                          <p className="text-[11px] font-mono tabular-nums text-slate-400 mt-1">
                            {r.bestModel} · {r.primaryMetricName}: {r.primaryMetricValue}
                          </p>
                          <p className="text-[10px] text-slate-500 mt-0.5 font-mono">
                            {r.createdAt.slice(0, 16).replace('T', ' ')} · {r.durationMs}ms
                          </p>
                        </button>
                        <div className="flex justify-end mt-1.5">
                          <button
                            type="button"
                            onClick={() => handleDeleteRun(r.id)}
                            aria-label="Delete experiment run"
                            className="p-1 text-slate-500 hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
