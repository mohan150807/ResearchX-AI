import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Bot,
  CheckCircle2,
  Clock,
  FileText,
  FlaskConical,
  Lightbulb,
  Loader2,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { AgentId, AgentRunState, SEVEN_AGENTS } from '../types/research';
import { deriveAgentStatus, DerivedStatusKey } from '../lib/controlCenterMetrics';

interface AgentNetworkMapProps {
  agents: AgentRunState[];
  selectedAgentId: AgentId;
  humanApproved: boolean;
  revisionCount: number;
  runningPipeline: boolean;
  onSelectAgent: (id: AgentId) => void;
  onOpenReport: () => void;
}

interface NodePos {
  x: number;
  y: number;
}

const POSITIONS: Record<'input' | AgentId | 'approval', NodePos> = {
  input: { x: 300, y: 40 },
  lead: { x: 300, y: 122 },
  literature: { x: 145, y: 224 },
  data: { x: 455, y: 224 },
  hypothesis: { x: 300, y: 326 },
  experiment: { x: 300, y: 416 },
  critic: { x: 300, y: 506 },
  report: { x: 300, y: 596 },
  approval: { x: 300, y: 678 },
};

const EDGES: Array<{
  id: string;
  from: 'input' | AgentId;
  to: AgentId | 'approval';
  d: string;
  isLoop?: boolean;
}> = [
  { id: 'in-lead', from: 'input', to: 'lead', d: 'M 300 62 L 300 94' },
  { id: 'lead-lit', from: 'lead', to: 'literature', d: 'M 260 148 C 205 160, 145 170, 145 196' },
  { id: 'lead-data', from: 'lead', to: 'data', d: 'M 340 148 C 395 160, 455 170, 455 196' },
  { id: 'lit-hyp', from: 'literature', to: 'hypothesis', d: 'M 145 252 C 145 278, 225 288, 265 300' },
  { id: 'data-hyp', from: 'data', to: 'hypothesis', d: 'M 455 252 C 455 278, 375 288, 335 300' },
  { id: 'hyp-exp', from: 'hypothesis', to: 'experiment', d: 'M 300 354 L 300 388' },
  { id: 'exp-crit', from: 'experiment', to: 'critic', d: 'M 300 444 L 300 478' },
  { id: 'crit-rep', from: 'critic', to: 'report', d: 'M 300 534 L 300 568' },
  { id: 'rep-app', from: 'report', to: 'approval', d: 'M 300 624 L 300 654' },
  {
    id: 'crit-loop',
    from: 'critic',
    to: 'hypothesis',
    d: 'M 200 506 C 72 506, 72 326, 200 326',
    isLoop: true,
  },
];

function getIcon(id: AgentId) {
  switch (id) {
    case 'lead':
      return <Bot className="w-4 h-4" />;
    case 'literature':
      return <BookOpen className="w-4 h-4" />;
    case 'data':
      return <BarChart3 className="w-4 h-4" />;
    case 'hypothesis':
      return <Lightbulb className="w-4 h-4" />;
    case 'experiment':
      return <FlaskConical className="w-4 h-4" />;
    case 'critic':
      return <ShieldCheck className="w-4 h-4" />;
    case 'report':
      return <FileText className="w-4 h-4" />;
  }
}

function getStatusVisual(key: DerivedStatusKey) {
  switch (key) {
    case 'running':
      return {
        border: 'border-sky-400',
        bg: 'bg-[#0b1f44]/90',
        text: 'text-sky-300',
        edge: '#38bdf8',
        animClass: 'rx-pulse-running',
        icon: <Loader2 className="w-3.5 h-3.5 animate-spin" />,
      };
    case 'completed':
      return {
        border: 'border-emerald-400/60',
        bg: 'bg-[#091c24]/90',
        text: 'text-emerald-300',
        edge: '#34d399',
        animClass: '',
        icon: <CheckCircle2 className="w-3.5 h-3.5" />,
      };
    case 'failed':
      return {
        border: 'border-rose-500/80',
        bg: 'bg-[#2a0c1c]/90',
        text: 'text-rose-300',
        edge: '#f43f5e',
        animClass: 'rx-glow-failed',
        icon: <XCircle className="w-3.5 h-3.5" />,
      };
    case 'needs_review':
      return {
        border: 'border-amber-400/70',
        bg: 'bg-[#23190c]/90',
        text: 'text-amber-300',
        edge: '#fbbf24',
        animClass: '',
        icon: <AlertTriangle className="w-3.5 h-3.5" />,
      };
    case 'pending':
      return {
        border: 'border-indigo-400/50',
        bg: 'bg-[#0e1733]/90',
        text: 'text-indigo-200',
        edge: '#818cf8',
        animClass: '',
        icon: <Clock className="w-3.5 h-3.5" />,
      };
    default:
      return {
        border: 'border-white/15',
        bg: 'bg-[#091224]/88',
        text: 'text-slate-400',
        edge: 'rgba(148,163,184,0.32)',
        animClass: '',
        icon: <Clock className="w-3.5 h-3.5" />,
      };
  }
}

