import type { AgentId } from '../types/research';

export type GeminiErrorCategory =
  | 'provider_offline'
  | 'model_not_found'
  | 'timeout'
  | 'rate_limit'
  | 'quota_exhausted'
  | 'auth'
  | 'invalid_request'
  | 'transient'
  | 'aborted'
  | 'unknown';

export interface ClassifiedGeminiError {
  category: GeminiErrorCategory;
  status: number;
  retryable: boolean;
  retryAfterMs?: number;
  userMessage: string;
  technicalDetail: string;
}

const PERMANENT_QUOTA_PATTERNS = [
  /exceeded your current quota/i,
  /quota[_\s-]*exceeded/i,
  /insufficient[_\s-]*quota/i,
  /billing/i,
  /limit[:\s=]+0\b/i,
  /daily\s+quota/i,
  /per\s*day/i,
  /free[_\s-]*tier[_\s-]*requests.*day/i,
  /check your plan/i,
  /upgrade your plan/i,
  /requestsperday/i,
];

const RATE_LIMIT_PATTERNS = [
  /\b429\b/,
  /too many requests/i,
  /rate[\s_-]*limit/i,
  /requests?\s*per\s*minute/i,
  /tokens?\s*per\s*minute/i,
  /\bRPM\b/,
  /\bTPM\b/,
  /resource[_\s-]*exhausted/i,
  /please try again in/i,
];

const AUTH_PATTERNS = [
  /permission[_\s-]*denied/i,
  /api[_\s-]*key[_\s-]*invalid/i,
  /api key not valid/i,
  /unauthenticated/i,
  /\b401\b/,
  /\b403\b/,
];

const TRANSIENT_PATTERNS = [
  /\b500\b/,
  /\b502\b/,
  /\b503\b/,
  /\b504\b/,
  /unavailable/i,
  /overloaded/i,
  /deadline[_\s-]*exceeded/i,
  /timeout/i,
  /timed out/i,
  /econnreset/i,
  /etimedout/i,
  /socket hang up/i,
  /fetch failed/i,
  /network/i,
  /internal error/i,
];

export function extractRetryAfterMs(raw: string, err?: unknown): number | undefined {
  // Check structured HTTP headers if attached to an error object
  if (err && typeof err === 'object') {
    const rec = err as {
      headers?: { get?: (k: string) => string | null; [k: string]: unknown };
      response?: { headers?: { get?: (k: string) => string | null; [k: string]: unknown } };
    };
    const headers = rec.headers ?? rec.response?.headers;
    const headerVal =
      typeof headers?.get === 'function'
        ? headers.get('retry-after')
        : typeof headers?.['retry-after'] === 'string'
          ? (headers['retry-after'] as string)
          : undefined;
    if (headerVal) {
      const secs = Number(headerVal);
      if (Number.isFinite(secs) && secs > 0) {
        return clampRetryMs(Math.round(secs * 1000));
      }
      const parsedDate = Date.parse(headerVal);
      if (!Number.isNaN(parsedDate)) {
        const delta = parsedDate - Date.now();
        if (delta > 0) return clampRetryMs(delta);
      }
    }
  }

  // Parse Gemini RPC retryDelay JSON ("retryDelay":"12s" or "12.5s") or plain text
  const jsonMatch = raw.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (jsonMatch) {
    return clampRetryMs(Math.round(Number(jsonMatch[1]) * 1000));
  }
  const textMatch = raw.match(/retry\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(ms|s|sec|seconds?)/i);
  if (textMatch) {
    const num = Number(textMatch[1]);
    const unit = textMatch[2].toLowerCase();
    return clampRetryMs(Math.round(unit === 'ms' ? num : num * 1000));
  }
  return undefined;
}

function clampRetryMs(ms: number): number {
  return Math.max(500, Math.min(25_000, ms));
}

