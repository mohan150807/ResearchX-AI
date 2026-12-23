import Papa from 'papaparse';
import type {
  CorrelationEntry,
  DatasetAnalysis,
  DescriptiveStat,
  RegressionCoefficient,
  RegressionResult,
} from '../types/research';

// --- Special Math Helpers for Exact p-values (Beta & Gamma approximations) ---

function logGamma(z: number): number {
  const g = 7;
  const p = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm = z - 1;
  let x = p[0];
  for (let i = 1; i < g + 2; i++) {
    x += p[i] / (zm + i);
  }
  const t = zm + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

function betacf(x: number, a: number, b: number): number {
  const maxIter = 200;
  const eps = 3e-7;
  const fpmin = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpmin) d = fpmin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpmin) d = fpmin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpmin) c = fpmin;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpmin) d = fpmin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpmin) c = fpmin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

function regIncompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(x, a, b)) / a;
  }
  return 1 - (bt * betacf(1 - x, b, a)) / b;
}

export function tDistTwoTailedPValue(tStat: number, df: number): number {
  if (!Number.isFinite(tStat) || df <= 0) return 1;
  const x = df / (df + tStat * tStat);
  return Math.max(0, Math.min(1, regIncompleteBeta(x, df / 2, 0.5)));
}

export function fDistPValue(fStat: number, df1: number, df2: number): number {
  if (!Number.isFinite(fStat) || fStat <= 0 || df1 <= 0 || df2 <= 0) return 1;
  const x = df2 / (df2 + df1 * fStat);
  return Math.max(0, Math.min(1, regIncompleteBeta(x, df2 / 2, df1 / 2)));
}

// --- Matrix Inversion (Gauss-Jordan with partial pivoting) ---

function invertMatrix(matrix: number[][]): number[][] | null {
  const n = matrix.length;
  const aug: number[][] = matrix.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  ]);

  for (let i = 0; i < n; i++) {
    let maxRow = i;
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(aug[r][i]) > Math.abs(aug[maxRow][i])) maxRow = r;
    }
    if (Math.abs(aug[maxRow][i]) < 1e-12) return null;
    if (maxRow !== i) {
      const tmp = aug[i];
      aug[i] = aug[maxRow];
      aug[maxRow] = tmp;
    }
    const pivot = aug[i][i];
    for (let j = 0; j < 2 * n; j++) aug[i][j] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const factor = aug[r][i];
      for (let j = 0; j < 2 * n; j++) aug[r][j] -= factor * aug[i][j];
    }
  }
  return aug.map((row) => row.slice(n));
}

