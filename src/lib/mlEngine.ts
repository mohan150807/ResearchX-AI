import Papa from 'papaparse';
import { runOLSRegression } from './statsEngine';

export interface ModelEvaluationMetric {
  model: string;
  role: string;
  trainR2: number;
  testR2: number;
  testRMSE: number;
  testMAE: number;
  overfitGap: number;
}

export interface FeatureImportanceItem {
  feature: string;
  importance: number;
}

export interface MLEvaluationResult {
  target: string;
  predictors: string[];
  totalRows: number;
  trainRows: number;
  testRows: number;
  testSplitPct: number;
  seed: number;
  models: ModelEvaluationMetric[];
  featureImportance: FeatureImportanceItem[];
  bestModel: string;
  leakageCheckNote: string;
  predictionsSample: Array<{ actual: number; linearPred: number; rfPred: number }>;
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

function computeMetrics(yTrue: number[], yPred: number[]): { r2: number; rmse: number; mae: number } {
  const n = yTrue.length;
  if (n === 0) return { r2: 0, rmse: 0, mae: 0 };
  const meanY = yTrue.reduce((a, b) => a + b, 0) / n;
  let sse = 0;
  let sst = 0;
  let maeSum = 0;
  for (let i = 0; i < n; i++) {
    const err = yTrue[i] - yPred[i];
    sse += err * err;
    sst += (yTrue[i] - meanY) * (yTrue[i] - meanY);
    maeSum += Math.abs(err);
  }
  const r2 = sst > 0 ? 1 - sse / sst : 0;
  return {
    r2: Math.round(r2 * 10000) / 10000,
    rmse: Math.round(Math.sqrt(sse / n) * 1000) / 1000,
    mae: Math.round((maeSum / n) * 1000) / 1000,
  };
}

// --- Lightweight CART Regression Tree ---
interface TreeNode {
  leafValue?: number;
  featureIdx?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
}

function buildRegressionTree(
  X: number[][],
  y: number[],
  depth: number,
  maxDepth: number,
  minLeaf: number,
  rng: () => number,
  maxFeatures: number,
  impGain: number[]
): TreeNode {
  const n = y.length;
  const mean = y.reduce((a, b) => a + b, 0) / Math.max(1, n);
  if (depth >= maxDepth || n <= minLeaf * 2) {
    return { leafValue: mean };
  }

  const totalVar = y.reduce((acc, v) => acc + (v - mean) ** 2, 0);
  if (totalVar < 1e-9) return { leafValue: mean };

  const numFeatures = X[0]?.length ?? 0;
  const featIndices = Array.from({ length: numFeatures }, (_, i) => i);
  // Fisher-Yates shuffle subset of features
  for (let i = featIndices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [featIndices[i], featIndices[j]] = [featIndices[j], featIndices[i]];
  }
  const chosenFeats = featIndices.slice(0, Math.max(1, Math.min(numFeatures, maxFeatures)));

  let bestGain = 0;
  let bestFeat = -1;
  let bestThresh = 0;

  for (const f of chosenFeats) {
    const vals = X.map((row) => row[f]).sort((a, b) => a - b);
    // Test up to 10 quantile candidate thresholds for speed & stability
    const candidates: number[] = [];
    const step = Math.max(1, Math.floor(vals.length / 10));
    for (let k = step; k < vals.length - step; k += step) {
      if (vals[k] !== vals[k - 1]) candidates.push((vals[k] + vals[k - 1]) / 2);
    }

    for (const thresh of candidates) {
      let leftCount = 0;
      let leftSum = 0;
      let leftSq = 0;
      let rightCount = 0;
      let rightSum = 0;
      let rightSq = 0;

      for (let i = 0; i < n; i++) {
        const yi = y[i];
        if (X[i][f] <= thresh) {
          leftCount++;
          leftSum += yi;
          leftSq += yi * yi;
        } else {
          rightCount++;
          rightSum += yi;
          rightSq += yi * yi;
        }
      }

      if (leftCount < minLeaf || rightCount < minLeaf) continue;
      const leftVar = Math.max(0, leftSq - (leftSum * leftSum) / leftCount);
      const rightVar = Math.max(0, rightSq - (rightSum * rightSum) / rightCount);
      const gain = totalVar - (leftVar + rightVar);
      if (gain > bestGain) {
        bestGain = gain;
        bestFeat = f;
        bestThresh = thresh;
      }
    }
  }

  if (bestFeat === -1 || bestGain <= 1e-6) {
    return { leafValue: mean };
  }

  impGain[bestFeat] += bestGain;

  const leftX: number[][] = [];
  const leftY: number[] = [];
  const rightX: number[][] = [];
  const rightY: number[] = [];

  for (let i = 0; i < n; i++) {
    if (X[i][bestFeat] <= bestThresh) {
      leftX.push(X[i]);
      leftY.push(y[i]);
    } else {
      rightX.push(X[i]);
      rightY.push(y[i]);
    }
  }

  return {
    featureIdx: bestFeat,
    threshold: bestThresh,
    left: buildRegressionTree(leftX, leftY, depth + 1, maxDepth, minLeaf, rng, maxFeatures, impGain),
    right: buildRegressionTree(rightX, rightY, depth + 1, maxDepth, minLeaf, rng, maxFeatures, impGain),
  };
}

function predictTree(node: TreeNode, x: number[]): number {
  if (node.leafValue !== undefined || node.featureIdx === undefined || node.threshold === undefined) {
    return node.leafValue ?? 0;
  }
  return x[node.featureIdx] <= node.threshold
    ? predictTree(node.left!, x)
    : predictTree(node.right!, x);
}

// Ridge Regression via (X^T X + lambda * I) * beta = X^T y
function fitRidge(X: number[][], y: number[], lambda: number): number[] {
  const n = X.length;
  const k = X[0].length;
  const p = k + 1;
  const A: number[][] = Array.from({ length: p }, () => Array(p).fill(0));
  const b: number[] = Array(p).fill(0);

  for (let i = 0; i < n; i++) {
    const row = [1, ...X[i]];
    for (let j = 0; j < p; j++) {
      b[j] += row[j] * y[i];
      for (let m = 0; m < p; m++) {
        A[j][m] += row[j] * row[m];
      }
    }
  }
  for (let j = 1; j < p; j++) A[j][j] += lambda; // Do not penalize intercept

  // Gauss-Jordan elimination
  const aug = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < p; i++) {
    let maxRow = i;
    for (let r = i + 1; r < p; r++) {
      if (Math.abs(aug[r][i]) > Math.abs(aug[maxRow][i])) maxRow = r;
    }
    if (Math.abs(aug[maxRow][i]) < 1e-12) continue;
    [aug[i], aug[maxRow]] = [aug[maxRow], aug[i]];
    const piv = aug[i][i];
    for (let j = 0; j <= p; j++) aug[i][j] /= piv;
    for (let r = 0; r < p; r++) {
      if (r === i) continue;
      const factor = aug[r][i];
      for (let j = 0; j <= p; j++) aug[r][j] -= factor * aug[i][j];
    }
  }
  return aug.map((row) => (Number.isFinite(row[p]) ? row[p] : 0));
}

