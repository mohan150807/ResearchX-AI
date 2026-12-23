import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  GitBranch,
  ListChecks,
  Loader2,
  RotateCw,
  Search,
  XCircle,
} from 'lucide-react';
import {
  AgentId,
  AgentRunState,
  AgentStatus,
  AuditLog,
  SEVEN_AGENTS,
} from '../types/research';
import { WorkflowGraph } from './WorkflowGraph';

interface Props {
  agents: AgentRunState[];
  auditLogs: AuditLog[];
  humanApproved: boolean;
  revisionCount: number;
  selectedAgentId: AgentId;
  runningPipeline: boolean;
  runningAgentId: AgentId | null;
  onSelectAgent: (id: AgentId) => void;
  onRetryAgent: (agentId: AgentId, instruction?: string) => Promise<void>;
  onOpenReport: () => void;
}

function formatStatus(status: AgentStatus) {
  switch (status) {
    case 'running':
      return {
        label: 'Running',
        cls: 'text-blue-700',
        icon: <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />,
      };
    case 'completed':
      return {
        label: 'Completed',
        cls: 'text-emerald-700',
        icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
      };
    case 'approved':
      return {
        label: 'Approved',
        cls: 'text-teal-700',
        icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
      };
    case 'revision_required':
      return {
        label: 'Revision Required',
        cls: 'text-amber-700',
        icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0" />,
      };
    case 'failed':
      return {
        label: 'Failed',
        cls: 'text-rose-700',
        icon: <XCircle className="w-3.5 h-3.5 shrink-0" />,
      };
    default:
      return {
        label: 'Waiting',
        cls: 'text-slate-500',
        icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
      };
  }
}

