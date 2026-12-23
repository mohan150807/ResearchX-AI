export type AIProviderId = 'ollama' | 'gemini' | 'groq';

export interface AIProviderConfig {
  provider: AIProviderId;
  model: string;
}

export interface OllamaModelInfo {
  name: string;
  sizeBytes?: number;
  family?: string;
  parameterSize?: string;
  quantizationLevel?: string;
  format?: string;
  modifiedAt?: string;
}

export interface ProviderTestResult {
  provider: AIProviderId;
  model: string;
  connected: boolean;
  status: 'connected' | 'model_missing' | 'disconnected' | 'unconfigured';
  isCloudRuntime: boolean;
  baseUrlLabel: string;
  modelAvailable: boolean;
  models: OllamaModelInfo[];
  selectedModelInfo: OllamaModelInfo | null;
  message: string;
  error?: string;
  checkedAt: string;
}

export type ProviderErrorCategory =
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

export interface ClassifiedProviderError {
  provider: AIProviderId;
  category: ProviderErrorCategory;
  status: number;
  retryable: boolean;
  retryAfterMs?: number;
  userMessage: string;
  technicalDetail: string;
}

export const DEFAULT_OLLAMA_MODEL = 'qwen2.5:1.5b';
export const DEFAULT_GEMINI_MODEL = 'gemini-helium';
export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';
export const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
export const DEFAULT_GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
export const PROVIDER_CONFIG_STORAGE_KEY = 'researchx_ai_provider_config_v1';

export const RECOMMENDED_OLLAMA_MODELS = [
  'qwen2.5:1.5b',
  'qwen2.5:3b',
  'qwen2.5:7b',
  'llama3.2:3b',
  'mistral:7b',
  'gemma2:2b',
];

export const RECOMMENDED_GROQ_MODELS = [
  'openai/gpt-oss-20b',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'mixtral-8x7b-32768',
];

const MODEL_ID_REGEX = /^[a-zA-Z0-9._:/-]+$/;

export function sanitizeModelId(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, 120);
  if (!trimmed || !MODEL_ID_REGEX.test(trimmed)) return fallback;
  return trimmed;
}

export function normalizeProviderId(raw: unknown, fallback: AIProviderId = 'ollama'): AIProviderId {
  return raw === 'gemini' || raw === 'ollama' || raw === 'groq' ? raw : fallback;
}

export function getDefaultModelForProvider(provider: AIProviderId): string {
  if (provider === 'groq') return DEFAULT_GROQ_MODEL;
  return provider === 'ollama' ? DEFAULT_OLLAMA_MODEL : DEFAULT_GEMINI_MODEL;
}

export function normalizeOllamaBaseUrl(raw?: string): string {
  const candidate = (raw || DEFAULT_OLLAMA_BASE_URL).trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return DEFAULT_OLLAMA_BASE_URL;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return DEFAULT_OLLAMA_BASE_URL;
  }
}

export function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

export function isLikelyCloudRuntime(appUrl?: string): boolean {
  if (!appUrl || !appUrl.trim()) return false;
  try {
    const host = new URL(appUrl).hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return false;
    return (
      host.endsWith('.run.app') ||
      host.endsWith('.web.app') ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.googleusercontent.com') ||
      host.includes('ais-dev-') ||
      host.includes('ais-pre-')
    );
  } catch {
    return false;
  }
}

export function detectServerCloudRuntime(env: Record<string, string | undefined>): boolean {
  if (env.K_SERVICE || env.CLOUD_RUN_JOB || env.CLOUD_RUN_EXECUTION) return true;
  if (isLikelyCloudRuntime(env.APP_URL)) return true;
  if (isLikelyCloudRuntime(env.VITE_APP_URL)) return true;
  return false;
}

export function detectBrowserCloudRuntime(): boolean {
  if (typeof window === 'undefined' || !window.location?.href) return false;
  return isLikelyCloudRuntime(window.location.href);
}

export function getDefaultProviderForRuntime(isCloudRuntime: boolean): AIProviderId {
  return isCloudRuntime ? 'gemini' : 'ollama';
}