function predictLinear(beta: number[], x: number[]): number {
  let out = beta[0] ?? 0;
  for (let j = 0; j < x.length; j++) out += (beta[j + 1] ?? 0) * x[j];
  return out;
}

export function evaluateMLModelsFromCSV(
  csvText: string,
  target: string,
  predictors: string[],
  testSplitPct = 20,
  seed = 42
): MLEvaluationResult | null {
  const cleanPredictors = predictors.filter((p) => p !== target);
  if (!target || cleanPredictors.length === 0) return null;

  const parsed = Papa.parse<Record<string, unknown>>(csvText, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: true,
  });

  const X: number[][] = [];
  const y: number[] = [];
  const rawRows: Array<Record<string, unknown>> = [];

  for (const row of parsed.data ?? []) {
    const yv = toNum(row?.[target]);
    if (yv === null) continue;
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
    if (ok) {
      X.push(xr);
      y.push(yv);
      rawRows.push(row);
    }
  }

  if (y.length < 18) return null;

  const rng = mulberry32(seed);
  const indices = Array.from({ length: y.length }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }

  const testCount = Math.max(4, Math.round(y.length * (testSplitPct / 100)));
  const testIdx = indices.slice(0, testCount);
  const trainIdx = indices.slice(testCount);

  const XTrain = trainIdx.map((i) => X[i]);
  const yTrain = trainIdx.map((i) => y[i]);
  const XTest = testIdx.map((i) => X[i]);
  const yTest = testIdx.map((i) => y[i]);
  const trainRaw = trainIdx.map((i) => rawRows[i]);

  // 1. Dummy Mean Baseline
  const trainMean = yTrain.reduce((a, b) => a + b, 0) / yTrain.length;
  const meanTestPred = yTest.map(() => trainMean);
  const meanTestM = computeMetrics(yTest, meanTestPred);

  // 2. OLS Linear Regression Baseline (fit on train only)
  const olsFit = runOLSRegression(trainRaw, target, cleanPredictors);
  const olsBeta = olsFit ? olsFit.coefficients.map((c) => c.coef) : fitRidge(XTrain, yTrain, 0);
  const olsTrainPred = XTrain.map((x) => predictLinear(olsBeta, x));
  const olsTestPred = XTest.map((x) => predictLinear(olsBeta, x));
  const olsTrainM = computeMetrics(yTrain, olsTrainPred);
  const olsTestM = computeMetrics(yTest, olsTestPred);

  // 3. Ridge Regression (L2 regularized, lambda = 1.0)
  const ridgeBeta = fitRidge(XTrain, yTrain, 1.0);
  const ridgeTrainPred = XTrain.map((x) => predictLinear(ridgeBeta, x));
  const ridgeTestPred = XTest.map((x) => predictLinear(ridgeBeta, x));
  const ridgeTrainM = computeMetrics(yTrain, ridgeTrainPred);
  const ridgeTestM = computeMetrics(yTest, ridgeTestPred);

  // 4. Random Forest Regressor (25 bootstrapped trees)
  const nTrees = 25;
  const maxFeatures = Math.max(1, Math.ceil(Math.sqrt(cleanPredictors.length) * 1.4));
  const impGain = Array(cleanPredictors.length).fill(0);
  const forest: TreeNode[] = [];
  for (let t = 0; t < nTrees; t++) {
    const bootX: number[][] = [];
    const bootY: number[] = [];
    for (let i = 0; i < XTrain.length; i++) {
      const idx = Math.floor(rng() * XTrain.length);
      bootX.push(XTrain[idx]);
      bootY.push(yTrain[idx]);
    }
    forest.push(buildRegressionTree(bootX, bootY, 0, 5, 3, rng, maxFeatures, impGain));
  }
  const predictRF = (x: number[]) => forest.reduce((sum, tree) => sum + predictTree(tree, x), 0) / nTrees;
  const rfTrainPred = XTrain.map(predictRF);
  const rfTestPred = XTest.map(predictRF);
  const rfTrainM = computeMetrics(yTrain, rfTrainPred);
  const rfTestM = computeMetrics(yTest, rfTestPred);

  const totalImp = impGain.reduce((a, b) => a + b, 0) || 1;
  const featureImportance = cleanPredictors
    .map((feature, i) => ({
      feature,
      importance: Math.round((impGain[i] / totalImp) * 1000) / 10,
    }))
    .sort((a, b) => b.importance - a.importance);

  const models: ModelEvaluationMetric[] = [
    {
      model: 'Mean Baseline',
      role: 'Dummy benchmark',
      trainR2: 0,
      testR2: meanTestM.r2,
      testRMSE: meanTestM.rmse,
      testMAE: meanTestM.mae,
      overfitGap: 0,
    },
    {
      model: 'OLS Linear Regression',
      role: 'Interpretable baseline',
      trainR2: olsTrainM.r2,
      testR2: olsTestM.r2,
      testRMSE: olsTestM.rmse,
      testMAE: olsTestM.mae,
      overfitGap: Math.round((olsTrainM.r2 - olsTestM.r2) * 1000) / 1000,
    },
    {
      model: 'Ridge Regression (L2)',
      role: 'Regularized linear',
      trainR2: ridgeTrainM.r2,
      testR2: ridgeTestM.r2,
      testRMSE: ridgeTestM.rmse,
      testMAE: ridgeTestM.mae,
      overfitGap: Math.round((ridgeTrainM.r2 - ridgeTestM.r2) * 1000) / 1000,
    },
    {
      model: 'Random Forest (25 trees)',
      role: 'Non-linear ensemble',
      trainR2: rfTrainM.r2,
      testR2: rfTestM.r2,
      testRMSE: rfTestM.rmse,
      testMAE: rfTestM.mae,
      overfitGap: Math.round((rfTrainM.r2 - rfTestM.r2) * 1000) / 1000,
    },
  ];

  const sortedByR2 = [...models].sort((a, b) => b.testR2 - a.testR2);

  return {
    target,
    predictors: cleanPredictors,
    totalRows: y.length,
    trainRows: XTrain.length,
    testRows: XTest.length,
    testSplitPct,
    seed,
    models,
    featureImportance,
    bestModel: sortedByR2[0].model,
    leakageCheckNote: `Strict hold-out split (${100 - testSplitPct}/${testSplitPct}, seed=${seed}): all parameters, splits, and trees were fit exclusively on training rows (n=${XTrain.length}) and evaluated on unseen test rows (n=${XTest.length}).`,
    predictionsSample: yTest.slice(0, 40).map((actual, idx) => ({
      actual: Math.round(actual * 100) / 100,
      linearPred: Math.round(olsTestPred[idx] * 100) / 100,
      rfPred: Math.round(rfTestPred[idx] * 100) / 100,
    })),
  };
}
