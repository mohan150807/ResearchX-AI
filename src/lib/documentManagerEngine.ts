import { ResearchDocument } from '../types/research';

export type DocFolder =
  | 'Literature Review'
  | 'Datasets'
  | 'Experiments'
  | 'Reports'
  | 'References';

export type DocPermission = 'private' | 'read_only' | 'editor';

export type DocProcessingStatus =
  | 'ready'
  | 'processing'
  | 'processed'
  | 'failed';

export interface DocVersionEntry {
  version: number;
  updatedAt: string;
  sizeBytes: number;
  note: string;
}

export interface DocAccessEntry {
  timestamp: string;
  action: string;
  detail: string;
}

export interface DocMetadata {
  folder: DocFolder;
  tags: string[];
  authors: string;
  year: string;
  doi: string;
  abstract: string;
  keywords: string[];
  methodology: string;
  findings: string;
  conclusions: string;
  shortSummary: string;
  detailedSummary: string;
  keyPoints: string[];
  processingStatus: DocProcessingStatus;
  permission: DocPermission;
  sharedWith: string[];
  archived: boolean;
  trashed: boolean;
  versions: DocVersionEntry[];
  accessLog: DocAccessEntry[];
}

export const DOC_FOLDERS: DocFolder[] = [
  'Literature Review',
  'Datasets',
  'Experiments',
  'Reports',
  'References',
];

export const SUGGESTED_TAGS = [
  'AI',
  'Machine Learning',
  'Deep Learning',
  'Healthcare',
  'NLP',
  'Benchmark',
  'Review',
  'Dataset',
];

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024; // 12 MB

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function validateUploadFile(file: {
  name: string;
  size: number;
}): { ok: true; fileType: 'csv' | 'pdf' | 'txt' | 'md' | 'json'; isDocx?: boolean } | { ok: false; error: string } {
  const cleanName = file.name.trim();
  const lower = cleanName.toLowerCase();
  if (!cleanName) {
    return { ok: false, error: 'Invalid file name.' };
  }
  if (file.size <= 0) {
    return { ok: false, error: `"${cleanName}" is empty.` };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      error: `"${cleanName}" exceeds the ${formatBytes(MAX_UPLOAD_BYTES)} upload limit.`,
    };
  }
  if (lower.endsWith('.csv')) return { ok: true, fileType: 'csv' };
  if (lower.endsWith('.pdf')) return { ok: true, fileType: 'pdf' };
  if (lower.endsWith('.txt')) return { ok: true, fileType: 'txt' };
  if (lower.endsWith('.md')) return { ok: true, fileType: 'md' };
  if (lower.endsWith('.json')) return { ok: true, fileType: 'json' };
  if (lower.endsWith('.docx')) {
    return { ok: true, fileType: 'txt', isDocx: true };
  }
  return {
    ok: false,
    error: `Unsupported file format for "${cleanName}". Upload PDF, DOCX, CSV, TXT, MD, or JSON.`,
  };
}

export function defaultFolderForFileType(fileType: ResearchDocument['fileType']): DocFolder {
  if (fileType === 'csv') return 'Datasets';
  if (fileType === 'pdf') return 'Literature Review';
  if (fileType === 'md') return 'Reports';
  if (fileType === 'json') return 'Experiments';
  return 'References';
}

