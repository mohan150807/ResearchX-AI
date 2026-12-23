import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_OLLAMA_MODEL,
  ProviderRequestError,
  callOllamaChatCompletion,
  classifyProviderError,
  detectServerCloudRuntime,
  getDefaultProviderForRuntime,
  isLikelyCloudRuntime,
  normalizeOllamaBaseUrl,
  probeOllamaConnection,
  sanitizeModelId,
} from './aiProviders.ts';
import {
  type AgentCompletionRequest,
  type AgentExecutionContext,
  executeCriticAgent,
  executeDataAgent,
  executeExperimentAgent,
  executeHypothesisAgent,
  executeLeadAgent,
  executeLiteratureAgent,
  executeReportAgent,
} from './sevenAgentsRuntime.ts';
import { withSmartRetry } from './agentOrchestration.ts';

const SAMPLE_BRIEF = {
  title: 'Solar Irradiance Forecasting Benchmark',
  researchQuestion: 'Does ambient humidity improve short-horizon solar irradiance prediction?',
  objectives: 'Compare linear baseline against tree ensembles without temporal leakage.',
  constraints: 'Evaluate using chronological train/validation/test splits.',
  domain: 'Renewable Energy',
  targetVariable: 'irradiance_wm2',
  predictorVariables: ['humidity_pct', 'temp_c'],
};

function makeMockOllamaContext(responses: Partial<Record<AgentCompletionRequest['agentId'], string>>): {
  ctx: AgentExecutionContext;
  calls: AgentCompletionRequest[];
} {
  const calls: AgentCompletionRequest[] = [];
  const ctx: AgentExecutionContext = {
    provider: 'ollama',
    model: DEFAULT_OLLAMA_MODEL,
    async complete(req) {
      calls.push(req);
      return {
        text: responses[req.agentId] ?? '{}',
        modelUsed: `ollama:${DEFAULT_OLLAMA_MODEL}`,
        citations: [],
      };
    },
  };
  return { ctx, calls };
}

test('sanitizeModelId and normalizeOllamaBaseUrl enforce safe values', () => {
  assert.equal(sanitizeModelId('qwen2.5:1.5b', 'fallback'), 'qwen2.5:1.5b');
  assert.equal(sanitizeModelId('   llama3.2:3b  ', 'fallback'), 'llama3.2:3b');
  assert.equal(sanitizeModelId('bad model; rm -rf /', DEFAULT_OLLAMA_MODEL), DEFAULT_OLLAMA_MODEL);
  assert.equal(normalizeOllamaBaseUrl('http://127.0.0.1:11434/'), 'http://127.0.0.1:11434');
  assert.equal(normalizeOllamaBaseUrl('file:///etc/passwd'), 'http://127.0.0.1:11434');
  assert.equal(isLikelyCloudRuntime('https://ais-dev-abc123.us-west1.run.app'), true);
  assert.equal(isLikelyCloudRuntime('http://localhost:3000'), false);
  assert.equal(detectServerCloudRuntime({ K_SERVICE: 'researchx-preview' }), true);
  assert.equal(detectServerCloudRuntime({ APP_URL: 'https://ais-pre-abc.asia-east1.run.app' }), true);
  assert.equal(detectServerCloudRuntime({ APP_URL: 'http://localhost:3000' }), false);
  assert.equal(getDefaultProviderForRuntime(true), 'gemini');
  assert.equal(getDefaultProviderForRuntime(false), 'ollama');
});