export function formatBytesCompact(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '—';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(0)} MB`;
}

export function hasSavedAIProviderConfig(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.localStorage.getItem(PROVIDER_CONFIG_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function loadAIProviderConfig(fallbackProvider?: AIProviderId): AIProviderConfig {
  const runtimeDefault: AIProviderId =
    fallbackProvider ?? getDefaultProviderForRuntime(detectBrowserCloudRuntime());
  const defaultConfig: AIProviderConfig = {
    provider: runtimeDefault,
    model: getDefaultModelForProvider(runtimeDefault),
  };
  if (typeof window === 'undefined') {
    return defaultConfig;
  }
  try {
    const raw = window.localStorage.getItem(PROVIDER_CONFIG_STORAGE_KEY);
    if (!raw) return defaultConfig;
    const parsed = JSON.parse(raw) as Partial<AIProviderConfig>;
    const provider = normalizeProviderId(parsed.provider, runtimeDefault);
    const model = sanitizeModelId(parsed.model, getDefaultModelForProvider(provider));
    return { provider, model };
  } catch {
    return defaultConfig;
  }
}

export function saveAIProviderConfig(config: AIProviderConfig): AIProviderConfig {
  const fallbackProvider = getDefaultProviderForRuntime(detectBrowserCloudRuntime());
  const provider = normalizeProviderId(config.provider, fallbackProvider);
  const clean: AIProviderConfig = {
    provider,
    model: sanitizeModelId(config.model, getDefaultModelForProvider(provider)),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PROVIDER_CONFIG_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore storage quota issues cleanly
    }
  }
  return clean;
}

export class ProviderRequestError extends Error {
  provider: AIProviderId;
  category: ProviderErrorCategory;
  status: number;
  retryable: boolean;
  retryAfterMs?: number;

  constructor(info: ClassifiedProviderError) {
    super(info.userMessage);
    this.name = 'ProviderRequestError';
    this.provider = info.provider;
    this.category = info.category;
    this.status = info.status;
    this.retryable = info.retryable;
    this.retryAfterMs = info.retryAfterMs;
  }
}

function parseRetryHintMs(raw: string): number | undefined {
  const match = raw.match(/(?:try again|retry)\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(ms|s|sec|seconds?|m|min|minutes?)/i);
  if (!match) return undefined;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const unit = match[2].toLowerCase();
  const ms = unit === 'ms' ? num : unit.startsWith('m') ? num * 60_000 : num * 1000;
  return Math.max(800, Math.min(25_000, Math.ceil(ms) + 250));
}

export function classifyProviderError(
  err: unknown,
  provider: AIProviderId,
  model?: string,
  context?: { isCloudRuntime?: boolean; baseUrl?: string }
): ClassifiedProviderError {
  if (err instanceof ProviderRequestError) {
    return {
      provider: err.provider,
      category: err.category,
      status: err.status,
      retryable: err.retryable,
      retryAfterMs: err.retryAfterMs,
      userMessage: err.message,
      technicalDetail: err.message,
    };
  }

  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const name = err instanceof Error ? err.name : '';
  const technicalDetail = raw.slice(0, 500);
  const retryAfterMs = parseRetryHintMs(raw);

  if (name === 'AbortError' && !/timeout/i.test(raw)) {
    return {
      provider,
      category: 'aborted',
      status: 499,
      retryable: false,
      userMessage: 'Execution was stopped before completion. Completed agent outputs remain preserved.',
      technicalDetail,
    };
  }

  if (/timeout|timed out|abort_timeout/i.test(raw)) {
    return {
      provider,
      category: 'timeout',
      status: 504,
      retryable: true,
      userMessage:
        provider === 'ollama'
          ? `Ollama request timed out while waiting for model "${model || DEFAULT_OLLAMA_MODEL}". Local models may need extra time on first load or a smaller model.`
          : provider === 'groq'
            ? `Groq request timed out for model "${model || DEFAULT_GROQ_MODEL}". Completed outputs are preserved; retry this agent independently.`
            : `Gemini request timed out. Completed outputs are preserved; retry this agent independently.`,
      technicalDetail,
    };
  }

  if (provider === 'ollama') {
    if (/model\s+["'`]?[^"'`]+["'`]?\s+not found|no such model|pull\s+first|\b404\b/i.test(raw)) {
      const targetModel = model || DEFAULT_OLLAMA_MODEL;
      return {
        provider: 'ollama',
        category: 'model_not_found',
        status: 404,
        retryable: false,
        userMessage: `Local Ollama model "${targetModel}" is not installed on the connected Ollama host. Run "ollama pull ${targetModel}" on that host or choose an installed model in Settings.`,
        technicalDetail,
      };
    }
    if (/econnrefused|fetch failed|enotfound|ehostunreach|network|connect|cloud_loopback_blocked/i.test(raw)) {
      const cloudHint =
        context?.isCloudRuntime && isLoopbackUrl(context?.baseUrl || DEFAULT_OLLAMA_BASE_URL)
          ? ' Cloud preview does not attempt to connect to localhost:11434 on your personal computer. Select Gemini for cloud preview, or run ResearchX AI locally alongside Ollama.'
          : ' Verify that Ollama is running (`ollama serve`) and reachable at the server OLLAMA_BASE_URL.';
      return {
        provider: 'ollama',
        category: 'provider_offline',
        status: 503,
        retryable: false,
        userMessage: `Cannot connect to Ollama backend.${cloudHint}`,
        technicalDetail,
      };
    }
    if (/\b429\b|too many requests/i.test(raw)) {
      return {
        provider: 'ollama',
        category: 'rate_limit',
        status: 429,
        retryable: true,
        userMessage: 'Ollama backend is busy handling another request. Retry momentarily.',
        technicalDetail,
      };
    }
    if (/\b500\b|\b502\b|\b503\b|\b504\b/.test(raw)) {
      return {
        provider: 'ollama',
        category: 'transient',
        status: 503,
        retryable: true,
        userMessage: 'Ollama returned a temporary server error. Retry shortly.',
        technicalDetail,
      };
    }
  }

  if (provider === 'groq') {
    if (/model[_\s-]*(?:not[_\s-]*found|decommissioned)|does not exist|\b404\b/i.test(raw)) {
      const targetModel = model || DEFAULT_GROQ_MODEL;
      return {
        provider: 'groq',
        category: 'model_not_found',
        status: 404,
        retryable: false,
        userMessage: `Groq model "${targetModel}" was not found or is no longer available. Select a supported Groq model such as "${DEFAULT_GROQ_MODEL}" in Settings.`,
        technicalDetail,
      };
    }
    if (/econnrefused|fetch failed|enotfound|ehostunreach|network/i.test(raw)) {
      return {
        provider: 'groq',
        category: 'transient',
        status: 503,
        retryable: true,
        userMessage: 'Temporary network error connecting to Groq API. Completed outputs are preserved; retry shortly.',
        technicalDetail,
      };
    }
  }

  if (/permission[_\s-]*denied|api[_\s-]*key[_\s-]*invalid|invalid[_\s-]*api[_\s-]*key|api key not valid|unauthenticated|\b401\b|\b403\b/i.test(raw)) {
    return {
      provider,
      category: 'auth',
      status: 401,
      retryable: false,
      userMessage:
        provider === 'groq'
          ? 'Groq API authentication failed. Verify GROQ_API_KEY in server secrets or switch providers in Settings.'
          : provider === 'gemini'
            ? 'Gemini API authentication failed. Verify GEMINI_API_KEY in server secrets, or switch to local Ollama mode (no API key required).'
            : 'Ollama endpoint rejected authorization. Verify server-side proxy configuration.',
      technicalDetail,
    };
  }

  const isPerMinuteRateLimit =
    /tokens\s+per\s+minute|requests\s+per\s+minute|\bTPM\b|\bRPM\b|try again in \d+(?:\.\d+)?\s*(?:ms|s)/i.test(raw) &&
    !/tokens\s+per\s+day|requests\s+per\s+day|\bTPD\b|\bRPD\b|daily\s+quota/i.test(raw);

  if (
    !isPerMinuteRateLimit &&
    /exceeded your current quota|quota[_\s-]*exceeded|insufficient[_\s-]*quota|billing|limit[:\s=]+0\b|daily\s+quota|per\s*day|tokens\s+per\s+day|requests\s+per\s+day/i.test(
      raw
    )
  ) {
    return {
      provider,
      category: 'quota_exhausted',
      status: 429,
      retryable: false,
      userMessage:
        provider === 'groq'
          ? 'Groq API quota or daily token limit is exhausted. Retries stopped immediately. Wait for limit reset or switch providers in Settings.'
          : 'Gemini API quota is exhausted (daily limit or billing limit). Retries stopped immediately. Switch to Groq or local Ollama mode in Settings or wait for quota reset.',
      technicalDetail,
    };
  }

  if (isPerMinuteRateLimit || /\b429\b|too many requests|rate[\s_-]*limit|resource[_\s-]*exhausted/i.test(raw)) {
    const waitHint = retryAfterMs ? ` (~${Math.ceil(retryAfterMs / 1000)}s cooldown)` : '';
    return {
      provider,
      category: 'rate_limit',
      status: 429,
      retryable: true,
      retryAfterMs,
      userMessage: `Temporary ${provider === 'groq' ? 'Groq' : provider === 'ollama' ? 'Ollama' : 'API'} rate limit reached${waitHint}. Wait a moment and retry independently; completed outputs are preserved.`,
      technicalDetail,
    };
  }

  if (/\b400\b|invalid[_\s-]*request|json_validate_failed|malformed/i.test(raw)) {
    return {
      provider,
      category: 'invalid_request',
      status: 400,
      retryable: false,
      userMessage: `${provider === 'groq' ? 'Groq' : provider === 'ollama' ? 'Ollama' : 'Gemini'} rejected the request payload (${raw.slice(0, 140)}).`,
      technicalDetail,
    };
  }

  if (/\b500\b|\b502\b|\b503\b|\b504\b|unavailable|overloaded|econnreset|socket hang up/i.test(raw)) {
    return {
      provider,
      category: 'transient',
      status: 503,
      retryable: true,
      userMessage: 'Temporary provider interruption occurred. Completed agent outputs remain preserved.',
      technicalDetail,
    };
  }

  const providerLabel = provider === 'groq' ? 'Groq' : provider === 'ollama' ? 'Ollama' : 'Gemini';
  return {
    provider,
    category: 'unknown',
    status: 500,
    retryable: false,
    userMessage: `${providerLabel} error: ${raw.slice(0, 240)}`,
    technicalDetail,
  };
}

export interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface OllamaCallOptions {
  baseUrl: string;
  model: string;
  systemInstruction?: string;
  prompt?: string;
  messages?: OllamaChatMessage[];
  jsonMode?: boolean;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  isCloudRuntime?: boolean;
  fetchFn?: typeof fetch;
}

export async function callOllamaChatCompletion(options: OllamaCallOptions): Promise<{
  text: string;
  model: string;
}> {
  const fetchImpl = options.fetchFn ?? fetch;
  const baseUrl = normalizeOllamaBaseUrl(options.baseUrl);
  const model = sanitizeModelId(options.model, DEFAULT_OLLAMA_MODEL);
  const timeoutMs = Math.max(2000, Math.min(180_000, options.timeoutMs ?? 90_000));

  // Never attempt to connect a cloud preview backend to loopback (localhost:11434 / 127.0.0.1:11434)
  if (options.isCloudRuntime && isLoopbackUrl(baseUrl)) {
    throw new ProviderRequestError(
      classifyProviderError(
        new Error(`cloud_loopback_blocked: skipped request to ${baseUrl}`),
        'ollama',
        model,
        { isCloudRuntime: true, baseUrl }
      )
    );
  }

  const messages: OllamaChatMessage[] = [];
  if (options.systemInstruction) {
    messages.push({ role: 'system', content: options.systemInstruction });
  }
  if (options.messages && options.messages.length > 0) {
    messages.push(...options.messages);
  } else if (options.prompt) {
    messages.push({ role: 'user', content: options.prompt });
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    const err = new Error(`Request timeout after ${timeoutMs}ms`);
    err.name = 'AbortError';
    controller.abort(err);
  }, timeoutMs);

  const onExternalAbort = () => controller.abort(options.signal?.reason);
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      const err = new Error('Operation aborted');
      err.name = 'AbortError';
      throw err;
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const body: Record<string, unknown> = {
      model,
      messages,
      stream: false,
      temperature: options.temperature ?? 0.2,
    };
    if (options.jsonMode) {
      body.response_format = { type: 'json_object' };
    }

    const resp = await fetchImpl(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      const statusHint = `${resp.status} ${errText || resp.statusText}`;
      throw new ProviderRequestError(
        classifyProviderError(new Error(statusHint), 'ollama', model, {
          isCloudRuntime: options.isCloudRuntime,
          baseUrl,
        })
      );
    }

    const data = (await resp.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
      error?: string | { message?: string };
    };

    if (data.error) {
      const msg = typeof data.error === 'string' ? data.error : data.error.message || 'Ollama error';
      throw new ProviderRequestError(
        classifyProviderError(new Error(msg), 'ollama', model, {
          isCloudRuntime: options.isCloudRuntime,
          baseUrl,
        })
      );
    }

    const content = data.choices?.[0]?.message?.content ?? '';
    return { text: content.trim(), model: data.model || model };
  } catch (err) {
    if (timedOut) {
      throw new ProviderRequestError(
        classifyProviderError(new Error(`timeout after ${timeoutMs}ms`), 'ollama', model, {
          isCloudRuntime: options.isCloudRuntime,
          baseUrl,
        })
      );
    }
    if (err instanceof ProviderRequestError) throw err;
    throw new ProviderRequestError(
      classifyProviderError(err, 'ollama', model, {
        isCloudRuntime: options.isCloudRuntime,
        baseUrl,
      })
    );
  } finally {
    clearTimeout(timer);
    if (options.signal) options.signal.removeEventListener('abort', onExternalAbort);
  }
}

