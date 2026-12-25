import type {
  AuthHeaderMode,
  CooldownListResponse,
  DocumentAnalysisResponse,
  DocumentAnalyzeRequest,
  DocumentDetailResponse,
  DocumentListResponse,
  DocumentSummaryResponse,
  DocumentUploadMetadata,
  ErrorResponse,
  JobListResponse,
  JobStatusResponse,
  LLMOverrideConfig,
  ValidationDetailItem,
  WhoAmIResponse,
} from '../types/api';

export interface AuthCredentials {
  apiKey: string;
  mode: AuthHeaderMode;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown | null;
  readonly requestId: string | null;
  readonly validationErrors: ValidationDetailItem[];

  constructor(params: {
    status: number;
    code: string;
    message: string;
    details?: unknown | null;
    requestId?: string | null;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.status = params.status;
    this.code = params.code;
    this.details = params.details ?? null;
    this.requestId = params.requestId ?? null;
    this.validationErrors = Array.isArray(params.details)
      ? params.details.filter(isValidationDetailItem)
      : [];
  }
}

function isValidationDetailItem(item: unknown): item is ValidationDetailItem {
  if (!item || typeof item !== 'object') {
    return false;
  }
  const candidate = item as Record<string, unknown>;
  return Array.isArray(candidate.loc) && typeof candidate.msg === 'string';
}

/**
 * Build mutually exclusive authentication headers.
 * Backend rejects requests containing conflicting X-API-Key and Authorization headers.
 */
export function buildAuthHeaders(credentials: AuthCredentials): Record<string, string> {
  const trimmed = credentials.apiKey.trim();
  if (!trimmed) {
    return {};
  }
  if (credentials.mode === 'bearer') {
    return { Authorization: `Bearer ${trimmed}` };
  }
  if (credentials.mode === 'x-api-key') {
    return { 'X-API-Key': trimmed };
  }
  return { 'X-Workspace-Key': trimmed };
}

export function buildLLMOverrideHeaders(llm?: LLMOverrideConfig | null): Record<string, string> {
  if (!llm || llm.presetId === 'unconfigured' || llm.presetId === 'server_default') {
    return {};
  }
  const trimmedKey = llm.apiKey.trim();
  if (!trimmedKey && llm.provider !== 'ollama') {
    return {};
  }
  const headers: Record<string, string> = {
    'X-LLM-Provider': llm.provider,
  };
  if (trimmedKey) {
    headers['X-LLM-API-Key'] = trimmedKey;
  }
  if (llm.baseUrl.trim()) {
    headers['X-LLM-Base-URL'] = llm.baseUrl.trim();
  }
  if (llm.model.trim()) {
    headers['X-LLM-Model'] = llm.model.trim();
  }
  return headers;
}

export function parseApiErrorPayload(
  status: number,
  rawBody: string,
  headerRequestId: string | null = null,
): ApiError {
  if (rawBody) {
    try {
      const parsed = JSON.parse(rawBody) as Partial<ErrorResponse>;
      if (parsed && typeof parsed === 'object' && parsed.error && typeof parsed.error === 'object') {
        const err = parsed.error;
        return new ApiError({
          status,
          code: typeof err.code === 'string' ? err.code : `http_${status}`,
          message: typeof err.message === 'string' ? err.message : `Request failed (${status})`,
          details: err.details ?? null,
          requestId: typeof err.request_id === 'string' ? err.request_id : headerRequestId,
        });
      }
    } catch {
      // Fallback to plain-text message below
    }
  }

  return new ApiError({
    status,
    code: `http_${status}`,
    message: rawBody.trim() || `Request failed with HTTP ${status}`,
    details: null,
    requestId: headerRequestId,
  });
}

async function requestJson<T>(
  url: string,
  credentials: AuthCredentials,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  const authHeaders = buildAuthHeaders(credentials);
  for (const [key, val] of Object.entries(authHeaders)) {
    headers.set(key, val);
  }
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(url, { ...init, headers });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiError({
      status: 0,
      code: 'network_error',
      message: err instanceof Error ? err.message : 'Network error reaching backend API.',
    });
  }

  const headerReqId = response.headers.get('X-Request-ID');
  if (!response.ok) {
    const rawBody = await response.text().catch(() => '');
    throw parseApiErrorPayload(response.status, rawBody, headerReqId);
  }

  return (await response.json()) as T;
}

export async function fetchWhoAmI(
  credentials: AuthCredentials,
  signal?: AbortSignal,
): Promise<WhoAmIResponse> {
  return requestJson<WhoAmIResponse>('/api/v1/auth/whoami', credentials, {
    method: 'GET',
    signal,
  });
}

export async function listDocuments(
  credentials: AuthCredentials,
  params: { limit?: number; offset?: number } = {},
  signal?: AbortSignal,
): Promise<DocumentListResponse> {
  const limit = params.limit ?? 20;
  const offset = params.offset ?? 0;
  const search = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  return requestJson<DocumentListResponse>(`/api/v1/documents?${search.toString()}`, credentials, {
    method: 'GET',
    signal,
  });
}

