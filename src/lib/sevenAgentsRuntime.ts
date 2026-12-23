import {
  auditPipelineCompleteness,
  ensureDraftStatusBanner,
} from './agentOrchestration.ts';
import { type AIProviderId, ProviderRequestError } from './aiProviders.ts';
import type { ScholarlyReference, ScholarlySearchResult } from './scholarlySearch.ts';

export interface ProjectBriefInput {
  title: string;
  researchQuestion: string;
  objectives: string;
  constraints: string;
  domain: string;
  targetVariable: string;
  predictorVariables: string[];
}

export interface AgentCompletionRequest {
  agentId: 'lead' | 'literature' | 'data' | 'hypothesis' | 'experiment' | 'critic' | 'report';
  systemInstruction: string;
  prompt: string;
  jsonSchema?: Record<string, unknown>;
  expectJson?: boolean;
  useGoogleSearch?: boolean;
  reasoningDepth: 'low' | 'medium' | 'high';
}

export interface AgentCitationItem {
  title: string;
  url: string;
  authors?: string;
  year?: string;
  journal?: string;
  doi?: string;
  abstract?: string;
  repository?: string;
}

export interface AgentCompletionResponse {
  text: string;
  modelUsed: string;
  citations?: AgentCitationItem[];
}

export interface AgentExecutionContext {
  provider: AIProviderId;
  model: string;
  complete: (req: AgentCompletionRequest) => Promise<AgentCompletionResponse>;
  searchLiterature?: (brief: ProjectBriefInput) => Promise<ScholarlySearchResult>;
}

export function extractJsonSafe(text: string | undefined): Record<string, unknown> {
  if (!text) return {};
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : { result: parsed };
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const parsed = JSON.parse(match[0]);
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        // Fallback below
      }
    }
    return { raw: text.trim() };
  }
}

export function parseStructuredAgentJson(
  text: string | undefined,
  agentLabel: string,
  expectedKeys: string[],
  provider: AIProviderId
): Record<string, unknown> {
  const parsed = extractJsonSafe(text);
  const hasExpectedKey = expectedKeys.some((key) => Object.prototype.hasOwnProperty.call(parsed, key));
  if (!hasExpectedKey) {
    throw new ProviderRequestError({
      provider,
      category: 'transient',
      status: 502,
      retryable: true,
      userMessage: `${agentLabel} returned malformed or non-JSON output. Completed upstream outputs remain preserved; retry this agent.`,
      technicalDetail: `${agentLabel} missing expected JSON keys (${expectedKeys.join(', ')})`,
    });
  }
  return parsed;
}

export function formatModelBadge(provider: AIProviderId, model: string): string {
  if (provider === 'groq') return `groq:${model}`;
  return provider === 'ollama' ? `ollama:${model}` : model;
}

export async function executeLeadAgent(
  ctx: AgentExecutionContext,
  brief: ProjectBriefInput,
  datasetContext: string,
  uploadedDocsContext: string,
  depth: 'low' | 'medium' | 'high',
  revisionInstruction?: string
) {
  const start = Date.now();
  const prompt = [
    `Project Title: ${brief.title}`,
    `Domain: ${brief.domain}`,
    `Research Question: ${brief.researchQuestion}`,
    brief.objectives ? `Objectives: ${brief.objectives}` : '',
    brief.constraints ? `Constraints: ${brief.constraints}` : '',
    brief.targetVariable ? `Target Variable: ${brief.targetVariable}` : '',
    brief.predictorVariables.length ? `Predictors: ${brief.predictorVariables.join(', ')}` : '',
    datasetContext ? `Dataset Profile Available:\n${datasetContext.slice(0, 4000)}` : 'No structured CSV dataset uploaded yet.',
    uploadedDocsContext ? `Uploaded Document Notes:\n${uploadedDocsContext.slice(0, 3000)}` : '',
    revisionInstruction ? `Revision Guidance: ${revisionInstruction}` : '',
    ctx.provider !== 'gemini'
      ? `Return ONLY valid JSON with keys: executiveSummary (string), keyQuestions (string[]), subtasks (array of {agent, objective, expectedOutput, priority}), parallelPlan (string), riskConsiderations (string[]).`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const res = await ctx.complete({
    agentId: 'lead',
    systemInstruction:
      'You are Agent 1 (Research Lead Agent) in ResearchX AI, a seven-agent scientific research automation platform. Break down the research request into a clear, actionable plan with specific subtask assignments for Agents 2-7 (Literature, Data, Hypothesis, Experiment, Critic, Report). Be concise, rigorous, and strictly empirical. Never invent datasets or results. Return strict JSON.',
    prompt,
    expectJson: true,
    reasoningDepth: depth,
    jsonSchema: {
      type: 'object',
      properties: {
        executiveSummary: { type: 'string' },
        keyQuestions: { type: 'array', items: { type: 'string' } },
        subtasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              agent: { type: 'string' },
              objective: { type: 'string' },
              expectedOutput: { type: 'string' },
              priority: { type: 'string' },
            },
            required: ['agent', 'objective', 'expectedOutput'],
          },
        },
        parallelPlan: { type: 'string' },
        riskConsiderations: { type: 'array', items: { type: 'string' } },
      },
      required: ['executiveSummary', 'keyQuestions', 'subtasks', 'parallelPlan'],
    },
  });

  const outputData = parseStructuredAgentJson(
    res.text,
    'Research Lead Agent',
    ['executiveSummary', 'keyQuestions', 'subtasks', 'parallelPlan'],
    ctx.provider
  );
  const summary =
    typeof outputData.executiveSummary === 'string' && outputData.executiveSummary.trim()
      ? outputData.executiveSummary
      : typeof outputData.raw === 'string' && outputData.raw.trim()
        ? outputData.raw.slice(0, 320)
        : 'Research plan and task decomposition completed.';
  return {
    summary,
    outputData,
    durationMs: Date.now() - start,
    modelUsed: res.modelUsed,
  };
}

