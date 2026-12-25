import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CURATED_GEMINI_MODELS,
  CURATED_GROQ_MODELS,
  CURATED_MISTRAL_MODELS,
  CURATED_OPENROUTER_FREE_MODELS,
  detectPresetFromApiKey,
  fetchProviderModelCatalog,
  type CatalogModel,
  type KeyValidationState,
} from '../api/modelCatalog';
import type { CooldownSnapshot, LLMOverrideConfig, LLMProvider, LLMTargetSpec } from '../types/api';

const SESSION_LLM_STORAGE = 'folio_session_llm_config';

export interface LLMPreset {
  id: string;
  label: string;
  provider: LLMProvider;
  defaultBaseUrl: string;
  defaultModel: string;
  requiresKey: boolean;
  keyPlaceholder: string;
  helperNote: string;
  supportsLiveModelCatalog?: boolean;
}

export const LLM_PRESETS: readonly LLMPreset[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter (Free Models)',
    provider: 'openrouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'auto',
    requiresKey: true,
    keyPlaceholder: 'sk-or-v1-...',
    helperNote: 'Auto-detects sk-or- keys, fetches live :free text models, and rotates on 429/503.',
    supportsLiveModelCatalog: true,
  },
  {
    id: 'groq',
    label: 'Groq (Free Tier)',
    provider: 'groq',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'auto',
    requiresKey: true,
    keyPlaceholder: 'gsk_...',
    helperNote: 'Auto-detects gsk_ keys, verifies against Groq /models, and filters chat models.',
    supportsLiveModelCatalog: true,
  },
  {
    id: 'gemini',
    label: 'Google Gemini (Free Tier)',
    provider: 'gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'auto',
    requiresKey: true,
    keyPlaceholder: 'AIza...',
    helperNote: 'Auto-detects AIza keys and loads live generateContent chat models.',
    supportsLiveModelCatalog: true,
  },
  {
    id: 'openai',
    label: 'OpenAI',
    provider: 'openai_compatible',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: true,
    keyPlaceholder: 'sk-...',
    helperNote: 'Paste your OpenAI API key.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    provider: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-haiku-latest',
    requiresKey: true,
    keyPlaceholder: 'sk-ant-...',
    helperNote: 'Paste your Anthropic API key.',
  },
  {
    id: 'mistral',
    label: 'Mistral (Free Tier)',
    provider: 'mistral',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'auto',
    requiresKey: true,
    keyPlaceholder: 'Mistral API key',
    helperNote: 'Verifies key against Mistral /models and lists accessible chat models.',
    supportsLiveModelCatalog: true,
  },
  {
    id: 'ollama',
    label: 'Ollama (Local)',
    provider: 'ollama',
    defaultBaseUrl: 'http://localhost:11434/v1',
    defaultModel: 'auto',
    requiresKey: false,
    keyPlaceholder: 'Optional for local Ollama',
    helperNote: 'Connects to local Ollama at http://localhost:11434/v1 without an API key.',
  },
  {
    id: 'custom',
    label: 'Custom LLM Provider',
    provider: 'openai_compatible',
    defaultBaseUrl: '',
    defaultModel: 'auto',
    requiresKey: true,
    keyPlaceholder: 'Paste provider API key',
    helperNote: 'Specify protocol, Base URL, optional Model ID, and API key.',
  },
];

export const DEFAULT_LLM_CONFIG: LLMOverrideConfig = {
  presetId: 'unconfigured',
  provider: 'mock',
  baseUrl: '',
  model: 'auto',
  apiKey: '',
  fallbackChain: [],
};

export function getCuratedFallbackModels(presetId: string): CatalogModel[] {
  if (presetId === 'openrouter') return [...CURATED_OPENROUTER_FREE_MODELS];
  if (presetId === 'groq') return [...CURATED_GROQ_MODELS];
  if (presetId === 'gemini') return [...CURATED_GEMINI_MODELS];
  if (presetId === 'mistral') return [...CURATED_MISTRAL_MODELS];
  return [];
}

export function buildFallbackChainFromModels(
  provider: LLMProvider,
  models: readonly CatalogModel[],
  excludeModel?: string,
): LLMTargetSpec[] {
  return models
    .filter((m) => m.id !== excludeModel)
    .slice(0, 10)
    .map((m) => ({
      provider,
      model: m.id,
    }));
}

export function enforceOpenRouterFreeModel(rawModel: string): string {
  const trimmed = rawModel.trim();
  if (
    !trimmed ||
    trimmed.toLowerCase() === 'auto' ||
    trimmed === 'openrouter/free' ||
    trimmed.endsWith(':free')
  ) {
    return trimmed || 'auto';
  }
  return `${trimmed}:free`;
}