test('callOllamaChatCompletion sends OpenAI-compatible payload and parses response', async () => {
  let seenUrl = '';
  let seenBody: Record<string, unknown> = {};

  const mockFetch: typeof fetch = async (input, init) => {
    seenUrl = String(input);
    seenBody = JSON.parse(String(init?.body ?? '{}'));
    return new Response(
      JSON.stringify({
        model: 'qwen2.5:1.5b',
        choices: [{ message: { content: '{"executiveSummary":"Plan ready"}' } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const out = await callOllamaChatCompletion({
    baseUrl: 'http://127.0.0.1:11434',
    model: 'qwen2.5:1.5b',
    systemInstruction: 'Return JSON only.',
    prompt: 'Draft a plan',
    jsonMode: true,
    fetchFn: mockFetch,
  });

  assert.equal(seenUrl, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(seenBody.model, 'qwen2.5:1.5b');
  assert.equal(seenBody.stream, false);
  assert.deepEqual(seenBody.response_format, { type: 'json_object' });
  assert.equal(out.model, 'qwen2.5:1.5b');
  assert.equal(out.text, '{"executiveSummary":"Plan ready"}');
});

test('callOllamaChatCompletion classifies missing model and offline errors as non-retryable', async () => {
  const missingModelFetch: typeof fetch = async () =>
    new Response('model "qwen2.5:1.5b" not found, try pulling it first', { status: 404 });

  await assert.rejects(
    () =>
      callOllamaChatCompletion({
        baseUrl: 'http://127.0.0.1:11434',
        model: 'qwen2.5:1.5b',
        prompt: 'hello',
        fetchFn: missingModelFetch,
      }),
    (err: unknown) => {
      assert.ok(err instanceof ProviderRequestError);
      assert.equal(err.category, 'model_not_found');
      assert.equal(err.retryable, false);
      assert.match(err.message, /ollama pull qwen2\.5:1\.5b/i);
      return true;
    }
  );

  let fetchCalls = 0;
  const offlineFetch: typeof fetch = async () => {
    fetchCalls++;
    throw new TypeError('fetch failed: ECONNREFUSED 127.0.0.1:11434');
  };

  let attempts = 0;
  await assert.rejects(
    () =>
      withSmartRetry(
        'Lead',
        async () => {
          attempts++;
          return callOllamaChatCompletion({
            baseUrl: 'http://localhost:11434',
            model: 'qwen2.5:1.5b',
            prompt: 'hello',
            isCloudRuntime: true,
            fetchFn: offlineFetch,
          });
        },
        { maxRetries: 3, baseDelayMs: 1 }
      ),
    (err: unknown) => {
      assert.ok(err instanceof ProviderRequestError);
      assert.equal(err.category, 'provider_offline');
      assert.equal(err.retryable, false);
      assert.match(err.message, /Cloud preview does not attempt to connect to localhost:11434/i);
      return true;
    }
  );
  assert.equal(attempts, 1);
  assert.equal(fetchCalls, 0);
});

test('probeOllamaConnection reports connected, model_missing, and disconnected honestly', async () => {
  const connected = await probeOllamaConnection({
    baseUrl: 'http://127.0.0.1:11434',
    model: 'qwen2.5:1.5b',
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          models: [
            {
              name: 'qwen2.5:1.5b',
              size: 986_000_000,
              details: { family: 'qwen2', parameter_size: '1.5B', quantization_level: 'Q4_K_M' },
            },
          ],
        }),
        { status: 200 }
      ),
  });
  assert.equal(connected.connected, true);
  assert.equal(connected.status, 'connected');
  assert.equal(connected.modelAvailable, true);
  assert.equal(connected.selectedModelInfo?.parameterSize, '1.5B');

  const missing = await probeOllamaConnection({
    baseUrl: 'http://127.0.0.1:11434',
    model: 'qwen2.5:7b',
    fetchFn: async () =>
      new Response(JSON.stringify({ models: [{ name: 'qwen2.5:1.5b', size: 986_000_000 }] }), {
        status: 200,
      }),
  });
  assert.equal(missing.connected, true);
  assert.equal(missing.status, 'model_missing');
  assert.equal(missing.modelAvailable, false);

  let probeCalls = 0;
  const offline = await probeOllamaConnection({
    baseUrl: 'http://localhost:11434',
    model: 'qwen2.5:1.5b',
    isCloudRuntime: true,
    fetchFn: async () => {
      probeCalls++;
      throw new TypeError('fetch failed: ECONNREFUSED');
    },
  });
  assert.equal(probeCalls, 0);
  assert.equal(offline.connected, false);
  assert.equal(offline.status, 'disconnected');
  assert.match(offline.message, /Cloud preview does not attempt to connect to localhost:11434/i);
});

test('classifyProviderError distinguishes quota exhaustion from temporary rate limits', () => {
  const quota = classifyProviderError(new Error('You exceeded your current quota, check billing'), 'gemini');
  assert.equal(quota.category, 'quota_exhausted');
  assert.equal(quota.retryable, false);

  const timeout = classifyProviderError(new Error('Request timeout after 90000ms'), 'ollama', 'qwen2.5:1.5b');
  assert.equal(timeout.category, 'timeout');
  assert.equal(timeout.retryable, true);

  const auth = classifyProviderError(new Error('API_KEY_INVALID 401'), 'gemini');
  assert.equal(auth.category, 'auth');
  assert.equal(auth.retryable, false);
});

test('all 7 research agents execute cleanly in offline Ollama mode with anti-fabrication guards', async () => {
  const { ctx, calls } = makeMockOllamaContext({
    lead: JSON.stringify({
      executiveSummary: 'Decomposed solar forecasting project into 6 sequential tasks.',
      keyQuestions: ['Does humidity reduce MAE on holdout days?'],
      subtasks: [{ agent: 'Literature', objective: 'Review uploaded PDFs', expectedOutput: 'Gap list' }],
      parallelPlan: 'Run sequentially in local mode.',
    }),
    literature: `## Synthesis of Prior Work\nNo peer-reviewed papers uploaded yet.\n\n## Identified Research Gaps\n- Verify multi-season humidity interactions in full-text journals.`,
    data: JSON.stringify({
      dataQualitySummary: 'No empirical CSV uploaded yet; schema specified.',
      keyFindings: ['Dataset pending upload.'],
      statisticalInterpretation: 'No statistics computed.',
      anomaliesOrRisks: ['Missing empirical measurements.'],
      recommendedTransformations: ['Chronological split before scaling.'],
      hasEmpiricalDataset: true, // should be forced false when datasetContext is empty!
    }),
    hypothesis: JSON.stringify({
      overview: 'Drafted 1 falsifiable proposal requiring testing.',
      establishedFacts: ['Solar irradiance varies diurnally.'],
      hypotheses: [
        {
          id: 'H1',
          title: 'Humidity predictor contribution',
          nullHypothesis: 'Humidity adds no predictive improvement.',
          alternativeHypothesis: 'Humidity reduces RMSE under chronological holdout.',
          rationale: 'Atmospheric attenuation hypothesis.',
        },
      ],
    }),
    experiment: JSON.stringify({
      designTitle: 'Chronological Holdout Benchmark',
      methodologyOverview: 'Compare persistence baseline vs ridge regression.',
      modelsAndBaselines: ['Persistence baseline', 'Ridge regression'],
      splitAndLeakageStrategy: 'Blocked time-series split with fit-on-train scalers.',
      procedureSteps: ['Split chronologically', 'Train baseline', 'Compare MAE'],
      evaluationMetrics: ['MAE', 'RMSE'],
    }),
    critic: JSON.stringify({
      verdict: 'approved', // must be overridden to revision_required because 0 sources & no dataset!
      reviewSummary: 'Checked upstream outputs.',
      strengths: ['Clear leakage prevention plan.'],
      warnings: [],
      limitations: ['No external citations available in offline mode.'],
      revisionRequests: '',
    }),
    report: `# Solar Irradiance Forecasting Benchmark\n\n## Abstract and Introduction\nDraft summary pending empirical validation and human review.`,
  });

  const lead = await executeLeadAgent(ctx, SAMPLE_BRIEF, '', '', 'medium');
  assert.equal(lead.modelUsed, 'ollama:qwen2.5:1.5b');
  assert.match(lead.summary, /Decomposed solar/);

  const lit = await executeLiteratureAgent(ctx, SAMPLE_BRIEF, '', 'APA', 'medium');
  assert.equal(lit.outputData.groundingMode, 'uploaded_documents_only');
  assert.equal(lit.outputData.sourceCount, 0);
  assert.deepEqual(lit.outputData.sources, []);
  assert.equal(calls[1].useGoogleSearch, false);

  const data = await executeDataAgent(ctx, SAMPLE_BRIEF, '', 'medium');
  // Anti-fabrication guard must force false when no dataset was provided
  assert.equal(data.outputData.hasEmpiricalDataset, false);

  const hyp = await executeHypothesisAgent(ctx, SAMPLE_BRIEF, lit.outputData, data.outputData, 'medium');
  assert.ok(Array.isArray(hyp.outputData.hypotheses));

  const exp = await executeExperimentAgent(ctx, SAMPLE_BRIEF, hyp.outputData, data.outputData, 'medium');
  assert.equal(exp.outputData.designTitle, 'Chronological Holdout Benchmark');

  const critic = await executeCriticAgent(
    ctx,
    SAMPLE_BRIEF,
    lit.outputData,
    data.outputData,
    hyp.outputData,
    exp.outputData,
    'medium',
    1,
    1,
    '',
    lead.outputData
  );
  // Deterministic audit overrides overly optimistic model verdict when citations are missing
  assert.equal(critic.verdict, 'revision_required');
  assert.equal(critic.outputData.missingLiteratureEvidence, true);

  const report = await executeReportAgent(
    ctx,
    SAMPLE_BRIEF,
    {
      lead: lead.outputData,
      literature: lit.outputData,
      data: data.outputData,
      hypothesis: hyp.outputData,
      experiment: exp.outputData,
      critic: critic.outputData,
    },
    '',
    'APA',
    'medium'
  );
  assert.equal(report.outputData.documentStatus, 'draft');
  assert.equal(report.outputData.humanApproved, false);
  assert.equal(report.outputData.providerUsed, 'ollama');
  assert.equal(report.outputData.modelUsed, 'ollama:qwen2.5:1.5b');
  assert.match(String(report.outputData.reportMarkdown), /DRAFT — PENDING HUMAN APPROVAL/i);
  assert.equal(calls.length, 7);
});

test('callGroqChatCompletion and probeGroqConnection enforce key, payload, and error classification', async () => {
  const { callGroqChatCompletion, probeGroqConnection, DEFAULT_GROQ_MODEL } = await import('./aiProviders.ts');

  const unconfigured = await probeGroqConnection({
    apiKey: '',
    model: DEFAULT_GROQ_MODEL,
  });
  assert.equal(unconfigured.connected, false);
  assert.equal(unconfigured.status, 'unconfigured');

  let seenUrl = '';
  let seenAuth = '';
  let seenBody: Record<string, unknown> = {};
  const mockFetch: typeof fetch = async (input, init) => {
    seenUrl = String(input);
    const headers = init?.headers as Record<string, string>;
    seenAuth = headers?.Authorization ?? '';
    seenBody = JSON.parse(String(init?.body ?? '{}'));
    return new Response(
      JSON.stringify({
        model: 'openai/gpt-oss-20b',
        choices: [{ message: { content: '{"overview":"Ready"}' } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const out = await callGroqChatCompletion({
    apiKey: 'test-groq-key',
    model: DEFAULT_GROQ_MODEL,
    systemInstruction: 'Return JSON only.',
    prompt: 'Draft JSON',
    jsonMode: true,
    fetchFn: mockFetch,
  });

  assert.equal(seenUrl, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(seenAuth, 'Bearer test-groq-key');
  assert.equal(seenBody.model, 'openai/gpt-oss-20b');
  assert.deepEqual(seenBody.response_format, { type: 'json_object' });
  assert.equal(out.text, '{"overview":"Ready"}');

  // Verify Groq auth and rate limit errors never misreport Gemini
  const groqAuthErr = classifyProviderError(new Error('401 Invalid API Key'), 'groq', DEFAULT_GROQ_MODEL);
  assert.equal(groqAuthErr.category, 'auth');
  assert.equal(groqAuthErr.retryable, false);
  assert.match(groqAuthErr.userMessage, /GROQ_API_KEY/);

  const groqRateErr = classifyProviderError(new Error('429 rate limit exceeded'), 'groq', DEFAULT_GROQ_MODEL);
  assert.equal(groqRateErr.category, 'rate_limit');
  assert.equal(groqRateErr.retryable, true);
  assert.match(groqRateErr.userMessage, /Groq/);

  const groqTpmErr = classifyProviderError(
    new Error('429 Rate limit reached for model openai/gpt-oss-20b on tokens per minute (TPM): Limit 8000, Requested 3500. Please try again in 4.2s. Visit billing page to upgrade.'),
    'groq',
    DEFAULT_GROQ_MODEL
  );
  assert.equal(groqTpmErr.category, 'rate_limit');
  assert.equal(groqTpmErr.retryable, true);
  assert.ok((groqTpmErr.retryAfterMs ?? 0) >= 4000);

  const groqTpdErr = classifyProviderError(
    new Error('429 Rate limit reached on tokens per day (TPD): Limit 100000. Upgrade billing tier.'),
    'groq',
    DEFAULT_GROQ_MODEL
  );
  assert.equal(groqTpdErr.category, 'quota_exhausted');
  assert.equal(groqTpdErr.retryable, false);

  // Verify automatic fallback without response_format when Groq returns 400 json_validate_failed
  let attemptCount = 0;
  const fallbackBodies: Array<Record<string, unknown>> = [];
  const jsonFallbackFetch: typeof fetch = async (_input, init) => {
    attemptCount++;
    fallbackBodies.push(JSON.parse(String(init?.body ?? '{}')));
    if (attemptCount === 1) {
      return new Response(
        JSON.stringify({
          error: {
            message: 'Failed to validate JSON.',
            type: 'invalid_request_error',
            code: 'json_validate_failed',
          },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        model: DEFAULT_GROQ_MODEL,
        choices: [{ message: { content: '```json\n{"dataQualitySummary":"Recovered JSON"}\n```' } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const recovered = await callGroqChatCompletion({
    apiKey: 'test-groq-key',
    model: DEFAULT_GROQ_MODEL,
    systemInstruction: 'Return strict JSON.',
    prompt: 'Analyze dataset',
    jsonMode: true,
    fetchFn: jsonFallbackFetch,
  });
  assert.equal(attemptCount, 2);
  assert.deepEqual(fallbackBodies[0].response_format, { type: 'json_object' });
  assert.equal(fallbackBodies[1].response_format, undefined);
  assert.match(recovered.text, /Recovered JSON/);
});

test('all 7 agents execute via Groq (openai/gpt-oss-20b) with standalone scholarly search and zero Gemini dependency', async () => {
  const { DEFAULT_GROQ_MODEL } = await import('./aiProviders.ts');
  const calls: AgentCompletionRequest[] = [];
  const responses: Record<AgentCompletionRequest['agentId'], string> = {
    lead: JSON.stringify({
      executiveSummary: 'Decomposed solar irradiance benchmark via Groq.',
      keyQuestions: ['Does humidity improve forecast RMSE?'],
      subtasks: [{ agent: 'literature', objective: 'Synthesize papers', expectedOutput: 'Review', priority: 'high' }],
      parallelPlan: 'Sequential evidence synthesis.',
    }),
    literature: `# Literature Review\n\n### 3. Identified Research Gaps\n- Multi-season humidity calibration across arid climates needs benchmark verification.`,
    data: JSON.stringify({
      dataQualitySummary: 'Dataset profile verified (n=1200, 0 duplicates).',
      keyFindings: ['Temperature correlation r=0.72', 'Humidity correlation r=-0.41'],
      statisticalInterpretation: 'OLS Adj R2 = 0.68.',
      anomaliesOrRisks: ['Seasonal autocorrelation risk'],
      hasEmpiricalDataset: true,
    }),
    hypothesis: JSON.stringify({
      overview: 'Generated 2 falsifiable hypotheses from literature and OLS regression.',
      establishedFacts: ['Ambient humidity correlates negatively with clear-sky irradiance (r=-0.41).'],
      hypotheses: [
        {
          id: 'H1',
          title: 'Humidity improves out-of-sample MAE',
          nullHypothesis: 'Adding humidity produces <=0 MAE reduction.',
          alternativeHypothesis: 'Adding humidity significantly reduces chronological holdout MAE.',
          rationale: 'Atmospheric vapor absorption effect.',
          variables: ['humidity_pct', 'irradiance_wm2'],
          testability: 'Paired Diebold-Mariano test on chronological split.',
        },
      ],
    }),
    experiment: JSON.stringify({
      designTitle: 'Chronological Solar Benchmark Protocol',
      methodologyOverview: 'Evaluate Ridge vs Gradient Boosting on strictly chronological splits.',
      modelsAndBaselines: ['Persistence Baseline', 'Ridge Regression', 'XGBoost'],
      splitAndLeakageStrategy: '70/15/15 chronological split with scalers fit on train fold only.',
      procedureSteps: ['Sort chronologically', 'Fit scaler on train only', 'Evaluate RMSE/MAE on test'],
      evaluationMetrics: ['RMSE', 'MAE', 'R2'],
    }),
    critic: JSON.stringify({
      verdict: 'approved',
      reviewSummary: 'Upstream evidence, scholarly references, and leakage guards passed validation.',
      strengths: ['Verified scholarly DOIs attached.', 'Chronological split prevents future leakage.'],
      warnings: [],
      limitations: ['Single-site dataset scope.'],
      revisionRequests: '',
      leakageCheckPassed: true,
      sourceAlignmentChecked: true,
    }),
    report: `# Solar Irradiance Forecasting Benchmark\n\n## Abstract and Introduction\nStructured Groq report draft with verified references.`,
  };

  const groqCtx: AgentExecutionContext = {
    provider: 'groq',
    model: DEFAULT_GROQ_MODEL,
    async searchLiterature() {
      return {
        query: 'solar irradiance humidity forecasting',
        repositoriesQueried: ['Crossref', 'OpenAlex', 'Europe PMC'],
        errors: [],
        papers: [
          {
            title: 'Short-term solar irradiance forecasting with relative humidity',
            url: 'https://doi.org/10.1016/j.solener.2023.01.001',
            authors: 'Alice Smith, Bob Lee',
            year: '2023',
            journal: 'Solar Energy',
            doi: '10.1016/j.solener.2023.01.001',
            repository: 'Crossref',
          },
        ],
      };
    },
    async complete(req) {
      calls.push(req);
      return {
        text: responses[req.agentId],
        modelUsed: `groq:${DEFAULT_GROQ_MODEL}`,
        citations: [],
      };
    },
  };

  const datasetSummary = 'Dataset Summary: 1200 rows, 4 columns, OLS R2=0.68, humidity_pct p=0.001';

  const lead = await executeLeadAgent(groqCtx, SAMPLE_BRIEF, datasetSummary, '', 'medium');
  assert.equal(lead.modelUsed, `groq:${DEFAULT_GROQ_MODEL}`);
  assert.match(calls[0].prompt, /Return ONLY valid JSON with keys:/);

  const lit = await executeLiteratureAgent(groqCtx, SAMPLE_BRIEF, '', 'APA', 'medium');
  assert.equal(calls[1].useGoogleSearch, false); // ZERO Gemini Google Search dependency!
  assert.equal(lit.outputData.groundingMode, 'scholarly_repository_api');
  assert.equal(lit.outputData.sourceCount, 1);
  assert.equal((lit.outputData.sources as Array<{ doi?: string }>)[0].doi, '10.1016/j.solener.2023.01.001');

  const data = await executeDataAgent(groqCtx, SAMPLE_BRIEF, datasetSummary, 'medium');
  assert.equal(data.outputData.hasEmpiricalDataset, true);

  const hyp = await executeHypothesisAgent(groqCtx, SAMPLE_BRIEF, lit.outputData, data.outputData, 'medium');
  assert.equal((hyp.outputData.hypotheses as Array<{ id: string }>)[0].id, 'H1');
  assert.match(calls[3].prompt, /Return ONLY valid JSON with keys:/);

  const exp = await executeExperimentAgent(groqCtx, SAMPLE_BRIEF, hyp.outputData, data.outputData, 'medium');
  assert.equal((exp.outputData.evaluationMetrics as string[]).includes('RMSE'), true);
  assert.match(calls[4].prompt, /Return ONLY valid JSON with keys:/);

  const critic = await executeCriticAgent(
    groqCtx,
    SAMPLE_BRIEF,
    lit.outputData,
    data.outputData,
    hyp.outputData,
    exp.outputData,
    'medium',
    1,
    1,
    datasetSummary,
    lead.outputData
  );
  assert.equal(critic.verdict, 'approved');
  assert.equal(critic.outputData.verifiedSourceCount, 1);
  assert.equal(critic.outputData.missingLiteratureEvidence, false);

  const report = await executeReportAgent(
    groqCtx,
    SAMPLE_BRIEF,
    {
      lead: lead.outputData,
      literature: lit.outputData,
      data: data.outputData,
      hypothesis: hyp.outputData,
      experiment: exp.outputData,
      critic: critic.outputData,
    },
    datasetSummary,
    'APA',
    'medium'
  );
  assert.equal(report.outputData.providerUsed, 'groq');
  assert.equal(report.outputData.modelUsed, `groq:${DEFAULT_GROQ_MODEL}`);
  assert.equal(report.outputData.verifiedSourceCount, 1);
  assert.equal(calls.length, 7);

  // Also verify Literature Agent refuses to succeed when scholarly search returns 0 papers in online Groq mode
  const emptyLitCtx: AgentExecutionContext = {
    ...groqCtx,
    async searchLiterature() {
      return {
        query: 'nonexistent',
        repositoriesQueried: ['Crossref'],
        errors: ['Crossref: HTTP 503'],
        papers: [],
      };
    },
  };
  await assert.rejects(
    () => executeLiteratureAgent(emptyLitCtx, SAMPLE_BRIEF, '', 'APA', 'medium'),
    (err: unknown) => err instanceof ProviderRequestError && err.retryable === true
  );
});