function round(val: number, digits = 4): number {
  if (!Number.isFinite(val)) return 0;
  const p = 10 ** digits;
  return Math.round(val * p) / p;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

function computeHistogram(values: number[], bins = 8): Array<{ bin: string; count: number }> {
  if (values.length === 0) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min === max) return [{ bin: round(min, 1).toString(), count: values.length }];
  const step = (max - min) / bins;
  const counts = Array.from({ length: bins }, () => 0);
  for (const v of values) {
    const idx = Math.min(bins - 1, Math.floor((v - min) / step));
    counts[idx] += 1;
  }
  return counts.map((count, i) => {
    const start = min + i * step;
    const end = start + step;
    return {
      bin: `${round(start, 1)}-${round(end, 1)}`,
      count,
    };
  });
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '' || trimmed.toLowerCase() === 'na' || trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'nan') {
      return null;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function computePearson(xs: number[], ys: number[]): { r: number; pValue: number; n: number } {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return { r: 0, pValue: 1, n };
  let sumX = 0, sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const denom = Math.sqrt(dx2 * dy2);
  if (denom === 0) return { r: 0, pValue: 1, n };
  const r = Math.max(-1, Math.min(1, num / denom));
  if (Math.abs(r) >= 0.999999) return { r: round(r, 4), pValue: 0, n };
  const t = r * Math.sqrt((n - 2) / (1 - r * r));
  const pValue = tDistTwoTailedPValue(t, n - 2);
  return { r: round(r, 4), pValue: round(pValue, 6), n };
}

export function runOLSRegression(
  rows: Array<Record<string, unknown>>,
  target: string,
  predictors: string[]
): RegressionResult | null {
  const cleanPredictors = predictors.filter((p) => p !== target);
  if (!target || cleanPredictors.length === 0) return null;

  const X: number[][] = [];
  const y: number[] = [];

  for (const row of rows) {
    const yVal = toFiniteNumber(row[target]);
    if (yVal === null) continue;
    const xRow: number[] = [1]; // Intercept
    let valid = true;
    for (const p of cleanPredictors) {
      const xVal = toFiniteNumber(row[p]);
      if (xVal === null) {
        valid = false;
        break;
      }
      xRow.push(xVal);
    }
    if (valid) {
      X.push(xRow);
      y.push(yVal);
    }
  }

  const n = y.length;
  const k = cleanPredictors.length;
  const p = k + 1;
  if (n <= p + 1) return null;

  // Compute X^T X and X^T y
  const XtX: number[][] = Array.from({ length: p }, () => Array(p).fill(0));
  const Xty: number[] = Array(p).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) {
      Xty[j] += X[i][j] * y[i];
      for (let m = 0; m < p; m++) {
        XtX[j][m] += X[i][j] * X[i][m];
      }
    }
  }

  const XtXInv = invertMatrix(XtX);
  if (!XtXInv) return null;

  const beta: number[] = Array(p).fill(0);
  for (let j = 0; j < p; j++) {
    for (let m = 0; m < p; m++) {
      beta[j] += XtXInv[j][m] * Xty[m];
    }
  }

  const meanY = y.reduce((a, b) => a + b, 0) / n;
  let sst = 0;
  let sse = 0;
  let absErrSum = 0;
  let dwNum = 0;
  const residuals: number[] = [];
  const fittedSample: Array<{ actual: number; predicted: number; residual: number }> = [];

  for (let i = 0; i < n; i++) {
    let yHat = 0;
    for (let j = 0; j < p; j++) yHat += X[i][j] * beta[j];
    const resid = y[i] - yHat;
    residuals.push(resid);
    if (i > 0) {
      const diff = resid - residuals[i - 1];
      dwNum += diff * diff;
    }
    sst += (y[i] - meanY) * (y[i] - meanY);
    sse += resid * resid;
    absErrSum += Math.abs(resid);
    if (fittedSample.length < 80) {
      fittedSample.push({
        actual: round(y[i], 3),
        predicted: round(yHat, 3),
        residual: round(resid, 3),
      });
    }
  }

  const dfModel = k;
  const dfResid = n - p;
  const mse = sse / dfResid;
  const rSquared = sst > 0 ? Math.max(0, 1 - sse / sst) : 0;
  const adjRSquared = 1 - (1 - rSquared) * ((n - 1) / dfResid);
  const ssr = Math.max(0, sst - sse);
  const fStat = dfModel > 0 && mse > 0 ? (ssr / dfModel) / mse : 0;
  const fPValue = fDistPValue(fStat, dfModel, dfResid);
  const rmse = Math.sqrt(sse / n);
  const mae = absErrSum / n;
  const durbinWatson = sse > 0 ? dwNum / sse : 2;

  // Approximate 95% critical t (exact enough for df >= 5)
  const tCrit = dfResid >= 30 ? 2.042 : dfResid >= 15 ? 2.131 : dfResid >= 8 ? 2.306 : 2.571;

  const terms = ['Intercept', ...cleanPredictors];
  const coefficients: RegressionCoefficient[] = terms.map((term, j) => {
    const stdErr = Math.sqrt(Math.max(0, mse * XtXInv[j][j]));
    const tStat = stdErr > 0 ? beta[j] / stdErr : 0;
    const pValue = tDistTwoTailedPValue(tStat, dfResid);
    return {
      term,
      coef: round(beta[j], 4),
      stdErr: round(stdErr, 4),
      tStat: round(tStat, 3),
      pValue: round(pValue, 6),
      ciLow: round(beta[j] - tCrit * stdErr, 4),
      ciHigh: round(beta[j] + tCrit * stdErr, 4),
    };
  });

  return {
    target,
    predictors: cleanPredictors,
    n,
    dfModel,
    dfResid,
    rSquared: round(rSquared, 4),
    adjRSquared: round(adjRSquared, 4),
    fStat: round(fStat, 3),
    fPValue: round(fPValue, 6),
    rmse: round(rmse, 4),
    mae: round(mae, 4),
    durbinWatson: round(durbinWatson, 3),
    coefficients,
    fittedSample,
  };
}

