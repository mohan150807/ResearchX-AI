import { useEffect, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { loadAIProviderConfig } from '../lib/aiProviders';
import {
  Archive,
  BarChart3,
  Bot,
  CheckCircle2,
  Database,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  History,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DatasetAnalysis,
  ResearchDocument,
  WorkspaceTab,
} from '../types/research';
import { analyzeCSVText } from '../lib/statsEngine';
import { DEMO_PROJECT_TEMPLATE, generateDemoStudentCSV } from '../lib/demoDataset';
import {
  buildLocalTextSummary,
  computeDocumentAnalytics,
  DOC_FOLDERS,
  DocFolder,
  DocMetadata,
  DocPermission,
  filterDocuments,
  formatBytes,
  getDocMetadata,
  mergeDocMetadata,
  SUGGESTED_TAGS,
  validateUploadFile,
} from '../lib/documentManagerEngine';
import { ParticleBackdrop } from './ParticleBackdrop';

interface DocumentManagerProps {
  projectTitle: string;
  documents: ResearchDocument[];
  targetVariable: string;
  predictorVariables: string[];
  onUploadDocument: (payload: {
    name: string;
    fileType: 'csv' | 'pdf' | 'txt' | 'md' | 'json';
    sizeBytes: number;
    rowCount: number;
    columnNames: string[];
    extractedText: string;
    analysisMap: Record<string, unknown>;
  }) => Promise<void>;
  onUpdateDocumentAnalysis: (
    docId: string,
    analysisMap: Record<string, unknown>
  ) => Promise<void>;
  onUpdateModelVariables: (
    docId: string,
    target: string,
    predictors: string[],
    analysis: DatasetAnalysis
  ) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
  onNavigate: (tab: WorkspaceTab) => void;
}

type ManagerTab = 'library' | 'preview' | 'versions' | 'archive' | 'analytics';

const AGENT_CONNECTIONS: Array<{ agent: string; usage: string; tab: WorkspaceTab }> = [
  { agent: 'Research Lead', usage: 'Indexes project briefs, folders & milestones', tab: 'agents' },
  { agent: 'Literature Research', usage: 'Reads PDF papers & extracts gaps and citations', tab: 'literature' },
  { agent: 'Data Analysis', usage: 'Processes CSV datasets through deterministic OLS/stats pipeline', tab: 'analytics' },
  { agent: 'Hypothesis Generation', usage: 'Uses extracted paper findings & gaps to draft H₀/H₁', tab: 'hypothesis' },
  { agent: 'Experiment Planning', usage: 'Reads datasets, variables & methodology documents', tab: 'experiment' },
  { agent: 'Validation & Review', usage: 'Cross-checks source evidence & consistency', tab: 'agents' },
  { agent: 'Scientific Writing', usage: 'Compiles verified content into exportable reports', tab: 'reports' },
];

export function DocumentManagerModule({
  projectTitle,
  documents,
  targetVariable,
  predictorVariables,
  onUploadDocument,
  onUpdateDocumentAnalysis,
  onUpdateModelVariables,
  onDeleteDocument,
  onNavigate,
}: DocumentManagerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<ManagerTab>('library');
  const [selectedDocId, setSelectedDocId] = useState<string>(documents[0]?.docId ?? '');
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [processingDocId, setProcessingDocId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  // Search & filter state (Sections 4 & 5)
  const [search, setSearch] = useState('');
  const [folderFilter, setFolderFilter] = useState<DocFolder | 'All' | 'Archived' | 'Trash'>('All');
  const [typeFilter, setTypeFilter] = useState<'all' | ResearchDocument['fileType']>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<'all' | '7d' | '30d' | '90d'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'name' | 'size'>('newest');
  const [summaryMode, setSummaryMode] = useState<'short' | 'detailed' | 'points'>('short');
  const [previewMode, setPreviewMode] = useState<'text' | 'pdf'>('text');
  const [pdfUrls, setPdfUrls] = useState<Record<string, string>>({});
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => {
    return () => {
      Object.values(pdfUrls).forEach((url) => URL.revokeObjectURL(url));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Metadata / Sharing / Versioning inputs
  const [tagInput, setTagInput] = useState('');
  const [collabInput, setCollabInput] = useState('');
  const [versionNote, setVersionNote] = useState('');

  const analytics = useMemo(() => computeDocumentAnalytics(documents), [documents]);

  const allTags = useMemo(() => {
    const s = new Set<string>(SUGGESTED_TAGS);
    for (const d of documents) {
      getDocMetadata(d).tags.forEach((t) => s.add(t));
    }
    return Array.from(s);
  }, [documents]);

  const filteredDocs = useMemo(
    () =>
      filterDocuments(documents, {
        search,
        folder: folderFilter,
        fileType: typeFilter,
        tag: tagFilter,
        dateFilter,
        sortBy,
      }),
    [documents, search, folderFilter, typeFilter, tagFilter, dateFilter, sortBy]
  );

  const pendingPaperDocs = useMemo(
    () =>
      documents.filter((d) => {
        const m = getDocMetadata(d);
        return !m.trashed && !m.archived && d.fileType !== 'csv' && m.processingStatus !== 'processed';
      }),
    [documents]
  );

  const formatUploadDate = (raw: unknown): string => {
    if (raw instanceof Date) return raw.toISOString().slice(0, 10);
    if (typeof raw === 'string' || typeof raw === 'number') {
      const d = new Date(raw);
      return Number.isNaN(d.getTime()) ? '—' : d.toISOString().slice(0, 10);
    }
    if (raw && typeof raw === 'object' && 'seconds' in raw) {
      const sec = (raw as { seconds?: number }).seconds;
      return typeof sec === 'number' ? new Date(sec * 1000).toISOString().slice(0, 10) : '—';
    }
    return '—';
  };

  const selectedDoc = useMemo(
    () => documents.find((d) => d.docId === selectedDocId) ?? documents[0] ?? null,
    [documents, selectedDocId]
  );

  const selectedMeta = useMemo<DocMetadata | null>(
    () => (selectedDoc ? getDocMetadata(selectedDoc) : null),
    [selectedDoc]
  );

  const archivedDocs = useMemo(
    () => documents.filter((d) => {
      const m = getDocMetadata(d);
      return m.archived && !m.trashed;
    }),
    [documents]
  );

  const trashedDocs = useMemo(
    () => documents.filter((d) => getDocMetadata(d).trashed),
    [documents]
  );

  const csvPreviewRows = useMemo(() => {
    if (!selectedDoc || selectedDoc.fileType !== 'csv') return { cols: [] as string[], rows: [] as Array<Record<string, unknown>> };
    const parsed = Papa.parse<Record<string, unknown>>(selectedDoc.extractedText, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: true,
      preview: 8,
    });
    return { cols: (parsed.meta.fields ?? selectedDoc.columnNames).filter(Boolean), rows: parsed.data ?? [] };
  }, [selectedDoc]);

  const persistMetaPatch = async (
    doc: ResearchDocument,
    patch: Partial<DocMetadata>,
    logEntry?: { action: string; detail: string }
  ) => {
    const merged = mergeDocMetadata(
      (doc.analysisMap ?? {}) as Record<string, unknown>,
      doc,
      patch,
      logEntry
    );
    await onUpdateDocumentAnalysis(doc.docId, merged);
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError('');
    setFeedback('');
    setBusy(true);
    let uploadedCount = 0;

    try {
      for (const file of Array.from(files)) {
        const validation = validateUploadFile(file);
        if (!validation.ok) {
          setError(validation.error);
          continue;
        }
        const { fileType } = validation;
        const baseMeta: Partial<DocMetadata> = {
          folder:
            fileType === 'csv'
              ? 'Datasets'
              : fileType === 'pdf'
                ? 'Literature Review'
                : fileType === 'md'
                  ? 'Reports'
                  : 'References',
          processingStatus: fileType === 'csv' ? 'processed' : 'ready',
          versions: [
            {
              version: 1,
              updatedAt: new Date().toISOString(),
              sizeBytes: file.size,
              note: 'Uploaded via Document Management',
            },
          ],
          accessLog: [
            {
              timestamp: new Date().toISOString(),
              action: 'Uploaded',
              detail: `${file.name} (${formatBytes(file.size)})`,
            },
          ],
        };

        if (fileType === 'csv') {
          const text = await file.text();
          const { columns, analysis } = analyzeCSVText(text);
          await onUploadDocument({
            name: file.name,
            fileType: 'csv',
            sizeBytes: file.size,
            rowCount: analysis.rowCount,
            columnNames: columns,
            extractedText: text.slice(0, 120000),
            analysisMap: {
              ...(analysis as unknown as Record<string, unknown>),
              docMeta: baseMeta,
            },
          });
        } else if (validation.isDocx) {
          const buffer = await file.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          let binary = '';
          for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
          const base64Data = btoa(binary);
          const resp = await fetch('/api/document/extract-docx', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileName: file.name, base64Data }),
          });
          const data = await resp.json();
          if (!resp.ok) throw new Error(data.error || `DOCX extraction failed for ${file.name}.`);
          await onUploadDocument({
            name: file.name,
            fileType: 'txt',
            sizeBytes: file.size,
            rowCount: 0,
            columnNames: [],
            extractedText: (data.extractedText || '').slice(0, 150000),
            analysisMap: {
              sourceType: 'docx_extracted',
              securityScan: data.securityScan ?? 'passed_magic_bytes',
              docMeta: { ...baseMeta, folder: 'Reports', processingStatus: 'ready' },
            },
          });
        } else if (fileType === 'pdf') {
          const objectUrl = URL.createObjectURL(file);
          setPdfUrls((prev) => ({ ...prev, [file.name]: objectUrl }));
          const buffer = await file.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          let binary = '';
          for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
          const base64Data = btoa(binary);
          const resp = await fetch('/api/document/extract', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileName: file.name, base64Data }),
          });
          const data = await resp.json();
          if (!resp.ok) throw new Error(data.error || `PDF extraction failed for ${file.name}.`);
          await onUploadDocument({
            name: file.name,
            fileType: 'pdf',
            sizeBytes: file.size,
            rowCount: 0,
            columnNames: [],
            extractedText: (data.extractedText || '').slice(0, 150000),
            analysisMap: {
              sourceType: 'pdf_extracted',
              securityScan: data.securityScan ?? 'passed_magic_bytes',
              docMeta: { ...baseMeta, processingStatus: 'ready' },
            },
          });
        } else {
          const text = await file.text();
          await onUploadDocument({
            name: file.name,
            fileType,
            sizeBytes: file.size,
            rowCount: 0,
            columnNames: [],
            extractedText: text.slice(0, 150000),
            analysisMap: {
              sourceType: fileType,
              docMeta: baseMeta,
            },
          });
        }
        uploadedCount += 1;
      }

      if (uploadedCount > 0) {
        setFeedback(`Uploaded and validated ${uploadedCount} file(s).`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload file.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleLoadDemoCSV = async () => {
    setError('');
    setBusy(true);
    try {
      const csvText = generateDemoStudentCSV();
      const { columns, analysis } = analyzeCSVText(
        csvText,
        DEMO_PROJECT_TEMPLATE.targetVariable,
        DEMO_PROJECT_TEMPLATE.predictorVariables
      );
      await onUploadDocument({
        name: DEMO_PROJECT_TEMPLATE.datasetName,
        fileType: 'csv',
        sizeBytes: csvText.length,
        rowCount: analysis.rowCount,
        columnNames: columns,
        extractedText: csvText.slice(0, 120000),
        analysisMap: {
          ...(analysis as unknown as Record<string, unknown>),
          docMeta: {
            folder: 'Datasets',
            tags: ['Dataset', 'Machine Learning'],
            processingStatus: 'processed',
            archived: false,
            trashed: false,
            permission: 'private',
            sharedWith: [],
            versions: [
              { version: 1, updatedAt: new Date().toISOString(), sizeBytes: csvText.length, note: 'Loaded demo cohort CSV' },
            ],
            accessLog: [
              { timestamp: new Date().toISOString(), action: 'Uploaded', detail: 'Loaded sample demonstration dataset' },
            ],
          },
        },
      });
      setFeedback('Loaded sample demonstration CSV through the deterministic dataset pipeline.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load demo CSV.');
    } finally {
      setBusy(false);
    }
  };

  const handleAIProcessDoc = async (doc: ResearchDocument) => {
    if (processingDocId) return;
    setError('');
    setFeedback('');
    setProcessingDocId(doc.docId);

    try {
      if (doc.fileType === 'csv') {
        const local = buildLocalTextSummary(doc);
        await persistMetaPatch(
          doc,
          {
            processingStatus: 'processed',
            shortSummary: local.shortSummary,
            detailedSummary: local.shortSummary,
            keyPoints: local.keyPoints,
          },
          { action: 'Dataset Checked', detail: 'Summarized via deterministic CSV pipeline (not LLM text).' }
        );
        setFeedback(`Processed "${doc.name}" via dedicated dataset pipeline.`);
        return;
      }

      const providerCfg = loadAIProviderConfig();
      const resp = await fetch('/api/literature/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: doc.name,
          extractedText: doc.extractedText || doc.name,
          topic: getDocMetadata(doc).folder,
          aiProvider: providerCfg.provider,
          aiModel: providerCfg.model,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'AI document extraction failed.');

      const a = (data.analysis ?? data) as Record<string, unknown>;
      const authors = Array.isArray(a.authors) ? (a.authors as string[]).join(', ') : '';
      const keywords = Array.isArray(a.keywords) ? (a.keywords as string[]) : [];
      const abstract = typeof a.abstract === 'string' ? a.abstract : '';
      const methodology = typeof a.methodsSummary === 'string' ? a.methodsSummary : '';
      const findings = typeof a.resultsSummary === 'string' ? a.resultsSummary : '';
      const conclusions = typeof a.conclusions === 'string' ? a.conclusions : '';
      const keyPoints = [
        methodology ? `Methods: ${methodology}` : '',
        findings ? `Findings: ${findings}` : '',
        conclusions ? `Conclusion: ${conclusions}` : '',
        typeof a.limitations === 'string' && a.limitations !== 'Not reported in source'
          ? `Limitations: ${a.limitations}`
          : '',
      ].filter(Boolean);

      const mergedMap = {
        ...((doc.analysisMap ?? {}) as Record<string, unknown>),
        literatureAnalysis: a,
      };
      const updated = mergeDocMetadata(
        mergedMap,
        doc,
        {
          processingStatus: 'processed',
          authors,
          year: typeof a.year === 'string' ? a.year : '',
          doi: typeof a.doi === 'string' ? a.doi : '',
          abstract,
          keywords,
          methodology,
          findings,
          conclusions,
          shortSummary: abstract.slice(0, 280),
          detailedSummary: [abstract, methodology, findings, conclusions].filter(Boolean).join('\n\n'),
          keyPoints,
        },
        { action: 'AI Processed', detail: 'Extracted metadata, summary & findings (untrusted source rules applied).' }
      );
      await onUpdateDocumentAnalysis(doc.docId, updated);
      setFeedback(`Extracted metadata and AI summary for "${doc.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI processing failed.');
      await persistMetaPatch(doc, { processingStatus: 'failed' }, { action: 'Processing Failed', detail: 'See error banner.' });
    } finally {
      setProcessingDocId(null);
    }
  };

  const handleBatchProcessPending = async () => {
    if (pendingPaperDocs.length === 0 || processingDocId || batchProgress) return;
    setBatchProgress({ done: 0, total: pendingPaperDocs.length });
    for (let i = 0; i < pendingPaperDocs.length; i++) {
      await handleAIProcessDoc(pendingPaperDocs[i]);
      setBatchProgress({ done: i + 1, total: pendingPaperDocs.length });
    }
    setBatchProgress(null);
    setFeedback(`Finished batch AI processing for ${pendingPaperDocs.length} paper(s).`);
  };

  const handleRecomputeOLS = async (newTarget: string, newPredictors: string[]) => {
    if (!selectedDoc || selectedDoc.fileType !== 'csv') return;
    const cleaned = newPredictors.filter((p) => p !== newTarget);
    if (cleaned.length === 0) return;
    const { analysis } = analyzeCSVText(selectedDoc.extractedText, newTarget, cleaned);
    const meta = getDocMetadata(selectedDoc);
    await onUpdateModelVariables(selectedDoc.docId, newTarget, cleaned, {
      ...analysis,
      ...(meta ? {} : {}),
    });
    await persistMetaPatch(
      { ...selectedDoc, analysisMap: analysis as unknown as Record<string, unknown> },
      meta,
      { action: 'OLS Recomputed', detail: `Target="${newTarget}", Predictors=${cleaned.join(', ')}` }
    );
    setFeedback(`Updated OLS regression for "${selectedDoc.name}".`);
  };

  const tabs: Array<{ id: ManagerTab; label: string; meta: string }> = [
    { id: 'library', label: 'Upload & Library', meta: `${analytics.active} active` },
    { id: 'preview', label: 'Preview & AI Extract', meta: selectedDoc ? selectedDoc.fileType.toUpperCase() : '—' },
    { id: 'versions', label: 'Versions & Sharing', meta: selectedMeta ? `v${selectedMeta.versions.length}` : '—' },
    { id: 'archive', label: 'Archive & Recovery', meta: `${analytics.archived + analytics.trashed}` },
    { id: 'analytics', label: 'Analytics & Agents', meta: formatBytes(analytics.totalBytes) },
  ];

  const csvAnalysis =
    selectedDoc?.fileType === 'csv' && selectedDoc.analysisMap && 'rowCount' in selectedDoc.analysisMap
      ? (selectedDoc.analysisMap as unknown as DatasetAnalysis)
      : null;

  return (
    <div className="relative space-y-5">
      {/* Studio Hero Header & KPIs (Section 12) */}
      <div className="relative overflow-hidden rounded-2xl border border-sky-400/20 bg-gradient-to-br from-[#071026]/92 via-[#09142e]/90 to-[#1a0b1e]/90 backdrop-blur-xl">
        <ParticleBackdrop active={busy || processingDocId !== null} />
        <div className="relative z-10 p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 mb-1">
                <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#2563EB] to-[#e11d74] flex items-center justify-center shrink-0 shadow-[0_0_20px_-4px_rgba(56,189,248,0.65)]">
                  <Database className="w-4 h-4 text-white" />
                </span>
                <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                  Document Management
                </h1>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
                {projectTitle} · Central research library · CSV datasets route to deterministic analytics pipeline · Untrusted text isolation enabled for AI extraction
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleLoadDemoCSV}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-sky-100 bg-sky-500/15 border border-sky-400/30 rounded-lg hover:bg-sky-500/25 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Load Sample CSV
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563EB] to-[#701C3A] rounded-lg hover:opacity-95 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                {busy ? 'Uploading...' : 'Upload Documents'}
              </button>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept=".pdf,.csv,.txt,.md,.json,.docx"
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
            </div>
          </div>

          <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Total Documents', val: analytics.total, cls: 'text-white' },
              { label: 'Processed', val: analytics.processed, cls: 'text-emerald-300' },
              { label: 'Pending / Ready', val: analytics.pending + analytics.processing, cls: 'text-sky-300' },
              { label: 'Storage Used', val: formatBytes(analytics.totalBytes), cls: 'text-rose-200' },
            ].map((k) => (
              <div key={k.label} className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3">
                <p className="text-[11px] text-slate-400">{k.label}</p>
                <p className={`font-mono tabular-nums text-xl font-bold mt-0.5 ${k.cls}`}>{k.val}</p>
              </div>
            ))}
          </div>

          <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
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

      {error && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-950/35 px-4 py-2.5 text-xs text-rose-100 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="text-rose-300 hover:text-white cursor-pointer">
            Dismiss
          </button>
        </div>
      )}
      {feedback && (
        <div className="rounded-xl border border-sky-400/30 bg-sky-950/35 px-4 py-2.5 text-xs text-sky-100 flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback('')} className="text-sky-300 hover:text-white cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: UPLOAD, LIBRARY, FOLDERS, SEARCH & FILTER (Sections 1, 2, 4, 5) */}
      {activeTab === 'library' && (
        <div className="space-y-5">
          {/* Drag & Drop Upload Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              handleFiles(e.dataTransfer.files);
            }}
            className={`rounded-2xl border border-dashed p-6 text-center transition-all ${
              dragActive
                ? 'border-sky-400 bg-sky-500/15'
                : 'border-sky-400/30 bg-[#071026]/80 hover:border-sky-400/50'
            }`}
          >
            <Upload className="w-7 h-7 text-sky-400 mx-auto mb-2" />
            <p className="text-sm font-semibold text-white">
              Drag & drop research papers or CSV datasets here
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Supports multiple files: PDF, DOCX, CSV, TXT, MD, JSON (max 12 MB each). Authenticated project storage with backend header validation.
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => inputRef.current?.click()}
                className="px-4 py-1.5 text-xs font-semibold text-white bg-[#2563EB] rounded-lg hover:bg-blue-600 disabled:opacity-50 cursor-pointer"
              >
                Browse Files
              </button>
              {pendingPaperDocs.length > 0 && (
                <button
                  type="button"
                  disabled={Boolean(batchProgress) || Boolean(processingDocId)}
                  onClick={handleBatchProcessPending}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-sky-100 bg-sky-500/15 border border-sky-400/35 rounded-lg hover:bg-sky-500/25 disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {batchProgress
                    ? `Processing ${batchProgress.done}/${batchProgress.total}...`
                    : `Process All Pending (${pendingPaperDocs.length})`}
                </button>
              )}
            </div>
          </div>

          {/* Folders + Search & Filters */}
          <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {(['All', ...DOC_FOLDERS, 'Archived', 'Trash'] as const).map((f) => {
                const active = folderFilter === f;
                return (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFolderFilter(f)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                      active
                        ? 'bg-sky-500/20 border-sky-400/50 text-white'
                        : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.08]'
                    }`}
                  >
                    <FolderOpen className="w-3 h-3" />
                    {f}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
              <div className="md:col-span-4 relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search title, author, DOI, tag, or content..."
                  className="w-full pl-9 pr-3 py-2 text-white bg-white/[0.05] border border-white/15 rounded-lg focus:outline-none focus:border-sky-400"
                />
              </div>
              <div className="md:col-span-2">
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
                  className="w-full px-2.5 py-2 text-white bg-white/[0.05] border border-white/15 rounded-lg"
                >
                  <option value="all" className="text-slate-900">All types</option>
                  <option value="pdf" className="text-slate-900">PDF</option>
                  <option value="csv" className="text-slate-900">CSV</option>
                  <option value="txt" className="text-slate-900">TXT / DOCX</option>
                  <option value="md" className="text-slate-900">Markdown</option>
                  <option value="json" className="text-slate-900">JSON</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <select
                  value={tagFilter}
                  onChange={(e) => setTagFilter(e.target.value)}
                  className="w-full px-2.5 py-2 text-white bg-white/[0.05] border border-white/15 rounded-lg"
                >
                  <option value="all" className="text-slate-900">All tags</option>
                  {allTags.map((t) => (
                    <option key={t} value={t} className="text-slate-900">{t}</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <select
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value as typeof dateFilter)}
                  className="w-full px-2.5 py-2 text-white bg-white/[0.05] border border-white/15 rounded-lg"
                >
                  <option value="all" className="text-slate-900">Any date</option>
                  <option value="7d" className="text-slate-900">Last 7 days</option>
                  <option value="30d" className="text-slate-900">Last 30 days</option>
                  <option value="90d" className="text-slate-900">Last 90 days</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="w-full px-2.5 py-2 text-white bg-white/[0.05] border border-white/15 rounded-lg"
                >
                  <option value="newest" className="text-slate-900">Newest first</option>
                  <option value="oldest" className="text-slate-900">Oldest first</option>
                  <option value="name" className="text-slate-900">Name (A–Z)</option>
                  <option value="size" className="text-slate-900">Largest first</option>
                </select>
              </div>
            </div>

            {/* Library Table */}
            {filteredDocs.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400 border border-dashed border-white/10 rounded-xl">
                No documents match the current folder or filters.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full text-xs">
                  <thead className="bg-white/[0.06] text-slate-300 text-[11px]">
                    <tr>
                      <th className="px-3 py-2.5 text-left">Document</th>
                      <th className="px-3 py-2.5 text-left">Folder</th>
                      <th className="px-3 py-2.5 text-left">Type / Size</th>
                      <th className="px-3 py-2.5 text-left">Uploaded</th>
                      <th className="px-3 py-2.5 text-left">Status</th>
                      <th className="px-3 py-2.5 text-left">Tags</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 text-slate-200">
                    {filteredDocs.map((doc) => {
                      const meta = getDocMetadata(doc);
                      const isProcessing = processingDocId === doc.docId;
                      return (
                        <tr key={doc.docId} className="hover:bg-white/[0.03]">
                          <td className="px-3 py-2.5 max-w-[260px]">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedDocId(doc.docId);
                                setActiveTab('preview');
                              }}
                              className="text-left group cursor-pointer"
                            >
                              <p className="font-semibold text-white group-hover:text-sky-300 truncate">{doc.name}</p>
                              <p className="text-[10px] text-slate-400 truncate">
                                {projectTitle} · {meta.authors || 'No author metadata'} {meta.year ? `(${meta.year})` : ''}
                              </p>
                            </button>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap text-slate-300">{meta.folder}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-300">
                            {doc.fileType.toUpperCase()} · {formatBytes(doc.sizeBytes)}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] tabular-nums text-slate-400">
                            {formatUploadDate(doc.createdAt)}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span
                              className={`font-mono text-[11px] ${
                                meta.processingStatus === 'processed'
                                  ? 'text-emerald-300'
                                  : meta.processingStatus === 'failed'
                                    ? 'text-rose-300'
                                    : 'text-sky-300'
                              }`}
                            >
                              {isProcessing ? 'processing' : meta.processingStatus}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-[11px] text-slate-400 max-w-[160px] truncate">
                            {meta.tags.join(' · ') || '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedDocId(doc.docId);
                                  setActiveTab('preview');
                                }}
                                title="Preview"
                                className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isProcessing}
                                onClick={() => handleAIProcessDoc(doc)}
                                title="AI Extract & Summarize"
                                className="p-1.5 rounded-md text-sky-300 hover:text-white hover:bg-sky-500/20 disabled:opacity-40 cursor-pointer"
                              >
                                {isProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  persistMetaPatch(
                                    doc,
                                    { archived: !meta.archived },
                                    { action: meta.archived ? 'Unarchived' : 'Archived', detail: doc.name }
                                  )
                                }
                                title={meta.archived ? 'Restore from Archive' : 'Archive'}
                                className="p-1.5 rounded-md text-slate-300 hover:text-amber-300 hover:bg-white/10 cursor-pointer"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  persistMetaPatch(
                                    doc,
                                    { trashed: !meta.trashed },
                                    { action: meta.trashed ? 'Restored' : 'Moved to Trash', detail: doc.name }
                                  )
                                }
                                title={meta.trashed ? 'Restore' : 'Move to Trash'}
                                className="p-1.5 rounded-md text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                              >
                                {meta.trashed ? <RotateCcw className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: PREVIEW, AI PROCESSING, SUMMARIZATION & METADATA (Sections 3, 6, 7, 8) */}
      {activeTab === 'preview' && (
        !selectedDoc || !selectedMeta ? (
          <div className="rounded-2xl border border-white/10 bg-[#071026]/85 p-10 text-center text-xs text-slate-400">
            Select or upload a document in Upload & Library to preview, extract AI metadata, and manage tags.
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Left: Preview Reader */}
            <section className="xl:col-span-7 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-white truncate">{selectedDoc.name}</h2>
                  <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                    {selectedDoc.fileType.toUpperCase()} · {formatBytes(selectedDoc.sizeBytes)} · {selectedMeta.folder} · {selectedMeta.processingStatus}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={processingDocId === selectedDoc.docId}
                  onClick={() => handleAIProcessDoc(selectedDoc)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#2563EB] to-[#701C3A] rounded-lg hover:opacity-95 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {processingDocId === selectedDoc.docId ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {selectedDoc.fileType === 'csv' ? 'Run Dataset Check' : 'AI Extract & Summarize'}
                </button>
              </div>

              {/* Short / Detailed / Key Points Switcher (Section 7) */}
              {(selectedMeta.shortSummary || selectedMeta.detailedSummary || selectedMeta.keyPoints.length > 0) && (
                <div className="rounded-xl border border-sky-400/20 bg-sky-950/25 p-4 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-sky-300">AI Summarization</p>
                    <div className="flex items-center gap-1 p-0.5 rounded-md bg-white/[0.06] border border-white/10">
                      {([
                        { id: 'short' as const, label: 'Short' },
                        { id: 'detailed' as const, label: 'Detailed' },
                        { id: 'points' as const, label: 'Key Points' },
                      ]).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSummaryMode(m.id)}
                          className={`px-2 py-0.5 text-[11px] rounded cursor-pointer ${
                            summaryMode === m.id ? 'bg-[#2563EB] text-white' : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {summaryMode === 'short' && (
                    <p className="text-slate-100 leading-relaxed">{selectedMeta.shortSummary || 'No short summary extracted yet.'}</p>
                  )}
                  {summaryMode === 'detailed' && (
                    <p className="text-slate-100 leading-relaxed whitespace-pre-line">
                      {selectedMeta.detailedSummary || selectedMeta.shortSummary || 'Run AI Extract & Summarize for a detailed breakdown.'}
                    </p>
                  )}
                  {summaryMode === 'points' && (
                    selectedMeta.keyPoints.length > 0 ? (
                      <ul className="space-y-1 text-slate-200">
                        {selectedMeta.keyPoints.map((kp, i) => (
                          <li key={i}>· {kp}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-slate-400">No key points extracted yet.</p>
                    )
                  )}
                </div>
              )}

              {/* PDF Preview vs Extracted Text Switcher */}
              {selectedDoc.fileType === 'pdf' && pdfUrls[selectedDoc.name] && (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white/[0.06] border border-white/10 text-xs">
                    <button
                      type="button"
                      onClick={() => setPreviewMode('pdf')}
                      className={`px-3 py-1 rounded-md cursor-pointer ${previewMode === 'pdf' ? 'bg-[#2563EB] text-white' : 'text-slate-300'}`}
                    >
                      PDF Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode('text')}
                      className={`px-3 py-1 rounded-md cursor-pointer ${previewMode === 'text' ? 'bg-[#2563EB] text-white' : 'text-slate-300'}`}
                    >
                      Extracted Text
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('literature')}
                    className="text-[11px] text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    Send to Literature Agent →
                  </button>
                </div>
              )}
              {selectedDoc.fileType === 'pdf' && previewMode === 'pdf' && pdfUrls[selectedDoc.name] && (
                <iframe
                  src={pdfUrls[selectedDoc.name]}
                  title={`PDF preview of ${selectedDoc.name}`}
                  className="w-full h-[520px] rounded-xl border border-white/15 bg-white"
                />
              )}

              {/* CSV Dataset Pipeline Controls (preserves dedicated OLS flow) */}
              {selectedDoc.fileType === 'csv' && csvAnalysis && (
                <div className="rounded-xl border border-emerald-400/25 bg-emerald-950/20 p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-emerald-300">Dedicated CSV Pipeline · OLS Model Variables</p>
                    <span className="font-mono text-[11px] text-emerald-200 tabular-nums">
                      {csvAnalysis.rowCount} rows · {csvAnalysis.totalMissingCells} missing
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-slate-300">Target (Y):</label>
                    <select
                      value={targetVariable || csvAnalysis.regression?.target || ''}
                      onChange={(e) =>
                        handleRecomputeOLS(
                          e.target.value,
                          predictorVariables.length ? predictorVariables : csvAnalysis.regression?.predictors ?? []
                        )
                      }
                      className="px-2.5 py-1 text-xs text-white bg-white/[0.06] border border-white/15 rounded-md"
                    >
                      {csvAnalysis.numericColumns.map((col) => (
                        <option key={col} value={col} className="text-slate-900">{col}</option>
                      ))}
                    </select>
                  </div>
                  {csvPreviewRows.rows.length > 0 && (
                    <div className="overflow-x-auto rounded-lg border border-white/10">
                      <table className="w-full text-[11px] font-mono tabular-nums">
                        <thead className="bg-white/[0.06] text-slate-300">
                          <tr>
                            {csvPreviewRows.cols.slice(0, 6).map((c) => (
                              <th key={c} className="px-2 py-1.5 text-left whitespace-nowrap">{c}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5 text-slate-300">
                          {csvPreviewRows.rows.map((r, i) => (
                            <tr key={i}>
                              {csvPreviewRows.cols.slice(0, 6).map((c) => (
                                <td key={c} className="px-2 py-1 whitespace-nowrap">{String(r[c] ?? '—')}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Extracted Text / Document Viewer */}
              {selectedDoc.fileType !== 'csv' && !(selectedDoc.fileType === 'pdf' && previewMode === 'pdf' && pdfUrls[selectedDoc.name]) && (
                <div className="rounded-xl border border-white/10 bg-black/35 p-4 max-h-[480px] overflow-y-auto text-xs text-slate-200 leading-relaxed [&_h3]:text-sky-300 [&_h3]:font-semibold [&_h3]:mt-3">
                  {selectedDoc.extractedText.trim() ? (
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{selectedDoc.extractedText}</ReactMarkdown>
                  ) : (
                    <p className="text-slate-500">No text extracted from this file yet.</p>
                  )}
                </div>
              )}
            </section>

            {/* Right: Metadata, Folder & Tags (Sections 5, 6, 8) */}
            <section className="xl:col-span-5 rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <Tag className="w-4 h-4 text-sky-400" />
                  Metadata, Folder & Tags
                </h3>
                <span className="text-[10px] font-mono text-slate-400">Auto-saved</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Folder</label>
                  <select
                    value={selectedMeta.folder}
                    onChange={(e) =>
                      persistMetaPatch(selectedDoc, { folder: e.target.value as DocFolder }, { action: 'Moved Folder', detail: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 text-white bg-white/[0.05] border border-white/15 rounded-lg"
                  >
                    {DOC_FOLDERS.map((f) => (
                      <option key={f} value={f} className="text-slate-900">{f}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Year</label>
                  <input
                    key={`${selectedDoc.docId}-year-${selectedMeta.year}`}
                    type="text"
                    defaultValue={selectedMeta.year}
                    onBlur={(e) => persistMetaPatch(selectedDoc, { year: e.target.value })}
                    placeholder="2026"
                    className="w-full px-2.5 py-1.5 font-mono text-white bg-white/[0.05] border border-white/15 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] text-slate-400 mb-1">Authors</label>
                <input
                  key={`${selectedDoc.docId}-authors-${selectedMeta.authors}`}
                  type="text"
                  defaultValue={selectedMeta.authors}
                  onBlur={(e) => persistMetaPatch(selectedDoc, { authors: e.target.value })}
                  placeholder="Authors list"
                  className="w-full px-2.5 py-1.5 text-white bg-white/[0.05] border border-white/15 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-[10px] text-slate-400 mb-1">DOI</label>
                <input
                  key={`${selectedDoc.docId}-doi-${selectedMeta.doi}`}
                  type="text"
                  defaultValue={selectedMeta.doi}
                  onBlur={(e) => persistMetaPatch(selectedDoc, { doi: e.target.value })}
                  placeholder="10.xxxx/..."
                  className="w-full px-2.5 py-1.5 font-mono text-white bg-white/[0.05] border border-white/15 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-[10px] text-slate-400 mb-1.5">Tags</label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {selectedMeta.tags.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() =>
                        persistMetaPatch(selectedDoc, { tags: selectedMeta.tags.filter((x) => x !== t) })
                      }
                      className="px-2 py-0.5 text-[11px] bg-sky-500/20 border border-sky-400/35 text-sky-100 rounded-md cursor-pointer"
                    >
                      {t} ×
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    placeholder="Add tag (e.g. NLP)"
                    className="flex-1 px-2.5 py-1.5 text-white bg-white/[0.05] border border-white/15 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = tagInput.trim();
                      if (!clean || selectedMeta.tags.includes(clean)) return;
                      persistMetaPatch(selectedDoc, { tags: [...selectedMeta.tags, clean] });
                      setTagInput('');
                    }}
                    className="px-3 py-1.5 font-semibold text-white bg-[#2563EB] rounded-lg cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {selectedMeta.methodology && (
                <div className="rounded-lg bg-white/[0.03] border border-white/10 p-3">
                  <p className="text-[10px] font-semibold text-sky-300 mb-0.5">Extracted Methodology</p>
                  <p className="text-[11px] text-slate-300 leading-relaxed">{selectedMeta.methodology}</p>
                </div>
              )}
              {selectedMeta.findings && (
                <div className="rounded-lg bg-white/[0.03] border border-white/10 p-3">
                  <p className="text-[10px] font-semibold text-emerald-300 mb-0.5">Extracted Findings</p>
                  <p className="text-[11px] text-slate-300 leading-relaxed">{selectedMeta.findings}</p>
                </div>
              )}
              {selectedMeta.conclusions && (
                <div className="rounded-lg bg-white/[0.03] border border-white/10 p-3">
                  <p className="text-[10px] font-semibold text-slate-200 mb-0.5">Conclusions</p>
                  <p className="text-[11px] text-slate-300 leading-relaxed">{selectedMeta.conclusions}</p>
                </div>
              )}
            </section>
          </div>
        )
      )}

      {/* TAB 3: VERSION MANAGEMENT & SHARING (Sections 9 & 10) */}
      {activeTab === 'versions' && (
        !selectedDoc || !selectedMeta ? (
          <div className="rounded-2xl border border-white/10 bg-[#071026]/85 p-10 text-center text-xs text-slate-400">
            Select a document to manage version history, sharing permissions, and access logs.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-4">
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <History className="w-4 h-4 text-sky-400" />
                Version History · {selectedDoc.name}
              </h2>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={versionNote}
                  onChange={(e) => setVersionNote(e.target.value)}
                  placeholder="Describe revision (e.g., Added missing references)"
                  className="flex-1 px-3 py-2 text-xs text-white bg-white/[0.05] border border-white/15 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => {
                    const nextNum = (selectedMeta.versions[0]?.version ?? 0) + 1;
                    const nextVersions = [
                      {
                        version: nextNum,
                        updatedAt: new Date().toISOString(),
                        sizeBytes: selectedDoc.sizeBytes,
                        note: versionNote.trim() || `Manual snapshot v${nextNum}`,
                      },
                      ...selectedMeta.versions,
                    ].slice(0, 8);
                    persistMetaPatch(selectedDoc, { versions: nextVersions }, { action: 'Version Saved', detail: `Recorded v${nextNum}` });
                    setVersionNote('');
                    setFeedback(`Recorded version v${nextNum} for "${selectedDoc.name}".`);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-[#2563EB] rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Version
                </button>
              </div>
              <div className="space-y-2">
                {selectedMeta.versions.map((v) => (
                  <div key={v.version} className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-sky-300">v{v.version}</span>
                      <span className="font-mono text-[10px] text-slate-400">{formatBytes(v.sizeBytes)}</span>
                    </div>
                    <p className="text-slate-200 mt-0.5">{v.note}</p>
                    <p className="text-[10px] text-slate-500 font-mono mt-0.5">{v.updatedAt.slice(0, 16).replace('T', ' ')}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-4 text-xs">
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Share2 className="w-4 h-4 text-sky-400" />
                Sharing & Permissions
              </h2>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: 'private' as DocPermission, label: 'Private' },
                  { id: 'read_only' as DocPermission, label: 'Read-Only' },
                  { id: 'editor' as DocPermission, label: 'Editor' },
                ]).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      persistMetaPatch(selectedDoc, { permission: p.id }, { action: 'Permission Changed', detail: p.label })
                    }
                    className={`py-2 rounded-lg border font-medium cursor-pointer ${
                      selectedMeta.permission === p.id
                        ? 'bg-sky-500/20 border-sky-400/50 text-white'
                        : 'bg-white/[0.03] border-white/10 text-slate-300'
                    }`}
                  >
                    <Lock className="w-3 h-3 inline mr-1" />
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex gap-2">
                <input
                  type="email"
                  value={collabInput}
                  onChange={(e) => setCollabInput(e.target.value)}
                  placeholder="Collaborator email"
                  className="flex-1 px-3 py-2 text-white bg-white/[0.05] border border-white/15 rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => {
                    const email = collabInput.trim();
                    if (!email || selectedMeta.sharedWith.includes(email)) return;
                    persistMetaPatch(selectedDoc, { sharedWith: [...selectedMeta.sharedWith, email] }, { action: 'Shared Access', detail: email });
                    setCollabInput('');
                  }}
                  className="px-3 py-2 font-semibold text-white bg-[#2563EB] rounded-lg cursor-pointer"
                >
                  Add
                </button>
              </div>
              {selectedMeta.sharedWith.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedMeta.sharedWith.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() =>
                        persistMetaPatch(selectedDoc, { sharedWith: selectedMeta.sharedWith.filter((x) => x !== em) })
                      }
                      className="px-2.5 py-1 rounded-md bg-white/[0.06] border border-white/15 text-slate-200 cursor-pointer"
                    >
                      {em} ×
                    </button>
                  ))}
                </div>
              )}

              <div className="pt-3 border-t border-white/10 space-y-1.5">
                <p className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Security & Access Log
                </p>
                <div className="max-h-40 overflow-y-auto space-y-1 font-mono text-[10px] text-slate-400">
                  {selectedMeta.accessLog.length === 0 ? (
                    <p>No access events logged yet.</p>
                  ) : (
                    selectedMeta.accessLog.map((e, i) => (
                      <p key={i}>
                        {e.timestamp.slice(0, 16).replace('T', ' ')} · {e.action} · {e.detail}
                      </p>
                    ))
                  )}
                </div>
              </div>
            </section>
          </div>
        )
      )}

      {/* TAB 4: ARCHIVE & RECOVERY (Section 11) */}
      {activeTab === 'archive' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Archive className="w-4 h-4 text-amber-300" />
              Archived Documents ({archivedDocs.length})
            </h2>
            {archivedDocs.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">No archived documents.</p>
            ) : (
              <div className="space-y-2">
                {archivedDocs.map((d) => (
                  <div key={d.docId} className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{d.name}</p>
                      <p className="text-[11px] font-mono text-slate-400">{d.fileType.toUpperCase()} · {formatBytes(d.sizeBytes)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => persistMetaPatch(d, { archived: false }, { action: 'Unarchived', detail: d.name })}
                      className="px-3 py-1.5 font-semibold text-sky-100 bg-sky-500/15 border border-sky-400/30 rounded-lg cursor-pointer"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-rose-400" />
              Trash & Recovery ({trashedDocs.length})
            </h2>
            {trashedDocs.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">Trash is empty.</p>
            ) : (
              <div className="space-y-2">
                {trashedDocs.map((d) => (
                  <div key={d.docId} className="rounded-xl border border-rose-500/25 bg-rose-950/20 px-4 py-3 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{d.name}</p>
                      <p className="text-[11px] font-mono text-rose-200/75">{d.fileType.toUpperCase()} · {formatBytes(d.sizeBytes)}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => persistMetaPatch(d, { trashed: false }, { action: 'Restored', detail: d.name })}
                        className="px-2.5 py-1.5 font-medium text-sky-100 bg-sky-500/15 border border-sky-400/30 rounded-lg cursor-pointer"
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDocument(d.docId)}
                        className="px-2.5 py-1.5 font-semibold text-white bg-rose-600 rounded-lg hover:bg-rose-700 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 5: ANALYTICS & 7-AGENT ROUTING (Section 12) */}
      {activeTab === 'analytics' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-3">
              <h2 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-sky-400" />
                File Type Distribution
              </h2>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.typeChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="type" tick={{ fill: '#cbd5e1', fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#071026', border: '1px solid rgba(56,189,248,0.35)', borderRadius: '10px', fontSize: '11px', color: '#f8fafc' }}
                    />
                    <Bar dataKey="count" fill="#38bdf8" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-3">
              <h2 className="font-display text-sm font-bold text-white">Documents by Folder</h2>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.folderChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="folder" tick={{ fill: '#cbd5e1', fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#071026', border: '1px solid rgba(56,189,248,0.35)', borderRadius: '10px', fontSize: '11px', color: '#f8fafc' }}
                    />
                    <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                      {analytics.folderChartData.map((_, i) => (
                        <Cell key={i} fill={i % 2 === 0 ? '#2563EB' : '#e11d74'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          <section className="rounded-2xl border border-white/10 bg-[#071026]/85 backdrop-blur-xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Bot className="w-4 h-4 text-sky-400" />
              Seven-Agent Document Routing
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {AGENT_CONNECTIONS.map((c) => (
                <button
                  key={c.agent}
                  type="button"
                  onClick={() => onNavigate(c.tab)}
                  className="text-left rounded-xl border border-white/10 bg-white/[0.03] hover:bg-sky-500/12 p-3.5 transition-colors cursor-pointer"
                >
                  <p className="font-semibold text-white flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    {c.agent}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1 leading-snug">{c.usage}</p>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
