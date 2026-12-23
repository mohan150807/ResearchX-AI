import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AgentRunState,
  DatasetAnalysis,
  ResearchProject,
  SEVEN_AGENTS,
} from '../types/research';
import { evaluateMLModelsFromCSV } from '../lib/mlEngine';

interface Props {
  analysis: DatasetAnalysis | null;
  csvText?: string;
  targetVariable?: string;
  predictorVariables?: string[];
  agents?: AgentRunState[];
  projects?: ResearchProject[];
  documentsCount?: number;
  onGoToData: () => void;
}

function pValueLabel(p: number): string {
  if (p < 0.001) return '< 0.001 ***';
  if (p < 0.01) return `${p.toFixed(3)} **`;
  if (p < 0.05) return `${p.toFixed(3)} *`;
  return p.toFixed(3);
}

function corrColor(r: number): string {
  const abs = Math.min(1, Math.abs(r));
  if (r >= 0) {
    return `rgba(29, 78, 216, ${0.08 + abs * 0.65})`;
  }
  return `rgba(190, 18, 60, ${0.08 + abs * 0.65})`;
}

const STATUS_COLORS: Record<string, string> = {
  approved: '#0f766e',
  completed: '#1d4ed8',
  running: '#3b82f6',
  draft: '#64748b',
  revision_required: '#d97706',
  archived: '#94a3b8',
  failed: '#dc2626',
};