export function classifyGeminiError(err: unknown): ClassifiedGeminiError {
  if (
    err &&
    typeof err === 'object' &&
    (err as { name?: string }).name === 'ProviderRequestError' &&
    typeof (err as { category?: unknown }).category === 'string' &&
    typeof (err as { retryable?: unknown }).retryable === 'boolean' &&
    typeof (err as { status?: unknown }).status === 'number'
  ) {
    const pErr = err as {
      category: GeminiErrorCategory;
      retryable: boolean;
      retryAfterMs?: number;
      status: number;
      message: string;
    };
    return {
      category: pErr.category,
      status: pErr.status,
      retryable: pErr.retryable,
      retryAfterMs: pErr.retryAfterMs,
      userMessage: pErr.message,
      technicalDetail: pErr.message.slice(0, 500),
    };
  }

  if (err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError') {
    return {
      category: 'aborted',
      status: 499,
      retryable: false,
      userMessage: 'Execution was stopped before completion. Previously completed agent outputs remain preserved.',
      technicalDetail: 'AbortError',
    };
  }

  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const technicalDetail = raw.slice(0, 500);
  const retryAfterMs = extractRetryAfterMs(raw, err);

  if (AUTH_PATTERNS.some((p) => p.test(raw))) {
    return {
      category: 'auth',
      status: 401,
      retryable: false,
      userMessage:
        'Gemini API authentication failed. Verify GEMINI_API_KEY in your server environment configuration.',
      technicalDetail,
    };
  }

  // Check permanent quota exhaustion BEFORE temporary rate limits so we never retry indefinitely
  if (PERMANENT_QUOTA_PATTERNS.some((p) => p.test(raw))) {
    return {
      category: 'quota_exhausted',
      status: 429,
      retryable: false,
      userMessage:
        'Gemini API quota is exhausted (daily limit, zero allocation, or billing limit). Automatic retries stopped immediately — wait for quota reset or update your API plan, then retry this agent independently.',
      technicalDetail,
    };
  }

  if (RATE_LIMIT_PATTERNS.some((p) => p.test(raw))) {
    const waitHint = retryAfterMs ? ` (suggested wait ~${Math.ceil(retryAfterMs / 1000)}s)` : '';
    return {
      category: 'rate_limit',
      status: 429,
      retryable: true,
      retryAfterMs,
      userMessage: `Temporary Gemini API rate limit reached${waitHint}. Wait a moment and retry this agent independently; all completed agent outputs have been preserved.`,
      technicalDetail,
    };
  }

  if (/\b400\b|invalid[_\s-]*argument|malformed request/i.test(raw)) {
    return {
      category: 'invalid_request',
      status: 400,
      retryable: false,
      userMessage: 'The request payload was rejected by the Gemini API. Review your project inputs and retry.',
      technicalDetail,
    };
  }

  if (TRANSIENT_PATTERNS.some((p) => p.test(raw))) {
    return {
      category: 'transient',
      status: 503,
      retryable: true,
      retryAfterMs,
      userMessage:
        'Temporary Gemini service or network interruption occurred. All completed agent outputs remain saved; retry this agent independently.',
      technicalDetail,
    };
  }

  return {
    category: 'unknown',
    status: 500,
    retryable: false,
    userMessage: `Agent execution failed: ${raw.slice(0, 220)}`,
    technicalDetail,
  };
}

export function computeBackoffDelayMs(
  retryIndex: number,
  options: {
    baseMs?: number;
    maxMs?: number;
    retryAfterMs?: number;
    jitterFn?: () => number;
  } = {}
): number {
  const baseMs = options.baseMs ?? 1500;
  const maxMs = options.maxMs ?? 20_000;
  const jitterFn = options.jitterFn ?? Math.random;
  const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, retryIndex)));
  const jitter = Math.round(Math.max(0, Math.min(1, jitterFn())) * 500);
  const candidate = Math.min(maxMs, exp + jitter);
  if (typeof options.retryAfterMs === 'number' && options.retryAfterMs > candidate) {
    return Math.min(maxMs, options.retryAfterMs);
  }
  return candidate;
}

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    const err = new Error('Operation aborted');
    err.name = 'AbortError';
    return Promise.reject(err);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('Operation aborted');
      err.name = 'AbortError';
      reject(err);
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  signal?: AbortSignal;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
  jitterFn?: () => number;
  onRetry?: (info: {
    attempt: number;
    maxAttempts: number;
    delayMs: number;
    category: GeminiErrorCategory;
    reason: string;
  }) => void;
}

