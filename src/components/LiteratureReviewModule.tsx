import { useMemo, useRef, useState } from 'react';
import { loadAIProviderConfig } from '../lib/aiProviders';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  ExternalLink,
  FileSearch,
  FileText,
  FlaskConical,
  GitCompare,
  Hash,
  Loader2,
  Quote,
  Search,
  Sparkles,
  Tag,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CitationStyle,
  LiteraturePaperAnalysis,
  LiteratureSource,
  ResearchDocument,
  ResearchProject,
} from '../types/research';

interface LiteratureReviewModuleProps {
  activeProject: ResearchProject | null;
  documents: ResearchDocument[];
  literatureSources: LiteratureSource[];
  literatureSummary: string;
  defaultCitationStyle: CitationStyle;
  onUploadDocument: (payload: {
    name: string;
    fileType: 'pdf' | 'txt' | 'md' | 'json';
    sizeBytes: number;
    rowCount: number;
    columnNames: string[];
    extractedText: string;
    analysisMap: Record<string, unknown>;
  }) => Promise<ResearchDocument | void>;
  onUpdateDocumentAnalysis: (docId: string, analysisMap: Record<string, unknown>) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
  onRunLiteratureAgent: () => void;
  runningLiteratureAgent: boolean;
  onOpenNewProject: () => void;
  onLoadDemo: () => void;
  onSendToReport?: (markdown: string) => void;
}

type SectionKey =
  | 'upload'
  | 'extraction'
  | 'summaries'
  | 'comparison'
  | 'gaps'
  | 'methodology'
  | 'citations'
  | 'keywords'
  | 'trends'
  | 'report';

const SECTIONS: Array<{ id: SectionKey; order: number; label: string; icon: React.ReactNode }> = [
  { id: 'upload', order: 1, label: 'Paper Upload', icon: <Upload className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'extraction', order: 2, label: 'Metadata Extraction', icon: <FileSearch className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'summaries', order: 3, label: 'AI Summaries', icon: <Sparkles className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'comparison', order: 4, label: 'Comparison', icon: <GitCompare className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'gaps', order: 5, label: 'Research Gaps', icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'methodology', order: 6, label: 'Methodology', icon: <FlaskConical className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'citations', order: 7, label: 'Citations', icon: <Quote className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'keywords', order: 8, label: 'Keywords & Topics', icon: <Tag className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'trends', order: 9, label: 'Research Trends', icon: <TrendingUp className="w-3.5 h-3.5 shrink-0" /> },
  { id: 'report', order: 10, label: 'Review Report', icon: <FileText className="w-3.5 h-3.5 shrink-0" /> },
];

const DARK_TOOLTIP = {
  backgroundColor: 'rgba(10, 18, 40, 0.96)',
  borderColor: 'rgba(56, 189, 248, 0.35)',
  borderRadius: 10,
  color: '#f8fafc',
  fontSize: 12,
};

function getLitAnalysis(doc: ResearchDocument): LiteraturePaperAnalysis | null {
  const map = doc.analysisMap as Record<string, unknown> | undefined;
  const candidate = map?.literatureAnalysis as LiteraturePaperAnalysis | undefined;
  if (candidate && typeof candidate === 'object' && typeof candidate.title === 'string') {
    return candidate;
  }
  return null;
}

function getDocTopic(doc: ResearchDocument): string {
  const lit = getLitAnalysis(doc);
  if (lit?.topic) return lit.topic;
  const map = doc.analysisMap as Record<string, unknown> | undefined;
  if (typeof map?.topic === 'string' && map.topic.trim()) return map.topic.trim();
  return 'General';
}

function formatCitation(
  paper: LiteraturePaperAnalysis,
  style: CitationStyle,
  index: number
): string {
  const authorsStr =
    paper.authors.length > 0 ? paper.authors.join(', ') : 'Author(s) not reported in source';
  const year = paper.year && paper.year !== 'Not reported in source' ? paper.year : 'n.d.';
  const venue = paper.venue && paper.venue !== 'Not reported in source' ? paper.venue : 'Venue not reported';
  const doi =
    paper.doi && paper.doi !== 'Not reported in source'
      ? `https://doi.org/${paper.doi.replace(/^https?:\/\/doi\.org\//i, '')}`
      : '';

  if (style === 'IEEE') {
    return `[${index + 1}] ${authorsStr}, "${paper.title}," *${venue}*, ${year}.${doi ? ` doi: ${paper.doi}.` : ''}`;
  }
  if (style === 'Vancouver') {
    return `${index + 1}. ${authorsStr}. ${paper.title}. ${venue}. ${year}.${doi ? ` Available from: ${doi}` : ''}`;
  }
  return `${authorsStr} (${year}). ${paper.title}. *${venue}*.${doi ? ` ${doi}` : ''}`;
}

