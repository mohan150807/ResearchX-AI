import assert from 'node:assert/strict';
import test from 'node:test';
import {
  auditPipelineCompleteness,
  classifyGeminiError,
  computeBackoffDelayMs,
  createConcurrencyLimiter,
  ensureDraftStatusBanner,
  withSmartRetry,
} from './agentOrchestration.ts';

test('classifyGeminiError distinguishes temporary rate limits from permanent quota exhaustion and auth errors', () => {
  const rateLimit = classifyGeminiError(
    new Error('429 Too Many Requests: Rate limit reached. "retryDelay":"4s"')
  );
  assert.equal(rateLimit.category, 'rate_limit');
  assert.equal(rateLimit.retryable, true);
  assert.equal(rateLimit.retryAfterMs, 4000);

  const permQuota = classifyGeminiError(
    new Error('429 You exceeded your current quota, please check your plan and billing details.')
  );
  assert.equal(permQuota.category, 'quota_exhausted');
  assert.equal(permQuota.retryable, false);

  const limitZero = classifyGeminiError(
    new Error('RESOURCE_EXHAUSTED: Quota exceeded for metric limit: 0')
  );
  assert.equal(limitZero.category, 'quota_exhausted');
  assert.equal(limitZero.retryable, false);

  const authErr = classifyGeminiError(new Error('401 API_KEY_INVALID'));
  assert.equal(authErr.category, 'auth');
  assert.equal(authErr.retryable, false);

  const transient = classifyGeminiError(new Error('503 Service Unavailable'));
  assert.equal(transient.category, 'transient');
  assert.equal(transient.retryable, true);
});

test('withSmartRetry backs off exponentially on temporary 429 and NEVER retries permanent quota exhaustion', async () => {
  const delays: number[] = [];
  let calls = 0;

  const result = await withSmartRetry(
    'Literature',
    async () => {
      calls += 1;
      if (calls < 3) {
        throw new Error('429 Too Many Requests: RPM rate limit');
      }
      return 'ok';
    },
    {
      maxRetries: 3,
      baseDelayMs: 1000,
      jitterFn: () => 0,
      sleepFn: async (ms) => {
        delays.push(ms);
      },
    }
  );
  assert.equal(result, 'ok');
  assert.equal(calls, 3);
  assert.deepEqual(delays, [1000, 2000]);

  // Permanent quota exhaustion must fail after exactly 1 call
  let quotaCalls = 0;
  await assert.rejects(
    withSmartRetry(
      'Literature',
      async () => {
        quotaCalls += 1;
        throw new Error('429 exceeded your current quota — billing required');
      },
      {
        maxRetries: 3,
        sleepFn: async () => {
          throw new Error('should not sleep');
        },
      }
    )
  );
  assert.equal(quotaCalls, 1);

  // Backoff honors retryAfterMs when larger than exponential base
  assert.equal(
    computeBackoffDelayMs(0, { baseMs: 1000, retryAfterMs: 6000, jitterFn: () => 0 }),
    6000
  );
});

test('createConcurrencyLimiter caps concurrent executions strictly', async () => {
  const limiter = createConcurrencyLimiter(1, 0);
  let active = 0;
  let maxSeen = 0;

  await Promise.all(
    [1, 2, 3].map((n) =>
      limiter.run(async () => {
        active += 1;
        maxSeen = Math.max(maxSeen, active);
        await new Promise((r) => setTimeout(r, 15));
        active -= 1;
        return n;
      })
    )
  );
  assert.equal(maxSeen, 1);
});

test('auditPipelineCompleteness catches missing literature evidence and incomplete agents', () => {
  const emptyAudit = auditPipelineCompleteness({
    outputs: {
      lead: { executiveSummary: 'Plan ready' },
      data: { dataQualitySummary: 'No CSV yet' },
      // literature, hypothesis, experiment missing
    },
    datasetContext: '',
  });
  assert.equal(emptyAudit.missingLiteratureEvidence, true);
  assert.equal(emptyAudit.forceRevision, true);
  assert.deepEqual(emptyAudit.missingAgents, ['literature', 'hypothesis', 'experiment']);

  const zeroCiteAudit = auditPipelineCompleteness({
    outputs: {
      lead: { executiveSummary: 'Plan' },
      literature: { reviewMarkdown: 'Long synthesis without any grounded URL citations returned here.', sources: [] },
      data: { dataQualitySummary: 'Stats ok' },
      hypothesis: { hypotheses: [{ id: 'H1' }] },
      experiment: { procedureSteps: ['Step 1'], evaluationMetrics: ['RMSE'] },
    },
    datasetContext: 'Row count: 120. Mean score: 75.2. OLS R2 = 0.64.',
  });
  assert.equal(zeroCiteAudit.missingLiteratureEvidence, true);
  assert.equal(zeroCiteAudit.sourceCount, 0);
  assert.equal(zeroCiteAudit.forceRevision, true);

  const completeAudit = auditPipelineCompleteness({
    outputs: {
      lead: { executiveSummary: 'Plan' },
      literature: {
        reviewMarkdown: 'Verified scholarly review with real grounded source URLs and gap analysis.',
        sources: [{ title: 'Paper A', url: 'https://arxiv.org/abs/2401.00001' }],
      },
      data: { dataQualitySummary: 'Stats ok' },
      hypothesis: { hypotheses: [{ id: 'H1' }] },
      experiment: { procedureSteps: ['Step 1'], evaluationMetrics: ['RMSE'] },
    },
    datasetContext: 'Row count: 120. Mean score: 75.2. OLS R2 = 0.64.',
  });
  assert.equal(completeAudit.missingLiteratureEvidence, false);
  assert.equal(completeAudit.forceRevision, false);
});

test('ensureDraftStatusBanner distinguishes draft vs human-approved reports without duplicating banners', () => {
  const draft = ensureDraftStatusBanner('# Title\n\nBody text.', {
    approved: false,
    domain: 'AI',
    sourceCount: 0,
    missingAgents: ['literature'],
  });
  assert.match(draft, /DRAFT — PENDING HUMAN APPROVAL/);
  assert.match(draft, /0 verified web citations/);
  assert.match(draft, /literature/);

  const approved = ensureDraftStatusBanner(draft, {
    approved: true,
    author: 'Dr. Rao',
    domain: 'AI',
  });
  assert.match(approved, /HUMAN-APPROVED RESEARCH REPORT/);
  assert.doesNotMatch(approved, /PENDING HUMAN APPROVAL/);
});
