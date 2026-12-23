import {
  AgentRunState,
  ResearchDocument,
  ResearchProject,
} from '../types/research';

export type HypothesisDecision = 'draft' | 'approved' | 'rejected';

export interface StructuredHypothesis {
  id: string;
  title: string;
  researchQuestion: string;
  nullHypothesis: string;
  alternativeHypothesis: string;
  rationale: string;
  independentVars: string[];
  dependentVars: string[];
  controlVars: string[];
  supportingEvidence: string[];
  contradictingEvidence: string[];
  missingEvidence: string;
  limitations: string;
  recommendedTests: string[];
  experimentSuggestion: string;
  status: HypothesisDecision;
  /** Rubric check scores (1-5) for structured comparison — NOT statistical proof */
  rubric: {
    feasibility: number;
    evidence: number;
    relevance: number;
    testability: number;
  };
  source: 'agent' | 'user';
  updatedAt: string;
}

export interface StatisticalTestRec {
  testName: string;
  family: string;
  whenToUse: string;
  keyMetrics: string;
  assumptions: string;
}

export interface HypothesisValidationCheck {
  label: string;
  passed: boolean;
  note: string;
}

export function generateResearchQuestions(params: {
  topic: string;
  objectives?: string;
  literatureGaps?: string[];
  targetVariable?: string;
  predictorVariables?: string[];
}): string[] {
  const cleanTopic = params.topic.trim() || 'the selected research topic';
  const target = params.targetVariable?.trim() || 'the primary outcome';
  const preds = (params.predictorVariables ?? []).filter(Boolean);
  const questions: string[] = [];

  if (preds.length > 0) {
    questions.push(
      `How significantly do ${preds.slice(0, 3).join(', ')} predict ${target} within ${cleanTopic}?`
    );
  } else {
    questions.push(
      `Which measurable factors most strongly influence ${target} in ${cleanTopic}?`
    );
  }

  questions.push(
    `Does model choice (linear baseline vs. regularized or tree-based methods) produce a statistically meaningful difference in predicting ${target}?`
  );

  if (params.literatureGaps && params.literatureGaps.length > 0) {
    questions.push(
      `How can addressing the identified gap ("${params.literatureGaps[0].slice(0, 110)}") improve generalization or empirical validity in ${cleanTopic}?`
    );
  } else {
    questions.push(
      `To what extent do findings generalize across an unseen hold-out split without data leakage in ${cleanTopic}?`
    );
  }

  if (params.objectives && params.objectives.trim().length > 10) {
    questions.push(
      `What controlled experimental protocol best verifies the primary objective: "${params.objectives.trim().slice(0, 110)}"?`
    );
  }

  return questions;
}

