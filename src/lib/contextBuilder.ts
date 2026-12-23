import type { AgentRunState, DatasetAnalysis, ResearchDocument, ResearchProject } from '../types/research';

export function formatDatasetAnalysisForPrompt(analysis: DatasetAnalysis | null, docName?: string): string {
  if (!analysis || !analysis.rowCount) return '';
  const lines: string[] = [];
  if (docName) lines.push(`Dataset File: ${docName}`);
  lines.push(
    `Shape: ${analysis.rowCount} rows × ${analysis.columnCount} columns | Duplicates: ${analysis.duplicateRows} | Missing cells: ${analysis.totalMissingCells}`
  );
  if (analysis.notes?.length) {
    lines.push(`Data Quality Notes: ${analysis.notes.join(' ')}`);
  }
  lines.push('\nDescriptive Statistics:');
  for (const s of analysis.descriptiveStats) {
    lines.push(
      `- ${s.column}: n=${s.n}, missing=${s.missing}, mean=${s.mean}, sd=${s.sd}, min=${s.min}, q1=${s.q1}, median=${s.median}, q3=${s.q3}, max=${s.max}, skew=${s.skewness}`
    );
  }
  if (analysis.regression) {
    const r = analysis.regression;
    lines.push(`\nOLS Regression Model: ${r.target} ~ ${r.predictors.join(' + ')}`);
    lines.push(
      `Model Fit: n=${r.n}, R²=${r.rSquared}, Adj R²=${r.adjRSquared}, F(${r.dfModel},${r.dfResid})=${r.fStat} (p=${r.fPValue}), RMSE=${r.rmse}, MAE=${r.mae}, Durbin-Watson=${r.durbinWatson}`
    );
    lines.push('Coefficients:');
    for (const c of r.coefficients) {
      lines.push(
        `- ${c.term}: coef=${c.coef}, SE=${c.stdErr}, t=${c.tStat}, p=${c.pValue}, 95%CI=[${c.ciLow}, ${c.ciHigh}]`
      );
    }
    const targetCorrs = analysis.correlations
      .filter((c) => c.colX === r.target && c.colY !== r.target)
      .sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
    if (targetCorrs.length) {
      lines.push(`\nPearson Correlations with ${r.target}:`);
      for (const c of targetCorrs) {
        lines.push(`- ${c.colY}: r=${c.r}, p=${c.pValue}, n=${c.n}`);
      }
    }
  }
  return lines.join('\n');
}

export function extractUploadedTextContext(docs: ResearchDocument[]): string {
  const nonCsv = docs.filter((d) => d.fileType !== 'csv' && d.extractedText.trim().length > 0);
  if (nonCsv.length === 0) return '';
  return nonCsv
    .map((d) => `=== SOURCE DOCUMENT: ${d.name} (${d.fileType.toUpperCase()}) ===\n${d.extractedText.slice(0, 8000)}`)
    .join('\n\n');
}

export function getPrimaryDatasetAnalysis(docs: ResearchDocument[]): { doc: ResearchDocument; analysis: DatasetAnalysis } | null {
  const csvDoc = docs.find((d) => d.fileType === 'csv' && d.analysisMap && 'rowCount' in d.analysisMap);
  if (!csvDoc) return null;
  return { doc: csvDoc, analysis: csvDoc.analysisMap as DatasetAnalysis };
}

export function buildProjectChatContext(
  project: ResearchProject,
  agents: AgentRunState[],
  docs: ResearchDocument[]
): string {
  const parts: string[] = [
    `PROJECT: ${project.title}`,
    `DOMAIN: ${project.domain}`,
    `RESEARCH QUESTION: ${project.researchQuestion}`,
    project.objectives ? `OBJECTIVES: ${project.objectives}` : '',
    project.constraints ? `CONSTRAINTS: ${project.constraints}` : '',
    `STATUS: ${project.status} | HUMAN APPROVED: ${project.humanApproved ? 'Yes' : 'No'} | REVISIONS: ${project.revisionCount}`,
  ];

  const primary = getPrimaryDatasetAnalysis(docs);
  if (primary) {
    parts.push(`\n--- EMPIRICAL DATASET ---\n${formatDatasetAnalysisForPrompt(primary.analysis, primary.doc.name)}`);
  }

  for (const agent of agents) {
    if (agent.status === 'waiting' && !agent.summary) continue;
    parts.push(`\n--- ${agent.agentName.toUpperCase()} (${agent.status}) ---\n${agent.summary}`);
    if (agent.agentId === 'literature' && Array.isArray((agent.outputData as { sources?: unknown[] }).sources)) {
      const sources = (agent.outputData as { sources: Array<{ title: string; url: string }> }).sources.slice(0, 12);
      parts.push(`Grounded URLs:\n${sources.map((s) => `- ${s.title}: ${s.url}`).join('\n')}`);
    }
    if (agent.agentId === 'critic' && agent.outputData) {
      parts.push(`Critic Output: ${JSON.stringify(agent.outputData).slice(0, 3000)}`);
    }
    if (agent.agentId === 'hypothesis' && agent.outputData) {
      parts.push(`Hypotheses: ${JSON.stringify(agent.outputData).slice(0, 3000)}`);
    }
  }

  if (project.reportMarkdown) {
    parts.push(`\n--- REPORT EXCERPT ---\n${project.reportMarkdown.slice(0, 5000)}`);
  }

  return parts.filter(Boolean).join('\n');
}
