import Papa from 'papaparse';
import { evaluateMLModelsFromCSV, MLEvaluationResult } from './mlEngine';

export type TaskMode = 'regression' | 'classification';

export type AlgorithmId =
  | 'mean_baseline'
  | 'ols'
  | 'ridge'
  | 'random_forest'
  | 'logistic_regression'
  | 'decision_stump';

export interface ExperimentHyperparameters {
  testSplitPct: number;
  seed: number;
  learningRate: number;
  epochs: number;
  batchSize: number;
  ridgeLambda: number;
  treesCount: number;
}

export interface ClassificationModelMetric {
  model: string;
  role: string;
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  rocAuc: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

export interface ExperimentRunRecord {
  id: string;
  title: string;
  mode: TaskMode;
  createdAt: string;
  durationMs: number;
  datasetName: string;
  hypothesisId: string;
  hypothesisH0: string;
  hypothesisH1: string;
  target: string;
  predictors: string[];
  confounders: string[];
  controls: string[];
  selectedAlgorithms: AlgorithmId[];
  hyperparameters: ExperimentHyperparameters;
  bestModel: string;
  primaryMetricName: string;
  primaryMetricValue: number;
  regressionResult?: MLEvaluationResult;
  classificationModels?: ClassificationModelMetric[];
  leakageCheckNote: string;
  rowCountUsed: number;
  trainRows: number;
  testRows: number;
  logs: string[];
  status: 'completed' | 'failed';
  notes?: string;
}

function mulberry32(seed: number) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function detectTargetMode(csvText: string, target: string): TaskMode {
  if (!csvText || !target) return 'regression';
  const parsed = Papa.parse<Record<string, unknown>>(csvText, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: true,
    preview: 250,
  });
  const unique = new Set<string>();
  for (const row of parsed.data ?? []) {
    const val = row?.[target];
    if (val === null || val === undefined || String(val).trim() === '') continue;
    unique.add(String(val).trim());
    if (unique.size > 3) return 'regression';
  }
  return unique.size === 2 ? 'classification' : 'regression';
}

function computeROC_AUC(yTrue: number[], scores: number[]): number {
  const pos = yTrue.filter((y) => y === 1).length;
  const neg = yTrue.length - pos;
  if (pos === 0 || neg === 0) return 0.5;
  const pairs = yTrue.map((y, i) => ({ y, s: scores[i] })).sort((a, b) => b.s - a.s);
  let tp = 0;
  let fp = 0;
  let prevTp = 0;
  let prevFp = 0;
  let auc = 0;
  for (const p of pairs) {
    if (p.y === 1) tp += 1;
    else fp += 1;
    auc += ((fp - prevFp) * (tp + prevTp)) / 2;
    prevTp = tp;
    prevFp = fp;
  }
  return Math.round((auc / (pos * neg)) * 10000) / 10000;
}

function computeClassMetrics(
  model: string,
  role: string,
  yTrue: number[],
  probs: number[]
): ClassificationModelMetric {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (let i = 0; i < yTrue.length; i++) {
    const pred = probs[i] >= 0.5 ? 1 : 0;
    if (yTrue[i] === 1 && pred === 1) tp++;
    else if (yTrue[i] === 0 && pred === 1) fp++;
    else if (yTrue[i] === 0 && pred === 0) tn++;
    else fn++;
  }
  const n = Math.max(1, yTrue.length);
  const accuracy = (tp + tn) / n;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return {
    model,
    role,
    accuracy: Math.round(accuracy * 10000) / 10000,
    precision: Math.round(precision * 10000) / 10000,
    recall: Math.round(recall * 10000) / 10000,
    f1: Math.round(f1 * 10000) / 10000,
    rocAuc: computeROC_AUC(yTrue, probs),
    tp,
    fp,
    tn,
    fn,
  };
}

function sigmoid(z: number): number {
  const clamped = Math.max(-25, Math.min(25, z));
  return 1 / (1 + Math.exp(-clamped));
}

