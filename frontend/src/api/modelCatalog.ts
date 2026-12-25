import type { LLMProvider } from '../types/api';

export interface CatalogModel {
  id: string;
  name: string;
  contextLength: number | null;
}

export type KeyValidationState = 'idle' | 'checking' | 'valid' | 'invalid' | 'offline_fallback';

export interface CatalogFetchResult {
  models: CatalogModel[];
  source: 'live' | 'curated';
  validation: KeyValidationState;
  message: string | null;
}

export const CURATED_OPENROUTER_FREE_MODELS: readonly CatalogModel[] = [
  { id: 'openrouter/free', name: 'OpenRouter Free Router (Auto)', contextLength: 200000 },
  {
    id: 'meta-llama/llama-3.3-70b-instruct:free',
    name: 'Meta: Llama 3.3 70B Instruct (free)',
    contextLength: 131072,
  },
  {
    id: 'google/gemma-3-27b-it:free',
    name: 'Google: Gemma 3 27B IT (free)',
    contextLength: 96000,
  },
  {
    id: 'deepseek/deepseek-r1-0528:free',
    name: 'DeepSeek: R1 0528 (free)',
    contextLength: 163840,
  },
];

export const CURATED_GROQ_MODELS: readonly CatalogModel[] = [
  { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B Versatile', contextLength: 131072 },
  { id: 'llama-3.1-8b-instant', name: 'Llama 3.1 8B Instant', contextLength: 131072 },
  { id: 'gemma2-9b-it', name: 'Gemma 2 9B IT', contextLength: 8192 },
];

export const CURATED_GEMINI_MODELS: readonly CatalogModel[] = [
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', contextLength: 1048576 },
  { id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash-Lite', contextLength: 1048576 },
];

export const CURATED_MISTRAL_MODELS: readonly CatalogModel[] = [
  { id: 'mistral-small-latest', name: 'Mistral Small Latest (Free Tier)', contextLength: 32768 },
  { id: 'open-mistral-nemo', name: 'Open Mistral Nemo (Free Tier)', contextLength: 128000 },
  { id: 'ministral-8b-latest', name: 'Ministral 8B Latest', contextLength: 128000 },
  { id: 'ministral-3b-latest', name: 'Ministral 3B Latest', contextLength: 128000 },
  { id: 'codestral-latest', name: 'Codestral Latest', contextLength: 256000 },
];

export interface DetectedPresetMatch {
  presetId: string;
  provider: LLMProvider;
}

export function detectPresetFromApiKey(rawKey: string): DetectedPresetMatch | null {
  const key = rawKey.trim();
  if (!key) {
    return null;
  }
  if (key.startsWith('gsk_')) {
    return { presetId: 'groq', provider: 'groq' };
  }
  if (key.startsWith('sk-or-v1-') || key.startsWith('sk-or-')) {
    return { presetId: 'openrouter', provider: 'openrouter' };
  }
  if (key.startsWith('AIza')) {
    return { presetId: 'gemini', provider: 'gemini' };
  }
  if (key.startsWith('sk-ant-')) {
    return { presetId: 'anthropic', provider: 'anthropic' };
  }
  if (key.startsWith('sk-')) {
    return { presetId: 'openai', provider: 'openai_compatible' };
  }
  return null;
}

interface OpenRouterRawModel {
  id?: unknown;
  name?: unknown;
  context_length?: unknown;
  architecture?: {
    output_modalities?: unknown;
  };
  pricing?: {
    prompt?: unknown;
    completion?: unknown;
  };
}

export function isFreeOpenRouterModel(raw: OpenRouterRawModel): boolean {
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id) {
    return false;
  }
  const outputMods = raw.architecture?.output_modalities;
  if (Array.isArray(outputMods) && outputMods.length > 0 && !outputMods.includes('text')) {
    return false;
  }
  if (id === 'openrouter/free') {
    return true;
  }
  if (!id.endsWith(':free')) {
    return false;
  }
  const prompt = raw.pricing?.prompt;
  const completion = raw.pricing?.completion;
  if (prompt === undefined && completion === undefined) {
    return true;
  }
  return (prompt === '0' || prompt === 0) && (completion === '0' || completion === 0);
}

const GROQ_EXCLUDED_PATTERNS = ['whisper', 'tts', 'playai', 'guard', 'embed', 'orpheus'];

export function isGroqChatModel(raw: { id?: unknown; active?: unknown }): boolean {
  const id = typeof raw.id === 'string' ? raw.id.trim().toLowerCase() : '';
  if (!id || raw.active === false) {
    return false;
  }
  return !GROQ_EXCLUDED_PATTERNS.some((pat) => id.includes(pat));
}

const GEMINI_EXCLUDED_PATTERNS = [
  'embedding',
  'imagen',
  'veo',
  'tts',
  'audio',
  'robotics',
  'aqa',
  'bisheng',
];

export function isGeminiChatModel(raw: {
  name?: unknown;
  supportedGenerationMethods?: unknown;
}): boolean {
  const name = typeof raw.name === 'string' ? raw.name.trim().toLowerCase() : '';
  if (!name) {
    return false;
  }
  const methods = Array.isArray(raw.supportedGenerationMethods)
    ? raw.supportedGenerationMethods
    : [];
  if (!methods.includes('generateContent')) {
    return false;
  }
  return !GEMINI_EXCLUDED_PATTERNS.some((pat) => name.includes(pat));
}

function priorityScore(id: string): number {
  const lower = id.toLowerCase();
  if (lower === 'openrouter/free') return 0;
  if (lower.includes('70b') || lower.includes('r1') || lower.includes('2.5-flash') && !lower.includes('lite')) {
    return 1;
  }
  if (lower.includes('31b') || lower.includes('27b') || lower.includes('26b') || lower.includes('24b') || lower.includes('2.5-pro')) {
    return 2;
  }
  if (lower.includes('8b') || lower.includes('9b') || lower.includes('lite') || lower.includes('small')) {
    return 3;
  }
  return 4;
}

function sortByPriority(models: CatalogModel[]): CatalogModel[] {
  return [...models].sort((a, b) => {
    const diff = priorityScore(a.id) - priorityScore(b.id);
    if (diff !== 0) {
      return diff;
    }
    return a.name.localeCompare(b.name);
  });
}

export async function fetchOpenRouterFreeModels(
  signal?: AbortSignal,
  apiKey?: string,
): Promise<CatalogFetchResult> {
  const trimmedKey = apiKey?.trim() ?? '';
  let validation: KeyValidationState = trimmedKey ? 'checking' : 'idle';
  let validationMsg: string | null = null;

  if (trimmedKey) {
    try {
      const authRes = await fetch('https://openrouter.ai/api/v1/auth/key', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${trimmedKey}`,
          Accept: 'application/json',
        },
        signal,
      });
      if (authRes.status === 401 || authRes.status === 403) {
        validation = 'invalid';
        validationMsg = `OpenRouter rejected this API key (HTTP ${authRes.status}).`;
      } else if (authRes.ok) {
        validation = 'valid';
      } else {
        validation = 'offline_fallback';
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      validation = 'offline_fallback';
    }
  }

  try {
    const response = await fetch('https://openrouter.ai/api/v1/models', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!response.ok) {
      return {
        models: [...CURATED_OPENROUTER_FREE_MODELS],
        source: 'curated',
        validation: validation === 'checking' ? 'offline_fallback' : validation,
        message: validationMsg ?? 'Using curated OpenRouter free models (catalog offline).',
      };
    }

    const body = (await response.json()) as { data?: unknown };
    if (!body || !Array.isArray(body.data)) {
      return {
        models: [...CURATED_OPENROUTER_FREE_MODELS],
        source: 'curated',
        validation: validation === 'checking' ? 'offline_fallback' : validation,
        message: validationMsg,
      };
    }

    const freeModels: CatalogModel[] = [];
    const seen = new Set<string>();
    for (const item of body.data) {
      if (!item || typeof item !== 'object') continue;
      const raw = item as OpenRouterRawModel;
      if (!isFreeOpenRouterModel(raw)) continue;
      const id = String(raw.id).trim();
      if (seen.has(id)) continue;
      seen.add(id);
      const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : id;
      const ctx =
        typeof raw.context_length === 'number' && Number.isFinite(raw.context_length)
          ? raw.context_length
          : null;
      freeModels.push({ id, name, contextLength: ctx });
    }

    if (freeModels.length === 0) {
      return {
        models: [...CURATED_OPENROUTER_FREE_MODELS],
        source: 'curated',
        validation: validation === 'checking' ? 'valid' : validation,
        message: validationMsg,
      };
    }

    return {
      models: sortByPriority(freeModels),
      source: 'live',
      validation: validation === 'checking' ? 'valid' : validation,
      message: validationMsg,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      models: [...CURATED_OPENROUTER_FREE_MODELS],
      source: 'curated',
      validation: validation === 'checking' ? 'offline_fallback' : validation,
      message: validationMsg ?? 'Using curated OpenRouter free models (network offline).',
    };
  }
}

export async function fetchGroqLiveModels(
  apiKey: string,
  signal?: AbortSignal,
): Promise<CatalogFetchResult> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return {
      models: [...CURATED_GROQ_MODELS],
      source: 'curated',
      validation: 'idle',
      message: null,
    };
  }

  try {
    const response = await fetch('https://api.groq.com/openai/v1/models', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${trimmedKey}`,
        Accept: 'application/json',
      },
      signal,
    });

    if (response.status === 401 || response.status === 403) {
      return {
        models: [...CURATED_GROQ_MODELS],
        source: 'curated',
        validation: 'invalid',
        message: `Groq rejected this API key (HTTP ${response.status}).`,
      };
    }
    if (!response.ok) {
      return {
        models: [...CURATED_GROQ_MODELS],
        source: 'curated',
        validation: 'offline_fallback',
        message: `Groq /models returned HTTP ${response.status}; using curated list.`,
      };
    }

    const body = (await response.json()) as { data?: unknown };
    const list = Array.isArray(body?.data) ? body.data : [];
    const models: CatalogModel[] = [];
    const seen = new Set<string>();

    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const raw = item as { id?: unknown; active?: unknown; context_window?: unknown };
      if (!isGroqChatModel(raw)) continue;
      const id = String(raw.id).trim();
      if (seen.has(id)) continue;
      seen.add(id);
      const ctx =
        typeof raw.context_window === 'number' && Number.isFinite(raw.context_window)
          ? raw.context_window
          : null;
      models.push({ id, name: id, contextLength: ctx });
    }

    return {
      models: models.length > 0 ? sortByPriority(models) : [...CURATED_GROQ_MODELS],
      source: models.length > 0 ? 'live' : 'curated',
      validation: 'valid',
      message: null,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      models: [...CURATED_GROQ_MODELS],
      source: 'curated',
      validation: 'offline_fallback',
      message: 'Groq /models unreachable; using curated free chat list.',
    };
  }
}

