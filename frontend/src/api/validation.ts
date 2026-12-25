import type {
  AnalysisOptions,
  AnalysisTask,
  ChunkingConfig,
  DocumentAnalyzeRequest,
  DocumentClassification,
  DocumentUploadMetadata,
  LLMOverrideConfig,
  LLMRuntimeConfig,
} from '../types/api';

export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MiB (matches backend settings.max_file_size_bytes)
export const ALLOWED_EXTENSIONS = ['.txt', '.md', '.pdf'] as const;
export const LANGUAGE_CODE_RE = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,2}$/;

const EXTENSION_MIME_MAP: Record<string, ReadonlySet<string>> = {
  '.txt': new Set(['text/plain']),
  '.md': new Set(['text/plain', 'text/markdown', 'text/x-markdown']),
  '.pdf': new Set(['application/pdf']),
};

export interface FileValidationResult {
  valid: boolean;
  extension: string;
  error: string | null;
}

export function validateUploadFile(file: File): FileValidationResult {
  const rawName = file.name ?? '';
  if (!rawName || Array.from(rawName).some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)) {
    return {
      valid: false,
      extension: '',
      error: 'Filename is missing or contains invalid control characters.',
    };
  }

  const normalizedName = rawName.replace(/\\/g, '/').split('/').pop()?.trim() ?? '';
  if (!normalizedName || normalizedName === '.' || normalizedName === '..' || normalizedName.startsWith('.')) {
    return {
      valid: false,
      extension: '',
      error: 'Uploaded file must have a valid non-hidden filename.',
    };
  }

  if (normalizedName.length > 255) {
    return {
      valid: false,
      extension: '',
      error: 'Filename exceeds the 255-character limit.',
    };
  }

  const dotIdx = normalizedName.lastIndexOf('.');
  const extension = dotIdx >= 0 ? normalizedName.slice(dotIdx).toLowerCase() : '';
  if (!extension) {
    return {
      valid: false,
      extension: '',
      error: 'Uploaded file must include a file extension (.txt, .md, or .pdf).',
    };
  }

  if (!(ALLOWED_EXTENSIONS as readonly string[]).includes(extension)) {
    return {
      valid: false,
      extension,
      error: `Unsupported extension '${extension}'. Allowed types: ${ALLOWED_EXTENSIONS.join(', ')}.`,
    };
  }

  const mime = (file.type ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const allowedMimes = EXTENSION_MIME_MAP[extension];
  if (mime && mime !== 'application/octet-stream' && allowedMimes && !allowedMimes.has(mime)) {
    return {
      valid: false,
      extension,
      error: `File MIME type '${mime}' does not match '${extension}'.`,
    };
  }

  if (file.size <= 0) {
    return {
      valid: false,
      extension,
      error: 'Uploaded file is empty (0 bytes).',
    };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    const sizeMiB = (file.size / (1024 * 1024)).toFixed(2);
    return {
      valid: false,
      extension,
      error: `File size (${sizeMiB} MiB) exceeds the 5.00 MiB upload limit.`,
    };
  }

  return { valid: true, extension, error: null };
}

export interface UploadMetadataDraft {
  title: string;
  author: string;
  tags: string[];
  classification: DocumentClassification;
  task: AnalysisTask;
  language: string;
  maxOutputTokens: number;
  temperature: number;
  chunkSize: number;
  chunkOverlap: number;
  customInstructions: string;
}

export const DEFAULT_UPLOAD_METADATA_DRAFT: UploadMetadataDraft = {
  title: '',
  author: '',
  tags: [],
  classification: 'internal',
  task: 'summarize',
  language: 'en',
  maxOutputTokens: 512,
  temperature: 0.2,
  chunkSize: 1000,
  chunkOverlap: 150,
  customInstructions: '',
};

export function normalizeTagList(rawTags: string[]): { tags: string[]; error: string | null } {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const raw of rawTags) {
    const cleaned = raw.trim().toLowerCase();
    if (!cleaned) {
      continue;
    }
    if (cleaned.length > 40) {
      return { tags: normalized, error: `Tag '${cleaned.slice(0, 20)}…' exceeds 40 characters.` };
    }
    if (!seen.has(cleaned)) {
      seen.add(cleaned);
      normalized.push(cleaned);
    }
  }
  if (normalized.length > 20) {
    return { tags: normalized.slice(0, 20), error: 'At most 20 tags are allowed.' };
  }
  return { tags: normalized, error: null };
}

export function validateChunkingConfig(chunkSize: number, chunkOverlap: number): string | null {
  if (!Number.isInteger(chunkSize) || chunkSize < 100 || chunkSize > 8000) {
    return 'chunk_size must be an integer between 100 and 8000.';
  }
  if (!Number.isInteger(chunkOverlap) || chunkOverlap < 0 || chunkOverlap > 2000) {
    return 'chunk_overlap must be an integer between 0 and 2000.';
  }
  const maxOverlap = Math.floor(chunkSize / 2);
  if (chunkOverlap > maxOverlap) {
    return `chunk_overlap (${chunkOverlap}) must be at most half of chunk_size (${maxOverlap}).`;
  }
  return null;
}

export function validateAnalysisOptions(opts: {
  language: string;
  maxOutputTokens: number;
  temperature: number;
  chunkSize: number;
  chunkOverlap: number;
  customInstructions: string;
}): string | null {
  const lang = opts.language.trim();
  if (lang.length < 2 || lang.length > 24 || !LANGUAGE_CODE_RE.test(lang)) {
    return "Language must be a valid BCP-47 tag (e.g. 'en', 'en-US', 'zh-Hans-CN').";
  }
  if (!Number.isInteger(opts.maxOutputTokens) || opts.maxOutputTokens < 32 || opts.maxOutputTokens > 4096) {
    return 'max_output_tokens must be an integer between 32 and 4096.';
  }
  if (Number.isNaN(opts.temperature) || opts.temperature < 0 || opts.temperature > 1) {
    return 'temperature must be between 0.0 and 1.0.';
  }
  if (opts.customInstructions.trim().length > 1000) {
    return 'custom_instructions must be at most 1000 characters.';
  }
  return validateChunkingConfig(opts.chunkSize, opts.chunkOverlap);
}