export function analyzeCSVText(
  csvText: string,
  preferredTarget?: string,
  preferredPredictors?: string[]
): { columns: string[]; analysis: DatasetAnalysis } {
  const parsed = Papa.parse<Record<string, unknown>>(csvText, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: true,
  });

  const rows = (parsed.data ?? []).filter((r) => r && Object.keys(r).length > 0);
  const columns = (parsed.meta.fields ?? []).map((c) => c.trim()).filter(Boolean);

  // Detect duplicates
  const seen = new Set<string>();
  let duplicateRows = 0;
  for (const r of rows) {
    const key = columns.map((c) => String(r[c] ?? '')).join('|');
    if (seen.has(key)) duplicateRows++;
    else seen.add(key);
  }

  let totalMissingCells = 0;
  const numericColumns: string[] = [];
  const categoricalColumns: string[] = [];
  const colValuesMap: Record<string, Array<number | null>> = {};

  for (const col of columns) {
    const vals: Array<number | null> = [];
    let numericCount = 0;
    let nonMissingCount = 0;
    for (const row of rows) {
      const raw = row[col];
      if (raw === null || raw === undefined || String(raw).trim() === '') {
        totalMissingCells++;
        vals.push(null);
      } else {
        nonMissingCount++;
        const num = toFiniteNumber(raw);
        if (num !== null) {
          numericCount++;
          vals.push(num);
        } else {
          vals.push(null);
        }
      }
    }
    colValuesMap[col] = vals;
    const isIdCol = /(^id$|_id$|^student_id$|^index$)/i.test(col);
    if (nonMissingCount > 0 && numericCount / nonMissingCount >= 0.8 && !isIdCol) {
      numericColumns.push(col);
    } else {
      categoricalColumns.push(col);
    }
  }

  // Descriptive statistics
  const descriptiveStats: DescriptiveStat[] = numericColumns.slice(0, 12).map((col) => {
    const rawVals = colValuesMap[col] ?? [];
    const nums = rawVals.filter((v): v is number => v !== null).sort((a, b) => a - b);
    const n = nums.length;
    const missing = rawVals.length - n;
    if (n === 0) {
      return {
        column: col,
        n: 0,
        missing,
        mean: 0,
        sd: 0,
        min: 0,
        q1: 0,
        median: 0,
        q3: 0,
        max: 0,
        skewness: 0,
        histogram: [],
      };
    }
    const mean = nums.reduce((a, b) => a + b, 0) / n;
    const variance = n > 1 ? nums.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : 0;
    const sd = Math.sqrt(variance);
    const m3 = n > 2 && sd > 0 ? nums.reduce((a, b) => a + ((b - mean) / sd) ** 3, 0) / n : 0;
    return {
      column: col,
      n,
      missing,
      mean: round(mean, 3),
      sd: round(sd, 3),
      min: round(nums[0], 3),
      q1: round(quantile(nums, 0.25), 3),
      median: round(quantile(nums, 0.5), 3),
      q3: round(quantile(nums, 0.75), 3),
      max: round(nums[n - 1], 3),
      skewness: round(m3, 3),
      histogram: computeHistogram(nums, 8),
    };
  });

  // Correlation matrix (pairwise complete observations)
  const corrCols = numericColumns.slice(0, 8);
  const correlations: CorrelationEntry[] = [];
  for (let i = 0; i < corrCols.length; i++) {
    for (let j = 0; j < corrCols.length; j++) {
      const colX = corrCols[i];
      const colY = corrCols[j];
      const xs: number[] = [];
      const ys: number[] = [];
      for (let r = 0; r < rows.length; r++) {
        const vx = colValuesMap[colX]?.[r];
        const vy = colValuesMap[colY]?.[r];
        if (vx !== null && vx !== undefined && vy !== null && vy !== undefined) {
          xs.push(vx);
          ys.push(vy);
        }
      }
      const { r: corrR, pValue, n } = computePearson(xs, ys);
      correlations.push({ colX, colY, r: corrR, pValue, n });
    }
  }

  // Pick target & predictors for OLS
  const target =
    preferredTarget && numericColumns.includes(preferredTarget)
      ? preferredTarget
      : numericColumns[numericColumns.length - 1] ?? '';

  const predictors =
    preferredPredictors && preferredPredictors.length > 0
      ? preferredPredictors.filter((p) => numericColumns.includes(p) && p !== target).slice(0, 6)
      : numericColumns.filter((c) => c !== target).slice(0, 5);

  const regression = target && predictors.length > 0 ? runOLSRegression(rows, target, predictors) : null;

  const previewRows = rows.slice(0, 10).map((row) => {
    const clean: Record<string, string | number> = {};
    for (const c of columns.slice(0, 10)) {
      const v = row[c];
      clean[c] = typeof v === 'number' || typeof v === 'string' ? v : String(v ?? '');
    }
    return clean;
  });

  const notes: string[] = [];
  if (duplicateRows > 0) notes.push(`Detected ${duplicateRows} duplicate row(s).`);
  if (totalMissingCells > 0) notes.push(`Detected ${totalMissingCells} missing cell(s); pairwise deletion applied for correlations and listwise deletion for OLS.`);
  if (rows.length < 30) notes.push('Small sample size (n < 30); interpret p-values and regression generalization cautiously.');
  if (notes.length === 0) notes.push('Dataset is complete with zero missing values and zero duplicate records.');

  return {
    columns,
    analysis: {
      rowCount: rows.length,
      columnCount: columns.length,
      duplicateRows,
      totalMissingCells,
      numericColumns,
      categoricalColumns,
      descriptiveStats,
      correlations,
      regression,
      previewRows,
      notes,
    },
  };
}