export function normalizeLLMConfig(raw: LLMOverrideConfig): LLMOverrideConfig {
  if (raw.presetId === 'unconfigured') {
    return DEFAULT_LLM_CONFIG;
  }
  const preset = LLM_PRESETS.find((p) => p.id === raw.presetId);
  const looksLikeOpenRouter =
    raw.presetId === 'openrouter' ||
    raw.provider === 'openrouter' ||
    raw.baseUrl.toLowerCase().includes('openrouter.ai') ||
    raw.apiKey.trim().startsWith('sk-or-');

  const provider: LLMProvider =
    preset && raw.presetId !== 'custom'
      ? preset.provider
      : looksLikeOpenRouter
        ? 'openrouter'
        : raw.provider;
  const isOpenRouter = provider === 'openrouter';

  const resolvedModel = isOpenRouter
    ? enforceOpenRouterFreeModel(raw.model || 'auto')
    : raw.model.trim() || preset?.defaultModel || 'auto';

  return {
    presetId: raw.presetId,
    provider,
    baseUrl:
      raw.baseUrl.trim() ||
      (isOpenRouter ? 'https://openrouter.ai/api/v1' : preset?.defaultBaseUrl ?? ''),
    model: resolvedModel,
    apiKey: raw.apiKey.trim(),
    fallbackChain: Array.isArray(raw.fallbackChain) ? raw.fallbackChain.slice(0, 10) : [],
  };
}

function loadStoredConfig(): LLMOverrideConfig {
  try {
    const raw = window.sessionStorage.getItem(SESSION_LLM_STORAGE);
    if (!raw) {
      return DEFAULT_LLM_CONFIG;
    }
    const parsed = JSON.parse(raw) as Partial<LLMOverrideConfig>;
    if (!parsed || typeof parsed !== 'object') {
      return DEFAULT_LLM_CONFIG;
    }
    return normalizeLLMConfig({
      presetId: typeof parsed.presetId === 'string' ? parsed.presetId : 'unconfigured',
      provider:
        parsed.provider === 'openrouter' ||
        parsed.provider === 'groq' ||
        parsed.provider === 'gemini' ||
        parsed.provider === 'mistral' ||
        parsed.provider === 'ollama' ||
        parsed.provider === 'openai_compatible' ||
        parsed.provider === 'anthropic' ||
        parsed.provider === 'mock'
          ? parsed.provider
          : 'mock',
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : '',
      model: typeof parsed.model === 'string' ? parsed.model : 'auto',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      fallbackChain: Array.isArray(parsed.fallbackChain) ? parsed.fallbackChain : [],
    });
  } catch {
    return DEFAULT_LLM_CONFIG;
  }
}

function saveStoredConfig(cfg: LLMOverrideConfig): void {
  try {
    if (cfg.presetId === 'unconfigured') {
      window.sessionStorage.removeItem(SESSION_LLM_STORAGE);
    } else {
      window.sessionStorage.setItem(SESSION_LLM_STORAGE, JSON.stringify(cfg));
    }
  } catch {
    // Ignore storage restrictions
  }
}

export interface LLMConfigState {
  config: LLMOverrideConfig;
  isConfigured: boolean;
  activeLabel: string;
  catalogModels: CatalogModel[];
  catalogSource: 'live' | 'curated';
  isLoadingCatalog: boolean;
  keyValidation: KeyValidationState;
  validationMessage: string | null;
  cooldowns: CooldownSnapshot[];
  saveConfig: (next: LLMOverrideConfig) => void;
  clearConfig: () => void;
  primeCatalogFor: (presetId: string) => void;
  syncCatalogFor: (
    presetId: string,
    apiKey: string,
    options?: {
      autoActivate?: boolean;
      preferredModel?: string;
      providerOverride?: LLMProvider;
      baseUrl?: string;
    },
  ) => Promise<CatalogModel[]>;
  setCooldowns: (next: CooldownSnapshot[]) => void;
}