function formatBibTeX(paper: LiteraturePaperAnalysis, idx: number): string {
  const firstAuthor = (paper.authors[0] || 'paper').split(/\s+/).pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'paper';
  const yr = (paper.year.match(/\d{4}/) || ['nd'])[0];
  const key = `${firstAuthor}${yr}_${idx + 1}`;
  return `@article{${key},
  title={${paper.title}},
  author={${paper.authors.join(' and ') || 'Not reported in source'}},
  journal={${paper.venue}},
  year={${yr}},${paper.doi && paper.doi !== 'Not reported in source' ? `\n  doi={${paper.doi}},` : ''}
  keywords={${paper.keywords.join(', ')}}
}`;
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read file bytes.'));
    reader.readAsDataURL(file);
  });
}

export function LiteratureReviewModule({
  activeProject,
  documents,
  literatureSources,
  literatureSummary,
  defaultCitationStyle,
  onUploadDocument,
  onUpdateDocumentAnalysis,
  onDeleteDocument,
  onRunLiteratureAgent,
  runningLiteratureAgent,
  onOpenNewProject,
  onLoadDemo,
  onSendToReport,
}: LiteratureReviewModuleProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [section, setSection] = useState<SectionKey>('upload');
  const [topicInput, setTopicInput] = useState('');
  const [topicFilter, setTopicFilter] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [citationStyle, setCitationStyle] = useState<CitationStyle>(defaultCitationStyle);

  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [analyzingDocId, setAnalyzingDocId] = useState<string | null>(null);
  const [analyzingAll, setAnalyzingAll] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [reportDraft, setReportDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Only paper-type documents belong in Literature Review (exclude CSV datasets)
  const papers = useMemo(
    () => documents.filter((d) => d.fileType !== 'csv'),
    [documents]
  );

  const topics = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const p of papers) set.add(getDocTopic(p));
    return Array.from(set);
  }, [papers]);

  const filteredPapers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return papers.filter((p) => {
      if (topicFilter !== 'All' && getDocTopic(p) !== topicFilter) return false;
      if (!q) return true;
      const lit = getLitAnalysis(p);
      return (
        p.name.toLowerCase().includes(q) ||
        (lit?.title ?? '').toLowerCase().includes(q) ||
        (lit?.keywords.join(' ') ?? '').toLowerCase().includes(q) ||
        (lit?.authors.join(' ') ?? '').toLowerCase().includes(q)
      );
    });
  }, [papers, topicFilter, searchTerm]);

  const analyzedPairs = useMemo(
    () =>
      papers
        .map((doc) => ({ doc, lit: getLitAnalysis(doc) }))
        .filter((x): x is { doc: ResearchDocument; lit: LiteraturePaperAnalysis } => x.lit !== null),
    [papers]
  );

  const allGaps = useMemo(() => {
    const items: Array<{ docId: string; paperTitle: string; category: string; description: string; evidenceNote: string }> = [];
    for (const { doc, lit } of analyzedPairs) {
      for (const gap of lit.gaps ?? []) {
        items.push({
          docId: doc.docId,
          paperTitle: lit.title,
          category: gap.category,
          description: gap.description,
          evidenceNote: gap.evidenceNote,
        });
      }
    }
    return items;
  }, [analyzedPairs]);

  const keywordStats = useMemo(() => {
    const freq = new Map<string, { keyword: string; count: number; papers: string[] }>();
    for (const { lit } of analyzedPairs) {
      const seen = new Set<string>();
      for (const kw of lit.keywords) {
        const key = kw.trim().toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const existing = freq.get(key) ?? { keyword: kw.trim(), count: 0, papers: [] };
        existing.count += 1;
        existing.papers.push(lit.title);
        freq.set(key, existing);
      }
    }
    return Array.from(freq.values()).sort((a, b) => b.count - a.count).slice(0, 14);
  }, [analyzedPairs]);

  const algorithmStats = useMemo(() => {
    const freq = new Map<string, number>();
    for (const { lit } of analyzedPairs) {
      for (const alg of lit.algorithms) {
        const clean = alg.trim();
        if (clean) freq.set(clean, (freq.get(clean) ?? 0) + 1);
      }
    }
    return Array.from(freq.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);
  }, [analyzedPairs]);

  const trendData = useMemo(() => {
    const byYear = new Map<string, { year: string; papers: number; methods: Set<string> }>();
    for (const { lit } of analyzedPairs) {
      const match = lit.year.match(/\b(19|20)\d{2}\b/);
      if (!match) continue;
      const yr = match[0];
      const bucket = byYear.get(yr) ?? { year: yr, papers: 0, methods: new Set<string>() };
      bucket.papers += 1;
      for (const a of lit.algorithms) bucket.methods.add(a);
      byYear.set(yr, bucket);
    }
    return Array.from(byYear.values())
      .sort((a, b) => Number(a.year) - Number(b.year))
      .map((b) => ({
        year: b.year,
        papers: b.papers,
        methodsCount: b.methods.size,
      }));
  }, [analyzedPairs]);

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const analyzeSinglePaper = async (doc: ResearchDocument, topicOverride?: string) => {
    if (!doc.extractedText || doc.extractedText.trim().length < 20) {
      setUploadError(`"${doc.name}" does not have enough extracted text to analyze.`);
      return;
    }
    setAnalyzingDocId(doc.docId);
    setUploadError('');
    try {
      const providerCfg = loadAIProviderConfig();
      const resp = await fetch('/api/literature/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: doc.name,
          extractedText: doc.extractedText.slice(0, 140000),
          topic: topicOverride || getDocTopic(doc),
          aiProvider: providerCfg.provider,
          aiModel: providerCfg.model,
        }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'Literature analysis failed.');
      await onUpdateDocumentAnalysis(doc.docId, {
        ...(doc.analysisMap as Record<string, unknown>),
        topic: topicOverride || getDocTopic(doc),
        literatureAnalysis: json.analysis,
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to analyze paper.');
    } finally {
      setAnalyzingDocId(null);
    }
  };

  const handleAnalyzeAll = async () => {
    const pending = papers.filter((p) => !getLitAnalysis(p));
    const targets = pending.length > 0 ? pending : papers;
    if (targets.length === 0) return;
    setAnalyzingAll(true);
    setUploadError('');
    for (let i = 0; i < targets.length; i++) {
      setUploadStatus(`Analyzing paper ${i + 1} of ${targets.length}: ${targets[i].name}...`);
      await analyzeSinglePaper(targets[i]);
    }
    setUploadStatus(`Completed AI extraction for ${targets.length} paper(s).`);
    setAnalyzingAll(false);
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0 || !activeProject) return;
    setUploading(true);
    setUploadError('');
    const chosenTopic = topicInput.trim() || 'General';
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const lower = file.name.toLowerCase();
        if (file.size > 15 * 1024 * 1024) {
          throw new Error(`"${file.name}" exceeds the 15 MB per-paper upload limit.`);
        }
        setUploadStatus(`Extracting (${i + 1}/${files.length}): ${file.name}...`);
        let fileType: 'pdf' | 'txt' | 'md' | 'json' = 'txt';
        let extractedText = '';

        if (lower.endsWith('.pdf')) {
          fileType = 'pdf';
          const base64Data = await fileToBase64(file);
          const resp = await fetch('/api/document/extract', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileName: file.name, base64Data }),
          });
          const data = await resp.json();
          if (!resp.ok) throw new Error(data.error || `Failed to extract PDF: ${file.name}`);
          extractedText = String(data.extractedText || '');
        } else if (lower.endsWith('.md')) {
          fileType = 'md';
          extractedText = await file.text();
        } else if (lower.endsWith('.json')) {
          fileType = 'json';
          extractedText = await file.text();
        } else {
          fileType = 'txt';
          extractedText = await file.text();
        }

        const savedDoc = await onUploadDocument({
          name: file.name.slice(0, 200),
          fileType,
          sizeBytes: file.size,
          rowCount: 0,
          columnNames: [],
          extractedText: extractedText.slice(0, 175000),
          analysisMap: { topic: chosenTopic },
        });

        if (savedDoc && extractedText.trim().length >= 20) {
          setUploadStatus(`Running AI metadata & summary extraction for ${file.name}...`);
          await analyzeSinglePaper(savedDoc, chosenTopic);
        }
      }
      setUploadStatus(`Uploaded and processed ${files.length} paper(s) under "${chosenTopic}".`);
      setTopicInput('');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
      setUploadStatus('');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const toggleVerifyRef = async (doc: ResearchDocument, lit: LiteraturePaperAnalysis) => {
    await onUpdateDocumentAnalysis(doc.docId, {
      ...(doc.analysisMap as Record<string, unknown>),
      literatureAnalysis: {
        ...lit,
        verifiedReference: !lit.verifiedReference,
      },
    });
  };

  const generateReviewReport = () => {
    const title = activeProject ? `${activeProject.title} — Literature Review` : 'Literature Review Report';
    const lines: string[] = [
      `# ${title}`,
      '',
      `> Note: AI-extracted summaries and potential research gaps must be verified by the researcher against original publications and broader literature before formal submission.`,
      '',
      '## 1. Core Literature Review Questions',
      '',
      '### What research has already been done?',
      `This review analyzes **${analyzedPairs.length}** uploaded paper(s)${
        literatureSources.length > 0 ? ` and **${literatureSources.length}** grounded web literature source(s)` : ''
      }.`,
      '',
      '### What did previous researchers discover?',
      analyzedPairs.length > 0
        ? analyzedPairs.map(({ lit }) => `- **${lit.title}** (${lit.year}): ${lit.resultsSummary}`).join('\n')
        : literatureSummary || 'No papers analyzed yet.',
      '',
      '### What problems or gaps still need to be researched?',
      allGaps.length > 0
        ? allGaps
            .map((g) => `- **[${g.category}]** ${g.description} *(Source: ${g.paperTitle}${g.evidenceNote ? ` — ${g.evidenceNote}` : ''})*`)
            .join('\n')
        : 'Potential gaps have not yet been extracted from uploaded papers. Verify any candidate gap against wider literature.',
      '',
      '## 2. Structured Paper Summaries',
      '',
    ];

    for (const { lit } of analyzedPairs) {
      lines.push(`### ${lit.title} (${lit.year})`);
      lines.push(`- **Authors:** ${lit.authors.join(', ') || 'Not reported in source'}`);
      lines.push(`- **Venue:** ${lit.venue}`);
      lines.push(`- **DOI:** ${lit.doi}`);
      lines.push(`- **Objectives:** ${lit.objectives}`);
      lines.push(`- **Methods:** ${lit.methodsSummary}`);
      lines.push(`- **Dataset:** ${lit.datasetSummary}`);
      lines.push(`- **Results:** ${lit.resultsSummary}`);
      lines.push(`- **Conclusions:** ${lit.conclusions}`);
      lines.push('');
    }

    if (analyzedPairs.length > 0) {
      lines.push('## 3. Comparative Matrix');
      lines.push('');
      lines.push('| Paper | Year | Algorithms | Datasets | Reported Performance | Limitations |');
      lines.push('| --- | --- | --- | --- | --- | --- |');
      for (const { lit } of analyzedPairs) {
        lines.push(
          `| ${lit.title.replace(/\|/g, '/')} | ${lit.year} | ${lit.algorithms.join(', ') || '—'} | ${lit.datasetSummary.replace(/\|/g, '/').slice(0, 80)} | ${lit.reportedPerformance.replace(/\|/g, '/').slice(0, 80)} | ${lit.limitations.replace(/\|/g, '/').slice(0, 80)} |`
        );
      }
      lines.push('');
    }

    if (keywordStats.length > 0) {
      lines.push('## 4. Frequent Keywords & Themes');
      lines.push('');
      lines.push(keywordStats.map((k) => `- **${k.keyword}** (${k.count} paper${k.count === 1 ? '' : 's'})`).join('\n'));
      lines.push('');
    }

    lines.push(`## 5. References (${citationStyle})`);
    lines.push('');
    if (analyzedPairs.length === 0 && literatureSources.length === 0) {
      lines.push('No references recorded yet.');
    } else {
      analyzedPairs.forEach(({ lit }, idx) => {
        lines.push(
          `- ${formatCitation(lit, citationStyle, idx)} [${lit.verifiedReference ? 'Verified by researcher' : 'Needs source verification'}]`
        );
      });
      literatureSources.forEach((src, idx) => {
        lines.push(
          `- [${idx + 1}] ${src.authors || 'Author not listed'} (${src.year || 'n.d.'}). ${src.title}. ${src.url}`
        );
      });
    }

    const md = lines.join('\n');
    setReportDraft(md);
    setSection('report');
  };

  const verifiedCount = analyzedPairs.filter((x) => x.lit.verifiedReference).length;

  return (
    <div className="space-y-6 text-slate-100 rx-dark-scroll">
      {/* Header Banner */}
      <section className="rx-glass-panel rx-card-enter relative overflow-hidden rounded-2xl p-6 border border-sky-400/25">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-16 w-72 h-72 rounded-full bg-[#2563EB]/25 blur-3xl rx-aurora-blue"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 left-1/3 w-64 h-64 rounded-full bg-[#e11d74]/20 blur-3xl rx-aurora-maroon"
        />
        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="max-w-3xl">
            <div className="flex items-center gap-2 text-xs font-medium text-sky-300 mb-1.5">
              <BookOpen className="w-4 h-4" />
              <span>ResearchX AI · 10-Section Literature Review Module</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
              Literature Review Intelligence
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1.5 leading-relaxed">
              Analyze uploaded PDF papers, extract structured metadata, compare methods and performance, surface potential research gaps, manage verified citations, and track research trends.
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300 mt-3 tabular-nums">
              <span><strong className="text-white">{papers.length}</strong> papers uploaded</span>
              <span className="text-slate-600">·</span>
              <span><strong className="text-sky-300">{analyzedPairs.length}</strong> AI analyzed</span>
              <span className="text-slate-600">·</span>
              <span><strong className="text-rose-300">{allGaps.length}</strong> potential gaps</span>
              <span className="text-slate-600">·</span>
              <span><strong className="text-emerald-300">{verifiedCount}</strong> verified references</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={!activeProject || papers.length === 0 || analyzingAll}
              onClick={handleAnalyzeAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-white/[0.08] border border-sky-400/25 rounded-lg hover:bg-white/[0.14] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {analyzingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-sky-300" />}
              <span>{analyzingAll ? 'Analyzing...' : 'Extract All Papers'}</span>
            </button>
            <button
              type="button"
              disabled={!activeProject || runningLiteratureAgent}
              onClick={onRunLiteratureAgent}
              className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {runningLiteratureAgent ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>{runningLiteratureAgent ? 'Searching Web...' : 'Run Literature Agent'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* No Active Project Prompt */}
      {!activeProject && (
        <div className="rx-glass-panel rounded-2xl p-8 text-center border border-amber-400/30">
          <BookOpen className="w-8 h-8 text-sky-300 mx-auto mb-2.5" />
          <h2 className="font-display text-base font-bold text-white">
            Select or create a project to save uploaded papers
          </h2>
          <p className="text-xs text-slate-300 max-w-md mx-auto mt-1 mb-4">
            Literature reviews, extracted metadata, citations, and generated reports persist inside your project workspace.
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
              className="px-4 py-2 text-xs font-medium text-white bg-white/[0.08] border border-white/15 rounded-lg hover:bg-white/[0.14] cursor-pointer"
            >
              Create New Project
            </button>
          </div>
        </div>
      )}

      {/* 3 Core Questions Overview Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          {
            q: '1. What research has already been done?',
            a: `${papers.length} uploaded paper(s) and ${literatureSources.length} web-grounded reference(s) indexed in this workspace.`,
          },
          {
            q: '2. What did previous researchers discover?',
            a: analyzedPairs.length > 0
              ? `${analyzedPairs.length} paper(s) summarized across objectives, datasets, methods, results, and conclusions.`
              : 'Upload papers or run the Literature Research Agent to synthesize findings.',
          },
          {
            q: '3. What problems or gaps still need research?',
            a: allGaps.length > 0
              ? `${allGaps.length} potential gap(s) surfaced — always verify against the broader literature.`
              : 'Run AI extraction to highlight candidate limitations and unexplored areas.',
          },
        ].map((card) => (
          <div key={card.q} className="rx-glass-card rounded-xl p-4">
            <p className="font-display text-xs font-bold text-sky-300">{card.q}</p>
            <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">{card.a}</p>
          </div>
        ))}
      </section>

      {/* 10-Section Navigation Bar */}
      <nav
        aria-label="Literature Review Sections"
        className="rx-glass-panel rounded-xl p-2 flex flex-wrap gap-1.5"
      >
        {SECTIONS.map((s) => {
          const active = section === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-[#2563EB] to-[#701C3A] text-white shadow-[0_4px_14px_-4px_rgba(37,99,235,0.7)]'
                  : 'text-slate-300 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <span className="font-mono text-[10px] opacity-75">{s.order}.</span>
              {s.icon}
              <span>{s.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Status / Error Banner */}
      {(uploadStatus || uploadError) && (
        <div className="space-y-2">
          {uploadStatus && (
            <div className="px-4 py-2.5 rounded-xl text-xs bg-sky-500/15 border border-sky-400/30 text-sky-200 flex items-center gap-2">
              {(uploading || analyzingAll) && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
              <span>{uploadStatus}</span>
            </div>
          )}
          {uploadError && (
            <div className="px-4 py-2.5 rounded-xl text-xs bg-[#701C3A]/35 border border-[#e11d74]/45 text-rose-200 flex items-center justify-between gap-2">
              <span>{uploadError}</span>
              <button
                type="button"
                onClick={() => setUploadError('')}
                className="text-rose-100 underline cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}

      {/* SECTION 1: Research Paper Upload */}
      {section === 'upload' && (
        <section className="space-y-5">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleFilesSelected(e.dataTransfer.files);
            }}
            className="rx-glass-panel rounded-2xl p-6 border-2 border-dashed border-sky-400/35 hover:border-[#e11d74]/60 transition-colors"
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  1. Research Paper Upload
                </h2>
                <p className="text-xs text-slate-300 mt-1">
                  Drop multiple PDF, TXT, MD, or JSON research papers here. Page markers are retained during PDF extraction and metadata extraction starts automatically.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <input
                  type="text"
                  value={topicInput}
                  onChange={(e) => setTopicInput(e.target.value)}
                  placeholder="Topic folder (e.g., Diabetes ML)"
                  className="px-3 py-2 text-xs text-white placeholder:text-slate-400 bg-white/[0.06] border border-white/15 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400/40 w-48"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.txt,.md,.json"
                  onChange={(e) => handleFilesSelected(e.target.files)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={!activeProject || uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  <span>{uploading ? 'Processing...' : 'Upload Papers'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Topic Filter & Paper Library */}
          <div className="rx-glass-panel rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {topics.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTopicFilter(t)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                      topicFilter === t
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-white/[0.05] text-slate-300 hover:bg-white/[0.12]'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search papers..."
                  className="pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 bg-white/[0.06] border border-white/15 rounded-lg w-48 focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                />
              </div>
            </div>

            {filteredPapers.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                No papers uploaded yet. Drop PDF or text papers above to begin structured literature analysis.
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {filteredPapers.map((doc) => {
                  const lit = getLitAnalysis(doc);
                  const isBusy = analyzingDocId === doc.docId;
                  return (
                    <li key={doc.docId} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.03]">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {lit ? lit.title : doc.name}
                        </p>
                        <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                          {getDocTopic(doc)} · {doc.fileType.toUpperCase()} · {(doc.sizeBytes / 1024).toFixed(1)} KB
                          {lit ? ` · ${lit.year} · Analyzed` : ' · Pending AI extraction'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => analyzeSinglePaper(doc)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-sky-200 bg-[#2563EB]/25 border border-sky-400/30 rounded-md hover:bg-[#2563EB]/45 disabled:opacity-50 cursor-pointer"
                        >
                          {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                          <span>{lit ? 'Re-analyze' : 'Extract'}</span>
                        </button>
                        {confirmDeleteId === doc.docId ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteDocument(doc.docId);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#e11d74] rounded cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-[11px] text-slate-300 border border-white/20 rounded cursor-pointer"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(doc.docId)}
                            aria-label={`Delete ${doc.name}`}
                            className="p-1.5 text-slate-400 hover:text-rose-300 hover:bg-[#701C3A]/40 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      )}

      {/* SECTION 2: Paper Information Extraction */}
      {section === 'extraction' && (
        <section className="space-y-4">
          <h2 className="font-display text-base font-bold text-white">
            2. Paper Information Extraction
          </h2>
          {analyzedPairs.length === 0 ? (
            <div className="rx-glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">
              Upload and extract at least one paper to inspect Title, Authors, Year, Abstract, Keywords, Venue, and DOI.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {analyzedPairs.map(({ doc, lit }) => (
                <article key={doc.docId} className="rx-glass-panel rounded-2xl p-5 space-y-3">
                  <div>
                    <p className="text-[11px] font-mono text-sky-300">{lit.topic} · {lit.year}</p>
                    <h3 className="font-display text-sm font-bold text-white mt-0.5">{lit.title}</h3>
                  </div>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div>
                      <dt className="text-slate-400">Authors</dt>
                      <dd className="text-slate-200 mt-0.5">{lit.authors.join(', ') || 'Not reported in source'}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Journal / Conference</dt>
                      <dd className="text-slate-200 mt-0.5">{lit.venue}</dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-slate-400">DOI</dt>
                      <dd className="text-sky-300 font-mono text-[11px] mt-0.5 break-all">{lit.doi}</dd>
                    </div>
                  </dl>
                  <div>
                    <p className="text-[11px] font-medium text-slate-400 mb-1">Abstract</p>
                    <p className="text-xs text-slate-300 leading-relaxed">{lit.abstract}</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-400 mb-1">Keywords</p>
                    <p className="text-xs text-rose-200">
                      {lit.keywords.length > 0 ? lit.keywords.join(' · ') : 'Not reported in source'}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SECTION 3: AI Paper Summarization */}
      {section === 'summaries' && (
        <section className="space-y-4">
          <h2 className="font-display text-base font-bold text-white">3. AI Paper Summarization</h2>
          {analyzedPairs.length === 0 ? (
            <div className="rx-glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">
              No AI summaries yet. Upload papers in Section 1 to generate structured objective, method, dataset, results, and conclusion summaries.
            </div>
          ) : (
            <div className="space-y-4">
              {analyzedPairs.map(({ doc, lit }) => (
                <article key={doc.docId} className="rx-glass-panel rounded-2xl p-5">
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div>
                      <h3 className="font-display text-sm font-bold text-white">{lit.title}</h3>
                      <p className="text-[11px] text-slate-400 mt-0.5">{lit.authors.join(', ') || 'Authors not reported'} · {lit.year}</p>
                    </div>
                    <span className="text-[11px] font-mono text-sky-300 shrink-0">{lit.topic}</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                    <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                      <p className="font-semibold text-sky-300 mb-1">Research Objectives</p>
                      <p className="text-slate-300 leading-relaxed">{lit.objectives}</p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                      <p className="font-semibold text-sky-300 mb-1">Methods Used</p>
                      <p className="text-slate-300 leading-relaxed">{lit.methodsSummary}</p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                      <p className="font-semibold text-sky-300 mb-1">Dataset Used</p>
                      <p className="text-slate-300 leading-relaxed">{lit.datasetSummary}</p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.08] md:col-span-2">
                      <p className="font-semibold text-emerald-300 mb-1">Results Reported</p>
                      <p className="text-slate-300 leading-relaxed">{lit.resultsSummary}</p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                      <p className="font-semibold text-rose-300 mb-1">Conclusions</p>
                      <p className="text-slate-300 leading-relaxed">{lit.conclusions}</p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SECTION 4: Research Paper Comparison */}
      {section === 'comparison' && (
        <section className="rx-glass-panel rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-white/10">
            <h2 className="font-display text-base font-bold text-white">4. Research Paper Comparison Matrix</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Compare uploaded papers side by side across algorithms, datasets, methods, performance, and stated limitations.
            </p>
          </div>
          {analyzedPairs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              Analyze at least one paper (two or more recommended) to populate the comparison table.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-white/[0.04] border-b border-white/10 text-[11px] text-slate-400">
                    <th className="py-3 px-4">Paper</th>
                    <th className="py-3 px-4">Algorithms</th>
                    <th className="py-3 px-4">Datasets</th>
                    <th className="py-3 px-4">Research Methods</th>
                    <th className="py-3 px-4">Reported Performance</th>
                    <th className="py-3 px-4">Limitations</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {analyzedPairs.map(({ doc, lit }) => (
                    <tr key={doc.docId} className="hover:bg-white/[0.03] align-top">
                      <td className="py-3.5 px-4 min-w-[200px]">
                        <p className="font-semibold text-white">{lit.title}</p>
                        <p className="text-[11px] text-sky-300 mt-0.5">{lit.year}</p>
                      </td>
                      <td className="py-3.5 px-4 text-slate-300 min-w-[140px]">
                        {lit.algorithms.length > 0 ? lit.algorithms.join(', ') : 'Not reported'}
                      </td>
                      <td className="py-3.5 px-4 text-slate-300 min-w-[160px]">{lit.datasetSummary}</td>
                      <td className="py-3.5 px-4 text-slate-300 min-w-[180px]">{lit.methodsSummary}</td>
                      <td className="py-3.5 px-4 text-emerald-300 min-w-[160px]">{lit.reportedPerformance}</td>
                      <td className="py-3.5 px-4 text-rose-200 min-w-[180px]">{lit.limitations}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* SECTION 5: Research Gap Identification */}
      {section === 'gaps' && (
        <section className="space-y-4">
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-400/35 flex items-start gap-2.5 text-xs text-amber-100">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Researcher Verification Required: AI-identified gaps represent <strong>potential unexplored areas</strong> based solely on the uploaded papers. Do not treat any gap as proven without checking the broader scientific literature.
            </p>
          </div>
          {allGaps.length === 0 ? (
            <div className="rx-glass-panel rounded-2xl p-8 text-center text-xs text-slate-400">
              No potential research gaps extracted yet. Upload and analyze papers to highlight dataset, generalization, comparison, and methodological gaps.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {allGaps.map((g, idx) => (
                <article key={`${g.docId}-${idx}`} className="rx-glass-card rounded-2xl p-5">
                  <p className="text-[11px] font-mono text-rose-300 mb-1">{g.category}</p>
                  <p className="text-sm font-semibold text-white leading-snug">{g.description}</p>
                  <p className="text-xs text-slate-300 mt-2 leading-relaxed">{g.evidenceNote}</p>
                  <p className="text-[11px] text-sky-300/90 mt-3 pt-2.5 border-t border-white/10">
                    Source: {g.paperTitle}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SECTION 6: Methodology Analysis */}
      {section === 'methodology' && (
        <section className="space-y-5">
          <div className="rx-glass-panel rounded-2xl p-5">
            <h2 className="font-display text-base font-bold text-white mb-1">6. Methodology &amp; Algorithm Analysis</h2>
            <p className="text-xs text-slate-400 mb-4">
              Algorithms, experimental setups, and evaluation metrics detected across analyzed papers.
            </p>
            {algorithmStats.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No algorithms extracted yet.</p>
            ) : (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={algorithmStats} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <Tooltip contentStyle={DARK_TOOLTIP} />
                    <Bar dataKey="count" name="Papers Using" radius={[6, 6, 0, 0]}>
                      {algorithmStats.map((entry, idx) => (
                        <Cell key={entry.name} fill={idx % 2 === 0 ? '#2563EB' : '#e11d74'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {analyzedPairs.map(({ doc, lit }) => (
              <article key={doc.docId} className="rx-glass-panel rounded-2xl p-5 space-y-2.5 text-xs">
                <h3 className="font-display text-sm font-bold text-white">{lit.title}</h3>
                <div>
                  <span className="text-slate-400">Experimental Setup:</span>
                  <p className="text-slate-200 mt-0.5 leading-relaxed">{lit.experimentalSetup}</p>
                </div>
                <div>
                  <span className="text-slate-400">Evaluation Metrics:</span>
                  <p className="text-sky-300 mt-0.5">
                    {lit.evaluationMetrics.length > 0 ? lit.evaluationMetrics.join(' · ') : 'Not reported in source'}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* SECTION 7: Citation and Reference Management */}
      {section === 'citations' && (
        <section className="rx-glass-panel rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-white">7. Citation &amp; Reference Management</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Format citations, verify against original sources, and export references as TXT or BibTeX.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(['APA', 'IEEE', 'Vancouver'] as CitationStyle[]).map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => setCitationStyle(style)}
                  className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    citationStyle === style
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-white/[0.06] text-slate-300 hover:bg-white/[0.12]'
                  }`}
                >
                  {style}
                </button>
              ))}
              {analyzedPairs.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const content = analyzedPairs
                        .map(({ lit }, idx) => formatCitation(lit, citationStyle, idx))
                        .join('\n\n');
                      downloadTextFile(`references_${citationStyle.toLowerCase()}.txt`, content);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-200 bg-white/[0.06] border border-sky-400/25 rounded-md hover:bg-white/[0.12] cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    TXT
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const bib = analyzedPairs
                        .map(({ lit }, idx) => formatBibTeX(lit, idx))
                        .join('\n\n');
                      downloadTextFile('references.bib', bib);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-200 bg-white/[0.06] border border-[#e11d74]/30 rounded-md hover:bg-white/[0.12] cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    BibTeX
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {analyzedPairs.length === 0 && literatureSources.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No references saved yet. Upload papers or run the Literature Research Agent.
              </div>
            ) : (
              <>
                {analyzedPairs.map(({ doc, lit }, idx) => {
                  const formatted = formatCitation(lit, citationStyle, idx);
                  return (
                    <div key={doc.docId} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs text-slate-200 leading-relaxed">{formatted.replace(/\*/g, '')}</p>
                        {lit.doi && lit.doi !== 'Not reported in source' && (
                          <p className="text-[11px] font-mono text-sky-300 mt-1">DOI: {lit.doi}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => toggleVerifyRef(doc, lit)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer ${
                            lit.verifiedReference
                              ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                              : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          {lit.verifiedReference ? 'Verified' : 'Verify Source'}
                        </button>
                        <button
                          type="button"
                          onClick={() => copyText(doc.docId, formatted.replace(/\*/g, ''))}
                          className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded cursor-pointer"
                          title="Copy citation"
                        >
                          {copiedId === doc.docId ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
                {literatureSources.map((src, idx) => (
                  <div key={`${src.url}-${idx}`} className="p-4 flex items-start justify-between gap-3 bg-white/[0.015]">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-white">{src.title}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {src.authors || 'Author not listed'} · {src.year || 'n.d.'} · Grounded Web Source
                      </p>
                    </div>
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:underline shrink-0"
                    >
                      <span>Open</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                ))}
              </>
            )}
          </div>
        </section>
      )}

      {/* SECTION 8: Keyword and Topic Analysis */}
      {section === 'keywords' && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rx-glass-panel rounded-2xl p-5">
            <h2 className="font-display text-base font-bold text-white mb-1 flex items-center gap-2">
              <Hash className="w-4 h-4 text-sky-400" />
              <span>8. Top Keyword Frequency</span>
            </h2>
            <p className="text-xs text-slate-400 mb-4">Most frequent research terms across analyzed papers</p>
            {keywordStats.length === 0 ? (
              <div className="h-60 flex items-center justify-center text-xs text-slate-400">
                Analyze uploaded papers to view keyword distributions.
              </div>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={keywordStats.slice(0, 10)} layout="vertical" margin={{ top: 4, right: 16, left: 20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <YAxis dataKey="keyword" type="category" width={110} tick={{ fontSize: 11, fill: '#cbd5e1' }} />
                    <Tooltip contentStyle={DARK_TOOLTIP} />
                    <Bar dataKey="count" name="Papers" radius={[0, 6, 6, 0]}>
                      {keywordStats.slice(0, 10).map((entry, idx) => (
                        <Cell key={entry.keyword} fill={idx % 2 === 0 ? '#38BDF8' : '#e11d74'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="rx-glass-panel rounded-2xl p-5">
            <h2 className="font-display text-base font-bold text-white mb-1">Topic &amp; Keyword Relationships</h2>
            <p className="text-xs text-slate-400 mb-4">Shared keywords connecting multiple uploaded papers</p>
            {keywordStats.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">No shared keyword overlaps yet.</p>
            ) : (
              <ul className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {keywordStats.map((k) => (
                  <li key={k.keyword} className="p-3 rounded-xl bg-white/[0.04] border border-white/[0.08]">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-white">{k.keyword}</span>
                      <span className="font-mono text-sky-300 tabular-nums">
                        {k.count} paper{k.count === 1 ? '' : 's'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 line-clamp-1">{k.papers.join(' · ')}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {/* SECTION 9: Research Trends */}
      {section === 'trends' && (
        <section className="rx-glass-panel rounded-2xl p-6">
          <div className="mb-4">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#e11d74]" />
              <span>9. Research Trends Over Publication Years</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Publication count and distinct methods extracted strictly from your analyzed papers.
            </p>
          </div>
          {trendData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-xs text-slate-400">
              No publication years extracted yet. Upload and analyze papers with reported publication dates to chart trends.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                  <XAxis dataKey="year" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <Tooltip contentStyle={DARK_TOOLTIP} />
                  <Line type="monotone" dataKey="papers" name="Papers" stroke="#38BDF8" strokeWidth={2.5} dot={{ r: 4 }} />
                  <Line type="monotone" dataKey="methodsCount" name="Distinct Methods" stroke="#e11d74" strokeWidth={2.5} dot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      )}

      {/* SECTION 10: Literature Review Report */}
      {section === 'report' && (
        <section className="rx-glass-panel rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-white">10. Structured Literature Review Report</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Compiles answers to the 3 core questions, summaries, comparison table, potential gaps, and verified references.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={generateReviewReport}
                className="rx-neon-btn inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Generate Report</span>
              </button>
              {reportDraft && (
                <>
                  <button
                    type="button"
                    onClick={() => copyText('lit-report', reportDraft)}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-200 bg-white/[0.06] border border-white/15 rounded-lg hover:bg-white/[0.12] cursor-pointer"
                  >
                    {copiedId === 'lit-report' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTextFile('literature_review_report.md', reportDraft, 'text/markdown;charset=utf-8')}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-sky-200 bg-white/[0.06] border border-sky-400/25 rounded-lg hover:bg-white/[0.12] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download .md
                  </button>
                  {onSendToReport && (
                    <button
                      type="button"
                      onClick={() => onSendToReport(reportDraft)}
                      className="px-3 py-2 text-xs font-medium text-rose-200 bg-[#701C3A]/45 border border-[#e11d74]/35 rounded-lg hover:bg-[#701C3A]/70 cursor-pointer"
                    >
                      Open in Reports
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {!reportDraft ? (
            <div className="p-10 text-center text-xs text-slate-400">
              Click <strong className="text-white">Generate Report</strong> to compile all analyzed papers, comparisons, potential gaps, and formatted references into a structured Markdown review.
            </div>
          ) : (
            <div className="p-6 max-h-[600px] overflow-y-auto prose prose-invert prose-sm max-w-none prose-headings:font-display prose-a:text-sky-300 prose-table:text-xs prose-th:text-sky-200 prose-td:text-slate-200">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{reportDraft}</ReactMarkdown>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