export async function withSmartRetry<T>(
  label: string,
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  const maxAttempts = maxRetries + 1;
  const sleep = options.sleepFn ?? abortableSleep;

  let lastErr: unknown;
  for (let tryIdx = 0; tryIdx <= maxRetries; tryIdx++) {
    if (options.signal?.aborted) {
      const abortErr = new Error('Operation aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const classified = classifyGeminiError(err);

      if (!classified.retryable || tryIdx >= maxRetries) {
        throw err;
      }

      const delayMs = computeBackoffDelayMs(tryIdx, {
        baseMs: options.baseDelayMs ?? (classified.category === 'rate_limit' ? 2200 : 1200),
        maxMs: options.maxDelayMs ?? 20_000,
        retryAfterMs: classified.retryAfterMs,
        jitterFn: options.jitterFn,
      });

      options.onRetry?.({
        attempt: tryIdx + 2,
        maxAttempts,
        delayMs,
        category: classified.category,
        reason:
          classified.category === 'rate_limit'
            ? `${label} hit a temporary Gemini rate limit. Backing off ${(delayMs / 1000).toFixed(1)}s before retry ${tryIdx + 2}/${maxAttempts}.`
            : `${label} encountered a temporary error (${classified.technicalDetail.slice(0, 90)}). Backing off ${(delayMs / 1000).toFixed(1)}s before retry ${tryIdx + 2}/${maxAttempts}.`,
      });

      await sleep(delayMs, options.signal);
    }
  }
  throw lastErr;
}

/**
 * Controls API request concurrency and minimum inter-request spacing to prevent
 * bursting past Gemini RPM/TPM limits.
 */
export function createConcurrencyLimiter(maxConcurrent = 1, minSpacingMs = 750) {
  const limit = Math.max(1, Math.floor(maxConcurrent));
  const spacing = Math.max(0, Math.floor(minSpacingMs));
  let active = 0;
  let lastStartedAt = 0;
  const queue: Array<() => void> = [];

  const acquire = () =>
    new Promise<void>((resolve) => {
      if (active < limit) {
        active += 1;
        resolve();
      } else {
        queue.push(() => {
          active += 1;
          resolve();
        });
      }
    });

  const release = () => {
    active = Math.max(0, active - 1);
    const next = queue.shift();
    if (next) next();
  };

  return {
    async run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
      await acquire();
      try {
        if (spacing > 0 && lastStartedAt > 0) {
          const elapsed = Date.now() - lastStartedAt;
          if (elapsed < spacing) {
            await abortableSleep(spacing - elapsed, signal);
          }
        }
        lastStartedAt = Date.now();
        return await task();
      } finally {
        release();
      }
    },
    getPendingCount() {
      return queue.length;
    },
    getActiveCount() {
      return active;
    },
  };
}

export interface DeterministicAuditWarning {
  severity: 'low' | 'medium' | 'high';
  area: string;
  issue: string;
  recommendation: string;
}

export interface CompletenessAudit {
  missingAgents: AgentId[];
  missingLiteratureEvidence: boolean;
  sourceCount: number;
  hasEmpiricalDataset: boolean;
  warnings: DeterministicAuditWarning[];
  forceRevision: boolean;
}

function hasNonEmptyOutput(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  const rec = val as Record<string, unknown>;
  const keys = Object.keys(rec).filter((k) => k !== 'errorMessage' && k !== 'errorCategory');
  if (keys.length === 0) return false;
  if (typeof rec.reviewMarkdown === 'string') return rec.reviewMarkdown.trim().length > 20;
  return true;
}