export function useLLMConfig(): LLMConfigState {
  const [config, setConfig] = useState<LLMOverrideConfig>(loadStoredConfig);
  const [catalogModels, setCatalogModels] = useState<CatalogModel[]>(() =>
    getCuratedFallbackModels(loadStoredConfig().presetId),
  );
  const [catalogSource, setCatalogSource] = useState<'live' | 'curated'>('curated');
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [keyValidation, setKeyValidation] = useState<KeyValidationState>('idle');
  const [validationMessage, setValidationMessage] = useState<string | null>(null);
  const [cooldowns, setCooldownsState] = useState<CooldownSnapshot[]>([]);

  const catalogAbortRef = useRef<AbortController | null>(null);

  const saveConfig = useCallback((next: LLMOverrideConfig) => {
    const normalized = normalizeLLMConfig(next);
    setConfig(normalized);
    saveStoredConfig(normalized);
  }, []);

  const clearConfig = useCallback(() => {
    catalogAbortRef.current?.abort();
    catalogAbortRef.current = null;
    setConfig(DEFAULT_LLM_CONFIG);
    setCatalogModels([]);
    setCatalogSource('curated');
    setKeyValidation('idle');
    setValidationMessage(null);
    saveStoredConfig(DEFAULT_LLM_CONFIG);
  }, []);

  const primeCatalogFor = useCallback((presetId: string) => {
    const curated = getCuratedFallbackModels(presetId);
    setCatalogModels(curated);
    setCatalogSource('curated');
  }, []);

  const syncCatalogFor = useCallback(
    async (
      presetId: string,
      apiKey: string,
      options: {
        autoActivate?: boolean;
        preferredModel?: string;
        providerOverride?: LLMProvider;
        baseUrl?: string;
      } = {},
    ): Promise<CatalogModel[]> => {
      const preset = LLM_PRESETS.find((p) => p.id === presetId);
      if (!preset || !preset.supportsLiveModelCatalog) {
        const curated = getCuratedFallbackModels(presetId);
        setCatalogModels(curated);
        setCatalogSource('curated');
        setKeyValidation(apiKey.trim() ? 'idle' : 'idle');
        setValidationMessage(null);
        return curated;
      }

      catalogAbortRef.current?.abort();
      const controller = new AbortController();
      catalogAbortRef.current = controller;

      setIsLoadingCatalog(true);
      if (apiKey.trim()) {
        setKeyValidation('checking');
        setValidationMessage('Verifying key & loading live free models…');
      }

      try {
        const result = await fetchProviderModelCatalog(presetId, apiKey, controller.signal);
        if (catalogAbortRef.current !== controller || !result) {
          return getCuratedFallbackModels(presetId);
        }
        setCatalogModels(result.models);
        setCatalogSource(result.source);
        setKeyValidation(result.validation);
        setValidationMessage(result.message);

        if (options.autoActivate && result.validation !== 'invalid') {
          const provider = options.providerOverride ?? preset.provider;
          const activeModel = options.preferredModel?.trim() || 'auto';
          const fallbackChain = buildFallbackChainFromModels(
            provider,
            result.models,
            activeModel === 'auto' ? undefined : activeModel,
          );
          saveConfig({
            presetId,
            provider,
            baseUrl: options.baseUrl ?? preset.defaultBaseUrl,
            model: activeModel,
            apiKey,
            fallbackChain,
          });
        }
        return result.models;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return [];
        }
        const curated = getCuratedFallbackModels(presetId);
        setCatalogModels(curated);
        setCatalogSource('curated');
        setKeyValidation('offline_fallback');
        setValidationMessage('Catalog unreachable; using curated free models.');
        return curated;
      } finally {
        if (catalogAbortRef.current === controller) {
          setIsLoadingCatalog(false);
        }
      }
    },
    [saveConfig],
  );

  // If sessionStorage already held an active live-catalog preset on mount, fetch its catalog
  useEffect(() => {
    if (
      config.presetId === 'openrouter' ||
      (config.apiKey &&
        (config.presetId === 'groq' ||
          config.presetId === 'gemini' ||
          config.presetId === 'mistral'))
    ) {
      void syncCatalogFor(config.presetId, config.apiKey, { autoActivate: false });
    }
    return () => {
      catalogAbortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tick active cooldown countdowns every 1s
  useEffect(() => {
    if (cooldowns.length === 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setCooldownsState((prev) =>
        prev
          .map((item) => ({
            ...item,
            remaining_seconds: Math.max(0, Number((item.remaining_seconds - 1).toFixed(1))),
          }))
          .filter((item) => item.remaining_seconds > 0),
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldowns.length]);

  const setCooldowns = useCallback((next: CooldownSnapshot[]) => {
    setCooldownsState(next.filter((c) => c.remaining_seconds > 0));
  }, []);

  const isConfigured =
    config.presetId !== 'unconfigured' &&
    (Boolean(config.apiKey.trim()) || config.provider === 'ollama');

  const preset = LLM_PRESETS.find((p) => p.id === config.presetId);
  const activeLabel = !isConfigured
    ? 'Select LLM & API Key'
    : `${preset?.label ?? config.provider}${
        config.model === 'auto' ? ' · Auto' : config.model ? ` · ${config.model}` : ''
      }`;

  return {
    config,
    isConfigured,
    activeLabel,
    catalogModels,
    catalogSource,
    isLoadingCatalog,
    keyValidation,
    validationMessage,
    cooldowns,
    saveConfig,
    clearConfig,
    primeCatalogFor,
    syncCatalogFor,
    setCooldowns,
  };
}

export { detectPresetFromApiKey };
