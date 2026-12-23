import { useState } from 'react';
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
  BarChart3,
  Check,
  ListChecks,
  Play,
  RotateCcw,
  Save,
  Sliders,
} from 'lucide-react';
import {
  AgentId,
  CitationStyle,
  ReasoningDepth,
  UserProfile,
} from '../types/research';
import { AgentPerfMetric, TaskRow } from '../lib/controlCenterMetrics';

interface BottomModulesProps {
  perfMetrics: AgentPerfMetric[];
  taskRows: TaskRow[];
  documentsCount: number;
  profile: UserProfile | null;
  runningAny: boolean;
  onSaveSettings?: (
    updates: Pick<
      UserProfile,
      'citationStyle' | 'reasoningDepth' | 'autoValidate' | 'maxRevisions' | 'displayName'
    >
  ) => Promise<void>;
  onInspectAgent: (agentId: AgentId, tab: 'output' | 'logs') => void;
  onRerunAgent: (agentId: AgentId) => Promise<void>;
  autoFocusRunning: boolean;
  onToggleAutoFocusRunning: (next: boolean) => void;
}

export function ControlCenterBottomModules({
  perfMetrics,
  taskRows,
  documentsCount,
  profile,
  runningAny,
  onSaveSettings,
  onInspectAgent,
  onRerunAgent,
  autoFocusRunning,
  onToggleAutoFocusRunning,
}: BottomModulesProps) {
  const [activeModule, setActiveModule] = useState<'analytics' | 'tasks' | 'automation'>('analytics');
  const [taskFilter, setTaskFilter] = useState<'all' | 'active' | 'completed' | 'attention'>('all');

  const [autoValidate, setAutoValidate] = useState(profile?.autoValidate ?? true);
  const [maxRevisions, setMaxRevisions] = useState(profile?.maxRevisions ?? 1);
  const [reasoningDepth, setReasoningDepth] = useState<ReasoningDepth>(
    profile?.reasoningDepth ?? 'medium'
  );
  const [citationStyle, setCitationStyle] = useState<CitationStyle>(
    profile?.citationStyle ?? 'APA'
  );
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);

  const totalDurationSec = perfMetrics.reduce((s, m) => s + m.durationSec, 0);
  const totalEstTokens = perfMetrics.reduce((s, m) => s + m.estTokens, 0);
  const totalCompleted = perfMetrics.reduce((s, m) => s + m.tasksCompleted, 0);
  const totalFailed = perfMetrics.reduce((s, m) => s + m.failedCount, 0);

  const filteredTasks = taskRows.filter((row) => {
    if (taskFilter === 'active') return row.status === 'running' || row.status === 'pending';
    if (taskFilter === 'completed') return row.status === 'completed';
    if (taskFilter === 'attention') return row.status === 'failed' || row.status === 'needs_review';
    return true;
  });

  const handleSaveAutomation = async () => {
    if (!profile || !onSaveSettings) return;
    setSaving(true);
    setSavedFlag(false);
    try {
      await onSaveSettings({
        displayName: profile.displayName,
        autoValidate,
        maxRevisions,
        reasoningDepth,
        citationStyle,
      });
      setSavedFlag(true);
      setTimeout(() => setSavedFlag(false), 2600);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rx-glass-panel rounded-xl p-5">
      {/* Module Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-5 border-b border-white/10">
        <div>
          <h2 className="font-display text-base font-bold text-white">
            Operations & Analytics
          </h2>
          <p className="text-xs text-slate-400">
            Performance telemetry, task assignments, and automation rules derived from live project state.
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-white/[0.04] border border-white/10 rounded-lg self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveModule('analytics')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
              activeModule === 'analytics'
                ? 'bg-gradient-to-r from-[#2563EB] to-[#701C3A] text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Performance Analytics
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('tasks')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
              activeModule === 'tasks'
                ? 'bg-gradient-to-r from-[#2563EB] to-[#701C3A] text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5" />
            Task Management ({taskRows.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('automation')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
              activeModule === 'automation'
                ? 'bg-gradient-to-r from-[#2563EB] to-[#701C3A] text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            Automation Settings
          </button>
        </div>
      </div>

      {/* Module 5: Performance Analytics */}
      {activeModule === 'analytics' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 pb-4 border-b border-white/10">
            <div>
              <p className="text-[11px] text-slate-400">Total Execution Time</p>
              <p className="font-mono text-2xl font-bold text-white tabular-nums mt-0.5">
                {totalDurationSec.toFixed(1)}
                <span className="text-xs font-normal text-slate-400 ml-1">s</span>
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Tasks Completed</p>
              <p className="font-mono text-2xl font-bold text-emerald-300 tabular-nums mt-0.5">
                {totalCompleted}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Failed Tasks</p>
              <p className="font-mono text-2xl font-bold text-rose-300 tabular-nums mt-0.5">
                {totalFailed}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Est. Output Tokens</p>
              <p className="font-mono text-2xl font-bold text-sky-300 tabular-nums mt-0.5">
                {totalEstTokens.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Project Files Indexed</p>
              <p className="font-mono text-2xl font-bold text-white tabular-nums mt-0.5">
                {documentsCount}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div>
              <h3 className="text-xs font-semibold text-slate-200 mb-3">
                Execution Time per Agent (seconds)
              </h3>
              <div className="h-56 w-full bg-[#040a18]/70 border border-white/10 rounded-lg p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={perfMetrics}>
                    <CartesianGrid stroke="rgba(148,163,184,0.12)" vertical={false} />
                    <XAxis
                      dataKey="shortName"
                      tick={{ fill: '#cbd5e1', fontSize: 11 }}
                      axisLine={{ stroke: 'rgba(148,163,184,0.2)' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#94a3b8', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#070f22',
                        border: '1px solid rgba(56,189,248,0.35)',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: '#f8fafc',
                      }}
                    />
                    <Bar dataKey="durationSec" name="Duration (s)" radius={[4, 4, 0, 0]}>
                      {perfMetrics.map((m) => (
                        <Cell
                          key={m.agentId}
                          fill={
                            m.status === 'failed'
                              ? '#f43f5e'
                              : m.status === 'running'
                                ? '#38bdf8'
                                : m.status === 'completed'
                                  ? '#34d399'
                                  : '#3b82f6'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-slate-200 mb-3">
                Estimated Token Output Footprint (chars ÷ 4)
              </h3>
              <div className="h-56 w-full bg-[#040a18]/70 border border-white/10 rounded-lg p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={perfMetrics}>
                    <CartesianGrid stroke="rgba(148,163,184,0.12)" vertical={false} />
                    <XAxis
                      dataKey="shortName"
                      tick={{ fill: '#cbd5e1', fontSize: 11 }}
                      axisLine={{ stroke: 'rgba(148,163,184,0.2)' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#94a3b8', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#070f22',
                        border: '1px solid rgba(225,29,116,0.35)',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: '#f8fafc',
                      }}
                    />
                    <Bar dataKey="estTokens" name="Est. Tokens" fill="#e11d74" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
          <p className="text-[11px] text-slate-400">
            Token usage is estimated locally from persisted summary and structured JSON sizes (approx. 4 characters per token) because the backend API does not emit billing token counts.
          </p>
        </div>
      )}

      {/* Module 3: Task Management */}
      {activeModule === 'tasks' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex p-1 bg-white/[0.04] border border-white/10 rounded-lg">
              {(
                [
                  ['all', 'All'],
                  ['active', 'Active / Ready'],
                  ['completed', 'Completed'],
                  ['attention', 'Needs Attention'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTaskFilter(key)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap cursor-pointer ${
                    taskFilter === key
                      ? 'bg-sky-500/25 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              Showing {filteredTasks.length} of {taskRows.length} agent tasks
            </span>
          </div>

          <div className="overflow-x-auto border border-white/10 rounded-lg">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-white/[0.05] border-b border-white/10 text-slate-300">
                  <th className="text-left py-2.5 px-3 font-semibold">Agent</th>
                  <th className="text-left py-2.5 px-3 font-semibold">Task Objective</th>
                  <th className="text-left py-2.5 px-3 font-semibold">Priority</th>
                  <th className="text-left py-2.5 px-3 font-semibold">Stage Window</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Progress</th>
                  <th className="text-left py-2.5 px-3 font-semibold">Status</th>
                  <th className="text-right py-2.5 px-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredTasks.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-white/10 last:border-0 hover:bg-white/[0.03] transition-colors"
                  >
                    <td className="py-2.5 px-3 font-medium text-white whitespace-nowrap">
                      {String(row.agentOrder).padStart(2, '0')}. {row.agentShortName}
                    </td>
                    <td className="py-2.5 px-3 text-slate-200 max-w-sm">
                      <p className="line-clamp-2">{row.objective}</p>
                    </td>
                    <td
                      className={`py-2.5 px-3 font-mono text-[11px] whitespace-nowrap ${
                        row.priority === 'Critical'
                          ? 'text-rose-300'
                          : row.priority === 'High'
                            ? 'text-amber-300'
                            : 'text-slate-300'
                      }`}
                    >
                      {row.priority}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                      {row.stageWindow}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-sky-200 tabular-nums whitespace-nowrap">
                      {row.progress}%
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`text-[11px] font-medium ${
                          row.status === 'completed'
                            ? 'text-emerald-300'
                            : row.status === 'running'
                              ? 'text-sky-300'
                              : row.status === 'failed'
                                ? 'text-rose-300'
                                : row.status === 'needs_review'
                                  ? 'text-amber-300'
                                  : 'text-slate-400'
                        }`}
                      >
                        {row.statusLabel}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onInspectAgent(row.agentId, 'output')}
                          className="px-2 py-1 text-[11px] text-slate-200 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] rounded cursor-pointer"
                        >
                          Details
                        </button>
                        <button
                          type="button"
                          disabled={runningAny}
                          onClick={() => onRerunAgent(row.agentId)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-200 hover:text-white bg-sky-500/15 hover:bg-sky-500/30 rounded cursor-pointer disabled:opacity-40"
                        >
                          {row.status === 'failed' ? (
                            <RotateCcw className="w-3 h-3" />
                          ) : (
                            <Play className="w-3 h-3" />
                          )}
                          {row.status === 'failed' ? 'Retry' : 'Run'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Module 6: Automation Settings */}
      {activeModule === 'automation' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="p-4 rounded-lg bg-white/[0.03] border border-white/10 flex items-start justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-white">Auto-Validate via Critic</p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Automatically trigger Validation & Critical Review before drafting the final report.
                </p>
              </div>
              <input
                type="checkbox"
                checked={autoValidate}
                onChange={(e) => setAutoValidate(e.target.checked)}
                className="mt-1 accent-sky-500 w-4 h-4 shrink-0"
              />
            </label>

            <label className="p-4 rounded-lg bg-white/[0.03] border border-white/10 flex items-start justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-white">Auto-Focus Active Agent</p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Automatically highlight the currently executing agent node during live pipeline runs.
                </p>
              </div>
              <input
                type="checkbox"
                checked={autoFocusRunning}
                onChange={(e) => onToggleAutoFocusRunning(e.target.checked)}
                className="mt-1 accent-sky-500 w-4 h-4 shrink-0"
              />
            </label>

            <div className="p-4 rounded-lg bg-white/[0.03] border border-white/10">
              <label className="block text-xs font-semibold text-white mb-1">
                Max Validation Retry Cycles
              </label>
              <p className="text-[11px] text-slate-400 mb-3">
                Maximum automated loops back to Hypotheses & Experiments when warnings occur.
              </p>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={3}
                  step={1}
                  value={maxRevisions}
                  onChange={(e) => setMaxRevisions(Number(e.target.value))}
                  className="flex-1 accent-sky-500"
                />
                <span className="font-mono text-sm font-bold text-sky-300 tabular-nums w-6 text-right">
                  {maxRevisions}
                </span>
              </div>
            </div>

            <div className="p-4 rounded-lg bg-white/[0.03] border border-white/10 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-white mb-1">
                  Reasoning Depth & Citation Style
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={reasoningDepth}
                    onChange={(e) => setReasoningDepth(e.target.value as ReasoningDepth)}
                    className="px-2.5 py-1.5 text-xs text-white bg-[#040a18] border border-white/15 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                  >
                    <option value="low">Low (Fast)</option>
                    <option value="medium">Medium (Balanced)</option>
                    <option value="high">High (Deep)</option>
                  </select>
                  <select
                    value={citationStyle}
                    onChange={(e) => setCitationStyle(e.target.value as CitationStyle)}
                    className="px-2.5 py-1.5 text-xs text-white bg-[#040a18] border border-white/15 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-400/40"
                  >
                    <option value="APA">APA</option>
                    <option value="IEEE">IEEE</option>
                    <option value="Vancouver">Vancouver</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 p-4 rounded-lg bg-[#040a18]/75 border border-sky-400/20 space-y-3">
            <h3 className="text-xs font-semibold text-sky-200">Orchestration Persistence</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Changes to auto-validation, retry cycles, reasoning depth, and citation style are saved directly to your researcher profile and applied to the next pipeline run.
            </p>
            <button
              type="button"
              disabled={!profile || !onSaveSettings || saving}
              onClick={handleSaveAutomation}
              className="rx-neon-btn w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50"
            >
              {savedFlag ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Settings Saved
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving...' : 'Save Automation Settings'}
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