export function AnalyticsDashboard({
  analysis,
  csvText = '',
  targetVariable = '',
  predictorVariables = [],
  agents = [],
  projects = [],
  documentsCount = 0,
  onGoToData,
}: Props) {
  const [mode, setMode] = useState<'insights' | 'dataset' | 'ml'>('insights');
  const [selectedHistCol, setSelectedHistCol] = useState<string>('');
  const [testSplitPct, setTestSplitPct] = useState<number>(20);

  const mlResult = useMemo(() => {
    if (!csvText || !analysis?.rowCount) return null;
    const t = targetVariable || analysis.regression?.target || '';
    const preds = predictorVariables.length > 0 ? predictorVariables : analysis.regression?.predictors ?? [];
    return evaluateMLModelsFromCSV(csvText, t, preds, testSplitPct, 42);
  }, [csvText, analysis, targetVariable, predictorVariables, testSplitPct]);

  const perfMetrics = useMemo(() => {
    const completedAgents = agents.filter(
      (a) => a.status === 'completed' || a.status === 'approved'
    ).length;
    const totalLatencyMs = agents.reduce((acc, a) => acc + Math.max(0, a.durationMs), 0);
    const activeCount = agents.filter((a) => a.durationMs > 0).length;
    const avgLatencySec = activeCount > 0 ? totalLatencyMs / 1000 / activeCount : 0;
    const approvedProjects = projects.filter(
      (p) => p.humanApproved || p.status === 'approved'
    ).length;
    const totalRevisions = projects.reduce((sum, p) => sum + (p.revisionCount || 0), 0);

    const agentChartData = SEVEN_AGENTS.map((def) => {
      const state = agents.find((a) => a.agentId === def.id);
      return {
        agent: def.shortName,
        latencySec: state && state.durationMs > 0 ? Number((state.durationMs / 1000).toFixed(2)) : 0,
        attempts: state?.attempt ?? 0,
      };
    });

    const statusCounts: Record<string, number> = {};
    for (const p of projects) {
      statusCounts[p.status] = (statusCounts[p.status] || 0) + 1;
    }
    const statusChartData = Object.entries(statusCounts).map(([status, count]) => ({
      status: status.replace('_', ' '),
      rawStatus: status,
      count,
    }));

    return {
      completedAgents,
      completionPct: Math.round((completedAgents / 7) * 100),
      avgLatencySec,
      approvedProjects,
      totalRevisions,
      agentChartData,
      statusChartData,
    };
  }, [agents, projects]);

  const reg = analysis?.regression ?? null;
  const histStat =
    analysis?.descriptiveStats.find((s) => s.column === selectedHistCol) ??
    analysis?.descriptiveStats[analysis.descriptiveStats.length - 1];

  const corrCols = analysis
    ? Array.from(new Set(analysis.correlations.map((c) => c.colX))).slice(0, 7)
    : [];
  const corrLookup = new Map<string, number>();
  if (analysis) {
    for (const c of analysis.correlations) corrLookup.set(`${c.colX}|${c.colY}`, c.r);
  }

  return (
    <div className="space-y-6">
      {/* Header & Segmented Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">Analytics & Insights</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Monitor research progress, multi-agent performance latency, and empirical OLS regression statistics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => setMode('insights')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'insights' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Progress & Performance
          </button>
          <button
            type="button"
            onClick={() => setMode('dataset')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'dataset' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Dataset & OLS Regression
          </button>
          <button
            type="button"
            onClick={() => setMode('ml')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'ml' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            ML Evaluation
          </button>
        </div>
      </div>

      {mode === 'ml' ? (
        !mlResult ? (
          <div className="bg-white border border-slate-200 rounded-lg p-12 text-center">
            <h3 className="font-display text-lg font-semibold text-slate-900 mb-2">
              Upload a numeric CSV dataset to benchmark ML models
            </h3>
            <p className="text-sm text-slate-600 max-w-md mx-auto mb-5">
              Need at least 18 complete numeric rows with one target and one or more predictors to
              run train/test evaluation comparing Dummy Baseline, OLS, Ridge, and Random Forest.
            </p>
            <button
              type="button"
              onClick={onGoToData}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors cursor-pointer"
            >
              Open Data Lab
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Leakage-Controlled Model Benchmark: {mlResult.target}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">{mlResult.leakageCheckNote}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0 text-xs">
                <label htmlFor="test-split" className="text-slate-600 font-medium whitespace-nowrap">
                  Test Split:
                </label>
                <select
                  id="test-split"
                  value={testSplitPct}
                  onChange={(e) => setTestSplitPct(Number(e.target.value))}
                  className="px-2.5 py-1.5 border border-slate-300 rounded-md bg-white font-mono text-xs"
                >
                  <option value={20}>80 / 20</option>
                  <option value={30}>70 / 30</option>
                  <option value={40}>60 / 40</option>
                </select>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Hold-Out Evaluation Metrics (n_train = {mlResult.trainRows}, n_test = {mlResult.testRows})
                </h3>
                <span className="text-xs text-teal-700 font-medium">
                  Top test R²: {mlResult.bestModel}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="text-left py-2.5 px-4 font-semibold">Model</th>
                      <th className="text-left py-2.5 px-3 font-semibold">Role</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Train R²</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Test R²</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Test RMSE</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Test MAE</th>
                      <th className="text-right py-2.5 px-4 font-semibold">Overfit Gap</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono tabular-nums">
                    {mlResult.models.map((m) => {
                      const isBest = m.model === mlResult.bestModel;
                      return (
                        <tr key={m.model} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-sans font-medium text-slate-900 whitespace-nowrap">
                            {m.model}
                          </td>
                          <td className="py-2.5 px-3 font-sans text-slate-500 whitespace-nowrap">{m.role}</td>
                          <td className="py-2.5 px-3 text-right text-slate-700">{m.trainR2.toFixed(3)}</td>
                          <td className={`py-2.5 px-3 text-right font-semibold ${isBest ? 'text-teal-700' : 'text-slate-900'}`}>
                            {m.testR2.toFixed(3)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-700">{m.testRMSE.toFixed(3)}</td>
                          <td className="py-2.5 px-3 text-right text-slate-700">{m.testMAE.toFixed(3)}</td>
                          <td className={`py-2.5 px-4 text-right ${m.overfitGap > 0.15 ? 'text-amber-700 font-medium' : 'text-slate-600'}`}>
                            {m.overfitGap >= 0 ? `+${m.overfitGap.toFixed(3)}` : m.overfitGap.toFixed(3)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h3 className="font-display text-sm font-semibold text-slate-900 mb-1">
                  Random Forest Feature Importance (%)
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  Variance reduction share across 25 bootstrapped regression trees
                </p>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={mlResult.featureImportance}
                      layout="vertical"
                      margin={{ top: 4, right: 20, bottom: 4, left: 32 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} unit="%" />
                      <YAxis
                        type="category"
                        dataKey="feature"
                        tick={{ fontSize: 11, fill: '#334155' }}
                        width={100}
                      />
                      <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6, borderColor: '#e2e8f0' }} />
                      <Bar dataKey="importance" name="Importance (%)" fill="#0f766e" radius={[0, 3, 3, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h3 className="font-display text-sm font-semibold text-slate-900 mb-1">
                  Unseen Test Set: Actual vs. Random Forest
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  Hold-out predictions across unseen evaluation rows
                </p>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{ top: 8, right: 16, bottom: 12, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        type="number"
                        dataKey="actual"
                        name="Actual"
                        domain={['auto', 'auto']}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                      />
                      <YAxis
                        type="number"
                        dataKey="rfPred"
                        name="RF Predicted"
                        domain={['auto', 'auto']}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                      />
                      <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6, borderColor: '#e2e8f0' }} />
                      <Scatter name="Test rows" data={mlResult.predictionsSample} fill="#1d4ed8" fillOpacity={0.8} />
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        )
      ) : mode === 'insights' ? (
        <div className="space-y-6">
          {/* Progress & Performance KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Total Projects</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                {projects.length}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Approved Reports</p>
              <p className="font-mono text-2xl font-semibold text-teal-700 tabular-nums mt-1">
                {perfMetrics.approvedProjects}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Pipeline Progress</p>
              <p className="font-mono text-2xl font-semibold text-blue-700 tabular-nums mt-1">
                {perfMetrics.completionPct}%
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Avg Agent Latency</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                {perfMetrics.avgLatencySec > 0 ? `${perfMetrics.avgLatencySec.toFixed(1)}s` : '—'}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Sources Attached</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                {documentsCount}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Total Revisions</p>
              <p className="font-mono text-2xl font-semibold text-amber-700 tabular-nums mt-1">
                {perfMetrics.totalRevisions}
              </p>
            </div>
          </div>

          {/* Performance Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-1">
                Agent Execution Latency (seconds)
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Measured runtime per agent on the active research project
              </p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={perfMetrics.agentChartData} margin={{ top: 8, right: 12, bottom: 8, left: -12 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="agent" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6, borderColor: '#e2e8f0' }} />
                    <Bar dataKey="latencySec" name="Latency (s)" fill="#1d4ed8" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-1">
                Agent Attempts & Retries
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Number of execution invocations including critic-triggered revisions
              </p>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={perfMetrics.agentChartData} margin={{ top: 8, right: 12, bottom: 8, left: -12 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="agent" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                    <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6, borderColor: '#e2e8f0' }} />
                    <Bar dataKey="attempts" name="Attempts" fill="#0f766e" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Portfolio Project Status Distribution */}
          {perfMetrics.statusChartData.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-1">
                Project Status Breakdown
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Distribution across all projects stored in your Research Library
              </p>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={perfMetrics.statusChartData} margin={{ top: 8, right: 16, bottom: 8, left: -12 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="status" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                    <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6, borderColor: '#e2e8f0' }} />
                    <Bar dataKey="count" name="Projects" radius={[3, 3, 0, 0]}>
                      {perfMetrics.statusChartData.map((entry, idx) => (
                        <Cell
                          key={idx}
                          fill={STATUS_COLORS[entry.rawStatus] ?? '#1d4ed8'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      ) : !analysis || !analysis.rowCount ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center">
          <h3 className="font-display text-lg font-semibold text-slate-900 mb-2">
            No empirical dataset analyzed yet
          </h3>
          <p className="text-sm text-slate-600 max-w-md mx-auto mb-5">
            Upload a CSV dataset or load the reproducible student performance cohort in the Data Lab to
            unlock OLS regression tables, correlation matrices, and diagnostic charts.
          </p>
          <button
            type="button"
            onClick={onGoToData}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 transition-colors cursor-pointer"
          >
            Open Data Lab
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Model Fit KPI Row */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Observations (n)</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                {reg?.n ?? analysis.rowCount}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">R-squared</p>
              <p className="font-mono text-2xl font-semibold text-blue-700 tabular-nums mt-1">
                {reg ? reg.rSquared.toFixed(3) : '—'}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Adj. R-squared</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                {reg ? reg.adjRSquared.toFixed(3) : '—'}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">F-statistic</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                {reg ? reg.fStat.toFixed(2) : '—'}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">RMSE</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                {reg ? reg.rmse.toFixed(2) : '—'}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <p className="text-xs text-slate-500">Durbin-Watson</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                {reg ? reg.durbinWatson.toFixed(2) : '—'}
              </p>
            </div>
          </div>

          {/* Exact OLS Coefficients Table */}
          {reg && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Ordinary Least Squares (OLS) Summary
                  </h3>
                  <p className="text-xs font-mono text-slate-500 mt-0.5">
                    {reg.target} ~ {reg.predictors.join(' + ')} · F({reg.dfModel}, {reg.dfResid}) = {reg.fStat.toFixed(2)} (p {reg.fPValue < 0.001 ? '< 0.001' : `= ${reg.fPValue.toFixed(4)}`})
                  </p>
                </div>
                <p className="text-[11px] text-slate-500">
                  * p &lt; 0.05 · ** p &lt; 0.01 · *** p &lt; 0.001
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="text-left py-2.5 px-4 font-semibold">Term</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Coef (β)</th>
                      <th className="text-right py-2.5 px-3 font-semibold">Std Err</th>
                      <th className="text-right py-2.5 px-3 font-semibold">t</th>
                      <th className="text-right py-2.5 px-3 font-semibold">P&gt;|t|</th>
                      <th className="text-right py-2.5 px-4 font-semibold">95% CI</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono tabular-nums">
                    {reg.coefficients.map((c) => (
                      <tr key={c.term} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-medium text-slate-900">{c.term}</td>
                        <td className="py-2.5 px-3 text-right text-slate-900">{c.coef.toFixed(4)}</td>
                        <td className="py-2.5 px-3 text-right text-slate-600">{c.stdErr.toFixed(4)}</td>
                        <td className="py-2.5 px-3 text-right text-slate-700">{c.tStat.toFixed(3)}</td>
                        <td
                          className={`py-2.5 px-3 text-right font-medium ${
                            c.pValue < 0.05 ? 'text-teal-700' : 'text-slate-500'
                          }`}
                        >
                          {pValueLabel(c.pValue)}
                        </td>
                        <td className="py-2.5 px-4 text-right text-slate-600">
                          [{c.ciLow.toFixed(3)}, {c.ciHigh.toFixed(3)}]
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Charts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {reg && reg.fittedSample.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h3 className="font-display text-sm font-semibold text-slate-900 mb-1">
                  Actual vs. Predicted ({reg.target})
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  OLS fit diagnostic across sample observations (MAE = {reg.mae.toFixed(2)})
                </p>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{ top: 8, right: 16, bottom: 12, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        type="number"
                        dataKey="actual"
                        name="Actual"
                        domain={['auto', 'auto']}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        label={{ value: 'Actual', position: 'insideBottom', offset: -6, fontSize: 11, fill: '#64748b' }}
                      />
                      <YAxis
                        type="number"
                        dataKey="predicted"
                        name="Predicted"
                        domain={['auto', 'auto']}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                      />
                      <Tooltip
                        cursor={{ strokeDasharray: '3 3' }}
                        contentStyle={{ fontSize: 12, borderRadius: 6, borderColor: '#e2e8f0' }}
                      />
                      <Scatter name="Observations" data={reg.fittedSample} fill="#1d4ed8" fillOpacity={0.75} />
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {histStat && (
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <div className="flex items-center justify-between gap-2 mb-4">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      Variable Distribution
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                      Mean {histStat.mean.toFixed(2)} · SD {histStat.sd.toFixed(2)}
                    </p>
                  </div>
                  <select
                    value={histStat.column}
                    onChange={(e) => setSelectedHistCol(e.target.value)}
                    className="px-2.5 py-1 text-xs font-mono border border-slate-300 rounded-md bg-white"
                  >
                    {analysis.descriptiveStats.map((s) => (
                      <option key={s.column} value={s.column}>
                        {s.column}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={histStat.histogram} margin={{ top: 8, right: 12, bottom: 16, left: -12 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="bin"
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        angle={-20}
                        textAnchor="end"
                      />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                      <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6, borderColor: '#e2e8f0' }} />
                      <Bar dataKey="count" fill="#0f766e" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {reg && reg.fittedSample.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h3 className="font-display text-sm font-semibold text-slate-900 mb-1">
                  Residuals vs. Fitted Values
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  Inspect homoscedasticity around zero error baseline
                </p>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{ top: 8, right: 16, bottom: 12, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        type="number"
                        dataKey="predicted"
                        name="Fitted"
                        domain={['auto', 'auto']}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                      />
                      <YAxis
                        type="number"
                        dataKey="residual"
                        name="Residual"
                        domain={['auto', 'auto']}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                      />
                      <ReferenceLine y={0} stroke="#64748b" strokeDasharray="4 4" />
                      <Tooltip contentStyle={{ fontSize: 12, borderRadius: 6, borderColor: '#e2e8f0' }} />
                      <Scatter name="Residuals" data={reg.fittedSample} fill="#0f766e" fillOpacity={0.75} />
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {corrCols.length > 1 && (
              <div className="bg-white border border-slate-200 rounded-lg p-5 overflow-x-auto">
                <h3 className="font-display text-sm font-semibold text-slate-900 mb-1">
                  Pearson Correlation Matrix (r)
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  Cobalt = positive correlation · Crimson = negative correlation
                </p>
                <table className="w-full text-[11px] font-mono tabular-nums border-separate border-spacing-1">
                  <thead>
                    <tr>
                      <th className="p-1" />
                      {corrCols.map((c) => (
                        <th key={c} className="p-1 text-slate-600 font-medium text-center max-w-[72px] truncate" title={c}>
                          {c.slice(0, 7)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {corrCols.map((rowCol) => (
                      <tr key={rowCol}>
                        <td className="pr-2 py-1 text-slate-700 font-medium text-right whitespace-nowrap">
                          {rowCol.slice(0, 12)}
                        </td>
                        {corrCols.map((colCol) => {
                          const r = corrLookup.get(`${rowCol}|${colCol}`) ?? 0;
                          const highContrast = Math.abs(r) > 0.55;
                          return (
                            <td
                              key={colCol}
                              title={`${rowCol} vs ${colCol}: r = ${r.toFixed(3)}`}
                              className={`p-2 text-center rounded ${
                                highContrast ? 'text-white font-medium' : 'text-slate-800'
                              }`}
                              style={{ backgroundColor: corrColor(r) }}
                            >
                              {r.toFixed(2)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