export function recommendStatisticalTests(params: {
  independentType: 'categorical' | 'continuous';
  dependentType: 'categorical' | 'continuous';
  groups: 'two' | 'three_plus' | 'na';
  paired: boolean;
}): StatisticalTestRec[] {
  const { independentType, dependentType, groups, paired } = params;

  if (independentType === 'continuous' && dependentType === 'continuous') {
    return [
      {
        testName: 'OLS Multiple Regression (F-test & t-tests)',
        family: 'Parametric Linear Modeling',
        whenToUse: 'Estimate effect sizes and p-values of one or more continuous predictors on a continuous outcome.',
        keyMetrics: 'Adjusted R², β coefficients, 95% CI, RMSE, MAE',
        assumptions: 'Linearity, residual normality, homoscedasticity, low multicollinearity.',
      },
      {
        testName: 'Pearson / Spearman Correlation',
        family: 'Association Analysis',
        whenToUse: 'Quantify linear (Pearson r) or monotonic (Spearman ρ) pairwise association.',
        keyMetrics: 'r or ρ, p-value, sample size n',
        assumptions: 'Pearson assumes approximate linearity and no extreme outliers.',
      },
    ];
  }

  if (independentType === 'categorical' && dependentType === 'categorical') {
    return [
      {
        testName: 'Chi-Square Test of Independence (χ²)',
        family: 'Non-parametric Categorical',
        whenToUse: 'Test whether two categorical variables (or binary predictions vs outcomes) are independent.',
        keyMetrics: 'χ², df, p-value, Cramér’s V',
        assumptions: 'Independent observations; expected cell counts generally ≥ 5.',
      },
      {
        testName: paired ? 'McNemar’s Test' : 'Fisher’s Exact Test',
        family: 'Paired / Small-Sample Categorical',
        whenToUse: paired
          ? 'Compare two classifiers evaluated on the exact same hold-out test set.'
          : 'Exact test when contingency table cell counts are small (< 5).',
        keyMetrics: 'Test statistic, exact p-value, odds ratio',
        assumptions: 'Binary paired outcomes (McNemar) or fixed marginals (Fisher).',
      },
    ];
  }

  if (independentType === 'categorical' && dependentType === 'continuous') {
    if (groups === 'two') {
      return [
        {
          testName: paired ? 'Paired-Samples t-test' : 'Welch’s Two-Sample t-test',
          family: 'Mean Comparison',
          whenToUse: paired
            ? 'Compare scores from the same units/folds across two methods.'
            : 'Compare outcome means between two independent groups without assuming equal variance.',
          keyMetrics: 't-statistic, df, p-value, Cohen’s d, 95% CI',
          assumptions: 'Approximate normality of differences or means (or sufficient n).',
        },
        {
          testName: paired ? 'Wilcoxon Signed-Rank Test' : 'Mann–Whitney U Test',
          family: 'Non-parametric Rank',
          whenToUse: 'Robust alternative when outcomes or error residuals are skewed or non-normal.',
          keyMetrics: 'U or W statistic, p-value, rank-biserial r',
          assumptions: 'Ordinal or continuous outcome; independent pairs/observations.',
        },
      ];
    }
    return [
      {
        testName: paired ? 'Repeated-Measures ANOVA / Friedman Test' : 'One-Way ANOVA',
        family: 'Multi-Group Comparison',
        whenToUse: 'Test whether at least one of 3+ algorithms or conditions has significantly different performance.',
        keyMetrics: 'F-statistic (or χ²), p-value, η², post-hoc Tukey/Holm',
        assumptions: 'Independence, variance homogeneity, residual normality (or use Friedman).',
      },
    ];
  }

  // continuous IV -> categorical DV
  return [
    {
      testName: 'Logistic Regression (Likelihood Ratio / Wald)',
      family: 'Generalized Linear Classification',
      whenToUse: 'Model probability of binary/categorical outcomes from continuous features.',
      keyMetrics: 'Odds ratios, ROC-AUC, Log-loss, F1-score, Accuracy',
      assumptions: 'Independent observations, linearity of log-odds with continuous predictors.',
    },
    {
      testName: 'DeLong / Bootstrap ROC-AUC Comparison',
      family: 'Classifier Benchmark',
      whenToUse: 'Compare discrimination performance (AUC) of competing models on the same test set.',
      keyMetrics: 'ΔAUC, 95% bootstrap CI, p-value',
      assumptions: 'Evaluated on identical unseen hold-out instances.',
    },
  ];
}

