import { BookOpen, FileText, GitBranch, MessageSquare, ShieldCheck, X } from 'lucide-react';
import { SEVEN_AGENTS, WorkspaceTab } from '../types/research';

interface HelpSupportModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (tab: WorkspaceTab) => void;
}

export function HelpSupportModal({ open, onClose, onNavigate }: HelpSupportModalProps) {
  if (!open) return null;

  const go = (tab: WorkspaceTab) => {
    onNavigate(tab);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#10182B]/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Help and Support"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden max-h-[88vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-[#10182B] text-white flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="font-display text-base font-semibold tracking-wide">
              ResearchX AI Help &amp; Workspace Guide
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Quick reference for your seven-agent scientific research workflow.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help dialog"
            className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6 text-sm text-slate-700">
          <div>
            <h3 className="font-display text-sm font-semibold text-[#111827] mb-3">
              Recommended Research Workflow
            </h3>
            <div className="grid sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => go('library')}
                className="text-left p-3.5 rounded-lg border border-slate-200 hover:border-[#2563EB] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 font-semibold text-[#111827] text-xs mb-1">
                  <BookOpen className="w-4 h-4 text-[#2563EB]" />
                  1. Create or Select Project
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Define your research question, domain, objectives, and scope constraints.
                </p>
              </button>
              <button
                type="button"
                onClick={() => go('data')}
                className="text-left p-3.5 rounded-lg border border-slate-200 hover:border-[#2563EB] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 font-semibold text-[#111827] text-xs mb-1">
                  <FileText className="w-4 h-4 text-[#2563EB]" />
                  2. Upload Papers &amp; Datasets
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Attach PDF research papers (page markers retained) and CSV datasets for statistical analysis.
                </p>
              </button>
              <button
                type="button"
                onClick={() => go('workflow')}
                className="text-left p-3.5 rounded-lg border border-slate-200 hover:border-[#2563EB] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 font-semibold text-[#111827] text-xs mb-1">
                  <GitBranch className="w-4 h-4 text-[#701C3A]" />
                  3. Run the 7-Agent Pipeline
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Literature and Data agents execute in parallel, followed by Hypothesis, Experiment, Critic, and Report.
                </p>
              </button>
              <button
                type="button"
                onClick={() => go('chat')}
                className="text-left p-3.5 rounded-lg border border-slate-200 hover:border-[#2563EB] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 font-semibold text-[#111827] text-xs mb-1">
                  <MessageSquare className="w-4 h-4 text-[#2563EB]" />
                  4. Ask Panda AI Assistant
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Chat directly with your project context, charts, citations, and agent findings.
                </p>
              </button>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-5">
            <h3 className="font-display text-sm font-semibold text-[#111827] mb-2.5">
              Configured Seven AI Agents
            </h3>
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
              {SEVEN_AGENTS.map((agent) => (
                <li key={agent.id} className="px-3.5 py-2.5 flex items-start justify-between gap-3 bg-white">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#111827]">
                      {agent.order}. {agent.name}
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">{agent.role}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
            <ShieldCheck className="w-4 h-4 text-[#701C3A] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Research integrity note: ResearchX AI separates proposed hypotheses from empirically computed results and preserves real citations from grounded literature searches or uploaded documents.
            </p>
          </div>
        </div>

        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] rounded-md hover:bg-blue-700 transition-colors cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