export function ExecutionTracker({
  agents,
  auditLogs,
  humanApproved,
  revisionCount,
  selectedAgentId,
  runningPipeline,
  runningAgentId,
  onSelectAgent,
  onRetryAgent,
  onOpenReport,
}: Props) {
  const [view, setView] = useState<'table' | 'graph'>('table');
  const [logSearch, setLogSearch] = useState('');
  const [logFilter, setLogFilter] = useState<'all' | 'completed' | 'revision_required' | 'failed'>('all');

  const byId = useMemo(() => new Map(agents.map((a) => [a.agentId, a])), [agents]);

  const metrics = useMemo(() => {
    const completed = agents.filter((a) => a.status === 'completed' || a.status === 'approved').length;
    const failed = agents.filter((a) => a.status === 'failed').length;
    const totalAttempts = agents.reduce((acc, a) => acc + Math.max(0, a.attempt), 0);
    const totalRetries = agents.reduce((acc, a) => acc + Math.max(0, a.attempt - 1), 0);
    const totalTimeMs = agents.reduce((acc, a) => acc + Math.max(0, a.durationMs), 0);
    return { completed, failed, totalAttempts, totalRetries, totalTimeMs };
  }, [agents]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (logFilter !== 'all' && log.status !== logFilter) return false;
      if (!q) return true;
      return (
        log.agentId.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.detail.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, logSearch, logFilter]);

  const handleExportCSV = () => {
    const header = ['Agent', 'Action', 'Status', 'Model', 'Detail'];
    const rows = filteredLogs.map((l) => [
      l.agentId,
      `"${l.action.replace(/"/g, '""')}"`,
      l.status,
      l.modelUsed,
      `"${l.detail.replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'execution_trace.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const busy = runningPipeline || runningAgentId !== null;

  return (
    <div className="space-y-6">
      {/* Header & View Toggle */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Agent Execution, Dependencies & Retries
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Track upstream dependency readiness, elapsed execution latency, revision retries, and step-level audit logs.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setView('table')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
              view === 'table' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5" />
            Dependencies & Retries
          </button>
          <button
            type="button"
            onClick={() => setView('graph')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
              view === 'graph' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            Dependency Graph
          </button>
        </div>
      </div>

      {/* Execution KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Completed Agents</p>
          <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
            {metrics.completed} / 7
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Total Attempts</p>
          <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
            {metrics.totalAttempts}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Retries / Revisions</p>
          <p className="font-mono text-2xl font-semibold text-amber-700 tabular-nums mt-1">
            {metrics.totalRetries + revisionCount}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Failed Nodes</p>
          <p className={`font-mono text-2xl font-semibold tabular-nums mt-1 ${metrics.failed > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
            {metrics.failed}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Cumulative Runtime</p>
          <p className="font-mono text-2xl font-semibold text-blue-700 tabular-nums mt-1">
            {(metrics.totalTimeMs / 1000).toFixed(1)}s
          </p>
        </div>
      </div>

      {view === 'graph' ? (
        <WorkflowGraph
          agents={agents}
          humanApproved={humanApproved}
          revisionCount={revisionCount}
          selectedAgentId={selectedAgentId}
          onSelectAgent={onSelectAgent}
          onOpenReport={onOpenReport}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Agent Dependency & Retry Matrix
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="text-left py-2.5 px-4 font-semibold">Agent</th>
                  <th className="text-left py-2.5 px-3 font-semibold">Upstream Dependencies</th>
                  <th className="text-left py-2.5 px-3 font-semibold">Readiness</th>
                  <th className="text-left py-2.5 px-3 font-semibold">Status</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Attempts</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Latency</th>
                  <th className="text-right py-2.5 px-4 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {SEVEN_AGENTS.map((def) => {
                  const st = byId.get(def.id);
                  const statusInfo = formatStatus(st?.status ?? 'waiting');
                  const depsMet = def.dependsOn.every((depId) => {
                    const dep = byId.get(depId);
                    return dep?.status === 'completed' || dep?.status === 'approved';
                  });
                  const retryCount = Math.max(0, (st?.attempt ?? 0) - 1);
                  return (
                    <tr
                      key={def.id}
                      className="border-b border-slate-100 last:border-0 hover:bg-slate-50/70"
                    >
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => onSelectAgent(def.id)}
                          className="text-left cursor-pointer group"
                        >
                          <p className="font-medium text-slate-900 group-hover:text-blue-700">
                            {def.order}. {def.name}
                          </p>
                          {def.parallelGroup && (
                            <p className="text-[11px] font-mono text-slate-500">
                              Parallel stage · {def.parallelGroup}
                            </p>
                          )}
                          {st?.errorMessage && (
                            <p className="text-[11px] text-rose-700 mt-0.5 max-w-xs truncate" title={st.errorMessage}>
                              {st.errorMessage}
                            </p>
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-600">
                        {def.dependsOn.length === 0
                          ? 'Project brief & files'
                          : def.dependsOn.map((d) => SEVEN_AGENTS.find((a) => a.id === d)?.shortName ?? d).join(', ')}
                      </td>
                      <td className="py-3 px-3">
                        <span className={depsMet ? 'text-teal-700 font-medium' : 'text-slate-500'}>
                          {depsMet ? 'Ready' : 'Blocked by upstream'}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <span className={`inline-flex items-center gap-1.5 font-medium whitespace-nowrap ${statusInfo.cls}`}>
                          {statusInfo.icon}
                          {statusInfo.label}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                        {st?.attempt ?? 0}
                        {retryCount > 0 ? (
                          <span className="text-amber-700 ml-1">({retryCount} retry)</span>
                        ) : null}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {st && st.durationMs > 0 ? `${(st.durationMs / 1000).toFixed(2)}s` : '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onRetryAgent(def.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          {runningAgentId === def.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RotateCw className="w-3 h-3" />
                          )}
                          {st?.attempt ? 'Retry' : 'Run'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Searchable Execution & Retry Trace */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Execution & Retry Trace ({filteredLogs.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Filter events..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'completed', label: 'Completed' },
                  { id: 'revision_required', label: 'Revisions' },
                  { id: 'failed', label: 'Failed' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLogFilter(f.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    logFilter === f.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={filteredLogs.length === 0}
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>
        {filteredLogs.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            No execution log entries match the active filter.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left py-2 px-4 font-semibold">Agent</th>
                  <th className="text-left py-2 px-3 font-semibold">Action</th>
                  <th className="text-left py-2 px-3 font-semibold">Status</th>
                  <th className="text-left py-2 px-3 font-semibold">Engine</th>
                  <th className="text-left py-2 px-4 font-semibold">Detail</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((log) => (
                  <tr key={log.logId} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/70">
                    <td className="py-2 px-4 font-mono text-slate-700 whitespace-nowrap">{log.agentId}</td>
                    <td className="py-2 px-3 font-medium text-slate-900 whitespace-nowrap">{log.action}</td>
                    <td
                      className={`py-2 px-3 whitespace-nowrap font-medium ${
                        log.status === 'failed'
                          ? 'text-rose-700'
                          : log.status === 'revision_required'
                            ? 'text-amber-700'
                            : log.status === 'approved' || log.status === 'completed'
                              ? 'text-teal-700'
                              : 'text-slate-600'
                      }`}
                    >
                      {log.status.replace('_', ' ')}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">{log.modelUsed}</td>
                    <td className="py-2 px-4 text-slate-600 max-w-md truncate" title={log.detail}>
                      {log.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