export function auditPipelineCompleteness(input: {
  outputs: Record<string, unknown>;
  datasetContext?: string;
}): CompletenessAudit {
  const { outputs, datasetContext = '' } = input;
  const requiredUpstream: AgentId[] = ['lead', 'literature', 'data', 'hypothesis', 'experiment'];
  const missingAgents: AgentId[] = [];
  const warnings: DeterministicAuditWarning[] = [];

  for (const id of requiredUpstream) {
    if (!hasNonEmptyOutput(outputs[id])) {
      missingAgents.push(id);
    }
  }

  const litRec = (outputs.literature ?? {}) as Record<string, unknown>;
  const sources = Array.isArray(litRec.sources) ? litRec.sources : [];
  const validSources = sources.filter(
    (s) => s && typeof s === 'object' && typeof (s as { url?: unknown }).url === 'string' && /^https?:\/\//i.test((s as { url: string }).url)
  );
  const sourceCount = validSources.length;
  const hasLitMarkdown =
    typeof litRec.reviewMarkdown === 'string' && litRec.reviewMarkdown.trim().length > 40;
  const missingLiteratureEvidence = !hasLitMarkdown || sourceCount === 0;

  if (missingAgents.includes('literature')) {
    warnings.push({
      severity: 'high',
      area: 'Literature Evidence',
      issue: 'Literature Research Agent output is missing or failed to complete.',
      recommendation:
        'Retry the Literature Research Agent independently once provider rate limits/quota allow, or upload verified PDF/DOCX papers into Document Management.',
    });
  } else if (sourceCount === 0) {
    warnings.push({
      severity: 'high',
      area: 'Literature Citations',
      issue:
        'Literature review contains 0 verified web URL citations. Claims cannot be independently corroborated against grounded scholarly sources.',
      recommendation:
        'Re-run the Literature Research Agent with search grounding or attach peer-reviewed papers and cite verified metadata only.',
    });
  }

  const otherMissing = missingAgents.filter((a) => a !== 'literature');
  if (otherMissing.length > 0) {
    warnings.push({
      severity: 'high',
      area: 'Incomplete Upstream Outputs',
      issue: `One or more required upstream agent outputs are missing or incomplete: ${otherMissing.join(', ')}.`,
      recommendation:
        'Run or retry each missing agent independently before treating conclusions or report drafts as complete.',
    });
  }

  const hasEmpiricalDataset = datasetContext.trim().length > 40;
  if (!hasEmpiricalDataset) {
    warnings.push({
      severity: 'medium',
      area: 'Empirical Dataset',
      issue: 'No structured empirical CSV dataset was supplied for statistical validation.',
      recommendation:
        'Label all quantitative methods as proposed plans until real empirical data is uploaded and analyzed.',
    });
  }

  const hypRec = (outputs.hypothesis ?? {}) as Record<string, unknown>;
  if (!missingAgents.includes('hypothesis')) {
    const hyps = Array.isArray(hypRec.hypotheses) ? hypRec.hypotheses : [];
    const savedHyps = Array.isArray(hypRec.savedHypotheses) ? hypRec.savedHypotheses : [];
    if (hyps.length === 0 && savedHyps.length === 0) {
      warnings.push({
        severity: 'high',
        area: 'Hypotheses',
        issue: 'Hypothesis Agent output contains no structured testable hypotheses (H0/H1).',
        recommendation: 'Re-run Hypothesis Generation with explicit research gaps and empirical variables.',
      });
    }
  }

  const expRec = (outputs.experiment ?? {}) as Record<string, unknown>;
  if (!missingAgents.includes('experiment')) {
    const steps = Array.isArray(expRec.procedureSteps) ? expRec.procedureSteps : [];
    const metrics = Array.isArray(expRec.evaluationMetrics) ? expRec.evaluationMetrics : [];
    if (steps.length === 0 || metrics.length === 0) {
      warnings.push({
        severity: 'medium',
        area: 'Experiment Protocol',
        issue: 'Experiment plan is missing explicit procedure steps or evaluation metrics.',
        recommendation: 'Re-run Experiment Planning to specify reproducible steps, splits, baselines, and metrics.',
      });
    }
  }

  const forceRevision = warnings.some((w) => w.severity === 'high');
  return {
    missingAgents,
    missingLiteratureEvidence,
    sourceCount,
    hasEmpiricalDataset,
    warnings,
    forceRevision,
  };
}

const BANNER_START = '<!-- RESEARCHX_STATUS_BANNER_START -->';
const BANNER_END = '<!-- RESEARCHX_STATUS_BANNER_END -->';

export function ensureDraftStatusBanner(
  markdown: string,
  meta: {
    approved: boolean;
    author?: string;
    domain?: string;
    sourceCount?: number;
    missingAgents?: string[];
  }
): string {
  const cleaned = markdown
    .replace(new RegExp(`${BANNER_START}[\\s\\S]*?${BANNER_END}\\s*`, 'g'), '')
    .trim();

  const dateStr = new Date().toISOString().slice(0, 10);
  const parts: string[] = [];

  if (meta.approved) {
    parts.push(
      `> **DOCUMENT STATUS: HUMAN-APPROVED RESEARCH REPORT**`,
      `> Approved by: ${meta.author || 'Researcher'} · Date: ${dateStr}${meta.domain ? ` · Domain: ${meta.domain}` : ''}`
    );
  } else {
    parts.push(
      `> **DOCUMENT STATUS: DRAFT — PENDING HUMAN APPROVAL**`,
      `> This report was assembled by AI agents and has **NOT** yet been approved for publication or external submission.${meta.domain ? ` Domain: ${meta.domain}.` : ''} Generated: ${dateStr}.`
    );
  }

  if (typeof meta.sourceCount === 'number' && meta.sourceCount === 0) {
    parts.push(
      `> **Literature Notice:** 0 verified web citations were returned by the Literature Research Agent. Do not cite unverified claims.`
    );
  }
  if (meta.missingAgents && meta.missingAgents.length > 0) {
    parts.push(
      `> **Incomplete Pipeline Notice:** Missing or failed upstream agent outputs: \`${meta.missingAgents.join(', ')}\`. Re-run those agents independently to complete this draft.`
    );
  }

  const banner = `${BANNER_START}\n${parts.join('\n')}\n${BANNER_END}`;
  return cleaned ? `${banner}\n\n${cleaned}` : banner;
}