export async function executeLiteratureAgent(
  ctx: AgentExecutionContext,
  brief: ProjectBriefInput,
  uploadedDocsContext: string,
  citationStyle: string,
  depth: 'low' | 'medium' | 'high',
  revisionInstruction?: string
) {
  const start = Date.now();
  const isLocal = ctx.provider === 'ollama';
  const hasUploadedDocs = uploadedDocsContext.trim().length > 20;

  let scholarlyPapers: ScholarlyReference[] = [];
  let searchErrors: string[] = [];
  let repositoriesQueried: string[] = [];

  if (!isLocal && ctx.searchLiterature) {
    try {
      const searchResult = await ctx.searchLiterature(brief);
      scholarlyPapers = Array.isArray(searchResult.papers) ? searchResult.papers : [];
      searchErrors = Array.isArray(searchResult.errors) ? searchResult.errors : [];
      repositoriesQueried = Array.isArray(searchResult.repositoriesQueried)
        ? searchResult.repositoriesQueried
        : [];
    } catch (err) {
      searchErrors.push(err instanceof Error ? err.message : String(err));
    }
  }

  if (!isLocal && ctx.searchLiterature && scholarlyPapers.length === 0 && !hasUploadedDocs) {
    const errSummary = searchErrors.length > 0 ? ` Repository errors: ${searchErrors.join('; ')}` : '';
    throw new ProviderRequestError({
      provider: ctx.provider,
      category: 'transient',
      status: 503,
      retryable: true,
      userMessage: `Scholarly literature search returned 0 verified references for this query.${errSummary} Retry Literature Research or upload peer-reviewed PDF/DOCX papers.`,
      technicalDetail: errSummary || 'Zero scholarly references returned',
    });
  }

  const formattedScholarlyRefs = scholarlyPapers.length
    ? scholarlyPapers
        .map(
          (p, i) =>
            `[${i + 1}] Title: ${p.title}\nAuthors: ${p.authors}\nYear: ${p.year}\nJournal/Venue: ${p.journal}\n${p.doi ? `DOI: ${p.doi}\n` : ''}URL: ${p.url}\nSource Repository: ${p.repository}${p.abstract ? `\nAbstract Excerpt: ${p.abstract}` : ''}`
        )
        .join('\n\n')
    : '';

  const prompt = [
    isLocal
      ? `Analyze ONLY the uploaded document excerpts below (local offline mode — no web search access).`
      : scholarlyPapers.length > 0
        ? `Synthesize a rigorous scholarly literature review strictly grounded in the ${scholarlyPapers.length} verified peer-reviewed references retrieved from Crossref, OpenAlex, and Europe PMC below:`
        : `Conduct a rigorous, grounded scholarly literature search across trusted academic repositories (such as PubMed, Europe PMC, Crossref, Semantic Scholar, arXiv, and IEEE Xplore) for:`,
    `Title: ${brief.title}`,
    `Domain: ${brief.domain}`,
    `Research Question: ${brief.researchQuestion}`,
    `Citation Style: ${citationStyle}`,
    formattedScholarlyRefs ? `VERIFIED RETRIEVED SCHOLARLY REFERENCES:\n${formattedScholarlyRefs}` : '',
    hasUploadedDocs
      ? `User-uploaded paper excerpts:\n${uploadedDocsContext.slice(0, 6000)}`
      : isLocal
        ? `NO UPLOADED PAPERS AVAILABLE. Explicitly state that no verified references were provided and outline what types of peer-reviewed papers and search terms the researcher should upload. NEVER fabricate titles, authors, journals, years, DOIs, or URLs.`
        : '',
    revisionInstruction ? `Revision Focus: ${revisionInstruction}` : '',
    `Produce a structured literature review in Markdown covering:`,
    `1. Synthesis of Prior Work: Cite ONLY real, peer-reviewed publications and preprints retrieved from verified search results or uploaded papers above. Include explicit authors, publication years, titles, journal names, and valid source links/DOIs verbatim. NEVER fabricate authors, DOIs, URLs, or fake citations.`,
    `2. Comparison of Methodologies, Datasets & Benchmarks from the retrieved literature.`,
    `3. Identified Research Gaps: Highlight specific unaddressed limitations or open questions in current literature.`,
    `4. Source Verification Table: List each referenced study with Title, Authors, Year, Journal, DOI/URL, and Verification Status.`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const res = await ctx.complete({
    agentId: 'literature',
    systemInstruction: isLocal
      ? 'You are Agent 2 (Literature Research Agent) running in local offline Ollama mode without internet search. Analyze ONLY the user-provided excerpts. NEVER invent academic references, authors, DOIs, URLs, or experimental results. Explicitly flag missing literature evidence.'
      : scholarlyPapers.length > 0
        ? 'You are Agent 2 (Literature Research Agent) in ResearchX AI. Synthesize ONLY the verified scholarly references provided in the prompt (from Crossref, OpenAlex, and Europe PMC) and any user-uploaded document excerpts. Preserve titles, authors, publication years, journals, DOIs, and URLs verbatim. Never fabricate additional papers, citations, or DOIs.'
        : 'You are Agent 2 (Literature Research Agent) in ResearchX AI. Use Google Search grounding to retrieve real, peer-reviewed scholarly publications from PubMed, Europe PMC, Crossref, Semantic Scholar, arXiv, and IEEE. Every citation must include a verified real URL or DOI from search results. Never fabricate citations, authors, DOIs, or publication details. If web search returns insufficient results, state that clearly and list the specific search queries tested.',
    prompt,
    expectJson: false,
    useGoogleSearch: !isLocal && !ctx.searchLiterature,
    reasoningDepth: depth,
  });

  const mergedMap = new Map<string, AgentCitationItem>();
  for (const p of scholarlyPapers) {
    if (p.url && /^https?:\/\//i.test(p.url) && !mergedMap.has(p.url)) {
      mergedMap.set(p.url, {
        title: p.title,
        url: p.url,
        authors: p.authors,
        year: p.year,
        journal: p.journal,
        doi: p.doi,
        repository: p.repository,
      });
    }
  }
  for (const c of res.citations ?? []) {
    if (c && typeof c.url === 'string' && /^https?:\/\//i.test(c.url) && !mergedMap.has(c.url)) {
      mergedMap.set(c.url, c);
    }
  }
  const citations = Array.from(mergedMap.values());

  if (!isLocal && !hasUploadedDocs && citations.length === 0) {
    throw new ProviderRequestError({
      provider: ctx.provider,
      category: 'transient',
      status: 503,
      retryable: true,
      userMessage:
        'Literature Research Agent could not verify any scholarly references or URLs. Completed upstream results remain preserved; retry Literature Research.',
      technicalDetail: 'Zero verified citations returned in online mode',
    });
  }

  const reviewMarkdown = res.text?.trim() || 'No literature synthesis returned.';
  const gapSectionMatch = reviewMarkdown.match(
    /(?:^|\n)(?:#{1,4}\s*|\*\*\s*)(?:\d+\.\s*)?(?:Identified\s+)?Research Gaps[^\n]*\n([\s\S]*?)(?=\n(?:#{1,4}\s|\*\*\s*\d+\.)|\n---|$)/i
  );
  const researchGaps = gapSectionMatch
    ? gapSectionMatch[1]
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => /^[-*•]\s+|^\d+\.\s+/.test(line))
        .map((line) => line.replace(/^[-*•]\s+|^\d+\.\s+/, '').trim())
        .filter((line) => line.length > 10)
        .slice(0, 8)
    : [];

  const groundingMode = isLocal
    ? 'uploaded_documents_only'
    : scholarlyPapers.length > 0
      ? 'scholarly_repository_api'
      : 'google_search_grounded_scholarly';

  const outputData = {
    reviewMarkdown,
    citationStyle,
    sources: citations,
    sourceCount: citations.length,
    researchGaps,
    repositoriesQueried,
    searchErrors,
    groundingMode,
    safeguardNote: isLocal
      ? 'Generated in local Ollama mode (offline — no live web search). Cite only verified uploaded documents and retrieve peer-reviewed sources manually before approval.'
      : 'Sources retrieved directly from scholarly repositories (Crossref, OpenAlex, Europe PMC) separately from the LLM provider. Researchers should verify full-text details before final publication.',
  };

  return {
    summary: isLocal
      ? hasUploadedDocs
        ? `Synthesized uploaded paper excerpts locally (offline mode — 0 web search URLs; manual citation verification required).`
        : `Local offline mode noted missing literature evidence (0 uploaded sources, 0 fabricated citations).`
      : `Synthesized peer-reviewed literature review with ${citations.length} verified scholarly source(s)${researchGaps.length > 0 ? ` and ${researchGaps.length} identified research gap(s)` : ''}.`,
    outputData,
    durationMs: Date.now() - start,
    modelUsed: res.modelUsed,
  };
}

export async function executeDataAgent(
  ctx: AgentExecutionContext,
  brief: ProjectBriefInput,
  datasetContext: string,
  depth: 'low' | 'medium' | 'high',
  revisionInstruction?: string
) {
  const start = Date.now();
  const prompt = [
    datasetContext
      ? `Analyze the following exact, mathematically computed dataset summary for the research question: "${brief.researchQuestion}".\n\nTarget variable: ${brief.targetVariable || 'unspecified'}\nPredictors: ${brief.predictorVariables.join(', ') || 'unspecified'}\n\nComputed Statistical Summary:\n${datasetContext.slice(0, 14000)}\n\nCRITICAL: Only cite the exact numerical values given above. Do NOT invent or alter statistics.`
      : `No CSV dataset has been uploaded yet for: "${brief.researchQuestion}". Specify the ideal dataset schema, variable definitions, data-quality checks, missing-value strategy, and statistical analyses needed once real data is collected.`,
    revisionInstruction ? `Revision Guidance: ${revisionInstruction}` : '',
    ctx.provider !== 'gemini'
      ? `Return ONLY valid JSON with keys: dataQualitySummary (string), keyFindings (string[]), statisticalInterpretation (string), anomaliesOrRisks (string[]), recommendedTransformations (string[]), hasEmpiricalDataset (boolean).`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const res = await ctx.complete({
    agentId: 'data',
    systemInstruction:
      'You are Agent 3 (Data Analysis Agent) in ResearchX AI. Interpret deterministic statistical outputs with precision. Never fabricate numbers, p-values, datasets, or sample sizes. Distinguish correlation from causation. Return strict JSON.',
    prompt,
    expectJson: true,
    reasoningDepth: depth,
    jsonSchema: {
      type: 'object',
      properties: {
        dataQualitySummary: { type: 'string' },
        keyFindings: { type: 'array', items: { type: 'string' } },
        statisticalInterpretation: { type: 'string' },
        anomaliesOrRisks: { type: 'array', items: { type: 'string' } },
        recommendedTransformations: { type: 'array', items: { type: 'string' } },
        hasEmpiricalDataset: { type: 'boolean' },
      },
      required: ['dataQualitySummary', 'keyFindings', 'statisticalInterpretation', 'anomaliesOrRisks', 'hasEmpiricalDataset'],
    },
  });

  const outputData = parseStructuredAgentJson(
    res.text,
    'Data Analysis Agent',
    ['dataQualitySummary', 'keyFindings', 'statisticalInterpretation', 'anomaliesOrRisks'],
    ctx.provider
  );
  // Never let a model claim an empirical dataset exists when none was supplied
  if (!datasetContext.trim()) {
    outputData.hasEmpiricalDataset = false;
  }
  const summary =
    typeof outputData.dataQualitySummary === 'string' && outputData.dataQualitySummary.trim()
      ? outputData.dataQualitySummary
      : 'Data analysis completed.';
  return {
    summary,
    outputData,
    durationMs: Date.now() - start,
    modelUsed: res.modelUsed,
  };
}

function compactRecord(val: unknown): Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : {};
}

function summarizeLiteratureForPrompt(litOutput: unknown, maxReviewChars = 1800): string {
  const lit = compactRecord(litOutput);
  if (Object.keys(lit).length === 0) return 'No literature output available.';
  const sources = (Array.isArray(lit.sources) ? lit.sources : []).slice(0, 10).map((s) => {
    const rec = compactRecord(s);
    return {
      title: rec.title,
      authors: rec.authors,
      year: rec.year,
      journal: rec.journal,
      doi: rec.doi,
      url: rec.url,
    };
  });
  return JSON.stringify({
    sourceCount: lit.sourceCount ?? sources.length,
    researchGaps: Array.isArray(lit.researchGaps) ? lit.researchGaps.slice(0, 6) : [],
    sources,
    reviewExcerpt:
      typeof lit.reviewMarkdown === 'string' ? lit.reviewMarkdown.slice(0, maxReviewChars) : '',
  });
}

function summarizeDataForPrompt(dataOutput: unknown): string {
  const d = compactRecord(dataOutput);
  if (Object.keys(d).length === 0) return 'No data analysis output available.';
  return JSON.stringify({
    hasEmpiricalDataset: d.hasEmpiricalDataset,
    dataQualitySummary: d.dataQualitySummary,
    keyFindings: Array.isArray(d.keyFindings) ? d.keyFindings.slice(0, 8) : [],
    statisticalInterpretation:
      typeof d.statisticalInterpretation === 'string'
        ? d.statisticalInterpretation.slice(0, 1200)
        : '',
    anomaliesOrRisks: Array.isArray(d.anomaliesOrRisks) ? d.anomaliesOrRisks.slice(0, 6) : [],
  });
}

function summarizeHypothesisForPrompt(hypOutput: unknown): string {
  const h = compactRecord(hypOutput);
  if (Object.keys(h).length === 0) return 'No hypothesis output available.';
  return JSON.stringify({
    overview: h.overview,
    establishedFacts: Array.isArray(h.establishedFacts) ? h.establishedFacts.slice(0, 6) : [],
    hypotheses: Array.isArray(h.hypotheses) ? h.hypotheses.slice(0, 5) : [],
  }).slice(0, 3500);
}

function summarizeExperimentForPrompt(expOutput: unknown): string {
  const e = compactRecord(expOutput);
  if (Object.keys(e).length === 0) return 'No experiment plan available.';
  return JSON.stringify({
    designTitle: e.designTitle,
    methodologyOverview: e.methodologyOverview,
    variables: e.variables,
    modelsAndBaselines: e.modelsAndBaselines,
    splitAndLeakageStrategy: e.splitAndLeakageStrategy,
    procedureSteps: e.procedureSteps,
    evaluationMetrics: e.evaluationMetrics,
    expectedObservations: e.expectedObservations,
  }).slice(0, 3500);
}

export async function executeHypothesisAgent(
  ctx: AgentExecutionContext,
  brief: ProjectBriefInput,
  litOutput: unknown,
  dataOutput: unknown,
  depth: 'low' | 'medium' | 'high',
  revisionInstruction?: string
) {
  const start = Date.now();
  const prompt = [
    `Research Question: ${brief.researchQuestion}`,
    `Domain: ${brief.domain}`,
    `Literature Synthesis:\n${summarizeLiteratureForPrompt(litOutput, 1800)}`,
    `Data Analysis Findings:\n${summarizeDataForPrompt(dataOutput)}`,
    revisionInstruction ? `Critic Revision Feedback (address every point):\n${revisionInstruction}` : '',
    `Propose 3–4 testable scientific hypotheses. Clearly distinguish established facts from AI-proposed hypotheses (proposals, NOT discoveries).`,
    ctx.provider !== 'gemini'
      ? `Return ONLY valid JSON with keys: overview (string), establishedFacts (string[]), hypotheses (array of {id, title, nullHypothesis, alternativeHypothesis, rationale, variables: string[], testability}), safeguardDisclosure (string).`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const res = await ctx.complete({
    agentId: 'hypothesis',
    systemInstruction:
      'You are Agent 4 (Hypothesis Generation Agent) in ResearchX AI. Formulate falsifiable null (H0) and alternative (H1) hypotheses grounded in the literature and empirical analysis. Label all hypotheses as testable suggestions requiring verification. Return strict JSON.',
    prompt,
    expectJson: true,
    reasoningDepth: depth,
    jsonSchema: {
      type: 'object',
      properties: {
        overview: { type: 'string' },
        establishedFacts: { type: 'array', items: { type: 'string' } },
        hypotheses: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              nullHypothesis: { type: 'string' },
              alternativeHypothesis: { type: 'string' },
              rationale: { type: 'string' },
              variables: { type: 'array', items: { type: 'string' } },
              testability: { type: 'string' },
            },
            required: ['id', 'title', 'nullHypothesis', 'alternativeHypothesis', 'rationale'],
          },
        },
        safeguardDisclosure: { type: 'string' },
      },
      required: ['overview', 'establishedFacts', 'hypotheses'],
    },
  });

  const outputData = parseStructuredAgentJson(
    res.text,
    'Hypothesis Generation Agent',
    ['overview', 'hypotheses', 'establishedFacts'],
    ctx.provider
  );
  const rawHyps = Array.isArray(outputData.hypotheses) ? outputData.hypotheses : [];
  outputData.hypotheses = rawHyps
    .filter((h): h is Record<string, unknown> => typeof h === 'object' && h !== null)
    .map((h, idx) => ({
      id: typeof h.id === 'string' && h.id.trim() ? h.id.trim() : `H${idx + 1}`,
      title: typeof h.title === 'string' ? h.title.trim() : `Proposed Hypothesis ${idx + 1}`,
      nullHypothesis: typeof h.nullHypothesis === 'string' ? h.nullHypothesis.trim() : '',
      alternativeHypothesis: typeof h.alternativeHypothesis === 'string' ? h.alternativeHypothesis.trim() : '',
      rationale: typeof h.rationale === 'string' ? h.rationale.trim() : '',
      variables: Array.isArray(h.variables) ? h.variables.map((v) => String(v)) : [],
      testability: typeof h.testability === 'string' ? h.testability : '',
    }));
  if (!Array.isArray(outputData.establishedFacts)) {
    outputData.establishedFacts = [];
  }
  const count = (outputData.hypotheses as unknown[]).length;
  const summary =
    typeof outputData.overview === 'string' && outputData.overview.trim()
      ? outputData.overview
      : `Generated ${count} proposed testable hypothesis(es).`;
  return {
    summary,
    outputData,
    durationMs: Date.now() - start,
    modelUsed: res.modelUsed,
  };
}

