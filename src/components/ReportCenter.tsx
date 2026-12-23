import { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  BarChart3,
  BookMarked,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileDown,
  FileText,
  FolderOpen,
  History,
  Layers,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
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
  AuditLog,
  CitationStyle,
  DatasetAnalysis,
  ResearchDocument,
  ResearchProject,
  SEVEN_AGENTS,
} from '../types/research';
import { ExperimentRunRecord } from '../lib/experimentPlannerEngine';
import {
  checkReportCompleteness,
  compileStructuredReport,
  computeReportStats,
  extractReferences,
  formatCitation,
  ReferenceItem,
  REPORT_SECTIONS,
  REPORT_TEMPLATES,
  ReportSectionKey,
  ReportTemplateId,
  ReportVersionSnapshot,
} from '../lib/reportsEngine';
import {
  exportReportDOCX,
  exportReportMarkdown,
  exportReportPDF,
} from '../lib/exportReport';
import { ParticleBackdrop } from './ParticleBackdrop';

interface ReportCenterProps {
  project: ResearchProject;
  projects: ResearchProject[];
  agents: AgentRunState[];
  documents: ResearchDocument[];
  auditLogs: AuditLog[];
  primaryAnalysis: DatasetAnalysis | null;
  authorName: string;
  defaultCitationStyle?: CitationStyle;
  onSelectProject: (projectId: string) => void;
  onSaveApproval: (data: {
    reportTitle: string;
    reportMarkdown: string;
    humanNotes: string;
    approved: boolean;
  }) => Promise<void>;
  onPersistReportMeta: (meta: {
    reportVersions: ReportVersionSnapshot[];
    customReferences: ReferenceItem[];
  }) => Promise<void>;
  onGenerateReport: () => Promise<void>;
  generating: boolean;
}

type StudioTab = 'builder' | 'library' | 'figures' | 'references' | 'versions' | 'export';

const DEFAULT_INCLUDED_SECTIONS: Record<ReportSectionKey, boolean> = {
  executive_summary: true,
  literature_review: true,
  hypothesis: true,
  experiment_planning: true,
  data_analysis: true,
  model_evaluation: true,
  validation: true,
  agent_activity: true,
  research_analytics: true,
  conclusion_future: true,
  references: true,
};

