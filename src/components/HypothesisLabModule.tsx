import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileDown,
  FlaskConical,
  Lightbulb,
  Loader2,
  Plus,
  Save,
  Scale,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  AgentRunState,
  ResearchDocument,
  ResearchProject,
} from '../types/research';
import {
  buildHypothesisReportMarkdown,
  extractHypothesesFromAgent,
  generateResearchQuestions,
  HypothesisDecision,
  recommendStatisticalTests,
  StructuredHypothesis,
  validateHypothesis,
} from '../lib/hypothesisLabEngine';
import {
  exportReportDOCX,
  exportReportMarkdown,
  exportReportPDF,
} from '../lib/exportReport';
import { ParticleBackdrop } from './ParticleBackdrop';

interface HypothesisLabProps {
  project: ResearchProject | null;
  agents: AgentRunState[];
  documents: ResearchDocument[];
  authorName: string;
  runningAgent: boolean;
  onRunHypothesisAgent: (guidance?: string) => Promise<void>;
  onPersistHypotheses: (hypotheses: StructuredHypothesis[]) => Promise<void>;
  onSendToExperimentPlanner: (hypothesis: StructuredHypothesis) => void;
  onOpenNewProject: () => void;
  onLoadDemo: () => void;
}

function splitCsvInput(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function HypothesisLabModule({
  project,
  agents,
  documents,
  authorName,
  runningAgent,
  onRunHypothesisAgent,
  onPersistHypotheses,
  onSendToExperimentPlanner,
  onOpenNewProject,
  onLoadDemo,
}: HypothesisLabProps) {
  const byId = useMemo(() => new Map(agents.map((a) => [a.agentId, a])), [agents]);
  const hypAgent = byId.get('hypothesis');
  const litAgent = byId.get('literature');

  const initialHypotheses = useMemo(
    () => extractHypothesesFromAgent(hypAgent, litAgent, project, documents),
    [hypAgent, litAgent, project, documents]
  );

  const [hypotheses, setHypotheses] = useState<StructuredHypothesis[]>(initialHypotheses);
  const [lastAgentUpdated, setLastAgentUpdated] = useState<unknown>(hypAgent?.updatedAt);
  const [lastProjectId, setLastProjectId] = useState<string | undefined>(project?.projectId);

  if (project?.projectId !== lastProjectId || hypAgent?.updatedAt !== lastAgentUpdated) {
    setLastProjectId(project?.projectId);
    setLastAgentUpdated(hypAgent?.updatedAt);
    setHypotheses(extractHypothesesFromAgent(hypAgent, litAgent, project, documents));
  }

  const [topicInput, setTopicInput] = useState(project?.title ?? '');
  const [questionInput, setQuestionInput] = useState(project?.researchQuestion ?? '');
  const [generatedQuestions, setGeneratedQuestions] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string>(hypotheses[0]?.id ?? '');
  const [activeTab, setActiveTab] = useState<'builder' | 'compare' | 'evidence' | 'tests'>('builder');
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  // Statistical test recommender state
  const [ivType, setIvType] = useState<'categorical' | 'continuous'>('categorical');
  const [dvType, setDvType] = useState<'categorical' | 'continuous'>('continuous');
  const [groups, setGroups] = useState<'two' | 'three_plus' | 'na'>('three_plus');
  const [paired, setPaired] = useState(false);

  const litGaps = useMemo(() => {
    const out = litAgent?.outputData as Record<string, unknown> | undefined;
    return Array.isArray(out?.researchGaps) ? (out.researchGaps as string[]) : [];
  }, [litAgent]);

  const litSources = useMemo(() => {
    const out = litAgent?.outputData as Record<string, unknown> | undefined;
    return Array.isArray(out?.sources)
      ? (out.sources as Array<{ title?: string; url?: string }>)
      : [];
  }, [litAgent]);

  const selected = hypotheses.find((h) => h.id === selectedId) ?? hypotheses[0] ?? null;
  const validationChecks = useMemo(
    () => (selected ? validateHypothesis(selected) : []),
    [selected]
  );
  const recommendedTests = useMemo(
    () => recommendStatisticalTests({ independentType: ivType, dependentType: dvType, groups, paired }),
    [ivType, dvType, groups, paired]
  );

  if (!project) {
    return (
      <div className="rx-glass-panel rounded-xl p-12 text-center max-w-2xl mx-auto mt-8">
        <Lightbulb className="w-8 h-8 text-sky-300 mx-auto mb-3" />
        <h1 className="font-display text-2xl font-bold text-white mb-2">Hypothesis Lab</h1>
        <p className="text-sm text-slate-300 mb-6">
          Create a project or load the reproducible demonstration cohort to generate, validate, compare, and approve H₀/H₁ scientific hypotheses.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={onLoadDemo}
            className="rx-neon-btn px-5 py-2.5 text-sm font-semibold text-white rounded-lg cursor-pointer"
          >
            Load Demo Project
          </button>
          <button
            type="button"
            onClick={onOpenNewProject}
            className="px-5 py-2.5 text-sm font-medium text-slate-200 bg-white/[0.06] border border-white/15 rounded-lg hover:bg-white/[0.12] cursor-pointer"
          >
            Create Blank Project
          </button>
        </div>
      </div>
    );
  }

  const persistList = async (next: StructuredHypothesis[]) => {
    setHypotheses(next);
    setSaving(true);
    setSavedToast(false);
    try {
      await onPersistHypotheses(next);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2400);
    } finally {
      setSaving(false);
    }
  };

  const updateSelected = (patch: Partial<StructuredHypothesis>) => {
    if (!selected) return;
    setHypotheses((prev) =>
      prev.map((h) =>
        h.id === selected.id ? { ...h, ...patch, updatedAt: new Date().toISOString() } : h
      )
    );
  };

  const handleSetDecision = async (id: string, status: HypothesisDecision) => {
    const next = hypotheses.map((h) =>
      h.id === id ? { ...h, status, updatedAt: new Date().toISOString() } : h
    );
    await persistList(next);
  };

  const handleAddBlank = () => {
    const nextNum = hypotheses.length + 1;
    const id = `H${nextNum}`;
    const item: StructuredHypothesis = {
      id,
      title: `Hypothesis ${nextNum}`,
      researchQuestion: questionInput || project.researchQuestion,
      nullHypothesis: 'There is no statistically significant difference in the measured outcome.',
      alternativeHypothesis: 'There is a statistically significant difference in the measured outcome.',
      rationale: '',
      independentVars: project.predictorVariables.slice(0, 3),
      dependentVars: project.targetVariable ? [project.targetVariable] : ['Outcome metric'],
      controlVars: ['80/20 hold-out split', 'Random seed'],
      supportingEvidence: litSources.slice(0, 2).map((s) => s.title || s.url || 'Source'),
      contradictingEvidence: [],
      missingEvidence: 'Needs empirical verification on unseen test data.',
      limitations: 'Draft hypothesis — not yet empirically tested.',
      recommendedTests: recommendedTests.map((t) => t.testName),
      experimentSuggestion: 'Compare baseline and candidate models using hold-out validation and report confidence intervals.',
      status: 'draft',
      rubric: { feasibility: 4, evidence: 3, relevance: 4, testability: 4 },
      source: 'user',
      updatedAt: new Date().toISOString(),
    };
    setHypotheses((prev) => [...prev, item]);
    setSelectedId(id);
  };

  const handleDelete = async (id: string) => {
    const next = hypotheses.filter((h) => h.id !== id);
    if (selectedId === id) setSelectedId(next[0]?.id ?? '');
    await persistList(next);
  };

  const handleGenerateQuestions = () => {
    const qs = generateResearchQuestions({
      topic: topicInput || project.title,
      objectives: project.objectives,
      literatureGaps: litGaps,
      targetVariable: project.targetVariable,
      predictorVariables: project.predictorVariables,
    });
    setGeneratedQuestions(qs);
  };

  const handleExport = async (format: 'pdf' | 'docx' | 'md') => {
    const md = buildHypothesisReportMarkdown(
      project.title,
      questionInput || project.researchQuestion,
      hypotheses,
      generatedQuestions
    );
    const meta = {
      author: authorName,
      approved: hypotheses.some((h) => h.status === 'approved'),
      domain: project.domain,
    };
    if (format === 'pdf') exportReportPDF(`${project.title} — Hypothesis Lab`, md, meta);
    else if (format === 'docx') await exportReportDOCX(`${project.title} — Hypothesis Lab`, md, meta);
    else exportReportMarkdown(`${project.title} — Hypothesis Lab`, md);
  };

  const approvedCount = hypotheses.filter((h) => h.status === 'approved').length;

  return (
    <div className="relative space-y-5 rx-card-enter pb-8">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 lg:left-64 top-16 z-0 overflow-hidden opacity-60"
      >
        <ParticleBackdrop active={runningAgent} />
      </div>

      {/* Header & Exports (Sections 1, 2, 12) */}
      <section className="relative z-10 rx-glass-panel rounded-xl p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
              Hypothesis Lab
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1">
              Turn literature gaps and dataset findings into testable H₀/H₁ hypotheses, map evidence, validate structure, and send approved hypotheses to the Experiment Planner.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleExport('pdf')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              Export PDF
            </button>
            <button
              type="button"
              onClick={() => handleExport('docx')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export DOCX
            </button>
            <button
              type="button"
              disabled={runningAgent}
              onClick={() =>
                onRunHypothesisAgent(
                  questionInput.trim()
                    ? `Focus on research question: ${questionInput.trim()}`
                    : undefined
                )
              }
              className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {runningAgent ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {runningAgent ? 'Generating...' : 'Generate AI Hypotheses'}
            </button>
          </div>
        </div>

        {/* Research Question Generator */}
        <div className="pt-4 border-t border-white/10 grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-4">
            <label className="block text-[11px] font-medium text-slate-300 mb-1">
              Research Topic
            </label>
            <input
              type="text"
              value={topicInput}
              onChange={(e) => setTopicInput(e.target.value)}
              placeholder="e.g., AI-Based Diabetes Prediction Using ML"
              className="w-full px-3 py-2 text-xs text-white placeholder:text-slate-400 bg-[#040a18] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
            />
          </div>
          <div className="lg:col-span-6">
            <label className="block text-[11px] font-medium text-slate-300 mb-1">
              Primary Research Question
            </label>
            <input
              type="text"
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              placeholder="What relationship or model difference are we testing?"
              className="w-full px-3 py-2 text-xs text-white placeholder:text-slate-400 bg-[#040a18] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40"
            />
          </div>
          <div className="lg:col-span-2">
            <button
              type="button"
              onClick={handleGenerateQuestions}
              className="w-full py-2 px-3 text-xs font-semibold text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 rounded-lg whitespace-nowrap cursor-pointer"
            >
              Suggest Questions
            </button>
          </div>
        </div>

        {generatedQuestions.length > 0 && (
          <div className="p-3.5 rounded-lg bg-[#040a18]/80 border border-sky-400/20 space-y-2">
            <p className="text-[11px] font-semibold text-sky-300">
              Candidate Research Questions (click one to adopt)
            </p>
            <div className="space-y-1.5">
              {generatedQuestions.map((q, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setQuestionInput(q)}
                  className="w-full text-left text-xs text-slate-200 hover:text-white hover:bg-white/[0.06] px-2.5 py-1.5 rounded transition-colors cursor-pointer"
                >
                  {i + 1}. {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Section Tabs + Summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="inline-flex p-1 bg-white/[0.04] border border-white/10 rounded-lg">
            {(
              [
                ['builder', 'Builder & H₀/H₁'],
                ['compare', 'Compare'],
                ['evidence', 'Evidence Map'],
                ['tests', 'Statistical Tests'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setActiveTab(k)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                  activeTab === k
                    ? 'bg-gradient-to-r from-[#2563EB] to-[#701C3A] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-400 font-mono tabular-nums">
            <span>{hypotheses.length} hypotheses</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-300">{approvedCount} approved</span>
            <span aria-hidden="true">·</span>
            <span>{litSources.length} cited sources</span>
          </div>
        </div>
      </section>

      {/* Main Split Workspace */}
      <div className="relative z-10 grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Hypothesis History & Management List */}
        <div className="xl:col-span-4 rx-glass-panel rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
            <h2 className="font-display text-sm font-semibold text-white">
              Saved Hypotheses
            </h2>
            <button
              type="button"
              onClick={handleAddBlank}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 rounded-md cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New
            </button>
          </div>

          {hypotheses.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-white/15 rounded-lg text-xs text-slate-400 space-y-2">
              <Lightbulb className="w-5 h-5 mx-auto text-slate-500" />
              <p>No hypotheses yet.</p>
              <p>Click <strong>Generate AI Hypotheses</strong> or add one manually.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {hypotheses.map((h) => {
                const isSel = selected?.id === h.id;
                const passed = validateHypothesis(h).filter((c) => c.passed).length;
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setSelectedId(h.id)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer rx-glass-card ${
                      isSel
                        ? 'border-sky-400/75 shadow-[0_0_24px_-8px_rgba(56,189,248,0.6)]'
                        : 'border-white/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                      <span className="text-sky-300 font-semibold">{h.id}</span>
                      <span
                        className={
                          h.status === 'approved'
                            ? 'text-emerald-300'
                            : h.status === 'rejected'
                              ? 'text-rose-300'
                              : 'text-amber-300'
                        }
                      >
                        {h.status}
                      </span>
                    </div>
                    <h3 className="font-display text-xs font-semibold text-white mt-1 line-clamp-2">
                      {h.title}
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                      {h.alternativeHypothesis}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                      <span>Checks: {passed}/6</span>
                      <span>{h.independentVars.length} IV · {h.dependentVars.length} DV</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Safeguard Notice (Section 11) */}
          <div className="p-3 rounded-lg bg-[#040a18]/80 border border-amber-400/25 text-[11px] text-amber-100/90 leading-relaxed flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
            <span>
              AI-generated hypotheses and rubric scores are structured proposals, <strong>not</strong> scientific proof or statistical significance.
            </span>
          </div>
        </div>

        {/* Right: Active Tab Workspace */}
        <div className="xl:col-span-8 rx-glass-panel rounded-xl p-5 space-y-5">
          {activeTab === 'tests' ? (
            <div className="space-y-4">
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  Statistical Test Recommendation Engine
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Select your variable types and design to receive matching parametric and non-parametric test recommendations.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">Independent Variable</label>
                  <select
                    value={ivType}
                    onChange={(e) => setIvType(e.target.value as 'categorical' | 'continuous')}
                    className="w-full px-2.5 py-2 text-xs text-white bg-[#040a18] border border-white/15 rounded-lg"
                  >
                    <option value="categorical">Categorical / Algorithm</option>
                    <option value="continuous">Continuous / Numeric</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">Dependent Variable</label>
                  <select
                    value={dvType}
                    onChange={(e) => setDvType(e.target.value as 'categorical' | 'continuous')}
                    className="w-full px-2.5 py-2 text-xs text-white bg-[#040a18] border border-white/15 rounded-lg"
                  >
                    <option value="continuous">Continuous (Score / RMSE)</option>
                    <option value="categorical">Categorical (Class / Binary)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">Group Count</label>
                  <select
                    value={groups}
                    onChange={(e) => setGroups(e.target.value as 'two' | 'three_plus' | 'na')}
                    className="w-full px-2.5 py-2 text-xs text-white bg-[#040a18] border border-white/15 rounded-lg"
                  >
                    <option value="two">2 groups</option>
                    <option value="three_plus">3+ groups / models</option>
                    <option value="na">Not applicable</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 pt-5 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={paired}
                    onChange={(e) => setPaired(e.target.checked)}
                    className="accent-sky-500 w-4 h-4"
                  />
                  Paired / same test set
                </label>
              </div>

              <div className="space-y-3">
                {recommendedTests.map((t) => (
                  <div key={t.testName} className="p-4 rounded-xl bg-[#040a18]/85 border border-sky-400/20">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-white">{t.testName}</h3>
                      <span className="text-[11px] font-mono text-sky-300">{t.family}</span>
                    </div>
                    <p className="text-xs text-slate-300 mt-1.5">{t.whenToUse}</p>
                    <p className="text-[11px] text-emerald-200 mt-2">
                      <strong>Report metrics:</strong> {t.keyMetrics}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      <strong>Assumptions:</strong> {t.assumptions}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : activeTab === 'compare' ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <Scale className="w-4 h-4 text-sky-300" />
                <h2 className="font-display text-base font-bold text-white">
                  Hypothesis Comparison Matrix
                </h2>
              </div>
              <p className="text-xs text-slate-400">
                Structured rubric comparison (1–5 scale) for prioritization only — not a measure of scientific proof.
              </p>
              {hypotheses.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">Add or generate hypotheses to compare them side by side.</p>
              ) : (
                <div className="overflow-x-auto border border-white/10 rounded-lg">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-white/[0.05] border-b border-white/10 text-slate-300">
                        <th className="text-left py-2.5 px-3">ID & Title</th>
                        <th className="text-right py-2.5 px-3">Feasibility</th>
                        <th className="text-right py-2.5 px-3">Evidence</th>
                        <th className="text-right py-2.5 px-3">Relevance</th>
                        <th className="text-right py-2.5 px-3">Testability</th>
                        <th className="text-left py-2.5 px-3">Status</th>
                        <th className="text-right py-2.5 px-3">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {hypotheses.map((h) => (
                        <tr key={h.id} className="border-b border-white/10 last:border-0">
                          <td className="py-2.5 px-3 text-white font-medium">
                            {h.id} · {h.title}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-sky-200">{h.rubric.feasibility}/5</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-sky-200">{h.rubric.evidence}/5</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-sky-200">{h.rubric.relevance}/5</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-sky-200">{h.rubric.testability}/5</td>
                          <td className="py-2.5 px-3 capitalize text-slate-300">{h.status}</td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => onSendToExperimentPlanner(h)}
                              className="px-2.5 py-1 text-[11px] font-medium text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 rounded cursor-pointer whitespace-nowrap"
                            >
                              Plan Test →
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : !selected ? (
            <div className="py-16 text-center text-sm text-slate-400">
              Select or create a hypothesis on the left to inspect its H₀/H₁ formulation, variables, evidence mapping, and validation checks.
            </div>
          ) : activeTab === 'evidence' ? (
            <div className="space-y-4">
              <h2 className="font-display text-base font-bold text-white">
                Evidence Mapping & Tracking — {selected.id}
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-emerald-300 mb-1.5">
                    Supporting Evidence (comma separated)
                  </label>
                  <textarea
                    rows={4}
                    value={selected.supportingEvidence.join(', ')}
                    onChange={(e) => updateSelected({ supportingEvidence: splitCsvInput(e.target.value) })}
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-emerald-400/25 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-rose-300 mb-1.5">
                    Contradicting Evidence (comma separated)
                  </label>
                  <textarea
                    rows={4}
                    value={selected.contradictingEvidence.join(', ')}
                    onChange={(e) => updateSelected({ contradictingEvidence: splitCsvInput(e.target.value) })}
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-rose-400/25 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-amber-300 mb-1.5">
                    Missing Evidence
                  </label>
                  <textarea
                    rows={3}
                    value={selected.missingEvidence}
                    onChange={(e) => updateSelected({ missingEvidence: e.target.value })}
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-white/15 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Limitations & Bias Caveats
                  </label>
                  <textarea
                    rows={3}
                    value={selected.limitations}
                    onChange={(e) => updateSelected({ limitations: e.target.value })}
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-white/15 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => persistList(hypotheses)}
                  className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savedToast ? 'Saved!' : 'Save Evidence Notes'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Top Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
                <div className="min-w-0 flex-1">
                  <input
                    type="text"
                    value={selected.title}
                    onChange={(e) => updateSelected({ title: e.target.value })}
                    className="w-full bg-transparent font-display text-lg font-bold text-white border-b border-transparent focus:border-sky-400 focus:outline-none pb-0.5"
                  />
                  <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                    {selected.id} · Status: {selected.status} · Source: {selected.source}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => persistList(hypotheses)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] rounded-lg cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savedToast ? 'Saved' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetDecision(selected.id, 'approved')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 rounded-lg cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetDecision(selected.id, 'rejected')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 rounded-lg cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(selected.id)}
                    aria-label="Delete hypothesis"
                    className="p-1.5 text-slate-400 hover:text-rose-300 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* H0 / H1 Null & Alternative Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-[#040a18]/85 border border-sky-400/25">
                  <label className="block text-[11px] font-semibold text-sky-300 mb-1.5">
                    H₀ · Null Hypothesis
                  </label>
                  <textarea
                    rows={3}
                    value={selected.nullHypothesis}
                    onChange={(e) => updateSelected({ nullHypothesis: e.target.value })}
                    className="w-full bg-transparent text-xs sm:text-sm text-slate-100 leading-relaxed focus:outline-none resize-none"
                  />
                </div>
                <div className="p-4 rounded-xl bg-[#190c1d]/85 border border-rose-400/30">
                  <label className="block text-[11px] font-semibold text-rose-300 mb-1.5">
                    H₁ · Alternative Hypothesis
                  </label>
                  <textarea
                    rows={3}
                    value={selected.alternativeHypothesis}
                    onChange={(e) => updateSelected({ alternativeHypothesis: e.target.value })}
                    className="w-full bg-transparent text-xs sm:text-sm text-slate-100 leading-relaxed focus:outline-none resize-none"
                  />
                </div>
              </div>

              {/* Variable Identification */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Independent Variables
                  </label>
                  <input
                    type="text"
                    value={selected.independentVars.join(', ')}
                    onChange={(e) => updateSelected({ independentVars: splitCsvInput(e.target.value) })}
                    placeholder="e.g., ML Algorithm, Glucose"
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-white/15 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Dependent Variables
                  </label>
                  <input
                    type="text"
                    value={selected.dependentVars.join(', ')}
                    onChange={(e) => updateSelected({ dependentVars: splitCsvInput(e.target.value) })}
                    placeholder="e.g., Test RMSE, F1-score"
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-white/15 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Control Variables
                  </label>
                  <input
                    type="text"
                    value={selected.controlVars.join(', ')}
                    onChange={(e) => updateSelected({ controlVars: splitCsvInput(e.target.value) })}
                    placeholder="e.g., Dataset split, Seed"
                    className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-white/15 rounded-lg"
                  />
                </div>
              </div>

              {/* Experiment Suggestion */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                  Experiment Suggestion
                </label>
                <textarea
                  rows={2}
                  value={selected.experimentSuggestion}
                  onChange={(e) => updateSelected({ experimentSuggestion: e.target.value })}
                  className="w-full px-3 py-2 text-xs text-white bg-[#040a18] border border-white/15 rounded-lg"
                />
              </div>

              {/* Hypothesis Validation Checklist (Section 8) */}
              <div className="p-4 rounded-xl bg-[#040a18]/75 border border-white/10 space-y-2.5">
                <h3 className="text-xs font-semibold text-white">Structural Validation Checks</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {validationChecks.map((c) => (
                    <div key={c.label} className="flex items-start gap-2 text-xs">
                      {c.passed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <p className={c.passed ? 'text-slate-100 font-medium' : 'text-amber-200 font-medium'}>
                          {c.label}
                        </p>
                        <p className="text-[11px] text-slate-400">{c.note}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Send directly to Experiment Planner */}
              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-400">
                  Ready to test this prediction empirically on your uploaded dataset?
                </span>
                <button
                  type="button"
                  onClick={() => onSendToExperimentPlanner(selected)}
                  className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <FlaskConical className="w-3.5 h-3.5" />
                  Send to Experiment Planner
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