export async function executeExperimentAgent(
  ctx: AgentExecutionContext,
  brief: ProjectBriefInput,
  hypothesisOutput: unknown,
  dataOutput: unknown,
  depth: 'low' | 'medium' | 'high',
  revisionInstruction?: string
) {
  const start = Date.now();
  const prompt = [
    `Research Question: ${brief.researchQuestion}`,
    `Constraints: ${brief.constraints || 'Standard reproducibility and leakage prevention.'}`,
    `Hypotheses:\n${summarizeHypothesisForPrompt(hypothesisOutput)}`,
    `Data Analysis Summary:\n${summarizeDataForPrompt(dataOutput)}`,
    revisionInstruction ? `Critic Revision Feedback (address every point):\n${revisionInstruction}` : '',
    `Design a reproducible experimental methodology with baseline vs. candidate models, validation split strategy (preventing data leakage), variables/measurements, step-by-step procedure, evaluation metrics, compute/data requirements, and expected observations. Never invent executed experiment scores.`,
    ctx.provider !== 'gemini'
      ? `Return ONLY valid JSON with keys: designTitle, methodologyOverview, variables ({independent: string[], dependent: string, controls: string[]}), modelsAndBaselines (string[]), splitAndLeakageStrategy, procedureSteps (string[]), evaluationMetrics (string[]), expectedObservations, resourcesRequired (string[]).`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const res = await ctx.complete({
    agentId: 'experiment',
    systemInstruction:
      'You are Agent 5 (Experiment Planning Agent) in ResearchX AI. Design rigorous, reproducible scientific experiments and ML evaluation protocols with strict leakage prevention and clear baseline comparisons. Never fabricate experimental results or accuracy numbers. Return strict JSON.',
    prompt,
    expectJson: true,
    reasoningDepth: depth,
    jsonSchema: {
      type: 'object',
      properties: {
        designTitle: { type: 'string' },
        methodologyOverview: { type: 'string' },
        variables: {
          type: 'object',
          properties: {
            independent: { type: 'array', items: { type: 'string' } },
            dependent: { type: 'string' },
            controls: { type: 'array', items: { type: 'string' } },
          },
        },
        modelsAndBaselines: { type: 'array', items: { type: 'string' } },
        splitAndLeakageStrategy: { type: 'string' },
        procedureSteps: { type: 'array', items: { type: 'string' } },
        evaluationMetrics: { type: 'array', items: { type: 'string' } },
        expectedObservations: { type: 'string' },
        resourcesRequired: { type: 'array', items: { type: 'string' } },
      },
      required: [
        'designTitle',
        'methodologyOverview',
        'modelsAndBaselines',
        'splitAndLeakageStrategy',
        'procedureSteps',
        'evaluationMetrics',
      ],
    },
  });

  const outputData = parseStructuredAgentJson(
    res.text,
    'Experiment Planning Agent',
    ['designTitle', 'methodologyOverview', 'modelsAndBaselines', 'procedureSteps', 'evaluationMetrics'],
    ctx.provider
  );
  const toStrList = (val: unknown): string[] =>
    Array.isArray(val) ? val.map((x) => String(x).trim()).filter(Boolean) : [];
  outputData.modelsAndBaselines = toStrList(outputData.modelsAndBaselines);
  outputData.procedureSteps = toStrList(outputData.procedureSteps);
  outputData.evaluationMetrics = toStrList(outputData.evaluationMetrics);
  outputData.resourcesRequired = toStrList(outputData.resourcesRequired);

  const summary =
    typeof outputData.methodologyOverview === 'string' && outputData.methodologyOverview.trim()
      ? outputData.methodologyOverview
      : 'Experiment design and evaluation protocol drafted.';
  return {
    summary,
    outputData,
    durationMs: Date.now() - start,
    modelUsed: res.modelUsed,
  };
}

export async function executeCriticAgent(
  ctx: AgentExecutionContext,
  brief: ProjectBriefInput,
  litOutput: unknown,
  dataOutput: unknown,
  hypothesisOutput: unknown,
  experimentOutput: unknown,
  depth: 'low' | 'medium' | 'high',
  attempt: number,
  maxRevisions: number,
  datasetContext = '',
  leadOutput: unknown = {}
) {
  const start = Date.now();
  const audit = auditPipelineCompleteness({
    outputs: {
      lead: leadOutput,
      literature: litOutput,
      data: dataOutput,
      hypothesis: hypothesisOutput,
      experiment: experimentOutput,
    },
    datasetContext,
  });

  const auditNote = audit.warnings.length
    ? `Deterministic Completeness Audit Flags:\n${audit.warnings
        .map((w) => `- [${w.severity.toUpperCase()}] ${w.area}: ${w.issue}`)
        .join('\n')}`
    : 'Deterministic Completeness Audit: All required upstream outputs and grounded literature citations are present.';

  const prompt = [
    `Review Attempt #${attempt} (max automatic revisions allowed: ${maxRevisions}).`,
    `Research Question: ${brief.researchQuestion}`,
    auditNote,
    `Literature Output:\n${summarizeLiteratureForPrompt(litOutput, 1200)}`,
    `Data Analysis Output:\n${summarizeDataForPrompt(dataOutput)}`,
    `Hypothesis Output:\n${summarizeHypothesisForPrompt(hypothesisOutput)}`,
    `Experiment Plan Output:\n${summarizeExperimentForPrompt(experimentOutput)}`,
    `Evaluate strictly on: statistical validity, correlation vs causation rigor, data leakage prevention, literature citation grounding, hypothesis testability, and methodological completeness.`,
    `If literature citations are missing, any required upstream output is empty/incomplete, or there is a genuine improvable gap in hypotheses or experiment design, return verdict "revision_required". Never invent citations or endorse missing evidence.`,
    ctx.provider !== 'gemini'
      ? `Return ONLY valid JSON with keys: verdict ("approved" | "revision_required"), reviewSummary, strengths (string[]), warnings (array of {severity, area, issue, recommendation}), limitations (string[]), revisionRequests (string), leakageCheckPassed (boolean), sourceAlignmentChecked (boolean).`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const res = await ctx.complete({
    agentId: 'critic',
    systemInstruction:
      'You are Agent 6 (Validation & Critical Review Agent / Critic) in ResearchX AI. Audit scientific rigor, statistical claims, leakage risks, missing literature evidence, and incomplete upstream outputs. Never fabricate scores, sources, or endorse unsupported claims. Return strict JSON.',
    prompt,
    expectJson: true,
    reasoningDepth: depth,
    jsonSchema: {
      type: 'object',
      properties: {
        verdict: { type: 'string', enum: ['approved', 'revision_required'] },
        reviewSummary: { type: 'string' },
        strengths: { type: 'array', items: { type: 'string' } },
        warnings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              severity: { type: 'string', enum: ['low', 'medium', 'high'] },
              area: { type: 'string' },
              issue: { type: 'string' },
              recommendation: { type: 'string' },
            },
            required: ['severity', 'area', 'issue', 'recommendation'],
          },
        },
        limitations: { type: 'array', items: { type: 'string' } },
        revisionRequests: { type: 'string' },
        leakageCheckPassed: { type: 'boolean' },
        sourceAlignmentChecked: { type: 'boolean' },
      },
      required: ['verdict', 'reviewSummary', 'strengths', 'warnings', 'limitations', 'revisionRequests'],
    },
  });

  const rawOutput = parseStructuredAgentJson(
    res.text,
    'Validation & Critic Agent',
    ['verdict', 'reviewSummary', 'warnings', 'strengths', 'limitations'],
    ctx.provider
  );
  const modelWarnings = (Array.isArray(rawOutput.warnings) ? rawOutput.warnings : [])
    .filter((w): w is Record<string, unknown> => typeof w === 'object' && w !== null)
    .map((w) => ({
      severity:
        w.severity === 'high' || w.severity === 'medium' || w.severity === 'low'
          ? w.severity
          : ('medium' as const),
      area: typeof w.area === 'string' && w.area.trim() ? w.area.trim() : 'Methodology',
      issue: typeof w.issue === 'string' ? w.issue.trim() : String(w.issue ?? ''),
      recommendation:
        typeof w.recommendation === 'string' ? w.recommendation.trim() : 'Review and address before approval.',
    }))
    .filter((w) => w.issue.length > 0);
  const mergedWarnings = [...audit.warnings, ...modelWarnings];
  const verdict: 'approved' | 'revision_required' =
    audit.forceRevision || rawOutput.verdict === 'revision_required'
      ? 'revision_required'
      : 'approved';

  const baseSummary =
    typeof rawOutput.reviewSummary === 'string' && rawOutput.reviewSummary.trim()
      ? rawOutput.reviewSummary
      : `Validation verdict: ${verdict}.`;
  const missingSuffix = audit.forceRevision
    ? ` (${audit.warnings.filter((w) => w.severity === 'high').length} critical completeness/literature issue(s) flagged — revision required.)`
    : '';

  const outputData: Record<string, unknown> = {
    ...rawOutput,
    verdict,
    warnings: mergedWarnings,
    sourceAlignmentChecked: !audit.missingLiteratureEvidence,
    missingLiteratureEvidence: audit.missingLiteratureEvidence,
    missingUpstreamAgents: audit.missingAgents,
    verifiedSourceCount: audit.sourceCount,
    hasEmpiricalDataset: audit.hasEmpiricalDataset,
    revisionRequests:
      typeof rawOutput.revisionRequests === 'string' && rawOutput.revisionRequests.trim()
        ? rawOutput.revisionRequests
        : audit.warnings
            .filter((w) => w.severity === 'high')
            .map((w) => w.recommendation)
            .join(' '),
  };

  return {
    summary: `${baseSummary}${missingSuffix}`,
    outputData,
    verdict,
    durationMs: Date.now() - start,
    modelUsed: res.modelUsed,
  };
}