export function buildStrictChunkingConfig(chunkSize: number, chunkOverlap: number): ChunkingConfig {
  return {
    chunk_size: Math.round(chunkSize),
    chunk_overlap: Math.round(chunkOverlap),
  };
}

export function buildStrictAnalysisOptions(draft: {
  task: AnalysisTask;
  language: string;
  maxOutputTokens: number;
  temperature: number;
  chunkSize: number;
  chunkOverlap: number;
  customInstructions: string;
}): AnalysisOptions {
  const trimmedInstructions = draft.customInstructions.trim();
  return {
    task: draft.task,
    language: draft.language.trim().toLowerCase(),
    max_output_tokens: Math.round(draft.maxOutputTokens),
    temperature: Number(draft.temperature.toFixed(2)),
    chunking: buildStrictChunkingConfig(draft.chunkSize, draft.chunkOverlap),
    custom_instructions: trimmedInstructions ? trimmedInstructions : null,
  };
}

export function buildStrictUploadMetadata(
  draft: UploadMetadataDraft,
): { payload: DocumentUploadMetadata | null; error: string | null } {
  const trimmedTitle = draft.title.trim();
  if (trimmedTitle.length > 200) {
    return { payload: null, error: 'Title must be at most 200 characters.' };
  }
  const trimmedAuthor = draft.author.trim();
  if (trimmedAuthor.length > 120) {
    return { payload: null, error: 'Author must be at most 120 characters.' };
  }

  const tagResult = normalizeTagList(draft.tags);
  if (tagResult.error) {
    return { payload: null, error: tagResult.error };
  }

  const analysisErr = validateAnalysisOptions({
    language: draft.language,
    maxOutputTokens: draft.maxOutputTokens,
    temperature: draft.temperature,
    chunkSize: draft.chunkSize,
    chunkOverlap: draft.chunkOverlap,
    customInstructions: draft.customInstructions,
  });
  if (analysisErr) {
    return { payload: null, error: analysisErr };
  }

  const payload: DocumentUploadMetadata = {
    source: {
      title: trimmedTitle ? trimmedTitle : null,
      author: trimmedAuthor ? trimmedAuthor : null,
      tags: tagResult.tags,
      classification: draft.classification,
    },
    analysis: buildStrictAnalysisOptions(draft),
  };

  return { payload, error: null };
}

export function validateFocusQuestions(questions: string[]): { cleaned: string[]; error: string | null } {
  const cleaned: string[] = [];
  for (const raw of questions) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    if (trimmed.length > 300) {
      return { cleaned, error: 'Each focus question must be at most 300 characters.' };
    }
    cleaned.push(trimmed);
  }
  if (cleaned.length > 10) {
    return { cleaned: cleaned.slice(0, 10), error: 'At most 10 focus questions are allowed.' };
  }
  return { cleaned, error: null };
}

export function buildStrictLLMRuntimeConfig(
  llm?: LLMOverrideConfig | null,
): LLMRuntimeConfig | null {
  if (!llm || llm.presetId === 'unconfigured' || llm.presetId === 'server_default') {
    return null;
  }
  const trimmedKey = llm.apiKey.trim();
  if (!trimmedKey && llm.provider !== 'ollama' && llm.provider !== 'mock') {
    return null;
  }
  const trimmedBase = llm.baseUrl.trim();
  const trimmedModel = llm.model.trim() || 'auto';

  const runtime: LLMRuntimeConfig = {
    provider: llm.provider,
    model: trimmedModel,
    api_key: trimmedKey ? trimmedKey : null,
    base_url: trimmedBase ? trimmedBase : null,
    fallback_chain: llm.fallbackChain
      .map((item) => ({
        provider: item.provider,
        model: item.model.trim(),
        base_url: item.base_url && item.base_url.trim() ? item.base_url.trim() : null,
      }))
      .filter((item) => item.model.length > 0),
  };
  return runtime;
}

export function buildStrictAnalyzeRequest(
  options: {
    task: AnalysisTask;
    language: string;
    maxOutputTokens: number;
    temperature: number;
    chunkSize: number;
    chunkOverlap: number;
    customInstructions: string;
  },
  focusQuestions: string[],
  llmOverride?: LLMOverrideConfig | null,
): { payload: DocumentAnalyzeRequest | null; error: string | null } {
  const analysisErr = validateAnalysisOptions(options);
  if (analysisErr) {
    return { payload: null, error: analysisErr };
  }

  const qResult = validateFocusQuestions(focusQuestions);
  if (qResult.error) {
    return { payload: null, error: qResult.error };
  }

  if (options.task === 'qa' && qResult.cleaned.length === 0 && !options.customInstructions.trim()) {
    return {
      payload: null,
      error: 'Enter a question in Focus Questions (or custom instructions) for Q&A analysis.',
    };
  }

  const runtimeConfig = buildStrictLLMRuntimeConfig(llmOverride);
  const payload: DocumentAnalyzeRequest = {
    analysis: buildStrictAnalysisOptions(options),
    focus_questions: qResult.cleaned,
    ...(runtimeConfig ? { llm_config: runtimeConfig } : {}),
  };

  return {
    payload,
    error: null,
  };
}