function runBinaryClassificationFromCSV(
  csvText: string,
  target: string,
  predictors: string[],
  selectedAlgorithms: AlgorithmId[],
  params: ExperimentHyperparameters
): {
  models: ClassificationModelMetric[];
  totalRows: number;
  trainRows: number;
  testRows: number;
  leakageCheckNote: string;
  logs: string[];
} | null {
  const cleanPredictors = predictors.filter((p) => p !== target);
  if (!target || cleanPredictors.length === 0) return null;

  const parsed = Papa.parse<Record<string, unknown>>(csvText, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: true,
  });

  const labelSet: string[] = [];
  const rows: Array<{ x: number[]; rawY: string }> = [];
  for (const row of parsed.data ?? []) {
    const rawTarget = row?.[target];
    if (rawTarget === null || rawTarget === undefined || String(rawTarget).trim() === '') continue;
    const rawStr = String(rawTarget).trim();
    if (!labelSet.includes(rawStr)) labelSet.push(rawStr);
    const xr: number[] = [];
    let ok = true;
    for (const p of cleanPredictors) {
      const xv = toNum(row?.[p]);
      if (xv === null) {
        ok = false;
        break;
      }
      xr.push(xv);
    }
    if (ok) rows.push({ x: xr, rawY: rawStr });
  }

  if (rows.length < 16 || labelSet.length !== 2) return null;
  const sortedLabels = [...labelSet].sort();
  const posLabel = sortedLabels[1];

  const X = rows.map((r) => r.x);
  const y = rows.map((r) => (r.rawY === posLabel ? 1 : 0));

  const rng = mulberry32(params.seed);
  const indices = Array.from({ length: y.length }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  const testCount = Math.max(4, Math.round(y.length * (params.testSplitPct / 100)));
  const testIdx = indices.slice(0, testCount);
  const trainIdx = indices.slice(testCount);

  const XTrain = trainIdx.map((i) => X[i]);
  const yTrain = trainIdx.map((i) => y[i]);
  const XTest = testIdx.map((i) => X[i]);
  const yTest = testIdx.map((i) => y[i]);

  // Fit standardization on train ONLY (leakage guard)
  const k = cleanPredictors.length;
  const means = Array(k).fill(0);
  const stds = Array(k).fill(1);
  for (let j = 0; j < k; j++) {
    const m = XTrain.reduce((a, r) => a + r[j], 0) / XTrain.length;
    const v = XTrain.reduce((a, r) => a + (r[j] - m) ** 2, 0) / XTrain.length;
    means[j] = m;
    stds[j] = Math.sqrt(v) > 1e-8 ? Math.sqrt(v) : 1;
  }
  const scale = (row: number[]) => row.map((val, j) => (val - means[j]) / stds[j]);
  const XTrainS = XTrain.map(scale);
  const XTestS = XTest.map(scale);

  const logs: string[] = [
    `Parsed ${y.length} complete rows for binary target "${target}" (positive class: "${posLabel}").`,
    `Strict hold-out split: train n=${XTrain.length}, test n=${XTest.length}, seed=${params.seed}.`,
    `Standardized ${k} predictor(s) using training-split statistics only.`,
  ];

  const models: ClassificationModelMetric[] = [];

  // Baseline majority probability
  const posRate = yTrain.reduce<number>((a, b) => a + b, 0) / yTrain.length;
  models.push(
    computeClassMetrics(
      'Majority Baseline',
      'Dummy benchmark',
      yTest,
      yTest.map(() => posRate)
    )
  );

  if (selectedAlgorithms.includes('logistic_regression') || models.length === 1) {
    const w = Array(k).fill(0);
    let b = 0;
    const lr = Math.max(0.005, Math.min(1, params.learningRate));
    const epochs = Math.max(20, Math.min(600, params.epochs));
    for (let ep = 0; ep < epochs; ep++) {
      const gradW = Array(k).fill(0);
      let gradB = 0;
      for (let i = 0; i < XTrainS.length; i++) {
        let z = b;
        for (let j = 0; j < k; j++) z += w[j] * XTrainS[i][j];
        const diff = sigmoid(z) - yTrain[i];
        gradB += diff;
        for (let j = 0; j < k; j++) gradW[j] += diff * XTrainS[i][j];
      }
      b -= (lr * gradB) / XTrainS.length;
      for (let j = 0; j < k; j++) {
        w[j] -= (lr * (gradW[j] / XTrainS.length + 0.01 * w[j]));
      }
    }
    const probs = XTestS.map((r) => {
      let z = b;
      for (let j = 0; j < k; j++) z += w[j] * r[j];
      return sigmoid(z);
    });
    models.push(computeClassMetrics('Logistic Regression (L2)', 'Interpretable linear', yTest, probs));
    logs.push(`Trained Logistic Regression (${epochs} epochs, lr=${lr}).`);
  }

  if (selectedAlgorithms.includes('decision_stump')) {
    let bestFeat = 0;
    let bestThresh = 0;
    let bestAcc = -1;
    let bestPosRight = true;
    for (let j = 0; j < k; j++) {
      const vals = XTrainS.map((r) => r[j]).sort((a, b) => a - b);
      for (let s = 1; s < 10; s++) {
        const thresh = vals[Math.floor((vals.length * s) / 10)];
        let rightHits = 0;
        let leftHits = 0;
        for (let i = 0; i < XTrainS.length; i++) {
          const isR = XTrainS[i][j] > thresh ? 1 : 0;
          if (isR === yTrain[i]) rightHits++;
          if (1 - isR === yTrain[i]) leftHits++;
        }
        const acc = Math.max(rightHits, leftHits) / XTrainS.length;
        if (acc > bestAcc) {
          bestAcc = acc;
          bestFeat = j;
          bestThresh = thresh;
          bestPosRight = rightHits >= leftHits;
        }
      }
    }
    const probs = XTestS.map((r) => {
      const cond = r[bestFeat] > bestThresh;
      const predPos = bestPosRight ? cond : !cond;
      return predPos ? 0.85 : 0.15;
    });
    models.push(computeClassMetrics('Decision Tree Stump', 'Single-split rule', yTest, probs));
    logs.push(`Fit Decision Stump on feature "${cleanPredictors[bestFeat]}".`);
  }

  return {
    models,
    totalRows: y.length,
    trainRows: XTrain.length,
    testRows: XTest.length,
    leakageCheckNote: `Strict hold-out split (${100 - params.testSplitPct}/${params.testSplitPct}, seed=${params.seed}): feature scaling and model parameters were fit on training rows only (n=${XTrain.length}) and evaluated on unseen test rows (n=${XTest.length}).`,
    logs,
  };
}