export function ReportCenter({
  project,
  projects,
  agents,
  documents,
  auditLogs,
  primaryAnalysis,
  authorName,
  defaultCitationStyle = 'APA',
  onSelectProject,
  onSaveApproval,
  onPersistReportMeta,
  onGenerateReport,
  generating,
}: ReportCenterProps) {
  const reportAgent = useMemo(
    () => agents.find((a) => a.agentId === 'report'),
    [agents]
  );
  const expAgent = useMemo(
    () => agents.find((a) => a.agentId === 'experiment'),
    [agents]
  );

  const persistedVersions = useMemo<ReportVersionSnapshot[]>(() => {
    const out = (reportAgent?.outputData ?? {}) as Record<string, unknown>;
    return Array.isArray(out.reportVersions)
      ? (out.reportVersions as ReportVersionSnapshot[])
      : [];
  }, [reportAgent]);

  const persistedCustomRefs = useMemo<ReferenceItem[]>(() => {
    const out = (reportAgent?.outputData ?? {}) as Record<string, unknown>;
    return Array.isArray(out.customReferences)
      ? (out.customReferences as ReferenceItem[])
      : [];
  }, [reportAgent]);

  const [activeTab, setActiveTab] = useState<StudioTab>('builder');
  const [editorMode, setEditorMode] = useState<'preview' | 'edit'>('preview');
  const [template, setTemplate] = useState<ReportTemplateId>(
    defaultCitationStyle === 'IEEE'
      ? 'ieee'
      : defaultCitationStyle === 'Vancouver'
        ? 'research_review'
        : 'apa'
  );
  const [citationStyle, setCitationStyle] = useState<CitationStyle>(defaultCitationStyle);
  const [institution, setInstitution] = useState('ResearchX AI Studio');
  const [includeSections, setIncludeSections] = useState<Record<ReportSectionKey, boolean>>(
    DEFAULT_INCLUDED_SECTIONS
  );

  const [title, setTitle] = useState(project.reportTitle || project.title);
  const [markdown, setMarkdown] = useState(project.reportMarkdown || '');
  const [notes, setNotes] = useState(project.humanNotes || '');
  const [versions, setVersions] = useState<ReportVersionSnapshot[]>(persistedVersions);
  const [customRefs, setCustomRefs] = useState<ReferenceItem[]>(persistedCustomRefs);

  // Sync on project change
  useEffect(() => {
    setTitle(project.reportTitle || project.title);
    setMarkdown(project.reportMarkdown || '');
    setNotes(project.humanNotes || '');
  }, [project.projectId, project.reportTitle, project.reportMarkdown, project.humanNotes, project.title]);

  useEffect(() => {
    setVersions(persistedVersions);
  }, [project.projectId, persistedVersions]);

  useEffect(() => {
    setCustomRefs(persistedCustomRefs);
  }, [project.projectId, persistedCustomRefs]);

  // Library search & filter
  const [libSearch, setLibSearch] = useState('');
  const [libFilter, setLibFilter] = useState<'all' | 'draft' | 'completed' | 'approved' | 'pending'>('all');

  // New manual reference form
  const [newRefTitle, setNewRefTitle] = useState('');
  const [newRefAuthors, setNewRefAuthors] = useState('');
  const [newRefYear, setNewRefYear] = useState(new Date().getFullYear().toString());
  const [newRefVenue, setNewRefVenue] = useState('');
  const [newRefDoi, setNewRefDoi] = useState('');
  const [newRefUrl, setNewRefUrl] = useState('');

  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [versionNote, setVersionNote] = useState('');

  const allReferences = useMemo(
    () => extractReferences(agents, documents, customRefs),
    [agents, documents, customRefs]
  );

  const reportStats = useMemo(() => computeReportStats(projects), [projects]);

  const completeness = useMemo(() => checkReportCompleteness(markdown), [markdown]);
  const completedSectionsCount =
    completeness.filter((s) => s.present).length + (markdown.trim() ? 1 : 0); // +1 for Export Readiness

  const latestExperimentRun = useMemo<ExperimentRunRecord | null>(() => {
    const out = (expAgent?.outputData ?? {}) as Record<string, unknown>;
    const runs = Array.isArray(out.experimentRuns) ? (out.experimentRuns as ExperimentRunRecord[]) : [];
    return runs.find((r) => r.status === 'completed') ?? null;
  }, [expAgent]);

  const agentDurationData = useMemo(
    () =>
      SEVEN_AGENTS.map((def) => {
        const a = agents.find((x) => x.agentId === def.id);
        return {
          name: def.shortName,
          seconds: Number(((a?.durationMs ?? 0) / 1000).toFixed(2)),
          status: a?.status ?? 'waiting',
        };
      }),
    [agents]
  );

  const experimentChartData = useMemo<Array<Record<string, string | number>>>(() => {
    if (!latestExperimentRun) return [];
    if (latestExperimentRun.regressionResult) {
      return latestExperimentRun.regressionResult.models.map((m) => ({
        name: m.model.replace(' (25 trees)', '').replace(' Regression', ''),
        'Test R²': Number(m.testR2.toFixed(3)),
        'Train R²': Number(m.trainR2.toFixed(3)),
      }));
    }
    if (latestExperimentRun.classificationModels) {
      return latestExperimentRun.classificationModels.map((m) => ({
        name: m.model.replace(' (L2)', ''),
        'ROC-AUC': Number(m.rocAuc.toFixed(3)),
        'F1-score': Number(m.f1.toFixed(3)),
        Accuracy: Number(m.accuracy.toFixed(3)),
      }));
    }
    return [];
  }, [latestExperimentRun]);

  const correlationChartData = useMemo(() => {
    if (!primaryAnalysis?.correlations?.length) return [];
    return primaryAnalysis.correlations.slice(0, 6).map((c) => ({
      pair: `${c.colX} × ${c.colY}`.slice(0, 20),
      r: Number(c.r.toFixed(3)),
    }));
  }, [primaryAnalysis]);

  const filteredProjects = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    return projects.filter((p) => {
      if (q && !`${p.title} ${p.domain} ${p.reportTitle}`.toLowerCase().includes(q)) return false;
      const hasMd = Boolean(p.reportMarkdown?.trim());
      if (libFilter === 'approved') return p.humanApproved;
      if (libFilter === 'pending') return hasMd && !p.humanApproved;
      if (libFilter === 'completed') return p.status === 'completed' || p.humanApproved;
      if (libFilter === 'draft') return !hasMd;
      return true;
    });
  }, [projects, libSearch, libFilter]);

  const wordCount = useMemo(
    () => (markdown.trim() ? markdown.trim().split(/\s+/).length : 0),
    [markdown]
  );

  const handleSelectTemplate = (id: ReportTemplateId) => {
    setTemplate(id);
    const tpl = REPORT_TEMPLATES.find((t) => t.id === id);
    if (tpl) setCitationStyle(tpl.citationStyle);
  };

  const handleCompileFromAgents = () => {
    const compiled = compileStructuredReport({
      project: { ...project, reportTitle: title || project.title },
      agents,
      documents,
      auditLogs,
      primaryAnalysis,
      references: allReferences,
      template,
      citationStyle,
      includeSections,
      authorName,
      institution,
    });
    setMarkdown(compiled);
    setEditorMode('preview');
    setFeedback(
      `Compiled structured ${REPORT_TEMPLATES.find((t) => t.id === template)?.name ?? template} report from 7-agent workspace data.`
    );
  };

  const handleSave = async (approve: boolean, createSnapshot = false) => {
    setSaving(true);
    setFeedback('');
    try {
      await onSaveApproval({
        reportTitle: title.trim() || project.title,
        reportMarkdown: markdown,
        humanNotes: notes,
        approved: approve,
      });

      if (createSnapshot && markdown.trim()) {
        const nextVersion: ReportVersionSnapshot = {
          id: `v_${Date.now().toString(36)}`,
          version: (versions[0]?.version ?? 0) + 1,
          title: title.trim() || project.title,
          template,
          citationStyle,
          createdAt: new Date().toISOString(),
          author: authorName,
          approved: approve,
          wordCount,
          note: versionNote.trim() || (approve ? 'Approved final snapshot' : 'Saved manual draft snapshot'),
          markdown: markdown.slice(0, 65000),
        };
        const nextVersions = [nextVersion, ...versions].slice(0, 10);
        setVersions(nextVersions);
        setVersionNote('');
        await onPersistReportMeta({
          reportVersions: nextVersions,
          customReferences: customRefs,
        });
      }

      setFeedback(
        approve
          ? 'Final report approved and saved.'
          : createSnapshot
            ? 'Report draft and version snapshot saved.'
            : 'Draft changes saved.'
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to save report.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddReference = async () => {
    if (!newRefTitle.trim()) return;
    const item: ReferenceItem = {
      id: `man_${Date.now().toString(36)}`,
      title: newRefTitle.trim(),
      authors: newRefAuthors.trim() || 'Author not specified',
      year: newRefYear.trim() || 'n.d.',
      venue: newRefVenue.trim() || 'Publication pending',
      doi: newRefDoi.trim(),
      url: newRefUrl.trim(),
      verified: Boolean(newRefDoi.trim()),
      sourceType: 'manual',
    };
    const next = [item, ...customRefs];
    setCustomRefs(next);
    setNewRefTitle('');
    setNewRefAuthors('');
    setNewRefVenue('');
    setNewRefDoi('');
    setNewRefUrl('');
    await onPersistReportMeta({ reportVersions: versions, customReferences: next });
    setFeedback(`Added reference "${item.title}".`);
  };

  const handleToggleRefVerified = async (ref: ReferenceItem) => {
    const existsInCustom = customRefs.some((r) => r.id === ref.id);
    const next = existsInCustom
      ? customRefs.map((r) => (r.id === ref.id ? { ...r, verified: !r.verified } : r))
      : [{ ...ref, verified: !ref.verified }, ...customRefs];
    setCustomRefs(next);
    await onPersistReportMeta({ reportVersions: versions, customReferences: next });
  };

  const handleDeleteCustomRef = async (id: string) => {
    const next = customRefs.filter((r) => r.id !== id);
    setCustomRefs(next);
    await onPersistReportMeta({ reportVersions: versions, customReferences: next });
  };

  const handleInsertBibliography = () => {
    if (allReferences.length === 0) return;
    const bibLines = [
      '## References and Citations',
      ...allReferences.map((r, i) => `- ${formatCitation(r, citationStyle, i)}${r.verified ? '' : ' *(verification pending)*'}`),
    ].join('\n');
    const updated = markdown.replace(/##\s*(?:\d+\.\s*)?References[^\n]*[\s\S]*$/i, '').trim();
    setMarkdown(updated ? `${updated}\n\n${bibLines}` : bibLines);
    setActiveTab('builder');
    setFeedback(`Inserted ${allReferences.length} ${citationStyle}-formatted reference(s) into the report.`);
  };

  const handleRestoreVersion = (snap: ReportVersionSnapshot) => {
    setTitle(snap.title);
    setMarkdown(snap.markdown);
    setTemplate(snap.template);
    setCitationStyle(snap.citationStyle);
    setActiveTab('builder');
    setEditorMode('preview');
    setFeedback(`Restored version v${snap.version} (${snap.createdAt.slice(0, 10)}). Save Draft to persist.`);
  };

  const handleDeleteVersion = async (id: string) => {
    const next = versions.filter((v) => v.id !== id);
    setVersions(next);
    await onPersistReportMeta({ reportVersions: next, customReferences: customRefs });
  };

  const handleExport = async (format: 'pdf' | 'docx' | 'md') => {
    if (!markdown.trim()) return;
    setExporting(true);
    try {
      const meta = {
        author: `${authorName}${institution.trim() ? ` · ${institution.trim()}` : ''}`,
        approved: project.humanApproved,
        domain: `${project.domain} · ${citationStyle}`,
      };
      if (format === 'pdf') {
        exportReportPDF(title || project.title, markdown, meta);
        setFeedback(`Exported ${citationStyle} PDF report.`);
      } else if (format === 'docx') {
        await exportReportDOCX(title || project.title, markdown, meta);
        setFeedback(`Exported ${citationStyle} DOCX report.`);
      } else {
        exportReportMarkdown(title || project.title, markdown, meta);
        setFeedback('Exported Markdown report.');
      }
    } finally {
      setExporting(false);
    }
  };

  const tabs: Array<{ id: StudioTab; label: string; meta: string }> = [
    { id: 'builder', label: 'Builder & Preview', meta: `${completedSectionsCount}/12` },
    { id: 'library', label: 'Report Library', meta: `${projects.length}` },
    { id: 'figures', label: 'Charts & Figures', meta: `${[agentDurationData.length > 0, experimentChartData.length > 0, correlationChartData.length > 0].filter(Boolean).length}` },
    { id: 'references', label: 'References', meta: `${allReferences.length}` },
    { id: 'versions', label: 'Version History', meta: `${versions.length}` },
    { id: 'export', label: 'Export Center', meta: citationStyle },
  ];

  const agentAvailability = (key: ReportSectionKey): boolean => {
    const byId = new Map(agents.map((a) => [a.agentId, a]));
    if (key === 'executive_summary') return Boolean(byId.get('lead')?.summary || project.researchQuestion);
    if (key === 'literature_review') return Boolean(byId.get('literature')?.summary);
    if (key === 'hypothesis') return Boolean(byId.get('hypothesis')?.summary || (byId.get('hypothesis')?.outputData?.savedHypotheses as unknown[])?.length);
    if (key === 'experiment_planning') return Boolean(byId.get('experiment')?.summary || latestExperimentRun);
    if (key === 'data_analysis') return Boolean(primaryAnalysis || byId.get('data')?.summary);
    if (key === 'model_evaluation') return Boolean(latestExperimentRun);
    if (key === 'validation') return Boolean(byId.get('critic')?.summary);
    if (key === 'agent_activity') return agents.length > 0;
    if (key === 'research_analytics') return true;
    if (key === 'conclusion_future') return true;
    return allReferences.length > 0;
  };

  return (
    <div className="relative space-y-5">
      {/* Studio Hero Header & Overview KPIs */}
      <div className="relative overflow-hidden rounded-2xl border border-sky-400/20 bg-gradient-to-br from-[#071026]/92 via-[#09142e]/90 to-[#1a0b1e]/90 backdrop-blur-xl">
        <ParticleBackdrop active={generating} />
        <div className="relative z-10 p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 mb-1">
                <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#2563EB] to-[#e11d74] flex items-center justify-center shrink-0 shadow-[0_0_20px_-4px_rgba(56,189,248,0.65)]">
                  <FileText className="w-4 h-4 text-white" />
                </span>
                <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                  Reports Module
                </h1>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
                {project.title} · 12-section scientific report studio · {project.humanApproved ? 'Human Approved' : 'Pending Review'} · {wordCount.toLocaleString()} words · {citationStyle} format
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCompileFromAgents}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-sky-100 bg-sky-500/15 border border-sky-400/35 rounded-lg hover:bg-sky-500/25 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" />
                Compile from 7 Agents
              </button>
              <button
                type="button"
                disabled={generating}
                onClick={onGenerateReport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563EB] to-[#701C3A] rounded-lg hover:opacity-95 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {generating ? 'Writing Report...' : 'AI Write Report'}
              </button>
            </div>
          </div>

          {/* Report Overview KPIs */}
          <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Total Reports', val: reportStats.total, accent: 'text-white' },
              { label: 'Drafts', val: reportStats.drafts, accent: 'text-slate-200' },
              { label: 'Completed', val: reportStats.completed, accent: 'text-sky-300' },
              { label: 'Pending Approval', val: reportStats.pendingApproval, accent: 'text-rose-300' },
            ].map((k) => (
              <div
                key={k.label}
                className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3"
              >
                <p className="text-[11px] text-slate-400">{k.label}</p>
                <p className={`font-mono tabular-nums text-xl font-bold mt-0.5 ${k.accent}`}>
                  {k.val}
                </p>
              </div>
            ))}
          </div>

          {/* 6 Area Tabs */}
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {tabs.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`text-left px-3 py-2 rounded-xl border transition-all cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-[#2563EB]/30 to-[#701C3A]/35 border-sky-400/50 text-white shadow-[0_0_20px_-8px_rgba(56,189,248,0.65)]'
                      : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.07] hover:text-white'
                  }`}
                >
                  <p className="text-xs font-semibold truncate">{t.label}</p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-400 truncate mt-0.5">{t.meta}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-sky-400/30 bg-sky-950/35 px-4 py-2.5 text-xs text-sky-100 flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            className="text-sky-300 hover:text-white text-[11px] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: AI REPORT BUILDER & LIVE PREVIEW */}
      {activeTab === 'builder' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left Rail: Templates, Section Picker & Approval */}
          <aside className="xl:col-span-4 space-y-4">
            <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-4 space-y-3">
              <h2 className="font-display text-sm font-bold text-white">Report Template</h2>
              <div className="grid grid-cols-1 gap-2">
                {REPORT_TEMPLATES.map((tpl) => {
                  const active = template === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleSelectTemplate(tpl.id)}
                      className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                        active
                          ? 'bg-sky-500/15 border-sky-400/50 text-white'
                          : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">{tpl.name}</span>
                        <span className="font-mono text-[10px] text-sky-300">{tpl.citationStyle}</span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{tpl.description}</p>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-white">12-Section Builder</h2>
                <span className="font-mono text-[11px] text-sky-300 tabular-nums">{completedSectionsCount}/12 ready</span>
              </div>
              <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-1">
                {REPORT_SECTIONS.map((sec) => {
                  const checked = includeSections[sec.key];
                  const ready = agentAvailability(sec.key);
                  return (
                    <label
                      key={sec.key}
                      className="flex items-start justify-between gap-2 px-2.5 py-2 rounded-lg bg-white/[0.03] border border-white/5 hover:bg-white/[0.06] cursor-pointer text-xs"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setIncludeSections((prev) => ({ ...prev, [sec.key]: !prev[sec.key] }))
                          }
                          className="mt-0.5 accent-sky-500"
                        />
                        <div className="min-w-0">
                          <p className="text-slate-100 font-medium truncate">
                            {sec.number}. {sec.label}
                          </p>
                          <p className="text-[10px] text-slate-400 truncate">{sec.agentSource}</p>
                        </div>
                      </div>
                      <span className={`font-mono text-[10px] shrink-0 ${ready ? 'text-emerald-300' : 'text-slate-500'}`}>
                        {ready ? 'data' : 'empty'}
                      </span>
                    </label>
                  );
                })}
                <div className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-sky-500/10 border border-sky-400/20 text-xs">
                  <span className="text-sky-200 font-medium">12. Report Export & Download</span>
                  <span className="font-mono text-[10px] text-sky-300">PDF/DOCX</span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCompileFromAgents}
                className="w-full py-2 text-xs font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-blue-600 cursor-pointer"
              >
                Rebuild Report with Selected Sections
              </button>
            </section>

            <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-4 space-y-3">
              <h2 className="font-display text-sm font-bold text-white">Researcher Review Notes</h2>
              <textarea
                rows={4}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Note citation checks, limitations, or approval remarks..."
                className="w-full px-3 py-2 text-xs text-white bg-white/[0.04] border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
              />
              <input
                type="text"
                value={versionNote}
                onChange={(e) => setVersionNote(e.target.value)}
                placeholder="Optional snapshot note (e.g., Added ML table)"
                className="w-full px-3 py-1.5 text-xs text-white bg-white/[0.04] border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(project.humanApproved, true)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-white/[0.08] border border-white/15 rounded-lg hover:bg-white/[0.14] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Version
                </button>
                <button
                  type="button"
                  disabled={saving || !markdown.trim()}
                  onClick={() => handleSave(!project.humanApproved, true)}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg disabled:opacity-50 whitespace-nowrap cursor-pointer ${
                    project.humanApproved
                      ? 'bg-slate-700 text-white hover:bg-slate-600'
                      : 'bg-emerald-600 text-white hover:bg-emerald-700'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  {project.humanApproved ? 'Reopen Draft' : 'Approve Report'}
                </button>
              </div>
            </section>
          </aside>

          {/* Right Panel: Live Preview / Editor */}
          <section className="xl:col-span-8 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl flex flex-col overflow-hidden">
            <div className="p-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 rounded-lg bg-white/[0.05] border border-white/10">
                  <button
                    type="button"
                    onClick={() => setEditorMode('preview')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      editorMode === 'preview' ? 'bg-[#2563EB] text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Live Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorMode('edit')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      editorMode === 'edit' ? 'bg-[#2563EB] text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                </div>
                <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${project.humanApproved ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {project.humanApproved ? <CheckCircle2 className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                  {project.humanApproved ? 'Human Approved' : 'Pending Approval'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exporting || !markdown.trim()}
                  onClick={() => handleExport('pdf')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-[#2563EB] to-[#701C3A] rounded-lg hover:opacity-95 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  PDF
                </button>
                <button
                  type="button"
                  disabled={exporting || !markdown.trim()}
                  onClick={() => handleExport('docx')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-white/[0.08] border border-white/15 rounded-lg hover:bg-white/[0.14] disabled:opacity-45 whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  DOCX
                </button>
                <button
                  type="button"
                  disabled={exporting || !markdown.trim()}
                  onClick={() => handleExport('md')}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] border border-white/10 rounded-lg hover:bg-white/[0.1] disabled:opacity-45 whitespace-nowrap cursor-pointer"
                >
                  MD
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  title="Print Preview"
                  className="p-1.5 text-slate-300 hover:text-white bg-white/[0.05] border border-white/10 rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="p-5 sm:p-6 flex-1 overflow-y-auto max-h-[760px]">
              {!markdown.trim() && editorMode === 'preview' ? (
                <div className="py-16 text-center space-y-4">
                  <FileText className="w-10 h-10 text-sky-400 mx-auto opacity-75" />
                  <div>
                    <h3 className="font-display text-lg font-bold text-white">No report draft compiled yet</h3>
                    <p className="text-xs text-slate-400 max-w-md mx-auto mt-1">
                      Compile all 12 sections instantly from your 7 agents and real experiment runs, or invoke the AI Scientific Writing Agent to draft narrative prose.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={handleCompileFromAgents}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-blue-600 cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Compile from 7 Agents
                    </button>
                    <button
                      type="button"
                      disabled={generating}
                      onClick={onGenerateReport}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-sky-200 bg-sky-500/15 border border-sky-400/30 rounded-lg hover:bg-sky-500/25 disabled:opacity-50 cursor-pointer"
                    >
                      {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      Generate with AI Writer
                    </button>
                  </div>
                </div>
              ) : editorMode === 'edit' ? (
                <div className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-300 mb-1">Report Title</label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-semibold text-white bg-white/[0.05] border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-300 mb-1">Markdown Document</label>
                    <textarea
                      rows={24}
                      value={markdown}
                      onChange={(e) => setMarkdown(e.target.value)}
                      className="w-full px-3 py-2.5 text-xs font-mono text-slate-100 leading-relaxed bg-black/40 border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
                    />
                  </div>
                </div>
              ) : (
                <article className="text-sm text-slate-200 leading-relaxed space-y-4 [&_h1]:font-display [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:text-white [&_h1]:mb-2 [&_h2]:font-display [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-sky-300 [&_h2]:pt-4 [&_h2]:border-t [&_h2]:border-white/10 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-white [&_h3]:pt-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-1 [&_blockquote]:bg-sky-950/35 [&_blockquote]:border [&_blockquote]:border-sky-400/25 [&_blockquote]:rounded-xl [&_blockquote]:px-4 [&_blockquote]:py-2.5 [&_blockquote]:text-xs [&_blockquote]:text-sky-100 [&_table]:w-full [&_table]:text-xs [&_table]:font-mono [&_table]:border-collapse [&_th]:text-left [&_th]:px-2.5 [&_th]:py-2 [&_th]:bg-white/[0.06] [&_th]:text-slate-200 [&_th]:border [&_th]:border-white/10 [&_td]:px-2.5 [&_td]:py-1.5 [&_td]:border [&_td]:border-white/10 [&_strong]:text-white [&_a]:text-sky-300 [&_a]:underline">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
                </article>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: REPORT LIBRARY */}
      {activeTab === 'library' && (
        <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-sky-400" />
                Report Library
              </h2>
              <p className="text-xs text-slate-400">Browse, search, and open generated reports across all research projects.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={libSearch}
                  onChange={(e) => setLibSearch(e.target.value)}
                  placeholder="Search reports..."
                  className="pl-8 pr-3 py-1.5 text-xs text-white bg-white/[0.06] border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
                />
              </div>
              <select
                value={libFilter}
                onChange={(e) => setLibFilter(e.target.value as typeof libFilter)}
                className="px-2.5 py-1.5 text-xs text-white bg-white/[0.06] border border-white/15 rounded-lg"
              >
                <option value="all" className="text-slate-900">All statuses</option>
                <option value="approved" className="text-slate-900">Approved</option>
                <option value="pending" className="text-slate-900">Pending Approval</option>
                <option value="completed" className="text-slate-900">Completed</option>
                <option value="draft" className="text-slate-900">No draft yet</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredProjects.map((p) => {
              const isCurrent = p.projectId === project.projectId;
              const words = p.reportMarkdown?.trim() ? p.reportMarkdown.trim().split(/\s+/).length : 0;
              return (
                <div
                  key={p.projectId}
                  className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                    isCurrent ? 'bg-sky-500/12 border-sky-400/45' : 'bg-white/[0.03] border-white/10'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <p className="text-sm font-semibold text-white leading-snug line-clamp-2">
                        {p.reportTitle || p.title}
                      </p>
                      <span className={`font-mono text-[10px] shrink-0 ${p.humanApproved ? 'text-emerald-300' : words > 0 ? 'text-amber-300' : 'text-slate-500'}`}>
                        {p.humanApproved ? 'approved' : words > 0 ? 'pending' : 'draft'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {p.domain} · {words.toLocaleString()} words · rev {p.revisionCount}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectProject(p.projectId);
                      setActiveTab('builder');
                    }}
                    className="w-full py-1.5 text-xs font-semibold text-sky-100 bg-white/[0.06] border border-white/15 rounded-lg hover:bg-sky-500/20 cursor-pointer"
                  >
                    {isCurrent ? 'Open in Builder' : 'Switch & Open Report'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 3: CHARTS & FIGURES */}
      {activeTab === 'figures' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-3">
            <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-sky-400" />
              Figure 1 · Seven-Agent Execution Duration (seconds)
            </h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={agentDurationData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                  <XAxis dataKey="name" tick={{ fill: '#cbd5e1', fontSize: 10 }} />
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
                  <Bar dataKey="seconds" fill="#38bdf8" radius={[6, 6, 0, 0]}>
                    {agentDurationData.map((d, i) => (
                      <Cell key={i} fill={d.status === 'failed' ? '#f43f5e' : '#38bdf8'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-[11px] text-slate-400">
              Caption: Recorded runtime of each specialized agent in "{project.title}".
            </p>
          </section>

          <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-3">
            <h2 className="font-display text-sm font-bold text-white">
              Figure 2 · Latest Completed Experiment Model Comparison
            </h2>
            {experimentChartData.length === 0 ? (
              <div className="h-64 flex items-center justify-center text-center text-xs text-slate-400 border border-dashed border-white/10 rounded-xl px-6">
                No completed hold-out experiment run yet. Execute a run in Experiment Planner to auto-populate real model charts.
              </div>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={experimentChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="name" tick={{ fill: '#cbd5e1', fontSize: 10 }} />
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
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    {latestExperimentRun?.mode === 'regression' ? (
                      <>
                        <Bar dataKey="Test R²" fill="#38bdf8" radius={[6, 6, 0, 0]} />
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
            <p className="text-[11px] text-slate-400">
              {latestExperimentRun
                ? `Caption: Measured test metrics from "${latestExperimentRun.title}" (${latestExperimentRun.datasetName}).`
                : 'Caption: Populates automatically from real completed runs.'}
            </p>
          </section>

          {correlationChartData.length > 0 && (
            <section className="lg:col-span-2 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-3">
              <h2 className="font-display text-sm font-bold text-white">
                Figure 3 · Top Pearson Correlations (r)
              </h2>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={correlationChartData} layout="vertical" margin={{ left: 40 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis type="number" domain={[-1, 1]} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis dataKey="pair" type="category" width={130} tick={{ fill: '#cbd5e1', fontSize: 10 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#071026',
                        border: '1px solid rgba(56,189,248,0.35)',
                        borderRadius: '10px',
                        fontSize: '11px',
                        color: '#f8fafc',
                      }}
                    />
                    <Bar dataKey="r" radius={[0, 6, 6, 0]}>
                      {correlationChartData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.r >= 0 ? '#38bdf8' : '#e11d74'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 4: REFERENCE MANAGER */}
      {activeTab === 'references' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <BookMarked className="w-4 h-4 text-sky-400" />
              Add Manual Citation
            </h2>
            <p className="text-xs text-slate-400">Add peer-reviewed papers with DOI links to avoid unverified references.</p>
            <div className="space-y-2.5 text-xs">
              <input
                type="text"
                value={newRefTitle}
                onChange={(e) => setNewRefTitle(e.target.value)}
                placeholder="Paper title *"
                className="w-full px-3 py-2 text-white bg-white/[0.05] border border-white/15 rounded-lg"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newRefAuthors}
                  onChange={(e) => setNewRefAuthors(e.target.value)}
                  placeholder="Authors"
                  className="col-span-2 px-3 py-2 text-white bg-white/[0.05] border border-white/15 rounded-lg"
                />
                <input
                  type="text"
                  value={newRefYear}
                  onChange={(e) => setNewRefYear(e.target.value)}
                  placeholder="Year"
                  className="px-3 py-2 font-mono text-white bg-white/[0.05] border border-white/15 rounded-lg"
                />
              </div>
              <input
                type="text"
                value={newRefVenue}
                onChange={(e) => setNewRefVenue(e.target.value)}
                placeholder="Journal / Conference"
                className="w-full px-3 py-2 text-white bg-white/[0.05] border border-white/15 rounded-lg"
              />
              <input
                type="text"
                value={newRefDoi}
                onChange={(e) => setNewRefDoi(e.target.value)}
                placeholder="DOI (e.g. 10.1109/...)"
                className="w-full px-3 py-2 font-mono text-white bg-white/[0.05] border border-white/15 rounded-lg"
              />
              <input
                type="text"
                value={newRefUrl}
                onChange={(e) => setNewRefUrl(e.target.value)}
                placeholder="URL (optional)"
                className="w-full px-3 py-2 text-white bg-white/[0.05] border border-white/15 rounded-lg"
              />
              <button
                type="button"
                disabled={!newRefTitle.trim()}
                onClick={handleAddReference}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-blue-600 disabled:opacity-45 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Save Reference
              </button>
            </div>
          </section>

          <section className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-white">
                Bibliography ({allReferences.length})
              </h2>
              <div className="flex items-center gap-2">
                <select
                  value={citationStyle}
                  onChange={(e) => setCitationStyle(e.target.value as CitationStyle)}
                  className="px-2.5 py-1.5 text-xs text-white bg-white/[0.06] border border-white/15 rounded-lg"
                >
                  <option value="IEEE" className="text-slate-900">IEEE</option>
                  <option value="APA" className="text-slate-900">APA 7th</option>
                  <option value="Vancouver" className="text-slate-900">Vancouver</option>
                </select>
                <button
                  type="button"
                  disabled={allReferences.length === 0}
                  onClick={handleInsertBibliography}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-[#2563EB] to-[#701C3A] rounded-lg hover:opacity-95 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                >
                  Insert into Report
                </button>
              </div>
            </div>

            {allReferences.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                No references collected yet. Run Literature Research Agent, upload PDFs, or add a citation manually.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                {allReferences.map((ref, idx) => (
                  <div
                    key={ref.id}
                    className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 space-y-1.5 text-xs"
                  >
                    <p className="text-slate-100 leading-relaxed">{formatCitation(ref, citationStyle, idx)}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-400 font-mono">
                        {ref.sourceType.replace('_', ' ')} · {ref.verified ? 'verified' : 'unverified'}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleRefVerified(ref)}
                          className={`px-2 py-0.5 rounded border cursor-pointer ${
                            ref.verified
                              ? 'border-emerald-400/40 text-emerald-300'
                              : 'border-white/15 text-slate-300 hover:text-white'
                          }`}
                        >
                          {ref.verified ? 'Verified' : 'Mark Verified'}
                        </button>
                        {ref.sourceType === 'manual' && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomRef(ref.id)}
                            aria-label="Delete reference"
                            className="p-1 text-slate-500 hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 5: VERSION HISTORY */}
      {activeTab === 'versions' && (
        <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <History className="w-4 h-4 text-sky-400" />
                Report Version History
              </h2>
              <p className="text-xs text-slate-400">Restore previous snapshots stored in your project (up to 10 versions).</p>
            </div>
            <button
              type="button"
              disabled={saving || !markdown.trim()}
              onClick={() => handleSave(project.humanApproved, true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-blue-600 disabled:opacity-45 whitespace-nowrap cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Save Current Snapshot
            </button>
          </div>

          {versions.length === 0 ? (
            <p className="text-xs text-slate-400 py-10 text-center">
              No saved snapshots yet. Click "Save Version" in the builder to record a restore point.
            </p>
          ) : (
            <div className="space-y-2.5">
              {versions.map((v) => (
                <div
                  key={v.id}
                  className="rounded-xl border border-white/10 bg-white/[0.03] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-sky-300">v{v.version}</span>
                      <p className="text-xs font-semibold text-white truncate">{v.title}</p>
                      <span className={`font-mono text-[10px] ${v.approved ? 'text-emerald-300' : 'text-amber-300'}`}>
                        {v.approved ? 'approved' : 'draft'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                      {v.createdAt.slice(0, 16).replace('T', ' ')} · {v.template} · {v.wordCount} words · {v.note}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRestoreVersion(v)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-sky-100 bg-sky-500/15 border border-sky-400/30 rounded-lg hover:bg-sky-500/25 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteVersion(v.id)}
                      aria-label="Delete version"
                      className="p-1.5 text-slate-500 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 6: EXPORT & COMPLIANCE CENTER */}
      {activeTab === 'export' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-4">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <FileDown className="w-4 h-4 text-sky-400" />
              Export Center (Section 12)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] text-slate-300 mb-1">Report Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 text-white bg-white/[0.05] border border-white/15 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-300 mb-1">Institution / Affiliation</label>
                <input
                  type="text"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  className="w-full px-3 py-2 text-white bg-white/[0.05] border border-white/15 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { fmt: 'pdf' as const, label: 'PDF Document', sub: 'Printable academic report' },
                { fmt: 'docx' as const, label: 'DOCX Document', sub: 'Editable Word report' },
                { fmt: 'md' as const, label: 'Markdown', sub: 'Plain-text source file' },
              ].map((card) => (
                <button
                  key={card.fmt}
                  type="button"
                  disabled={exporting || !markdown.trim()}
                  onClick={() => handleExport(card.fmt)}
                  className="text-left p-4 rounded-xl border border-sky-400/25 bg-white/[0.04] hover:bg-sky-500/15 disabled:opacity-45 transition-colors cursor-pointer"
                >
                  <p className="text-sm font-bold text-white">{card.label}</p>
                  <p className="text-[11px] text-slate-400 mt-1">{card.sub}</p>
                  <p className="text-[11px] font-mono text-sky-300 mt-3 uppercase">Download .{card.fmt}</p>
                </button>
              ))}
            </div>
          </section>

          <section className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Pre-Export Compliance Check
            </h2>
            <ul className="space-y-2 text-xs">
              {[
                { ok: completedSectionsCount >= 10, text: `${completedSectionsCount}/12 sections present in report` },
                { ok: Boolean(latestExperimentRun), text: latestExperimentRun ? 'Includes measured hold-out ML metrics' : 'No completed ML experiment attached (marked as proposed)' },
                { ok: allReferences.some((r) => r.verified), text: `${allReferences.filter((r) => r.verified).length}/${allReferences.length} citations marked verified` },
                { ok: project.humanApproved, text: project.humanApproved ? 'Researcher approval recorded' : 'Pending final researcher approval' },
              ].map((item, i) => (
                <li
                  key={i}
                  className={`flex items-start gap-2 rounded-lg px-3 py-2 border ${
                    item.ok
                      ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-200'
                      : 'bg-amber-500/10 border-amber-400/25 text-amber-200'
                  }`}
                >
                  {item.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" /> : <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
                  <span>{item.text}</span>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-slate-400 leading-relaxed pt-1">
              AI-generated reports never replace peer verification. Review all hypotheses, statistical assumptions, and citations before academic submission.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
