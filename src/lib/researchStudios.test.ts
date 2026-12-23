import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHypothesisReportMarkdown,
  generateResearchQuestions,
  recommendStatisticalTests,
  StructuredHypothesis,
  validateHypothesis,
} from './hypothesisLabEngine';
import {
  buildExperimentReportMarkdown,
  detectTargetMode,
  executeExperimentRun,
} from './experimentPlannerEngine';

test('hypothesisLabEngine generates research questions, recommends tests, and validates H0/H1 hypotheses', () => {
  const qs = generateResearchQuestions({
    topic: 'AI-Based Diabetes Prediction',
    literatureGaps: ['Few external cohorts tested'],
    targetVariable: 'Outcome',
    predictorVariables: ['Glucose', 'BMI'],
  });
  assert.ok(qs.length >= 3);
  assert.ok(qs[0].includes('Glucose'));

  const anova = recommendStatisticalTests({
    independentType: 'categorical',
    dependentType: 'continuous',
    groups: 'three_plus',
    paired: false,
  });
  assert.ok(anova[0].testName.includes('ANOVA'));

  const chi = recommendStatisticalTests({
    independentType: 'categorical',
    dependentType: 'categorical',
    groups: 'na',
    paired: false,
  });
  assert.ok(chi[0].testName.includes('Chi-Square'));

  const h: StructuredHypothesis = {
    id: 'H1',
    title: 'Algorithm effect',
    researchQuestion: 'Does algorithm choice affect RMSE?',
    nullHypothesis: 'There is no statistically significant difference in RMSE across models.',
    alternativeHypothesis: 'At least one model shows a statistically significant RMSE improvement.',
    rationale: 'Ensemble trees capture non-linear feature interactions.',
    independentVars: ['ML Algorithm'],
    dependentVars: ['Test RMSE'],
    controlVars: ['80/20 split', 'seed 42'],
    supportingEvidence: ['Paper A (2025)'],
    contradictingEvidence: [],
    missingEvidence: 'External validation cohort',
    limitations: 'Single dataset only',
    recommendedTests: ['One-Way ANOVA'],
    experimentSuggestion: 'Compare OLS, Ridge, and Random Forest across hold-out test split.',
    status: 'approved',
    rubric: { feasibility: 4, evidence: 4, relevance: 5, testability: 5 },
    source: 'user',
    updatedAt: new Date().toISOString(),
  };

  const checks = validateHypothesis(h);
  assert.equal(checks.every((c) => c.passed), true);

  const md = buildHypothesisReportMarkdown('Diabetes ML', h.researchQuestion, [h], qs);
  assert.ok(md.includes('H₀ (Null Hypothesis)'));
  assert.ok(md.includes('NOT empirical proof'));
});

test('experimentPlannerEngine runs real regression and binary classification hold-out experiments', () => {
  // Build deterministic regression CSV
  const regRows = ['x1,x2,y'];
  for (let i = 1; i <= 40; i++) {
    const x1 = i;
    const x2 = (i % 7) + 1;
    const y = 3 * x1 + 2 * x2 + (i % 3);
    regRows.push(`${x1},${x2},${y}`);
  }
  const regCsv = regRows.join('\n');
  assert.equal(detectTargetMode(regCsv, 'y'), 'regression');

  const regRun = executeExperimentRun({
    title: 'Regression Compare',
    csvText: regCsv,
    datasetName: 'synth_reg.csv',
    mode: 'regression',
    target: 'y',
    predictors: ['x1', 'x2'],
    controls: ['seed=42'],
    confounders: [],
    hypothesisId: 'H1',
    hypothesisH0: 'No difference.',
    hypothesisH1: 'Significant difference.',
    selectedAlgorithms: ['mean_baseline', 'ols', 'ridge', 'random_forest'],
    hyperparameters: {
      testSplitPct: 20,
      seed: 42,
      learningRate: 0.1,
      epochs: 120,
      batchSize: 16,
      ridgeLambda: 1,
      treesCount: 25,
    },
    primaryMetricName: 'R²',
  });
  assert.equal(regRun.status, 'completed');
  assert.ok(regRun.regressionResult && regRun.regressionResult.models.length === 4);
  assert.ok(regRun.primaryMetricValue > 0.9);

  // Build deterministic binary classification CSV
  const clsRows = ['glucose,bmi,outcome'];
  for (let i = 0; i < 40; i++) {
    const outcome = i >= 20 ? 1 : 0;
    const glucose = outcome ? 145 + (i % 10) : 85 + (i % 10);
    const bmi = outcome ? 31 + (i % 4) : 21 + (i % 4);
    clsRows.push(`${glucose},${bmi},${outcome}`);
  }
  const clsCsv = clsRows.join('\n');
  assert.equal(detectTargetMode(clsCsv, 'outcome'), 'classification');

  const clsRun = executeExperimentRun({
    title: 'Diabetes Classifier',
    csvText: clsCsv,
    datasetName: 'diabetes_demo.csv',
    mode: 'classification',
    target: 'outcome',
    predictors: ['glucose', 'bmi'],
    controls: ['80/20 split'],
    confounders: ['age'],
    hypothesisId: 'H2',
    hypothesisH0: 'No difference.',
    hypothesisH1: 'Logistic outperforms majority baseline.',
    selectedAlgorithms: ['logistic_regression', 'decision_stump'],
    hyperparameters: {
      testSplitPct: 25,
      seed: 7,
      learningRate: 0.25,
      epochs: 150,
      batchSize: 16,
      ridgeLambda: 1,
      treesCount: 25,
    },
    primaryMetricName: 'F1-score',
  });
  assert.equal(clsRun.status, 'completed');
  assert.ok(clsRun.classificationModels && clsRun.classificationModels.length >= 2);
  assert.ok(clsRun.primaryMetricValue >= 0.85);

  const md = buildExperimentReportMarkdown('Diabetes Project', clsRun, [clsRun]);
  assert.ok(md.includes('Leakage Prevention Protocol'));
  assert.ok(md.includes('F1-score'));
});