export async function fetchGeminiLiveModels(
  apiKey: string,
  signal?: AbortSignal,
): Promise<CatalogFetchResult> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return {
      models: [...CURATED_GEMINI_MODELS],
      source: 'curated',
      validation: 'idle',
      message: null,
    };
  }

  try {
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
      method: 'GET',
      headers: {
        'x-goog-api-key': trimmedKey,
        Accept: 'application/json',
      },
      signal,
    });

    if (response.status === 400 || response.status === 401 || response.status === 403) {
      return {
        models: [...CURATED_GEMINI_MODELS],
        source: 'curated',
        validation: 'invalid',
        message: `Google Gemini rejected this API key (HTTP ${response.status}).`,
      };
    }
    if (!response.ok) {
      return {
        models: [...CURATED_GEMINI_MODELS],
        source: 'curated',
        validation: 'offline_fallback',
        message: `Gemini /v1beta/models returned HTTP ${response.status}; using curated list.`,
      };
    }

    const body = (await response.json()) as { models?: unknown };
    const list = Array.isArray(body?.models) ? body.models : [];
    const models: CatalogModel[] = [];
    const seen = new Set<string>();

    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const raw = item as {
        name?: unknown;
        displayName?: unknown;
        inputTokenLimit?: unknown;
        supportedGenerationMethods?: unknown;
      };
      if (!isGeminiChatModel(raw)) continue;
      const rawName = String(raw.name).trim();
      const id = rawName.startsWith('models/') ? rawName.slice('models/'.length) : rawName;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const display =
        typeof raw.displayName === 'string' && raw.displayName.trim()
          ? raw.displayName.trim()
          : id;
      const ctx =
        typeof raw.inputTokenLimit === 'number' && Number.isFinite(raw.inputTokenLimit)
          ? raw.inputTokenLimit
          : null;
      models.push({ id, name: display, contextLength: ctx });
    }

    return {
      models: models.length > 0 ? sortByPriority(models) : [...CURATED_GEMINI_MODELS],
      source: models.length > 0 ? 'live' : 'curated',
      validation: 'valid',
      message: null,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      models: [...CURATED_GEMINI_MODELS],
      source: 'curated',
      validation: 'offline_fallback',
      message: 'Gemini /v1beta/models unreachable; using curated free chat list.',
    };
  }
}