export function getDocMetadata(doc: ResearchDocument): DocMetadata {
  const map = (doc.analysisMap ?? {}) as Record<string, unknown>;
  const raw = (map.docMeta ?? {}) as Partial<DocMetadata>;
  const lit = (map.literatureAnalysis ?? {}) as Record<string, unknown>;

  const defaultTags: string[] = [];
  if (doc.fileType === 'csv') defaultTags.push('Dataset');
  if (doc.fileType === 'pdf') defaultTags.push('Review');

  return {
    folder: raw.folder && DOC_FOLDERS.includes(raw.folder) ? raw.folder : defaultFolderForFileType(doc.fileType),
    tags: Array.isArray(raw.tags) ? raw.tags : defaultTags,
    authors: typeof raw.authors === 'string' && raw.authors
      ? raw.authors
      : Array.isArray(lit.authors)
        ? (lit.authors as string[]).join(', ')
        : '',
    year: typeof raw.year === 'string' && raw.year
      ? raw.year
      : typeof lit.year === 'string'
        ? lit.year
        : '',
    doi: typeof raw.doi === 'string' && raw.doi
      ? raw.doi
      : typeof lit.doi === 'string'
        ? lit.doi
        : '',
    abstract: typeof raw.abstract === 'string' && raw.abstract
      ? raw.abstract
      : typeof lit.abstract === 'string'
        ? lit.abstract
        : '',
    keywords: Array.isArray(raw.keywords) && raw.keywords.length > 0
      ? raw.keywords
      : Array.isArray(lit.keywords)
        ? (lit.keywords as string[])
        : [],
    methodology: typeof raw.methodology === 'string' && raw.methodology
      ? raw.methodology
      : typeof lit.methodsSummary === 'string'
        ? lit.methodsSummary
        : '',
    findings: typeof raw.findings === 'string' && raw.findings
      ? raw.findings
      : typeof lit.resultsSummary === 'string'
        ? lit.resultsSummary
        : '',
    conclusions: typeof raw.conclusions === 'string' && raw.conclusions
      ? raw.conclusions
      : typeof lit.conclusions === 'string'
        ? lit.conclusions
        : '',
    shortSummary: typeof raw.shortSummary === 'string' ? raw.shortSummary : '',
    detailedSummary: typeof raw.detailedSummary === 'string' ? raw.detailedSummary : '',
    keyPoints: Array.isArray(raw.keyPoints) ? raw.keyPoints : [],
    processingStatus:
      raw.processingStatus ??
      (doc.fileType === 'csv' || (typeof lit.abstract === 'string' && lit.abstract.length > 0)
        ? 'processed'
        : 'ready'),
    permission: raw.permission ?? 'private',
    sharedWith: Array.isArray(raw.sharedWith) ? raw.sharedWith : [],
    archived: Boolean(raw.archived),
    trashed: Boolean(raw.trashed),
    versions:
      Array.isArray(raw.versions) && raw.versions.length > 0
        ? raw.versions
        : [
            {
              version: 1,
              updatedAt:
                doc.createdAt instanceof Date
                  ? doc.createdAt.toISOString()
                  : new Date().toISOString(),
              sizeBytes: doc.sizeBytes,
              note: 'Initial upload',
            },
          ],
    accessLog: Array.isArray(raw.accessLog) ? raw.accessLog : [],
  };
}

export function mergeDocMetadata(
  existingMap: Record<string, unknown>,
  doc: ResearchDocument,
  patch: Partial<DocMetadata>,
  logEntry?: { action: string; detail: string }
): Record<string, unknown> {
  const current = getDocMetadata(doc);
  const nextLog = logEntry
    ? [
        { timestamp: new Date().toISOString(), action: logEntry.action, detail: logEntry.detail },
        ...current.accessLog,
      ].slice(0, 12)
    : current.accessLog;

  return {
    ...existingMap,
    docMeta: {
      ...current,
      ...patch,
      accessLog: nextLog,
    },
  };
}

export interface DocumentFilterOptions {
  search: string;
  folder: DocFolder | 'All' | 'Archived' | 'Trash';
  fileType: 'all' | ResearchDocument['fileType'];
  tag: string;
  dateFilter?: 'all' | '7d' | '30d' | '90d';
  sortBy?: 'newest' | 'oldest' | 'name' | 'size';
}

function docTimestampMs(doc: ResearchDocument): number {
  const raw = doc.createdAt;
  if (raw instanceof Date) return raw.getTime();
  if (typeof raw === 'string' || typeof raw === 'number') {
    const t = new Date(raw).getTime();
    return Number.isFinite(t) ? t : 0;
  }
  if (raw && typeof raw === 'object' && 'seconds' in raw) {
    const sec = (raw as { seconds?: number }).seconds;
    return typeof sec === 'number' ? sec * 1000 : 0;
  }
  return 0;
}

