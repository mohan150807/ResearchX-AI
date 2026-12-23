import {
  AgentRunState,
  AuditLog,
  CitationStyle,
  DatasetAnalysis,
  ResearchDocument,
  ResearchProject,
  SEVEN_AGENTS,
} from '../types/research';
import { ExperimentRunRecord } from './experimentPlannerEngine';
import { StructuredHypothesis } from './hypothesisLabEngine';

export type ReportTemplateId =
  | 'ieee'
  | 'apa'
  | 'academic_project'
  | 'research_review';

export type ReportSectionKey =
  | 'executive_summary'
  | 'literature_review'
  | 'hypothesis'
  | 'experiment_planning'
  | 'data_analysis'
  | 'model_evaluation'
  | 'validation'
  | 'agent_activity'
  | 'research_analytics'
  | 'conclusion_future'
  | 'references';

export interface ReportSectionDefinition {
  key: ReportSectionKey;
  number: number;
  label: string;
  agentSource: string;
  match: RegExp;
}

export const REPORT_SECTIONS: ReportSectionDefinition[] = [
  { key: 'executive_summary', number: 1, label: 'Research Executive Summary', agentSource: 'Research Lead', match: /##\s.*(executive summary|abstract|overview)/i },
  { key: 'literature_review', number: 2, label: 'Literature Review Report', agentSource: 'Literature Research', match: /##\s.*literature/i },
  { key: 'hypothesis', number: 3, label: 'Hypothesis Report', agentSource: 'Hypothesis Generation', match: /##\s.*hypothes/i },
  { key: 'experiment_planning', number: 4, label: 'Experiment Planning Report', agentSource: 'Experiment Planning', match: /##\s.*experiment planning|methodology/i },
  { key: 'data_analysis', number: 5, label: 'Data Analysis Report', agentSource: 'Data Analysis', match: /##\s.*data analysis|dataset/i },
  { key: 'model_evaluation', number: 6, label: 'Model Evaluation Report', agentSource: 'Experiment Runner', match: /##\s.*model evaluation/i },
  { key: 'validation', number: 7, label: 'Validation Report', agentSource: 'Validation & Review', match: /##\s.*validation|critical review/i },
  { key: 'agent_activity', number: 8, label: 'Agent Activity Report', agentSource: '7-Agent Telemetry', match: /##\s.*agent activity/i },
  { key: 'research_analytics', number: 9, label: 'Research Analytics Report', agentSource: 'Workspace Analytics', match: /##\s.*research analytics/i },
  { key: 'conclusion_future', number: 10, label: 'Conclusion and Future Scope', agentSource: 'Scientific Writing', match: /##\s.*conclusion|future scope/i },
  { key: 'references', number: 11, label: 'References and Citations', agentSource: 'Reference Manager', match: /##\s.*reference|citation/i },
];

export const REPORT_TEMPLATES: Array<{
  id: ReportTemplateId;
  name: string;
  citationStyle: CitationStyle;
  description: string;
}> = [
  {
    id: 'ieee',
    name: 'IEEE Technical Paper',
    citationStyle: 'IEEE',
    description: 'Numbered sections and bracketed [1] references suited for conferences and engineering projects.',
  },
  {
    id: 'apa',
    name: 'APA 7th Research Paper',
    citationStyle: 'APA',
    description: 'Formal author-year academic structure suited for journals, theses, and empirical studies.',
  },
  {
    id: 'academic_project',
    name: 'Academic Project Report',
    citationStyle: 'IEEE',
    description: 'Structured documentation tailored for B.Tech final-year, mini-project, and internship submissions.',
  },
  {
    id: 'research_review',
    name: 'Systematic Review Report',
    citationStyle: 'Vancouver',
    description: 'Literature-centric synthesis highlighting prior work, comparison gaps, and open directions.',
  },
];

export interface ReferenceItem {
  id: string;
  title: string;
  authors: string;
  year: string;
  venue: string;
  doi: string;
  url: string;
  verified: boolean;
  sourceType: 'literature_agent' | 'uploaded_pdf' | 'manual';
}

export interface ReportVersionSnapshot {
  id: string;
  version: number;
  title: string;
  template: ReportTemplateId;
  citationStyle: CitationStyle;
  createdAt: string;
  author: string;
  approved: boolean;
  wordCount: number;
  note: string;
  markdown: string;
}

export function extractReferences(
  agents: AgentRunState[],
  documents: ResearchDocument[],
  customRefs: ReferenceItem[] = []
): ReferenceItem[] {
  const seen = new Set<string>();
  const refs: ReferenceItem[] = [];

  for (const r of customRefs) {
    const key = r.title.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    refs.push(r);
  }

  const litOut = (agents.find((a) => a.agentId === 'literature')?.outputData ?? {}) as Record<string, unknown>;
  const sources = Array.isArray(litOut.sources)
    ? (litOut.sources as Array<Record<string, unknown>>)
    : [];

  sources.forEach((s, idx) => {
    const title = String(s.title ?? s.url ?? `Source ${idx + 1}`).trim();
    const key = title.toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    const url = String(s.url ?? '').trim();
    const doiMatch = `${s.doi ?? ''} ${url}`.match(/10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i);
    refs.push({
      id: `lit_${idx + 1}`,
      title,
      authors: String(s.authors ?? s.author ?? 'Authors not extracted — verify source').trim(),
      year: String(s.year ?? 'n.d.').trim(),
      venue: String(s.venue ?? s.publisher ?? s.journal ?? 'Web / Grounded Search').trim(),
      doi: doiMatch ? doiMatch[0] : String(s.doi ?? '').trim(),
      url,
      verified: Boolean(s.doi || url),
      sourceType: 'literature_agent',
    });
  });

  documents
    .filter((d) => d.fileType === 'pdf' || d.fileType === 'txt' || d.fileType === 'md')
    .forEach((d, idx) => {
      const cleanName = d.name.replace(/\.(pdf|txt|md)$/i, '').replace(/[_-]+/g, ' ').trim();
      const key = cleanName.toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      refs.push({
        id: `doc_${idx + 1}`,
        title: cleanName,
        authors: 'Uploaded project document',
        year: d.createdAt instanceof Date ? String(d.createdAt.getFullYear()) : 'n.d.',
        venue: d.fileType.toUpperCase() + ' Source File',
        doi: '',
        url: '',
        verified: false,
        sourceType: 'uploaded_pdf',
      });
    });

  return refs;
}

export function formatCitation(
  ref: ReferenceItem,
  style: CitationStyle,
  index: number
): string {
  const doiPart = ref.doi ? ` https://doi.org/${ref.doi.replace(/^https?:\/\/doi\.org\//i, '')}` : '';
  const urlPart = !ref.doi && ref.url ? ` ${ref.url}` : '';
  if (style === 'IEEE') {
    return `[${index + 1}] ${ref.authors}, "${ref.title}," ${ref.venue}, ${ref.year}.${doiPart || urlPart}`;
  }
  if (style === 'Vancouver') {
    return `${index + 1}. ${ref.authors}. ${ref.title}. ${ref.venue}. ${ref.year}.${doiPart || urlPart}`;
  }
  return `${ref.authors} (${ref.year}). ${ref.title}. ${ref.venue}.${doiPart || urlPart}`;
}

export function checkReportCompleteness(markdown: string): Array<{
  key: ReportSectionKey;
  number: number;
  label: string;
  agentSource: string;
  present: boolean;
}> {
  return REPORT_SECTIONS.map((s) => ({
    key: s.key,
    number: s.number,
    label: s.label,
    agentSource: s.agentSource,
    present: s.match.test(markdown),
  }));
}

export function computeReportStats(projects: ResearchProject[]): {
  total: number;
  drafts: number;
  completed: number;
  pendingApproval: number;
  approved: number;
} {
  let drafts = 0;
  let completed = 0;
  let pendingApproval = 0;
  let approved = 0;

  for (const p of projects) {
    const hasReport = Boolean(p.reportMarkdown && p.reportMarkdown.trim().length > 0);
    if (!hasReport) {
      drafts += 1;
      continue;
    }
    if (p.humanApproved) {
      approved += 1;
      completed += 1;
    } else {
      pendingApproval += 1;
      if (p.status === 'completed') completed += 1;
      else drafts += 1;
    }
  }

  return {
    total: projects.length,
    drafts,
    completed,
    pendingApproval,
    approved,
  };
}

export interface CompileReportInput {
  project: ResearchProject;
  agents: AgentRunState[];
  documents: ResearchDocument[];
  auditLogs: AuditLog[];
  primaryAnalysis: DatasetAnalysis | null;
  references: ReferenceItem[];
  template: ReportTemplateId;
  citationStyle: CitationStyle;
  includeSections: Record<ReportSectionKey, boolean>;
  authorName: string;
  institution: string;
}

export function compileStructuredReport(input: CompileReportInput): string {
  const {
    project,
    agents,
    documents,
    auditLogs,
    primaryAnalysis,
    references,
    template,
    citationStyle,
    includeSections,
    authorName,
    institution,
  } = input;

  const byId = new Map(agents.map((a) => [a.agentId, a]));
  const lead = byId.get('lead');
  const lit = byId.get('literature');
  const dataAg = byId.get('data');
  const hypAg = byId.get('hypothesis');
  const expAg = byId.get('experiment');
  const criticAg = byId.get('critic');
  const reportAg = byId.get('report');

  const hypOut = (hypAg?.outputData ?? {}) as Record<string, unknown>;
  const savedHyps = Array.isArray(hypOut.savedHypotheses)
    ? (hypOut.savedHypotheses as StructuredHypothesis[])
    : [];
  const rawHyps = Array.isArray(hypOut.hypotheses)
    ? (hypOut.hypotheses as Array<Record<string, unknown>>)
    : [];

  const expOut = (expAg?.outputData ?? {}) as Record<string, unknown>;
  const runs = Array.isArray(expOut.experimentRuns)
    ? (expOut.experimentRuns as ExperimentRunRecord[])
    : [];
  const completedRuns = runs.filter((r) => r.status === 'completed');
  const latestRun = completedRuns[0] ?? null;

  const litOut = (lit?.outputData ?? {}) as Record<string, unknown>;
  const researchGaps = Array.isArray(litOut.researchGaps)
    ? (litOut.researchGaps as string[])
    : [];

  const criticOut = (criticAg?.outputData ?? {}) as Record<string, unknown>;
  const issues = Array.isArray(criticOut.issues) ? (criticOut.issues as string[]) : [];
  const recommendations = Array.isArray(criticOut.recommendations)
    ? (criticOut.recommendations as string[])
    : [];

  const templateLabel =
    REPORT_TEMPLATES.find((t) => t.id === template)?.name ?? 'Scientific Research Report';
  const headingPrefix = (n: number) => (template === 'ieee' || template === 'academic_project' ? `${n}. ` : '');

  const blocks: string[] = [
    `# ${project.reportTitle || project.title}`,
    '',
    `**Template:** ${templateLabel} · **Citation Style:** ${citationStyle} · **Author:** ${authorName}${institution ? ` (${institution})` : ''}`,
    `**Status:** ${project.humanApproved ? 'Human Approved' : 'Draft — Pending Researcher Review'} · **Date:** ${new Date().toISOString().slice(0, 10)}`,
    '',
    '> **Verification Notice:** AI-generated text and proposed plans are distinguished from completed in-browser experiments and measured statistics. Verify all citations, dataset values, and conclusions prior to academic submission.',
    '',
  ];

  let secNum = 1;

  if (includeSections.executive_summary) {
    blocks.push(`## ${headingPrefix(secNum++)}Research Executive Summary`);
    blocks.push(`- **Research Topic:** ${project.title}`);
    blocks.push(`- **Domain:** ${project.domain}`);
    blocks.push(`- **Research Problem / Question:** ${project.researchQuestion || 'Not specified.'}`);
    blocks.push(`- **Main Objective:** ${project.objectives || 'Not specified.'}`);
    if (project.constraints) blocks.push(`- **Constraints:** ${project.constraints}`);
    blocks.push(
      lead?.summary
        ? `\n${lead.summary}`
        : '\n*Research Lead Agent has not yet generated a coordination summary.*'
    );
    if (latestRun) {
      blocks.push(
        `\n**Key Measured Finding (Completed Experiment):** On "${latestRun.datasetName}" (n=${latestRun.rowCountUsed}, hold-out test n=${latestRun.testRows}), **${latestRun.bestModel}** achieved the strongest ${latestRun.primaryMetricName} of **${latestRun.primaryMetricValue}**.`
      );
    } else if (primaryAnalysis?.regression) {
      blocks.push(
        `\n**Key Measured Finding (Dataset Regression):** OLS analysis on target "${primaryAnalysis.regression.target}" (n=${primaryAnalysis.rowCount}) produced R² = **${primaryAnalysis.regression.rSquared.toFixed(3)}** (Adjusted R² = ${primaryAnalysis.regression.adjRSquared.toFixed(3)}).`
      );
    } else {
      blocks.push('\n*No completed experimental run metrics are attached yet.*');
    }
    blocks.push('');
  }

  if (includeSections.literature_review) {
    blocks.push(`## ${headingPrefix(secNum++)}Literature Review Report`);
    blocks.push(
      lit?.summary
        ? lit.summary
        : '*No literature synthesis recorded yet. Run the Literature Research Agent to populate summaries and grounded sources.*'
    );
    if (researchGaps.length > 0) {
      blocks.push('\n### Identified Research Gaps');
      researchGaps.forEach((g) => blocks.push(`- ${g}`));
    }
    blocks.push(
      `\n**Grounded Sources Attached:** ${references.filter((r) => r.sourceType === 'literature_agent').length} external source(s) · ${documents.filter((d) => d.fileType === 'pdf').length} uploaded PDF document(s).`
    );
    blocks.push('');
  }

  if (includeSections.hypothesis) {
    blocks.push(`## ${headingPrefix(secNum++)}Hypothesis Report`);
    if (savedHyps.length > 0) {
      savedHyps.forEach((h) => {
        blocks.push(`### ${h.id} — ${h.title} (${h.status.toUpperCase()})`);
        blocks.push(`- **H₀ (Null Hypothesis):** ${h.nullHypothesis}`);
        blocks.push(`- **H₁ (Alternative Hypothesis):** ${h.alternativeHypothesis}`);
        blocks.push(`- **Independent Variables:** ${h.independentVars.join(', ') || 'None specified'}`);
        blocks.push(`- **Dependent Variables:** ${h.dependentVars.join(', ') || 'None specified'}`);
        blocks.push(`- **Control Variables:** ${h.controlVars.join(', ') || 'Standard split/seed'}`);
        if (h.supportingEvidence.length > 0) {
          blocks.push(`- **Supporting Evidence:** ${h.supportingEvidence.join('; ')}`);
        }
        blocks.push('');
      });
    } else if (rawHyps.length > 0) {
      rawHyps.forEach((h, i) => {
        blocks.push(`### ${String(h.id ?? `H${i + 1}`)} — ${String(h.title ?? `Hypothesis ${i + 1}`)} (PROPOSED)`);
        blocks.push(`- **H₀:** ${String(h.nullHypothesis ?? 'Not defined.')}`);
        blocks.push(`- **H₁:** ${String(h.alternativeHypothesis ?? 'Not defined.')}`);
        blocks.push('');
      });
    } else {
      blocks.push('*No hypotheses recorded yet. Use the Hypothesis Lab to formulate testable H₀/H₁ pairs.*');
      blocks.push('');
    }
  }

  if (includeSections.experiment_planning) {
    blocks.push(`## ${headingPrefix(secNum++)}Experiment Planning Report`);
    blocks.push(
      expAg?.summary
        ? `**Proposed Methodology (Agent Draft):**\n${expAg.summary}\n`
        : '*No proposed experiment plan generated by the Experiment Planning Agent yet.*\n'
    );
    if (latestRun) {
      blocks.push('### Executed Protocol (Completed Run)');
      blocks.push(`- **Run Title:** ${latestRun.title}`);
      blocks.push(`- **Task Mode:** ${latestRun.mode === 'classification' ? 'Binary Classification' : 'Continuous Regression'}`);
      blocks.push(`- **Dataset:** ${latestRun.datasetName} (n=${latestRun.rowCountUsed}; train=${latestRun.trainRows}, test=${latestRun.testRows})`);
      blocks.push(`- **Target (DV):** ${latestRun.target}`);
      blocks.push(`- **Predictors (IV):** ${latestRun.predictors.join(', ')}`);
      blocks.push(`- **Controls:** ${latestRun.controls.join(', ') || 'Seed & hold-out split'}`);
      if (latestRun.confounders.length > 0) {
        blocks.push(`- **Confounders Noted:** ${latestRun.confounders.join(', ')}`);
      }
      blocks.push(`- **Leakage Control:** ${latestRun.leakageCheckNote}`);
    } else {
      blocks.push('*Status: Proposed only — no hold-out experiment run completed yet.*');
    }
    blocks.push('');
  }

  if (includeSections.data_analysis) {
    blocks.push(`## ${headingPrefix(secNum++)}Data Analysis Report`);
    if (primaryAnalysis) {
      blocks.push(
        `**Dataset Overview:** ${primaryAnalysis.rowCount} rows · ${primaryAnalysis.columnCount} columns · ${primaryAnalysis.totalMissingCells} missing cell(s) · ${primaryAnalysis.duplicateRows} duplicate row(s).`
      );
      if (primaryAnalysis.descriptiveStats.length > 0) {
        blocks.push('\n### Descriptive Statistics');
        blocks.push('| Column | n | Mean | SD | Min | Median | Max |');
        blocks.push('| --- | --- | --- | --- | --- | --- | --- |');
        primaryAnalysis.descriptiveStats.slice(0, 8).forEach((s) => {
          blocks.push(
            `| ${s.column} | ${s.n} | ${s.mean.toFixed(2)} | ${s.sd.toFixed(2)} | ${s.min.toFixed(2)} | ${s.median.toFixed(2)} | ${s.max.toFixed(2)} |`
          );
        });
      }
      if (primaryAnalysis.correlations.length > 0) {
        blocks.push('\n### Top Pearson Correlations');
        blocks.push('| Variable A | Variable B | r | p-value | n |');
        blocks.push('| --- | --- | --- | --- | --- |');
        primaryAnalysis.correlations.slice(0, 6).forEach((c) => {
          blocks.push(
            `| ${c.colX} | ${c.colY} | ${c.r.toFixed(3)} | ${c.pValue < 0.001 ? '<0.001' : c.pValue.toFixed(3)} | ${c.n} |`
          );
        });
      }
    } else {
      blocks.push('*No structured CSV dataset analysis attached yet.*');
    }
    if (dataAg?.summary) {
      blocks.push(`\n**Data Analysis Agent Interpretation:**\n${dataAg.summary}`);
    }
    blocks.push('');
  }

  if (includeSections.model_evaluation) {
    blocks.push(`## ${headingPrefix(secNum++)}Model Evaluation Report`);
    if (latestRun?.regressionResult) {
      blocks.push(`Measured hold-out regression results from **${latestRun.title}** (${latestRun.datasetName}):\n`);
      blocks.push('| Model | Role | Train R² | Test R² | Test RMSE | Test MAE | Overfit Gap |');
      blocks.push('| --- | --- | --- | --- | --- | --- | --- |');
      latestRun.regressionResult.models.forEach((m) => {
        blocks.push(
          `| ${m.model} | ${m.role} | ${m.trainR2.toFixed(3)} | ${m.testR2.toFixed(3)} | ${m.testRMSE.toFixed(3)} | ${m.testMAE.toFixed(3)} | ${m.overfitGap.toFixed(3)} |`
        );
      });
      blocks.push(`\n**Best Model (${latestRun.primaryMetricName}):** ${latestRun.bestModel} (${latestRun.primaryMetricValue}).`);
    } else if (latestRun?.classificationModels) {
      blocks.push(`Measured hold-out binary classification results from **${latestRun.title}** (${latestRun.datasetName}):\n`);
      blocks.push('| Model | Accuracy | Precision | Recall | F1-score | ROC-AUC | TP/FP/TN/FN |');
      blocks.push('| --- | --- | --- | --- | --- | --- | --- |');
      latestRun.classificationModels.forEach((m) => {
        blocks.push(
          `| ${m.model} | ${m.accuracy.toFixed(3)} | ${m.precision.toFixed(3)} | ${m.recall.toFixed(3)} | ${m.f1.toFixed(3)} | ${m.rocAuc.toFixed(3)} | ${m.tp}/${m.fp}/${m.tn}/${m.fn} |`
        );
      });
      blocks.push(`\n**Best Model (${latestRun.primaryMetricName}):** ${latestRun.bestModel} (${latestRun.primaryMetricValue}).`);
    } else {
      blocks.push('*No completed ML experiment run found. Execute a run in the Experiment Planner to populate real accuracy, precision, recall, F1, ROC-AUC, or R²/RMSE metrics.*');
    }
    blocks.push('');
  }

  if (includeSections.validation) {
    blocks.push(`## ${headingPrefix(secNum++)}Validation Report`);
    blocks.push(
      criticAg?.summary
        ? criticAg.summary
        : '*Validation & Review Agent has not evaluated this project yet.*'
    );
    if (issues.length > 0) {
      blocks.push('\n### Flagged Limitations & Issues');
      issues.forEach((i) => blocks.push(`- ${i}`));
    }
    if (recommendations.length > 0) {
      blocks.push('\n### Recommendations');
      recommendations.forEach((r) => blocks.push(`- ${r}`));
    }
    blocks.push('');
  }

  if (includeSections.agent_activity) {
    blocks.push(`## ${headingPrefix(secNum++)}Agent Activity Report`);
    blocks.push('| Agent | Status | Duration (ms) | Attempts | Error / Warning |');
    blocks.push('| --- | --- | --- | --- | --- |');
    SEVEN_AGENTS.forEach((def) => {
      const a = byId.get(def.id);
      blocks.push(
        `| ${def.name} | ${a?.status ?? 'waiting'} | ${a?.durationMs ?? 0} | ${a?.attempt ?? 0} | ${(a?.errorMessage || 'None').replace(/\|/g, '/').slice(0, 80)} |`
      );
    });
    blocks.push('');
  }

  if (includeSections.research_analytics) {
    const doneAgents = agents.filter((a) => a.status === 'completed' || a.status === 'approved').length;
    blocks.push(`## ${headingPrefix(secNum++)}Research Analytics Report`);
    blocks.push(`- **Agents Completed / Approved:** ${doneAgents} / 7`);
    blocks.push(`- **Uploaded Documents:** ${documents.length} (${documents.filter((d) => d.fileType === 'csv').length} CSV, ${documents.filter((d) => d.fileType === 'pdf').length} PDF)`);
    blocks.push(`- **Recorded Experiment Runs:** ${runs.length} (${completedRuns.length} completed)`);
    blocks.push(`- **Pipeline Revisions:** ${project.revisionCount}`);
    blocks.push(`- **Audit Log Events Recorded:** ${auditLogs.length}`);
    blocks.push('');
  }

  if (includeSections.conclusion_future) {
    blocks.push(`## ${headingPrefix(secNum++)}Conclusion and Future Scope`);
    if (latestRun) {
      blocks.push(
        `This study evaluated "${project.researchQuestion || project.title}" using ${completedRuns.length} completed hold-out experiment run(s). On the latest run (${latestRun.datasetName}, test n=${latestRun.testRows}), **${latestRun.bestModel}** produced the top measured score (${latestRun.primaryMetricName} = ${latestRun.primaryMetricValue}).`
      );
    } else {
      blocks.push(
        `This report consolidates current planning, literature, and analysis outputs for "${project.title}". Empirical conclusions remain provisional until controlled hold-out experiments are executed and verified.`
      );
    }
    if (reportAg?.summary) {
      blocks.push(`\n**Scientific Writing Agent Synthesis:** ${reportAg.summary}`);
    }
    blocks.push('\n### Limitations & Future Scope');
    blocks.push('- Expand external validation across independent multi-site datasets to test generalization.');
    blocks.push('- Verify every cited reference, DOI, and statistical assumption during peer review.');
    blocks.push('- Evaluate additional regularized models, confidence intervals, and robustness checks.');
    blocks.push('');
  }

  if (includeSections.references) {
    blocks.push(`## ${headingPrefix(secNum++)}References and Citations`);
    if (references.length === 0) {
      blocks.push('*No external references verified yet. Add citations in the Reference Manager or run the Literature Research Agent.*');
    } else {
      references.forEach((ref, idx) => {
        const badge = ref.verified ? '' : ' *(verification pending)*';
        blocks.push(`- ${formatCitation(ref, citationStyle, idx)}${badge}`);
      });
    }
    blocks.push('');
  }

  return blocks.join('\n').trim();
}