export function AgentNetworkMap({
  agents,
  selectedAgentId,
  humanApproved,
  revisionCount,
  runningPipeline,
  onSelectAgent,
  onOpenReport,
}: AgentNetworkMapProps) {
  const byId = new Map(agents.map((a) => [a.agentId, a]));

  const getEdgeState = (edge: (typeof EDGES)[number]) => {
    if (edge.isLoop) {
      const criticStatus = byId.get('critic')?.status;
      const activeLoop = revisionCount > 0 || criticStatus === 'revision_required';
      return {
        color: activeLoop ? '#fbbf24' : 'rgba(251, 191, 36, 0.22)',
        active: activeLoop,
        completed: false,
      };
    }
    const fromState = edge.from === 'input' ? 'completed' : byId.get(edge.from)?.status;
    const toState = edge.to === 'approval' ? (humanApproved ? 'approved' : 'waiting') : byId.get(edge.to)?.status;

    const active = toState === 'running' || (runningPipeline && (fromState === 'completed' || fromState === 'approved') && toState === 'waiting');
    const completed = (fromState === 'completed' || fromState === 'approved') && (toState === 'completed' || toState === 'approved');
    const failed = toState === 'failed' || fromState === 'failed';

    return {
      color: failed ? '#f43f5e' : active ? '#38bdf8' : completed ? '#34d399' : 'rgba(148,163,184,0.28)',
      active: active && !failed,
      completed,
    };
  };

  return (
    <div className="relative rx-glass-panel rounded-xl p-4 flex flex-col h-full min-h-[760px]">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-2 border-b border-white/10">
        <div>
          <h2 className="font-display text-sm font-semibold text-white">
            Seven-Agent Workflow Network
          </h2>
          <p className="text-[11px] text-slate-400">
            Click any node to inspect outputs · Live state reflects real agent execution
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-slate-400 font-mono tabular-nums">
          <span>Revisions: {revisionCount}</span>
          <span aria-hidden="true">·</span>
          <span className={humanApproved ? 'text-emerald-300' : 'text-slate-300'}>
            {humanApproved ? 'Approved' : 'Awaiting sign-off'}
          </span>
        </div>
      </div>

      {/* Responsive Network Stage */}
      <div className="relative flex-1 w-full overflow-x-auto flex items-center justify-center">
        <div className="relative w-[600px] h-[716px] shrink-0 mx-auto">
          {/* SVG Connections Layer with Moving Light Pulses */}
          <svg
            viewBox="0 0 600 716"
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            <defs>
              <filter id="rx-edge-glow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="3.2" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {EDGES.map((edge) => {
              const st = getEdgeState(edge);
              const showParticle = st.active || st.completed;
              return (
                <g key={edge.id}>
                  <path
                    d={edge.d}
                    fill="none"
                    stroke={st.color}
                    strokeWidth={st.active ? 2.5 : st.completed ? 2 : 1.5}
                    strokeDasharray={edge.isLoop ? '6 6' : undefined}
                    opacity={edge.isLoop && !st.active ? 0.45 : 0.9}
                    filter={st.active || st.completed ? 'url(#rx-edge-glow)' : undefined}
                  />
                  {st.active && (
                    <path
                      d={edge.d}
                      fill="none"
                      stroke="#bae6fd"
                      strokeWidth={2.5}
                      className="rx-edge-animated"
                    />
                  )}
                  {showParticle && (
                    <circle
                      r={st.active ? 4.2 : 3}
                      fill={st.active ? '#7dd3fc' : '#6ee7b7'}
                      filter="url(#rx-edge-glow)"
                    >
                      <animateMotion
                        dur={st.active ? '1.8s' : '3.6s'}
                        repeatCount="indefinite"
                        path={edge.d}
                      />
                    </circle>
                  )}
                </g>
              );
            })}

            {/* Revision loop label */}
            <text
              x="54"
              y="416"
              fill={revisionCount > 0 ? '#fbbf24' : '#94a3b8'}
              fontSize="10"
              fontFamily="IBM Plex Mono, monospace"
              transform="rotate(-90 54 416)"
              textAnchor="middle"
            >
              Validation Loop ({revisionCount})
            </text>
          </svg>

          {/* Researcher Input Node */}
          <div
            className="absolute -translate-x-1/2 -translate-y-1/2 w-[260px]"
            style={{ left: POSITIONS.input.x, top: POSITIONS.input.y }}
          >
            <div className="px-3.5 py-2 rounded-lg bg-[#0d1935]/90 border border-sky-400/25 text-center">
              <p className="text-[11px] font-semibold text-sky-200">
                Researcher Input
              </p>
              <p className="text-[10px] text-slate-400 truncate">
                Research question · Uploaded PDFs & CSVs
              </p>
            </div>
          </div>

          {/* Seven Agent Interactive Nodes */}
          {SEVEN_AGENTS.map((def) => {
            const state = byId.get(def.id);
            const derived = deriveAgentStatus(def, state, byId);
            const vis = getStatusVisual(derived.key);
            const pos = POSITIONS[def.id];
            const isSelected = selectedAgentId === def.id;

            return (
              <button
                key={def.id}
                type="button"
                onClick={() => onSelectAgent(def.id)}
                className={`absolute -translate-x-1/2 -translate-y-1/2 w-[212px] px-3 py-2.5 rounded-xl border text-left transition-all duration-200 cursor-pointer hover:-translate-y-[56%] ${vis.bg} ${
                  isSelected
                    ? 'border-sky-300 ring-2 ring-sky-400/40 shadow-[0_0_26px_-4px_rgba(56,189,248,0.65)]'
                    : vis.border
                } ${vis.animClass}`}
                style={{ left: pos.x, top: pos.y }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-slate-300 tabular-nums">
                    <span className={vis.text}>{getIcon(def.id)}</span>
                    <span>Agent {String(def.order).padStart(2, '0')}</span>
                  </span>
                  <span className={`inline-flex items-center gap-1 text-[10px] font-medium ${vis.text}`}>
                    {vis.icon}
                    {derived.shortLabel}
                  </span>
                </div>
                <p className="font-display text-xs font-semibold text-white truncate mt-1">
                  {def.name.replace(' Agent', '')}
                </p>
                <div className="flex items-center justify-between gap-2 mt-1.5">
                  <div className="flex-1 h-1 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full origin-left bg-gradient-to-r from-[#2563EB] via-sky-400 to-emerald-400 transition-transform duration-500"
                      style={{ transform: `scaleX(${Math.max(0.02, derived.progress / 100)})` }}
                    />
                  </div>
                  <span className="font-mono text-[10px] text-slate-300 tabular-nums">
                    {derived.progress}%
                  </span>
                </div>
              </button>
            );
          })}

          {/* Human Approval Gate Node */}
          <button
            type="button"
            onClick={onOpenReport}
            className={`absolute -translate-x-1/2 -translate-y-1/2 w-[260px] px-3.5 py-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
              humanApproved
                ? 'bg-[#092420]/90 border-emerald-400/60 text-emerald-100'
                : 'bg-[#171128]/90 border-rose-400/35 hover:border-sky-400/50 text-slate-100'
            }`}
            style={{ left: POSITIONS.approval.x, top: POSITIONS.approval.y }}
          >
            <UserCheck className={`w-4 h-4 shrink-0 ${humanApproved ? 'text-emerald-300' : 'text-rose-300'}`} />
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">Researcher Approval Gate</p>
              <p className="text-[10px] text-slate-400 truncate">
                {humanApproved ? 'Approved · Ready to export' : 'Review final report & export'}
              </p>
            </div>
          </button>
        </div>
      </div>

      {/* Compact Legend */}
      <div className="mt-2 pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1 text-sky-300">
            <Loader2 className="w-3 h-3" /> Running
          </span>
          <span className="inline-flex items-center gap-1 text-emerald-300">
            <CheckCircle2 className="w-3 h-3" /> Completed
          </span>
          <span className="inline-flex items-center gap-1 text-amber-300">
            <AlertTriangle className="w-3 h-3" /> Needs Review
          </span>
          <span className="inline-flex items-center gap-1 text-rose-300">
            <XCircle className="w-3 h-3" /> Failed
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-slate-400">
          <RefreshCw className="w-3 h-3 text-amber-300" /> Parallel Evidence & Critic Loop
        </span>
      </div>
    </div>
  );
}