export async function getDocument(
  credentials: AuthCredentials,
  documentId: string,
  signal?: AbortSignal,
): Promise<DocumentDetailResponse> {
  return requestJson<DocumentDetailResponse>(
    `/api/v1/documents/${encodeURIComponent(documentId)}`,
    credentials,
    {
      method: 'GET',
      signal,
    },
  );
}

export async function analyzeDocument(
  credentials: AuthCredentials,
  documentId: string,
  payload: DocumentAnalyzeRequest,
  signal?: AbortSignal,
  llmOverride?: LLMOverrideConfig | null,
): Promise<DocumentAnalysisResponse> {
  return requestJson<DocumentAnalysisResponse>(
    `/api/v1/documents/${encodeURIComponent(documentId)}/analyze`,
    credentials,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildLLMOverrideHeaders(llmOverride),
      },
      body: JSON.stringify(payload),
      signal,
    },
  );
}

export async function fetchCooldowns(
  credentials: AuthCredentials,
  signal?: AbortSignal,
): Promise<CooldownListResponse> {
  return requestJson<CooldownListResponse>('/api/v1/ai/cooldowns', credentials, {
    method: 'GET',
    signal,
  });
}

export async function listJobs(
  credentials: AuthCredentials,
  params: { limit?: number; offset?: number } = {},
  signal?: AbortSignal,
): Promise<JobListResponse> {
  const limit = params.limit ?? 20;
  const offset = params.offset ?? 0;
  const search = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  return requestJson<JobListResponse>(`/api/v1/jobs?${search.toString()}`, credentials, {
    method: 'GET',
    signal,
  });
}

export async function getJobStatus(
  credentials: AuthCredentials,
  jobId: string,
  signal?: AbortSignal,
): Promise<JobStatusResponse> {
  return requestJson<JobStatusResponse>(
    `/api/v1/jobs/${encodeURIComponent(jobId)}`,
    credentials,
    {
      method: 'GET',
      signal,
    },
  );
}

function normalizeUploadFileMime(file: File): File {
  const existingType = (file.type ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (existingType && existingType !== 'application/octet-stream') {
    return file;
  }
  const lowerName = file.name.toLowerCase();
  const inferred = lowerName.endsWith('.md')
    ? 'text/markdown'
    : lowerName.endsWith('.txt')
      ? 'text/plain'
      : lowerName.endsWith('.pdf')
        ? 'application/pdf'
        : '';
  if (!inferred) {
    return file;
  }
  return new File([file], file.name, {
    type: inferred,
    lastModified: file.lastModified,
  });
}

export function uploadDocument(
  credentials: AuthCredentials,
  file: File,
  metadata: DocumentUploadMetadata | null,
  options: {
    onProgress?: (percent: number | null) => void;
    signal?: AbortSignal;
  } = {},
): Promise<DocumentSummaryResponse> {
  const { onProgress, signal } = options;

  return new Promise<DocumentSummaryResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/v1/documents/upload', true);
    xhr.responseType = 'text';

    const authHeaders = buildAuthHeaders(credentials);
    for (const [key, val] of Object.entries(authHeaders)) {
      xhr.setRequestHeader(key, val);
    }
    xhr.setRequestHeader('Accept', 'application/json');

    const handleAbort = () => {
      xhr.abort();
    };

    if (signal) {
      if (signal.aborted) {
        reject(new DOMException('Upload aborted', 'AbortError'));
        return;
      }
      signal.addEventListener('abort', handleAbort, { once: true });
    }

    const cleanup = () => {
      if (signal) {
        signal.removeEventListener('abort', handleAbort);
      }
    };

    xhr.upload.onprogress = (event) => {
      if (!onProgress) {
        return;
      }
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      } else {
        onProgress(null);
      }
    };

    xhr.onload = () => {
      cleanup();
      const headerReqId = xhr.getResponseHeader('X-Request-ID');
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText) as DocumentSummaryResponse;
          onProgress?.(100);
          resolve(parsed);
        } catch {
          reject(
            new ApiError({
              status: xhr.status,
              code: 'invalid_json_response',
              message: 'Server returned malformed JSON after upload.',
              requestId: headerReqId,
            }),
          );
        }
        return;
      }
      reject(parseApiErrorPayload(xhr.status, xhr.responseText ?? '', headerReqId));
    };

    xhr.onerror = () => {
      cleanup();
      reject(
        new ApiError({
          status: 0,
          code: 'network_error',
          message: 'Network error occurred while uploading the document.',
        }),
      );
    };

    xhr.onabort = () => {
      cleanup();
      reject(new DOMException('Upload aborted', 'AbortError'));
    };

    const normalizedFile = normalizeUploadFileMime(file);
    const formData = new FormData();
    formData.append('file', normalizedFile, file.name);
    if (metadata !== null) {
      formData.append('metadata', JSON.stringify(metadata));
    }
    xhr.send(formData);
  });
}
