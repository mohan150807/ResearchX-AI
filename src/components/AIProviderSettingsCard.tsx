import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Globe,
  Loader2,
  RefreshCw,
  Server,
  WifiOff,
} from 'lucide-react';
import {
  type AIProviderId,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OLLAMA_MODEL,
  DEFAULT_GROQ_MODEL,
  type ProviderTestResult,
  RECOMMENDED_OLLAMA_MODELS,
  RECOMMENDED_GROQ_MODELS,
  formatBytesCompact,
  getDefaultModelForProvider,
  hasSavedAIProviderConfig,
  loadAIProviderConfig,
  saveAIProviderConfig,
} from '../lib/aiProviders';

interface ServerProviderStatus {
  defaultProvider: AIProviderId;
  ollamaModel: string;
  geminiModel: string;
  groqModel: string;
  geminiConfigured: boolean;
  groqConfigured: boolean;
  isCloudRuntime: boolean;
  cloudLoopbackBlocked?: boolean;
  ollamaBaseUrlLabel: string;
  groqBaseUrlLabel: string;
  recommendedOllamaModels: string[];
  recommendedGroqModels: string[];
}

export function AIProviderSettingsCard() {
  const initial = loadAIProviderConfig();
  const [provider, setProvider] = useState<AIProviderId>(initial.provider);
  const [model, setModel] = useState<string>(initial.model);
  const [serverStatus, setServerStatus] = useState<ServerProviderStatus | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null);
  const [savedNote, setSavedNote] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/providers/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ServerProviderStatus | null) => {
        if (!active || !data) return;
        setServerStatus(data);
        if (!hasSavedAIProviderConfig()) {
          const defaultModel =
            data.defaultProvider === 'groq'
              ? data.groqModel || DEFAULT_GROQ_MODEL
              : data.defaultProvider === 'gemini'
                ? data.geminiModel || DEFAULT_GEMINI_MODEL
                : data.ollamaModel || DEFAULT_OLLAMA_MODEL;
          setProvider(data.defaultProvider);
          setModel(defaultModel);
        }
      })
      .catch(() => {
        // Leave serverStatus null cleanly when offline
      });
    return () => {
      active = false;
    };
  }, []);

  const persistConfig = (nextProvider: AIProviderId, nextModel: string) => {
    const clean = saveAIProviderConfig({ provider: nextProvider, model: nextModel });
    setProvider(clean.provider);
    setModel(clean.model);
    const providerName =
      clean.provider === 'groq'
        ? 'Groq (Backend API)'
        : clean.provider === 'ollama'
          ? 'Ollama (Local)'
          : 'Gemini (Cloud API)';
    setSavedNote(`Active AI provider saved: ${providerName} · ${clean.model}`);
    setTimeout(() => setSavedNote(''), 3200);
  };

  const handleProviderChange = (next: AIProviderId) => {
    const nextModel =
      next === 'groq'
        ? serverStatus?.groqModel || DEFAULT_GROQ_MODEL
        : next === 'ollama'
          ? serverStatus?.ollamaModel || DEFAULT_OLLAMA_MODEL
          : serverStatus?.geminiModel || DEFAULT_GEMINI_MODEL;
    setTestResult(null);
    persistConfig(next, nextModel);
  };

  const handleSaveModel = () => {
    const cleanModel = model.trim() || getDefaultModelForProvider(provider);
    persistConfig(provider, cleanModel);
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const resp = await fetch('/api/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          model: model.trim() || getDefaultModelForProvider(provider),
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        setTestResult({
          provider,
          model,
          connected: false,
          status: 'disconnected',
          isCloudRuntime: Boolean(serverStatus?.isCloudRuntime),
          baseUrlLabel: serverStatus?.ollamaBaseUrlLabel || 'Server backend',
          modelAvailable: false,
          models: [],
          selectedModelInfo: null,
          message: json.error || 'Provider connection test failed.',
          error: json.error,
          checkedAt: new Date().toISOString(),
        });
      } else {
        setTestResult(json as ProviderTestResult);
      }
    } catch (err) {
      setTestResult({
        provider,
        model,
        connected: false,
        status: 'disconnected',
        isCloudRuntime: Boolean(serverStatus?.isCloudRuntime),
        baseUrlLabel: serverStatus?.ollamaBaseUrlLabel || 'Server backend',
        modelAvailable: false,
        models: [],
        selectedModelInfo: null,
        message: 'Unable to reach ResearchX AI server to test provider connection.',
        error: err instanceof Error ? err.message : 'Network error',
        checkedAt: new Date().toISOString(),
      });
    } finally {
      setTesting(false);
    }
  };

  const quickModels =
    provider === 'groq'
      ? testResult?.models?.length
        ? testResult.models.map((m) => m.name)
        : serverStatus?.recommendedGroqModels || RECOMMENDED_GROQ_MODELS
      : provider === 'ollama'
        ? testResult?.models?.length
          ? testResult.models.map((m) => m.name)
          : serverStatus?.recommendedOllamaModels || RECOMMENDED_OLLAMA_MODELS
        : [DEFAULT_GEMINI_MODEL];

  const statusVisual = (() => {
    if (!testResult) {
      return {
        label: 'Not tested yet',
        tone: 'text-slate-600 bg-slate-50 border-slate-200',
        icon: <Server className="w-4 h-4 text-slate-500 shrink-0" />,
      };
    }
    if (testResult.status === 'connected') {
      return {
        label: 'Connected & Ready',
        tone: 'text-teal-800 bg-teal-50 border-teal-200',
        icon: <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />,
      };
    }
    if (testResult.status === 'model_missing') {
      return {
        label: 'Connected — Model Missing',
        tone: 'text-amber-900 bg-amber-50 border-amber-200',
        icon: <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />,
      };
    }
    if (testResult.status === 'unconfigured') {
      return {
        label: 'API Key Not Configured',
        tone: 'text-amber-900 bg-amber-50 border-amber-200',
        icon: <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />,
      };
    }
    return {
      label: 'Disconnected',
      tone: 'text-rose-800 bg-rose-50 border-rose-200',
      icon: <WifiOff className="w-4 h-4 text-rose-700 shrink-0" />,
    };
  })();

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Cpu className="w-4 h-4 text-blue-700" />
            AI Provider & Local Model Settings
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Route all seven research agents, paper analysis, and research chat through Groq (Primary), local Ollama fallback, or optional Gemini Cloud API.
          </p>
        </div>
        <button
          type="button"
          onClick={handleTestConnection}
          disabled={testing}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 disabled:opacity-50 whitespace-nowrap cursor-pointer shrink-0"
        >
          {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          {testing ? 'Testing...' : 'Test Connection'}
        </button>
      </div>

      {/* Provider Selector */}
      <div className="grid sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => handleProviderChange('groq')}
          className={`text-left p-4 rounded-lg border transition cursor-pointer ${
            provider === 'groq'
              ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600/20'
              : 'border-slate-200 hover:border-slate-300 bg-white'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Cpu className="w-4 h-4 text-blue-700" />
              Groq (Primary)
            </span>
            <span className="text-[11px] font-mono text-slate-600">
              {serverStatus?.groqConfigured ? 'Key Ready' : 'Key Required'}
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-1.5">
            Primary backend inference via OpenAI-compatible API (<span className="font-mono">openai/gpt-oss-20b</span>) with standalone Crossref, OpenAlex & Europe PMC literature search.
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleProviderChange('gemini')}
          className={`text-left p-4 rounded-lg border transition cursor-pointer ${
            provider === 'gemini'
              ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600/20'
              : 'border-slate-200 hover:border-slate-300 bg-white'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Globe className="w-4 h-4 text-blue-700" />
              Gemini (Cloud API)
            </span>
            <span className="text-[11px] font-mono text-slate-600">
              {serverStatus?.geminiConfigured ? 'Key Ready' : 'Key Required'}
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-1.5">
            Optional Google Cloud API with live search grounding and multimodal PDF OCR extraction. Requires server <span className="font-mono">GEMINI_API_KEY</span>.
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleProviderChange('ollama')}
          className={`text-left p-4 rounded-lg border transition cursor-pointer ${
            provider === 'ollama'
              ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600/20'
              : 'border-slate-200 hover:border-slate-300 bg-white'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Server className="w-4 h-4 text-blue-700" />
              Ollama (Local)
            </span>
            <span className="text-[11px] font-mono text-slate-600">
              {serverStatus?.cloudLoopbackBlocked ? 'Local Only' : 'Free Local'}
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-1.5">
            Optional free local fallback via <span className="font-mono">qwen2.5:1.5b</span> when running ResearchX AI alongside Ollama (no API key required).
          </p>
        </button>
      </div>

      {/* Model ID Configuration */}
      <div className="grid sm:grid-cols-[1fr_auto] gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {provider === 'groq'
              ? 'Groq Model ID'
              : provider === 'ollama'
                ? 'Ollama Model ID'
                : 'Gemini Model ID'}
          </label>
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={
              provider === 'groq'
                ? DEFAULT_GROQ_MODEL
                : provider === 'ollama'
                  ? DEFAULT_OLLAMA_MODEL
                  : DEFAULT_GEMINI_MODEL
            }
            className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/30"
          />
          <div className="flex flex-wrap gap-1.5 mt-2">
            {quickModels.slice(0, 6).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => persistConfig(provider, m)}
                className={`px-2 py-0.5 text-[11px] font-mono rounded border cursor-pointer ${
                  model === m
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={handleSaveModel}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-md hover:bg-blue-800 whitespace-nowrap cursor-pointer"
        >
          Apply Model
        </button>
      </div>

      {savedNote && (
        <p className="text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded-md px-3 py-2">
          {savedNote}
        </p>
      )}

      {/* Connection Status & Model Info */}
      <div className={`rounded-md border px-4 py-3 text-xs space-y-2 ${statusVisual.tone}`}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 font-semibold">
            {statusVisual.icon}
            <span>{statusVisual.label}</span>
          </div>
          {testResult?.checkedAt && (
            <span className="font-mono text-[11px] opacity-80">
              Checked {new Date(testResult.checkedAt).toLocaleTimeString()}
            </span>
          )}
        </div>
        <p className="leading-relaxed">
          {testResult?.message ||
            (provider === 'groq'
              ? `Configured to use server-side GROQ_API_KEY (${serverStatus?.groqBaseUrlLabel || 'https://api.groq.com/openai/v1'}) with model "${model}". Click "Test Connection" to verify Groq API access.`
              : provider === 'ollama'
                ? serverStatus?.cloudLoopbackBlocked
                  ? `Cloud preview detected — requests to loopback ${serverStatus.ollamaBaseUrlLabel} are blocked and will not be attempted. Select Groq or Gemini for cloud preview, or run ResearchX AI locally with Ollama.`
                  : `Configured to connect via server-side OLLAMA_BASE_URL (${serverStatus?.ollamaBaseUrlLabel || 'http://127.0.0.1:11434'}). Click "Test Connection" to verify availability and model info.`
                : `Click "Test Connection" to verify whether server-side GEMINI_API_KEY is configured for "${model}".`)}
        </p>
        {testResult?.error && testResult.status !== 'connected' && (
          <p className="font-mono text-[11px] opacity-90 break-words">Detail: {testResult.error}</p>
        )}
        {testResult?.selectedModelInfo && (
          <div className="grid sm:grid-cols-4 gap-2 pt-2 border-t border-current/15 text-[11px]">
            <div>
              <span className="opacity-75 block">Model</span>
              <span className="font-mono font-semibold">{testResult.selectedModelInfo.name}</span>
            </div>
            <div>
              <span className="opacity-75 block">Family</span>
              <span className="font-mono">{testResult.selectedModelInfo.family || '—'}</span>
            </div>
            <div>
              <span className="opacity-75 block">Parameters</span>
              <span className="font-mono">{testResult.selectedModelInfo.parameterSize || '—'}</span>
            </div>
            <div>
              <span className="opacity-75 block">Size / Quant</span>
              <span className="font-mono">
                {formatBytesCompact(testResult.selectedModelInfo.sizeBytes)}
                {testResult.selectedModelInfo.quantizationLevel ? ` · ${testResult.selectedModelInfo.quantizationLevel}` : ''}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Honest Runtime Boundary Disclosure */}
      <div className="rounded-md bg-slate-50 border border-slate-200 px-4 py-3 text-xs text-slate-600 space-y-1">
        <p className="font-semibold text-slate-800">Groq Backend, Cloud Preview & Local Ollama Execution</p>
        <p className="leading-relaxed">
          {serverStatus?.isCloudRuntime
            ? 'You are running inside Google AI Studio cloud preview. Groq (openai/gpt-oss-20b) is configured as the primary backend AI provider using your server-side GROQ_API_KEY secret. Cloud preview never attempts to connect to your personal computer’s localhost:11434.'
            : 'Groq (openai/gpt-oss-20b) is configured as the primary backend provider via server-side GROQ_API_KEY. When running ResearchX AI locally alongside Ollama, you can also switch to Ollama (OLLAMA_BASE_URL=http://127.0.0.1:11434) with no paid API key required.'}
        </p>
      </div>
    </div>
  );
}