const MISTRAL_EXCLUDED_PATTERNS = ['embed', 'ocr', 'moderation', 'voxtral', 'transcribe', 'audio'];

export function isMistralChatModel(raw: {
  id?: unknown;
  capabilities?: { completion_chat?: unknown };
}): boolean {
  const id = typeof raw.id === 'string' ? raw.id.trim().toLowerCase() : '';
  if (!id) {
    return false;
  }
  if (raw.capabilities && raw.capabilities.completion_chat === false) {
    return false;
  }
  return !MISTRAL_EXCLUDED_PATTERNS.some((pat) => id.includes(pat));
}

export async function fetchMistralLiveModels(
  apiKey: string,
  signal?: AbortSignal,
): Promise<CatalogFetchResult> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return {
      models: [...CURATED_MISTRAL_MODELS],
      source: 'curated',
      validation: 'idle',
      message: null,
    };
  }

  try {
    const response = await fetch('https://api.mistral.ai/v1/models', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${trimmedKey}`,
        Accept: 'application/json',
      },
      signal,
    });

    if (response.status === 401 || response.status === 403) {
      return {
        models: [...CURATED_MISTRAL_MODELS],
        source: 'curated',
        validation: 'invalid',
        message: `Mistral rejected this API key (HTTP ${response.status}).`,
      };
    }
    if (!response.ok) {
      return {
        models: [...CURATED_MISTRAL_MODELS],
        source: 'curated',
        validation: 'offline_fallback',
        message: `Mistral /models returned HTTP ${response.status}; using curated free-tier list.`,
      };
    }

    const body = (await response.json()) as { data?: unknown };
    const list = Array.isArray(body?.data) ? body.data : [];
    const models: CatalogModel[] = [];
    const seen = new Set<string>();

    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const raw = item as {
        id?: unknown;
        name?: unknown;
        max_context_length?: unknown;
        capabilities?: { completion_chat?: unknown };
      };
      if (!isMistralChatModel(raw)) continue;
      const id = String(raw.id).trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const display = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : id;
      const ctx =
        typeof raw.max_context_length === 'number' && Number.isFinite(raw.max_context_length)
          ? raw.max_context_length
          : null;
      models.push({ id, name: display, contextLength: ctx });
    }

    return {
      models: models.length > 0 ? sortByPriority(models) : [...CURATED_MISTRAL_MODELS],
      source: models.length > 0 ? 'live' : 'curated',
      validation: 'valid',
      message: null,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      models: [...CURATED_MISTRAL_MODELS],
      source: 'curated',
      validation: 'offline_fallback',
      message: 'Mistral /models unreachable; using curated free-tier list.',
    };
  }
}

export async function fetchProviderModelCatalog(
  presetId: string,
  apiKey: string,
  signal?: AbortSignal,
): Promise<CatalogFetchResult | null> {
  if (presetId === 'openrouter') {
    return fetchOpenRouterFreeModels(signal, apiKey);
  }
  if (presetId === 'groq') {
    return fetchGroqLiveModels(apiKey, signal);
  }
  if (presetId === 'gemini') {
    return fetchGeminiLiveModels(apiKey, signal);
  }
  if (presetId === 'mistral') {
    return fetchMistralLiveModels(apiKey, signal);
  }
  return null;
}
