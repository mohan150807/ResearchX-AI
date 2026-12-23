import { useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, Database, Eye, FileSpreadsheet, FileText, Loader2, Trash2, Upload } from 'lucide-react';
import { DatasetAnalysis, ResearchDocument } from '../types/research';
import { analyzeCSVText } from '../lib/statsEngine';
import { DEMO_PROJECT_TEMPLATE, generateDemoStudentCSV } from '../lib/demoDataset';

interface Props {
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
  onUpdateModelVariables: (
    docId: string,
    target: string,
    predictors: string[],
    analysis: DatasetAnalysis
  ) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DataLabPanel({
  documents,
  targetVariable,
  predictorVariables,
  onUploadDocument,
  onUpdateModelVariables,
  onDeleteDocument,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
  const [copiedDocId, setCopiedDocId] = useState<string | null>(null);

  const csvDoc = documents.find((d) => d.fileType === 'csv');
  const analysis =
    csvDoc && csvDoc.analysisMap && 'rowCount' in csvDoc.analysisMap
      ? (csvDoc.analysisMap as DatasetAnalysis)
      : null;

  const activeTarget = targetVariable || analysis?.regression?.target || analysis?.numericColumns[analysis.numericColumns.length - 1] || '';
  const activePredictors =
    predictorVariables.length > 0
      ? predictorVariables
      : analysis?.regression?.predictors ?? [];

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError('');
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.csv')) {
          const text = await file.text();
          const { columns, analysis: computed } = analyzeCSVText(text);
          await onUploadDocument({
            name: file.name,
            fileType: 'csv',
            sizeBytes: file.size,
            rowCount: computed.rowCount,
            columnNames: columns,
            extractedText: text.slice(0, 120000),
            analysisMap: computed as unknown as Record<string, unknown>,
          });
        } else if (lower.endsWith('.pdf')) {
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
          if (!resp.ok) throw new Error(data.error || 'PDF extraction failed.');
          await onUploadDocument({
            name: file.name,
            fileType: 'pdf',
            sizeBytes: file.size,
            rowCount: 0,
            columnNames: [],
            extractedText: (data.extractedText || '').slice(0, 150000),
            analysisMap: { sourceType: 'pdf_extracted' },
          });
        } else if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.json')) {
          const text = await file.text();
          const fileType = lower.endsWith('.md') ? 'md' : lower.endsWith('.json') ? 'json' : 'txt';
          await onUploadDocument({
            name: file.name,
            fileType,
            sizeBytes: file.size,
            rowCount: 0,
            columnNames: [],
            extractedText: text.slice(0, 150000),
            analysisMap: { sourceType: fileType },
          });
        } else {
          throw new Error(`Unsupported file format: ${file.name}. Use CSV, PDF, TXT, MD, or JSON.`);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process uploaded file.');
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
      const { columns, analysis: computed } = analyzeCSVText(
        csvText,
        DEMO_PROJECT_TEMPLATE.targetVariable,
        DEMO_PROJECT_TEMPLATE.predictorVariables
      );
      await onUploadDocument({
        name: DEMO_PROJECT_TEMPLATE.datasetName,
        fileType: 'csv',
        sizeBytes: csvText.length,
        rowCount: computed.rowCount,
        columnNames: columns,
        extractedText: csvText.slice(0, 120000),
        analysisMap: computed as unknown as Record<string, unknown>,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load demonstration CSV.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecomputeOLS = async (newTarget: string, newPredictors: string[]) => {
    if (!csvDoc) return;
    const cleaned = newPredictors.filter((p) => p !== newTarget);
    if (cleaned.length === 0) return;
    const { analysis: recomputed } = analyzeCSVText(csvDoc.extractedText, newTarget, cleaned);
    await onUpdateModelVariables(csvDoc.docId, newTarget, cleaned, recomputed);
  };

  return (
    <div className="space-y-6">
      {/* Upload Dropzone */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">Document Upload</h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Upload research papers (PDF, TXT, MD, JSON) and CSV datasets for deterministic OLS regression and agent analysis.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={handleLoadDemoCSV}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md hover:bg-slate-200 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              Load Sample CSV
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {busy ? 'Processing...' : 'Upload Files'}
            </button>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".csv,.pdf,.txt,.md,.json"
              className="hidden"
              onChange={(e) => handleFiles(e.target.files)}
            />
          </div>
        </div>
        {error && (
          <p className="mt-4 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3.5 py-2">
            {error}
          </p>
        )}
      </div>

      {/* Uploaded Files Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Attached Materials ({documents.length})
          </h3>
        </div>
        {documents.length === 0 ? (
          <div className="py-10 px-6 text-center text-sm text-slate-500">
            No files uploaded yet. Add a CSV dataset or PDF paper above to feed Agents 2 and 3.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {documents.map((d) => {
              const isTextDoc = d.fileType !== 'csv';
              const isExpanded = expandedDocId === d.docId;
              const wordCount = d.extractedText ? d.extractedText.trim().split(/\s+/).filter(Boolean).length : 0;
              return (
                <div key={d.docId}>
                  <div className="px-5 py-3.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      {d.fileType === 'csv' ? (
                        <FileSpreadsheet className="w-4 h-4 text-teal-700 shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-blue-700 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">{d.name}</p>
                        <p className="text-xs font-mono text-slate-500 tabular-nums">
                          {d.fileType.toUpperCase()} · {formatBytes(d.sizeBytes)}
                          {d.rowCount > 0 ? ` · ${d.rowCount} rows × ${d.columnNames.length} cols` : ''}
                          {isTextDoc && wordCount > 0 ? ` · ${wordCount.toLocaleString()} words extracted` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isTextDoc && d.extractedText && (
                        <button
                          type="button"
                          onClick={() => setExpandedDocId(isExpanded ? null : d.docId)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {isExpanded ? 'Hide' : 'Inspect'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteDocument(d.docId)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                        aria-label={`Delete ${d.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {isTextDoc && isExpanded && d.extractedText && (
                    <div className="px-5 pb-4">
                      <div className="bg-slate-50 border border-slate-200 rounded-md overflow-hidden">
                        <div className="px-3.5 py-2 border-b border-slate-200 flex items-center justify-between bg-white">
                          <span className="text-[11px] font-semibold text-slate-600">
                            {d.fileType === 'pdf' ? 'PDF Intelligence Extraction' : 'Extracted Document Content'}
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              await navigator.clipboard.writeText(d.extractedText);
                              setCopiedDocId(d.docId);
                              window.setTimeout(() => setCopiedDocId(null), 1800);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            {copiedDocId === d.docId ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                Copy text
                              </>
                            )}
                          </button>
                        </div>
                        <div className="p-4 max-h-72 overflow-y-auto research-prose text-xs text-slate-800">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {d.extractedText.slice(0, 12000)}
                          </ReactMarkdown>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Interactive Model Specification & Data Quality */}
      {csvDoc && analysis && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  OLS Regression Specification
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Select a dependent variable and predictors to recompute exact regression statistics live.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <label className="text-slate-600 font-medium" htmlFor="ols-target">Target (Y):</label>
                <select
                  id="ols-target"
                  value={activeTarget}
                  onChange={(e) => handleRecomputeOLS(e.target.value, activePredictors)}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-md font-mono text-xs bg-white"
                >
                  {analysis.numericColumns.map((col) => (
                    <option key={col} value={col}>{col}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 mb-4">
              {analysis.numericColumns
                .filter((col) => col !== activeTarget)
                .map((col) => {
                  const selected = activePredictors.includes(col);
                  return (
                    <button
                      key={col}
                      type="button"
                      onClick={() => {
                        const next = selected
                          ? activePredictors.filter((p) => p !== col)
                          : [...activePredictors, col];
                        if (next.length > 0) handleRecomputeOLS(activeTarget, next);
                      }}
                      className={`px-3 py-1.5 text-xs font-mono rounded-md border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {col}
                    </button>
                  );
                })}
            </div>

            <div className="text-xs text-slate-600 space-y-1 border-t border-slate-100 pt-3">
              {analysis.notes.map((n, i) => (
                <p key={i}>{n}</p>
              ))}
            </div>
          </div>

          {/* Descriptive Statistics Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Descriptive Statistics ({analysis.rowCount} rows · {analysis.duplicateRows} duplicates · {analysis.totalMissingCells} missing)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="text-left py-2.5 px-4 font-semibold">Variable</th>
                    <th className="text-right py-2.5 px-3 font-semibold">n</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Mean</th>
                    <th className="text-right py-2.5 px-3 font-semibold">SD</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Min</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Median</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Max</th>
                    <th className="text-right py-2.5 px-4 font-semibold">Skew</th>
                  </tr>
                </thead>
                <tbody className="font-mono tabular-nums">
                  {analysis.descriptiveStats.map((stat) => (
                    <tr key={stat.column} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-medium text-slate-900">{stat.column}</td>
                      <td className="py-2.5 px-3 text-right text-slate-600">{stat.n}</td>
                      <td className="py-2.5 px-3 text-right text-slate-900">{stat.mean.toFixed(2)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-600">{stat.sd.toFixed(2)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-600">{stat.min.toFixed(2)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-900">{stat.median.toFixed(2)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-600">{stat.max.toFixed(2)}</td>
                      <td className="py-2.5 px-4 text-right text-slate-600">{stat.skewness.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Preview Rows */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Dataset Preview (first {analysis.previewRows.length} rows)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    {Object.keys(analysis.previewRows[0] ?? {}).map((col) => (
                      <th key={col} className="text-left py-2 px-3 font-mono font-semibold whitespace-nowrap">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="font-mono tabular-nums">
                  {analysis.previewRows.map((row, i) => (
                    <tr key={i} className="border-b border-slate-100 last:border-0">
                      {Object.values(row).map((val, j) => (
                        <td key={j} className="py-2 px-3 text-slate-700 whitespace-nowrap">
                          {String(val)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