export function validateHypothesis(h: StructuredHypothesis): HypothesisValidationCheck[] {
  const hasH0 = h.nullHypothesis.trim().length >= 12;
  const hasH1 = h.alternativeHypothesis.trim().length >= 12;
  const hasVars = h.independentVars.length > 0 && h.dependentVars.length > 0;
  const hasControls = h.controlVars.length > 0;
  const hasEvidence = h.supportingEvidence.length > 0 || h.rationale.trim().length >= 25;
  const hasExperiment = h.experimentSuggestion.trim().length >= 15;
  const measurableTerms = /(significant|difference|effect|predict|correlat|improv|reduc|increas|auc|rmse|r²|f1|accuracy|score|rate)/i;
  const isClear = measurableTerms.test(`${h.nullHypothesis} ${h.alternativeHypothesis}`);

  return [
    {
      label: 'Clear & measurable wording',
      passed: isClear,
      note: isClear
        ? 'States a directional or statistical effect that can be measured.'
        : 'Add measurable terms (e.g., difference, effect, RMSE, AUC, correlation).',
    },
    {
      label: 'Falsifiable H₀ / H₁ pair',
      passed: hasH0 && hasH1,
      note: hasH0 && hasH1
        ? 'Both null and alternative hypotheses are defined.'
        : 'Complete both H₀ and H₁ with at least 12 characters each.',
    },
    {
      label: 'Variables identified (IV & DV)',
      passed: hasVars,
      note: hasVars
        ? `${h.independentVars.length} independent and ${h.dependentVars.length} dependent variable(s) mapped.`
        : 'Add at least one independent and one dependent variable.',
    },
    {
      label: 'Control variables specified',
      passed: hasControls,
      note: hasControls
        ? `${h.controlVars.length} control variable(s) documented.`
        : 'Specify dataset split, seed, or domain controls to avoid confounding.',
    },
    {
      label: 'Grounded in evidence or rationale',
      passed: hasEvidence,
      note: hasEvidence
        ? 'Backed by literature/data notes or explicit scientific rationale.'
        : 'Link at least one supporting finding or rationale statement.',
    },
    {
      label: 'Experimentally testable plan',
      passed: hasExperiment,
      note: hasExperiment
        ? 'Ready to send directly to the Experiment Planner.'
        : 'Add a concrete experiment or statistical test plan.',
    },
  ];
}

export function extractHypothesesFromAgent(
  hypAgent: AgentRunState | undefined,
  litAgent: AgentRunState | undefined,
  project: ResearchProject | null,
  documents: ResearchDocument[]
): StructuredHypothesis[] {
  const out = (hypAgent?.outputData ?? {}) as Record<string, unknown>;
  const saved = Array.isArray(out.savedHypotheses)
    ? (out.savedHypotheses as StructuredHypothesis[])
    : [];
  if (saved.length > 0) return saved;

  const litOut = (litAgent?.outputData ?? {}) as Record<string, unknown>;
  const sources = Array.isArray(litOut.sources)
    ? (litOut.sources as Array<{ title?: string; url?: string }>)
    : [];
  const defaultEvidence = sources.slice(0, 3).map((s) => s.title || s.url || 'Cited source');
  if (defaultEvidence.length === 0 && documents.length > 0) {
    defaultEvidence.push(...documents.slice(0, 2).map((d) => `Uploaded file: ${d.name}`));
  }

  const rawHyps = Array.isArray(out.hypotheses)
    ? (out.hypotheses as Array<{
        id?: string;
        title?: string;
        nullHypothesis?: string;
        alternativeHypothesis?: string;
        rationale?: string;
        variables?: string[] | { independent?: string[]; dependent?: string[]; control?: string[] };
        testable?: boolean;
      }>)
    : [];

  return rawHyps.map((h, idx) => {
    const rawVars = h.variables;
    const indep =
      rawVars && !Array.isArray(rawVars) && Array.isArray(rawVars.independent)
        ? rawVars.independent
        : project?.predictorVariables?.length
          ? project.predictorVariables.slice(0, 4)
          : Array.isArray(rawVars)
            ? rawVars.slice(0, 2)
            : [];
    const dep =
      rawVars && !Array.isArray(rawVars) && Array.isArray(rawVars.dependent)
        ? rawVars.dependent
        : project?.targetVariable
          ? [project.targetVariable]
          : ['Primary outcome metric'];
    const ctrl =
      rawVars && !Array.isArray(rawVars) && Array.isArray(rawVars.control)
        ? rawVars.control
        : ['Dataset split', 'Random seed', 'Evaluation protocol'];

    return {
      id: h.id || `H${idx + 1}`,
      title: h.title || `Hypothesis ${idx + 1}`,
      researchQuestion: project?.researchQuestion || '',
      nullHypothesis: h.nullHypothesis || 'There is no statistically significant effect.',
      alternativeHypothesis: h.alternativeHypothesis || 'There is a statistically significant effect.',
      rationale: h.rationale || '',
      independentVars: indep,
      dependentVars: dep,
      controlVars: ctrl,
      supportingEvidence: defaultEvidence,
      contradictingEvidence: [],
      missingEvidence:
        sources.length === 0
          ? 'No grounded academic references linked yet — run Literature Review Agent.'
          : 'Requires independent hold-out verification beyond literature claims.',
      limitations: 'AI-drafted hypothesis is a testable proposal, not confirmed proof or statistical significance.',
      recommendedTests: project?.targetVariable
        ? ['OLS Multiple Regression', 'Hold-out Model Comparison (RMSE/MAE/R²)', '95% Confidence Intervals']
        : ['Appropriate parametric or non-parametric test matching variable types'],
      experimentSuggestion:
        'Split uploaded dataset (80/20), fit interpretable baseline and regularized/ensemble models on training data only, and compare unseen test metrics.',
      status: 'draft' as const,
      rubric: {
        feasibility: documents.some((d) => d.fileType === 'csv') ? 4 : 3,
        evidence: Math.min(5, Math.max(2, defaultEvidence.length + 1)),
        relevance: 4,
        testability: indep.length > 0 && dep.length > 0 ? 4 : 3,
      },
      source: 'agent' as const,
      updatedAt: new Date().toISOString(),
    };
  });
}