export function filterDocuments(
  docs: ResearchDocument[],
  options: DocumentFilterOptions
): ResearchDocument[] {
  const terms = options.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const now = Date.now();
  const maxAgeMs =
    options.dateFilter === '7d'
      ? 7 * 86400000
      : options.dateFilter === '30d'
        ? 30 * 86400000
        : options.dateFilter === '90d'
          ? 90 * 86400000
          : 0;

  const filtered = docs.filter((doc) => {
    const meta = getDocMetadata(doc);
    if (options.folder === 'Trash') {
      if (!meta.trashed) return false;
    } else if (options.folder === 'Archived') {
      if (!meta.archived || meta.trashed) return false;
    } else {
      if (meta.trashed || meta.archived) return false;
      if (options.folder !== 'All' && meta.folder !== options.folder) return false;
    }

    if (options.fileType !== 'all' && doc.fileType !== options.fileType) return false;
    if (options.tag && options.tag !== 'all' && !meta.tags.includes(options.tag)) return false;

    if (maxAgeMs > 0) {
      const ts = docTimestampMs(doc);
      if (ts > 0 && now - ts > maxAgeMs) return false;
    }

    if (terms.length > 0) {
      const hay = [
        doc.name,
        doc.fileType,
        meta.folder,
        meta.authors,
        meta.doi,
        meta.year,
        ...meta.tags,
        ...meta.keywords,
        meta.abstract,
        (doc.extractedText || '').slice(0, 6000),
      ]
        .join(' ')
        .toLowerCase();
      if (!terms.every((t) => hay.includes(t))) return false;
    }
    return true;
  });

  const sortBy = options.sortBy ?? 'newest';
  return [...filtered].sort((a, b) => {
    if (sortBy === 'name') return a.name.localeCompare(b.name);
    if (sortBy === 'size') return (b.sizeBytes || 0) - (a.sizeBytes || 0);
    if (sortBy === 'oldest') return docTimestampMs(a) - docTimestampMs(b);
    return docTimestampMs(b) - docTimestampMs(a);
  });
}

export function computeDocumentAnalytics(docs: ResearchDocument[]) {
  let totalBytes = 0;
  let active = 0;
  let archived = 0;
  let trashed = 0;
  let processed = 0;
  let processing = 0;
  const byType: Record<string, number> = {};
  const byFolder: Record<string, number> = {};

  for (const doc of docs) {
    totalBytes += doc.sizeBytes || 0;
    const meta = getDocMetadata(doc);
    if (meta.trashed) trashed += 1;
    else if (meta.archived) archived += 1;
    else active += 1;

    if (meta.processingStatus === 'processed') processed += 1;
    else if (meta.processingStatus === 'processing') processing += 1;

    const t = doc.fileType.toUpperCase();
    byType[t] = (byType[t] ?? 0) + 1;
    byFolder[meta.folder] = (byFolder[meta.folder] ?? 0) + 1;
  }

  return {
    total: docs.length,
    active,
    archived,
    trashed,
    processed,
    processing,
    pending: Math.max(0, docs.length - processed - processing),
    totalBytes,
    typeChartData: Object.entries(byType).map(([type, count]) => ({ type, count })),
    folderChartData: DOC_FOLDERS.map((folder) => ({
      folder: folder.replace(' Review', ''),
      count: byFolder[folder] ?? 0,
    })),
  };
}

export function buildLocalTextSummary(doc: ResearchDocument): {
  shortSummary: string;
  keyPoints: string[];
} {
  const clean = (doc.extractedText || '').replace(/\s+/g, ' ').trim();
  if (!clean) {
    return {
      shortSummary: 'No extracted text content available to summarize yet.',
      keyPoints: [],
    };
  }
  if (doc.fileType === 'csv') {
    return {
      shortSummary: `Structured tabular dataset "${doc.name}" with ${doc.rowCount} rows and ${doc.columnNames.length} column(s): ${doc.columnNames.slice(0, 6).join(', ')}.`,
      keyPoints: [
        `Processed via dedicated deterministic dataset pipeline (OLS/ML compatible).`,
        `Columns detected: ${doc.columnNames.join(', ') || 'None'}.`,
      ],
    };
  }
  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25 && s.length <= 280);
  return {
    shortSummary: sentences.slice(0, 2).join(' ') || clean.slice(0, 220),
    keyPoints: sentences.slice(0, 4),
  };
}