export function executeExperimentRun(params: {
  title: string;
  csvText: string;
  datasetName: string;
  mode: TaskMode;
  target: string;
  predictors: string[];
  controls: string[];
  confounders: string[];
  hypothesisId: string;
  hypothesisH0: string;
  hypothesisH1: string;
  selectedAlgorithms: AlgorithmId[];
  hyperparameters: ExperimentHyperparameters;
  primaryMetricName: string;
}): ExperimentRunRecord {
  const start = performance.now();
  const id = `exp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  if (params.mode === 'classification') {
    const res = runBinaryClassificationFromCSV(
      params.csvText,
      params.target,
      params.predictors,
      params.selectedAlgorithms,
      params.hyperparameters
    );
    const durationMs = Math.max(12, Math.round(performance.now() - start));
    if (!res) {
      return {
        id,
        title: params.title,
        mode: 'classification',
        createdAt: new Date().toISOString(),
        durationMs,
        datasetName: params.datasetName,
        hypothesisId: params.hypothesisId,
        hypothesisH0: params.hypothesisH0,
        hypothesisH1: params.hypothesisH1,
        target: params.target,
        predictors: params.predictors,
        controls: params.controls,
        confounders: params.confounders,
        selectedAlgorithms: params.selectedAlgorithms,
        hyperparameters: params.hyperparameters,
        bestModel: '—',
        primaryMetricName: params.primaryMetricName,
        primaryMetricValue: 0,
        leakageCheckNote: 'Target column must be binary (exactly 2 distinct classes) with at least 16 valid rows.',
        rowCountUsed: 0,
        trainRows: 0,
        testRows: 0,
        logs: ['Experiment aborted: dataset does not meet binary classification requirements (need 2 target classes and ≥16 numeric rows).'],
        status: 'failed',
      };
    }

    const sorted = [...res.models].sort((a, b) => {
      if (params.primaryMetricName === 'ROC-AUC') return b.rocAuc - a.rocAuc;
      if (params.primaryMetricName === 'F1-score') return b.f1 - a.f1;
      return b.accuracy - a.accuracy;
    });
    const best = sorted[0];
    const bestVal =
      params.primaryMetricName === 'ROC-AUC'
        ? best.rocAuc
        : params.primaryMetricName === 'F1-score'
          ? best.f1
          : best.accuracy;

    return {
      id,
      title: params.title,
      mode: 'classification',
      createdAt: new Date().toISOString(),
      durationMs,
      datasetName: params.datasetName,
      hypothesisId: params.hypothesisId,
      hypothesisH0: params.hypothesisH0,
      hypothesisH1: params.hypothesisH1,
      target: params.target,
      predictors: params.predictors,
      controls: params.controls,
      confounders: params.confounders,
      selectedAlgorithms: params.selectedAlgorithms,
      hyperparameters: params.hyperparameters,
      bestModel: best.model,
      primaryMetricName: params.primaryMetricName,
      primaryMetricValue: bestVal,
      classificationModels: res.models,
      leakageCheckNote: res.leakageCheckNote,
      rowCountUsed: res.totalRows,
      trainRows: res.trainRows,
      testRows: res.testRows,
      logs: [...res.logs, `Completed in ${durationMs}ms. Best model: ${best.model} (${params.primaryMetricName}: ${bestVal}).`],
      status: 'completed',
    };
  }

  // Regression mode via existing deterministic mlEngine
  const reg = evaluateMLModelsFromCSV(
    params.csvText,
    params.target,
    params.predictors,
    params.hyperparameters.testSplitPct,
    params.hyperparameters.seed
  );
  const durationMs = Math.max(12, Math.round(performance.now() - start));

  if (!reg) {
    return {
      id,
      title: params.title,
      mode: 'regression',
      createdAt: new Date().toISOString(),
      durationMs,
      datasetName: params.datasetName,
      hypothesisId: params.hypothesisId,
      hypothesisH0: params.hypothesisH0,
      hypothesisH1: params.hypothesisH1,
      target: params.target,
      predictors: params.predictors,
      controls: params.controls,
      confounders: params.confounders,
      selectedAlgorithms: params.selectedAlgorithms,
      hyperparameters: params.hyperparameters,
      bestModel: '—',
      primaryMetricName: params.primaryMetricName,
      primaryMetricValue: 0,
      leakageCheckNote: 'Need at least 18 complete numeric rows and 1 numeric predictor.',
      rowCountUsed: 0,
      trainRows: 0,
      testRows: 0,
      logs: ['Experiment aborted: insufficient numeric rows (≥18 required) for regression hold-out evaluation.'],
      status: 'failed',
    };
  }

  const wantedNames: Record<AlgorithmId, string> = {
    mean_baseline: 'Mean Baseline',
    ols: 'OLS Linear Regression',
    ridge: 'Ridge Regression (L2)',
    random_forest: 'Random Forest (25 trees)',
    logistic_regression: 'Logistic Regression',
    decision_stump: 'Decision Stump',
  };
  const filteredModels = reg.models.filter((m) =>
    params.selectedAlgorithms.some((idSel) => wantedNames[idSel] === m.model)
  );
  const activeModels = filteredModels.length > 0 ? filteredModels : reg.models;
  const sorted = [...activeModels].sort((a, b) => {
    if (params.primaryMetricName === 'RMSE') return a.testRMSE - b.testRMSE;
    if (params.primaryMetricName === 'MAE') return a.testMAE - b.testMAE;
    return b.testR2 - a.testR2;
  });
  const best = sorted[0];
  const bestVal =
    params.primaryMetricName === 'RMSE'
      ? best.testRMSE
      : params.primaryMetricName === 'MAE'
        ? best.testMAE
        : best.testR2;

  return {
    id,
    title: params.title,
    mode: 'regression',
    createdAt: new Date().toISOString(),
    durationMs,
    datasetName: params.datasetName,
    hypothesisId: params.hypothesisId,
    hypothesisH0: params.hypothesisH0,
    hypothesisH1: params.hypothesisH1,
    target: params.target,
    predictors: params.predictors,
    controls: params.controls,
    confounders: params.confounders,
    selectedAlgorithms: params.selectedAlgorithms,
    hyperparameters: params.hyperparameters,
    bestModel: best.model,
    primaryMetricName: params.primaryMetricName,
    primaryMetricValue: bestVal,
    regressionResult: { ...reg, models: activeModels, bestModel: best.model },
    leakageCheckNote: reg.leakageCheckNote,
    rowCountUsed: reg.totalRows,
    trainRows: reg.trainRows,
    testRows: reg.testRows,
    logs: [
      `Loaded ${reg.totalRows} complete rows from "${params.datasetName}".`,
      `Strict hold-out split: train n=${reg.trainRows}, test n=${reg.testRows}, seed=${params.hyperparameters.seed}.`,
      `Trained ${activeModels.length} model(s): ${activeModels.map((m) => m.model).join(', ')}.`,
      `Completed in ${durationMs}ms. Best model: ${best.model} (${params.primaryMetricName}: ${bestVal}).`,
    ],
    status: 'completed',
  };
}

export function buildExperimentReportMarkdown(
  projectTitle: string,
  run: ExperimentRunRecord,
  allRuns: ExperimentRunRecord[]
): string {
  const lines: string[] = [
    `# Experiment Report: ${run.title}`,
    '',
    `**Project:** ${projectTitle}`,
    `**Run ID:** ${run.id}`,
    `**Mode:** ${run.mode === 'classification' ? 'Binary Classification' : 'Continuous Regression'}`,
    `**Executed:** ${run.createdAt.slice(0, 19).replace('T', ' ')} UTC`,
    '',
    '## Linked Hypothesis',
    `- **ID:** ${run.hypothesisId || 'Custom'}`,
    `- **H₀:** ${run.hypothesisH0 || 'Not specified'}`,
    `- **H₁:** ${run.hypothesisH1 || 'Not specified'}`,
    '',
    '## Dataset & Variable Configuration',
    `- **Dataset:** ${run.datasetName}`,
    `- **Target (Dependent):** ${run.target}`,
    `- **Predictors (Independent):** ${run.predictors.join(', ')}`,
    `- **Controls:** ${run.controls.join(', ') || 'Split/Seed fixed'}`,
    `- **Confounders noted:** ${run.confounders.join(', ') || 'None noted'}`,
    `- **Rows Used:** ${run.rowCountUsed} (Train: ${run.trainRows}, Test: ${run.testRows})`,
    `- **Split / Seed:** ${100 - run.hyperparameters.testSplitPct}/${run.hyperparameters.testSplitPct} · Seed ${run.hyperparameters.seed}`,
    '',
    '## Leakage Prevention Protocol',
    run.leakageCheckNote,
    '',
    '## Measured Results Comparison',
  ];

  if (run.regressionResult) {
    lines.push('| Model | Role | Train R² | Test R² | Test RMSE | Test MAE | Overfit Gap |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const m of run.regressionResult.models) {
      lines.push(
        `| ${m.model} | ${m.role} | ${m.trainR2} | ${m.testR2} | ${m.testRMSE} | ${m.testMAE} | ${m.overfitGap} |`
      );
    }
  } else if (run.classificationModels) {
    lines.push('| Model | Role | Accuracy | Precision | Recall | F1-score | ROC-AUC |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- |');
    for (const m of run.classificationModels) {
      lines.push(
        `| ${m.model} | ${m.role} | ${m.accuracy} | ${m.precision} | ${m.recall} | ${m.f1} | ${m.rocAuc} |`
      );
    }
  }

  lines.push('');
  lines.push(`**Best Model (${run.primaryMetricName}):** ${run.bestModel} (${run.primaryMetricValue})`);
  lines.push('');
  lines.push('## Execution History Summary');
  lines.push(`Total recorded runs in project: ${allRuns.length}`);
  lines.push('');
  lines.push('## Limitations');
  lines.push(
    'Results reflect deterministic in-browser evaluation on the selected hold-out split. Send findings to the Validation & Critical Review Agent before treating any result as confirmed scientific evidence.'
  );

  return lines.join('\n');
}