export function buildHypothesisReportMarkdown(
  projectTitle: string,
  researchQuestion: string,
  hypotheses: StructuredHypothesis[],
  generatedQuestions: string[]
): string {
  const lines: string[] = [
    `# Hypothesis Lab Report: ${projectTitle}`,
    '',
    `## Primary Research Question`,
    researchQuestion || 'Not specified.',
    '',
  ];

  if (generatedQuestions.length > 0) {
    lines.push('## Candidate Research Questions');
    generatedQuestions.forEach((q, i) => lines.push(`${i + 1}. ${q}`));
    lines.push('');
  }

  lines.push('## Hypotheses Portfolio');
  if (hypotheses.length === 0) {
    lines.push('No hypotheses recorded yet.');
  } else {
    hypotheses.forEach((h, i) => {
      const checks = validateHypothesis(h);
      const passedCount = checks.filter((c) => c.passed).length;
      lines.push(`### ${i + 1}. ${h.id} — ${h.title} (${h.status.toUpperCase()})`);
      lines.push(`- **H₀ (Null Hypothesis):** ${h.nullHypothesis}`);
      lines.push(`- **H₁ (Alternative Hypothesis):** ${h.alternativeHypothesis}`);
      if (h.rationale) lines.push(`- **Rationale:** ${h.rationale}`);
      lines.push(`- **Independent Variables:** ${h.independentVars.join(', ') || 'None'}`);
      lines.push(`- **Dependent Variables:** ${h.dependentVars.join(', ') || 'None'}`);
      lines.push(`- **Control Variables:** ${h.controlVars.join(', ') || 'None'}`);
      if (h.supportingEvidence.length > 0) {
        lines.push(`- **Supporting Evidence:** ${h.supportingEvidence.join('; ')}`);
      }
      if (h.contradictingEvidence.length > 0) {
        lines.push(`- **Contradicting Evidence:** ${h.contradictingEvidence.join('; ')}`);
      }
      lines.push(`- **Missing Evidence:** ${h.missingEvidence || 'Not noted'}`);
      lines.push(`- **Limitations:** ${h.limitations || 'Not noted'}`);
      lines.push(`- **Suggested Statistical Tests:** ${h.recommendedTests.join(', ') || 'Pending'}`);
      lines.push(`- **Experiment Suggestion:** ${h.experimentSuggestion || 'Pending'}`);
      lines.push(`- **Validation Readiness:** ${passedCount}/${checks.length} structural checks passed`);
      lines.push('');
    });
  }

  lines.push('## Methodological Safeguard Notice');
  lines.push(
    'AI-generated hypotheses and confidence rubric ratings are structured research proposals, NOT empirical proof or statistical significance. Confirm all claims using hold-out experiments and peer-reviewed evidence.'
  );

  return lines.join('\n');
}
