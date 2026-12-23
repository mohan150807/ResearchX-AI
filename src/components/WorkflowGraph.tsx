import {
  AlertTriangle,
  ArrowDown,
  CheckCircle2,
  Clock,
  FileDown,
  Loader2,
  RefreshCw,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { AgentId, AgentRunState, AgentStatus, SEVEN_AGENTS } from '../types/research';

interface Props {
  agents: AgentRunState[];
  humanApproved: boolean;
  revisionCount: number;
  selectedAgentId: AgentId;
  onSelectAgent: (id: AgentId) => void;
  onOpenReport: () => void;
}

function statusMeta(status: AgentStatus): { label: string; color: string; icon: React.ReactNode } {
  switch (status) {
    case 'running':
      return {
        label: 'Running',
        color: 'text-blue-700',
        icon: <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />,
      };
    case 'completed':
      return {
        label: 'Completed',
        color: 'text-emerald-700',
        icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
      };
    case 'approved':
      return {
        label: 'Approved',
        color: 'text-teal-700',
        icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
      };
    case 'revision_required':
      return {
        label: 'Revision Required',
        color: 'text-amber-700',
        icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0" />,
      };
    case 'failed':
      return {
        label: 'Failed',
        color: 'text-rose-700',
        icon: <XCircle className="w-3.5 h-3.5 shrink-0" />,
      };
    default:
      return {
        label: 'Waiting',
        color: 'text-slate-500',
        icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
      };
  }
}

export function WorkflowGraph({
  agents,
  humanApproved,
  revisionCount,
  selectedAgentId,
  onSelectAgent,
  onOpenReport,
}: Props) {
  const byId = new Map(agents.map((a) => [a.agentId, a]));

  const renderNode = (id: AgentId) => {
    const def = SEVEN_AGENTS.find((d) => d.id === id)!;
    const state = byId.get(id);
    const status = state?.status ?? 'waiting';
    const meta = statusMeta(status);
    const selected = selectedAgentId === id;
    const durationSec = state && state.durationMs > 0 ? `${(state.durationMs / 1000).toFixed(1)}s` : '';

    return (
      <button
        key={id}
        type="button"
        onClick={() => onSelectAgent(id)}
        className={`w-full text-left p-4 rounded-lg border transition-colors cursor-pointer bg-white ${
          selected
            ? 'border-blue-600 ring-1 ring-blue-600/20'
            : status === 'running'
              ? 'border-blue-400'
              : status === 'revision_required'
                ? 'border-amber-400'
                : status === 'failed'
                  ? 'border-rose-400'
                  : 'border-slate-200 hover:border-slate-300'
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            Agent {def.order}
            {state && state.attempt > 1 ? ` · Attempt ${state.attempt}` : ''}
          </span>
          <span className={`inline-flex items-center gap-1 text-xs font-medium ${meta.color}`}>
            {meta.icon}
            {meta.label}
          </span>
        </div>
        <h4 className="font-display text-sm font-semibold text-slate-900 mb-1">{def.name}</h4>
        <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
          {state?.summary || def.expectedOutput}
        </p>
        {durationSec && (
          <p className="mt-2 text-[11px] font-mono text-slate-400 tabular-nums">
            Elapsed {durationSec}
          </p>
        )}
      </button>
    );
  };

  return (
    <div className="max-w-4xl mx-auto py-4">
      <div className="flex flex-col items-center">
        {/* Stage 0: Research Question & Inputs */}
        <div className="w-full max-w-md text-center px-4 py-2.5 bg-slate-100 border border-slate-200 rounded-md text-xs font-medium text-slate-700">
          Research Question · Uploaded PDFs & CSV Datasets
        </div>
        <ArrowDown className="w-4 h-4 text-slate-400 my-2" />

        {/* Agent 1: Research Lead */}
        <div className="w-full max-w-md">{renderNode('lead')}</div>

        {/* Parallel Fork */}
        <div className="flex flex-col items-center w-full max-w-2xl my-2">
          <div className="w-px h-3 bg-slate-300" />
          <div className="w-1/2 h-px bg-slate-300" />
          <div className="w-1/2 flex justify-between">
            <div className="w-px h-3 bg-slate-300" />
            <div className="w-px h-3 bg-slate-300" />
          </div>
          <span className="text-[11px] font-mono text-slate-500 my-1">
            Parallel Evidence Execution
          </span>
        </div>

        {/* Agents 2 & 3 Side-by-Side */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full max-w-3xl">
          {renderNode('literature')}
          {renderNode('data')}
        </div>

        {/* Merge */}
        <div className="flex flex-col items-center w-full max-w-2xl my-2">
          <div className="w-1/2 flex justify-between">
            <div className="w-px h-3 bg-slate-300" />
            <div className="w-px h-3 bg-slate-300" />
          </div>
          <div className="w-1/2 h-px bg-slate-300" />
          <ArrowDown className="w-4 h-4 text-slate-400 mt-1" />
        </div>

        {/* Agent 4: Hypothesis */}
        <div className="w-full max-w-md">{renderNode('hypothesis')}</div>
        <ArrowDown className="w-4 h-4 text-slate-400 my-2" />

        {/* Agent 5: Experiment */}
        <div className="w-full max-w-md">{renderNode('experiment')}</div>
        <ArrowDown className="w-4 h-4 text-slate-400 my-2" />

        {/* Agent 6: Critic with Revision Loop indicator */}
        <div className="w-full max-w-2xl grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="hidden md:flex md:col-span-3 justify-end">
            <div className="text-right pr-2">
              <div className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                <RefreshCw className="w-3.5 h-3.5" />
                Revision loop
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {revisionCount} revision{revisionCount === 1 ? '' : 's'} executed
              </p>
            </div>
          </div>
          <div className="md:col-span-6">{renderNode('critic')}</div>
          <div className="hidden md:block md:col-span-3 text-[11px] text-slate-500 pl-2">
            Passes validated outputs forward or routes warnings back to Agents 4–5.
          </div>
        </div>

        <ArrowDown className="w-4 h-4 text-slate-400 my-2" />

        {/* Agent 7: Report */}
        <div className="w-full max-w-md">{renderNode('report')}</div>
        <ArrowDown className="w-4 h-4 text-slate-400 my-2" />

        {/* Human Approval & Export */}
        <div className="w-full max-w-lg grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onOpenReport}
            className={`flex items-center gap-2.5 p-3.5 rounded-lg border text-left cursor-pointer transition-colors ${
              humanApproved
                ? 'bg-teal-50 border-teal-300 text-teal-900'
                : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
            }`}
          >
            <UserCheck className="w-4 h-4 shrink-0" />
            <div>
              <p className="text-xs font-semibold">Human Approval Gate</p>
              <p className="text-[11px] opacity-80">
                {humanApproved ? 'Approved by researcher' : 'Review & sign off'}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenReport}
            className="flex items-center gap-2.5 p-3.5 rounded-lg border border-slate-200 bg-white hover:border-slate-300 text-left text-slate-800 cursor-pointer transition-colors"
          >
            <FileDown className="w-4 h-4 shrink-0 text-blue-700" />
            <div>
              <p className="text-xs font-semibold">Final Report Export</p>
              <p className="text-[11px] text-slate-500">PDF · DOCX · Markdown</p>
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