export async function executeReportAgent(
  ctx: AgentExecutionContext,
  brief: ProjectBriefInput,
  outputs: Record<string, unknown>,
  datasetContext: string,
  citationStyle: string,
  depth: 'low' | 'medium' | 'high'
) {
  const start = Date.now();
  const audit = auditPipelineCompleteness({ outputs, datasetContext });

  const leadRec = compactRecord(outputs.lead);
  const criticRec = compactRecord(outputs.critic);
  const compactOutputsSummary = [
    `Lead Plan Summary: ${typeof leadRec.executiveSummary === 'string' ? leadRec.executiveSummary : 'N/A'}`,
    `Literature Evidence: ${summarizeLiteratureForPrompt(outputs.literature, 1600)}`,
    `Data Analysis: ${summarizeDataForPrompt(outputs.data)}`,
    `Hypotheses: ${summarizeHypothesisForPrompt(outputs.hypothesis)}`,
    `Experiment Plan: ${summarizeExperimentForPrompt(outputs.experiment)}`,
    `Critic Validation: ${JSON.stringify({
      verdict: criticRec.verdict,
      reviewSummary: criticRec.reviewSummary,
      warnings: criticRec.warnings,
      limitations: criticRec.limitations,
      verifiedSourceCount: criticRec.verifiedSourceCount,
    })}`,
  ].join('\n\n');

  const prompt = [
    `Write a complete, publication-structured scientific research report DRAFT in Markdown.`,
    `Title: ${brief.title}`,
    `Domain: ${brief.domain}`,
    `Research Question: ${brief.researchQuestion}`,
    brief.objectives ? `Research Objectives: ${brief.objectives}` : '',
    brief.constraints ? `Constraints / Scope: ${brief.constraints}` : '',
    `Citation Style: ${citationStyle}`,
    `AI Provider Used: ${ctx.provider} (${ctx.model})`,
    audit.missingAgents.length > 0
      ? `INCOMPLETE PIPELINE DISCLOSURE: Missing or incomplete upstream agent outputs: ${audit.missingAgents.join(', ')}. Explicitly disclose this — NEVER fabricate missing content.`
      : '',
    audit.sourceCount === 0
      ? `LITERATURE DISCLOSURE: Zero verified web citations were returned. Do NOT invent references or DOIs; explicitly state references must be verified or retrieved.`
      : '',
    datasetContext
      ? `Exact Empirical Dataset Statistics (preserve numbers verbatim):\n${datasetContext.slice(0, 5000)}`
      : 'No dataset uploaded yet — state clearly that no empirical statistical experiment has been executed yet.',
    compactOutputsSummary.slice(0, 12000),
    `Required sections (use these exact headings in order):`,
    `# ${brief.title}`,
    `## Abstract and Introduction`,
    `## Literature Review`,
    `## Research Gap`,
    `## Research Objectives`,
    `## Proposed Methodology`,
    `## Hypotheses (EXPLICITLY label every hypothesis as a PROPOSED, testable suggestion — NOT an experimentally demonstrated finding)`,
    `## Experiment Design`,
    `## Data Analysis and Findings (preserve exact numbers ONLY from provided data; clearly separate observed statistics from unexecuted proposed experiments; NEVER fabricate experiments or results)`,
    `## Limitations (disclose uncertainty, correlation vs. causation, potential confounders, leakage risks, Critic warnings, and missing evidence/upstream outputs)`,
    `## References (ONLY verified URLs or uploaded paper metadata — NEVER fabricate authors, DOIs, or citations)`,
    `End with a brief Responsible Research Notice stating that this is an AI-generated DRAFT requiring empirical testing and explicit human researcher approval before publication.`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const res = await ctx.complete({
    agentId: 'report',
    systemInstruction:
      'You are Agent 7 (Scientific Writing & Reporting Agent) in ResearchX AI. Produce an authoritative, reproducible scientific research report DRAFT in clean Markdown. Clearly distinguish proposed hypotheses from verified findings and draft text from human-approved work. Preserve every statistical number and real URL verbatim. Never invent references, experimental results, or unsupported claims.',
    prompt,
    expectJson: false,
    reasoningDepth: depth,
  });

  const rawMarkdown = res.text?.trim() || `# ${brief.title}\n\nReport generation returned empty output.`;
  const reportMarkdown = ensureDraftStatusBanner(rawMarkdown, {
    approved: false,
    domain: brief.domain,
    sourceCount: audit.sourceCount,
    missingAgents: audit.missingAgents,
  });
  const wordCount = reportMarkdown.split(/\s+/).length;

  return {
    summary: `Drafted structured research report (${wordCount} words) via ${res.modelUsed} — marked DRAFT awaiting human approval.`,
    outputData: {
      reportTitle: brief.title,
      reportMarkdown,
      wordCount,
      citationStyle,
      documentStatus: 'draft',
      humanApproved: false,
      providerUsed: ctx.provider,
      modelUsed: res.modelUsed,
      verifiedSourceCount: audit.sourceCount,
      missingUpstreamAgents: audit.missingAgents,
    },
    durationMs: Date.now() - start,
    modelUsed: res.modelUsed,
  };
}