export function matchOllamaModel(models: OllamaModelInfo[], targetModel: string): OllamaModelInfo | null {
  const clean = targetModel.trim().toLowerCase();
  if (!clean) return null;
  const exact = models.find((m) => m.name.toLowerCase() === clean);
  if (exact) return exact;
  if (!clean.includes(':')) {
    const withLatest = models.find((m) => m.name.toLowerCase() === `${clean}:latest`);
    if (withLatest) return withLatest;
  }
  return null;
}

export async function probeOllamaConnection(options: {
  baseUrl: string;
  model: string;
  isCloudRuntime?: boolean;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}): Promise<ProviderTestResult> {
  const fetchImpl = options.fetchFn ?? fetch;
  const baseUrl = normalizeOllamaBaseUrl(options.baseUrl);
  const model = sanitizeModelId(options.model, DEFAULT_OLLAMA_MODEL);
  const timeoutMs = Math.max(1500, Math.min(15_000, options.timeoutMs ?? 5000));
  const isCloudRuntime = Boolean(options.isCloudRuntime);
  const checkedAt = new Date().toISOString();

  // Never attempt to connect a cloud preview backend to loopback (localhost:11434 / 127.0.0.1:11434)
  if (isCloudRuntime && isLoopbackUrl(baseUrl)) {
    const classified = classifyProviderError(
      new Error(`cloud_loopback_blocked: skipped probe to ${baseUrl}`),
      'ollama',
      model,
      { isCloudRuntime: true, baseUrl }
    );
    return {
      provider: 'ollama',
      model,
      connected: false,
      status: 'disconnected',
      isCloudRuntime: true,
      baseUrlLabel: baseUrl,
      modelAvailable: false,
      models: [],
      selectedModelInfo: null,
      message: classified.userMessage,
      error: 'Cloud preview blocks requests to loopback addresses (localhost:11434 / 127.0.0.1:11434).',
      checkedAt,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetchImpl(`${baseUrl}/api/tags`, {
      method: 'GET',
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        provider: 'ollama',
        model,
        connected: false,
        status: 'disconnected',
        isCloudRuntime,
        baseUrlLabel: baseUrl,
        modelAvailable: false,
        models: [],
        selectedModelInfo: null,
        message: `Ollama responded with HTTP ${resp.status}.`,
        error: errText.slice(0, 200) || resp.statusText,
        checkedAt,
      };
    }

    const data = (await resp.json()) as {
      models?: Array<{
        name?: string;
        size?: number;
        modified_at?: string;
        details?: {
          family?: string;
          parameter_size?: string;
          quantization_level?: string;
          format?: string;
        };
      }>;
    };

    const models: OllamaModelInfo[] = (Array.isArray(data.models) ? data.models : [])
      .filter((m) => typeof m?.name === 'string' && m.name.trim().length > 0)
      .map((m) => ({
        name: String(m.name),
        sizeBytes: typeof m.size === 'number' ? m.size : undefined,
        modifiedAt: typeof m.modified_at === 'string' ? m.modified_at : undefined,
        family: m.details?.family,
        parameterSize: m.details?.parameter_size,
        quantizationLevel: m.details?.quantization_level,
        format: m.details?.format,
      }));

    const matched = matchOllamaModel(models, model);
    if (!matched) {
      return {
        provider: 'ollama',
        model,
        connected: true,
        status: 'model_missing',
        isCloudRuntime,
        baseUrlLabel: baseUrl,
        modelAvailable: false,
        models,
        selectedModelInfo: null,
        message: `Connected to Ollama, but model "${model}" is not installed.`,
        error: `Run "ollama pull ${model}" on your Ollama host, or select one of the ${models.length} installed model(s).`,
        checkedAt,
      };
    }

    return {
      provider: 'ollama',
      model,
      connected: true,
      status: 'connected',
      isCloudRuntime,
      baseUrlLabel: baseUrl,
      modelAvailable: true,
      models,
      selectedModelInfo: matched,
      message: `Connected to Ollama · Model "${matched.name}" is ready (${formatBytesCompact(matched.sizeBytes)}).`,
      checkedAt,
    };
  } catch (err) {
    const classified = classifyProviderError(err, 'ollama', model, { isCloudRuntime, baseUrl });
    return {
      provider: 'ollama',
      model,
      connected: false,
      status: 'disconnected',
      isCloudRuntime,
      baseUrlLabel: baseUrl,
      modelAvailable: false,
      models: [],
      selectedModelInfo: null,
      message: classified.userMessage,
      error: classified.technicalDetail,
      checkedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function callGroqChatCompletion(options: {
  apiKey?: string;
  baseUrl?: string;
  model: string;
  systemInstruction?: string;
  prompt?: string;
  messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  jsonMode?: boolean;
  temperature?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
}): Promise<{ text: string; model: string }> {
  const fetchImpl = options.fetchFn ?? fetch;
  const baseUrl = (options.baseUrl || 'https://api.groq.com/openai/v1').trim().replace(/\/+$/, '');
  const model = sanitizeModelId(options.model, DEFAULT_GROQ_MODEL);
  const timeoutMs = Math.max(2000, Math.min(180_000, options.timeoutMs ?? 90_000));

  const apiKey = options.apiKey || (typeof process !== 'undefined' ? process.env.GROQ_API_KEY : '');
  if (!apiKey) {
    throw new ProviderRequestError({
      provider: 'groq',
      category: 'auth',
      status: 401,
      retryable: false,
      userMessage: 'GROQ_API_KEY is not configured on the server. Add it in server secrets.',
      technicalDetail: 'Missing GROQ_API_KEY',
    });
  }

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
  if (options.systemInstruction) {
    messages.push({ role: 'system', content: options.systemInstruction });
  }
  if (options.messages && options.messages.length > 0) {
    messages.push(...options.messages);
  } else if (options.prompt) {
    messages.push({ role: 'user', content: options.prompt });
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    const err = new Error(`Request timeout after ${timeoutMs}ms`);
    err.name = 'AbortError';
    controller.abort(err);
  }, timeoutMs);

  const onExternalAbort = () => controller.abort(options.signal?.reason);
  if (options.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      const err = new Error('Operation aborted');
      err.name = 'AbortError';
      throw err;
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const sendGroqRequest = async (useJsonObjectFormat: boolean) => {
      const requestMessages =
        useJsonObjectFormat || !options.jsonMode
          ? messages
          : [
              ...messages,
              {
                role: 'user' as const,
                content: 'Respond strictly with a single valid JSON object only, with no prose or markdown before or after it.',
              },
            ];
      const body: Record<string, unknown> = {
        model,
        messages: requestMessages,
        stream: false,
        temperature: options.temperature ?? 0.2,
      };
      if (useJsonObjectFormat) {
        body.response_format = { type: 'json_object' };
      }

      return fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    };

    let resp = await sendGroqRequest(Boolean(options.jsonMode));
    let errText = '';
    if (!resp.ok) {
      errText = await resp.text().catch(() => '');
      if (options.jsonMode && resp.status === 400 && /json_validate_failed/i.test(errText)) {
        resp = await sendGroqRequest(false);
        if (!resp.ok) {
          errText = await resp.text().catch(() => '');
        }
      }
    }

    if (!resp.ok) {
      const retryAfter = resp.headers?.get?.('retry-after');
      const retryHint = retryAfter ? ` retry after ${retryAfter}s` : '';
      throw new ProviderRequestError(
        classifyProviderError(new Error(`${resp.status} ${errText || resp.statusText}${retryHint}`), 'groq', model)
      );
    }

    const data = (await resp.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
      error?: string | { message?: string };
    };

    if (data.error) {
      const msg = typeof data.error === 'string' ? data.error : data.error.message || 'Groq error';
      throw new ProviderRequestError(classifyProviderError(new Error(msg), 'groq', model));
    }

    const content = data.choices?.[0]?.message?.content ?? '';
    return { text: content.trim(), model: data.model || model };
  } catch (err) {
    if (timedOut) {
      throw new ProviderRequestError(
        classifyProviderError(new Error(`timeout after ${timeoutMs}ms`), 'groq', model)
      );
    }
    if (err instanceof ProviderRequestError) throw err;
    throw new ProviderRequestError(classifyProviderError(err, 'groq', model));
  } finally {
    clearTimeout(timer);
    if (options.signal) options.signal.removeEventListener('abort', onExternalAbort);
  }
}

export async function probeGroqConnection(options: {
  apiKey?: string;
  baseUrl?: string;
  model: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}): Promise<ProviderTestResult> {
  const fetchImpl = options.fetchFn ?? fetch;
  const baseUrl = (options.baseUrl || 'https://api.groq.com/openai/v1').trim().replace(/\/+$/, '');
  const model = sanitizeModelId(options.model, DEFAULT_GROQ_MODEL);
  const apiKey = options.apiKey || (typeof process !== 'undefined' ? process.env.GROQ_API_KEY : '');
  const checkedAt = new Date().toISOString();

  if (!apiKey) {
    return {
      provider: 'groq',
      model,
      connected: false,
      status: 'unconfigured',
      isCloudRuntime: false,
      baseUrlLabel: baseUrl,
      modelAvailable: false,
      models: [],
      selectedModelInfo: null,
      message: 'GROQ_API_KEY is not configured on the server.',
      error: 'Missing GROQ_API_KEY environment variable.',
      checkedAt,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 6000);

  try {
    const resp = await fetchImpl(`${baseUrl}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        provider: 'groq',
        model,
        connected: false,
        status: 'disconnected',
        isCloudRuntime: false,
        baseUrlLabel: baseUrl,
        modelAvailable: false,
        models: [],
        selectedModelInfo: null,
        message: `Groq API responded with HTTP ${resp.status}.`,
        error: errText.slice(0, 200) || resp.statusText,
        checkedAt,
      };
    }

    const data = (await resp.json()) as {
      data?: Array<{ id?: string; owned_by?: string }>;
    };

    const models = (Array.isArray(data.data) ? data.data : [])
      .filter((m) => typeof m?.id === 'string')
      .map((m) => ({ name: String(m.id), family: m.owned_by }));

    const matched = models.find((m) => m.name.toLowerCase() === model.toLowerCase()) || {
      name: model,
      family: 'Groq',
    };

    return {
      provider: 'groq',
      model,
      connected: true,
      status: 'connected',
      isCloudRuntime: false,
      baseUrlLabel: baseUrl,
      modelAvailable: true,
      models,
      selectedModelInfo: matched,
      message: `Connected to Groq · Model "${model}" is ready.`,
      checkedAt,
    };
  } catch (err) {
    const classified = classifyProviderError(err, 'groq', model);
    return {
      provider: 'groq',
      model,
      connected: false,
      status: 'disconnected',
      isCloudRuntime: false,
      baseUrlLabel: baseUrl,
      modelAvailable: false,
      models: [],
      selectedModelInfo: null,
      message: classified.userMessage,
      error: classified.technicalDetail,
      checkedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}
