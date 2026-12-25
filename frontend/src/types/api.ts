/**
 * Strict TypeScript contracts mirroring FastAPI Pydantic v2 schemas (`extra="forbid"`).
 * Do not attach unmodeled keys to request payloads.
 */

export type AuthHeaderMode = 'x-workspace-key' | 'x-api-key' | 'bearer';

export type AnalysisTask = 'summarize' | 'extract_entities' | 'classify' | 'qa';

export type DocumentClassification = 'public' | 'internal' | 'confidential';

export type JobStatus = 'queued' | 'processing' | 'completed' | 'failed';

export type LLMProvider =
  | 'mock'
  | 'openrouter'
  | 'groq'
  | 'gemini'
  | 'mistral'
  | 'ollama'
  | 'openai_compatible'
  | 'anthropic';

export interface LLMTargetSpec {
  provider: LLMProvider;
  model: string;
  base_url?: string | null;
}

export interface LLMRuntimeConfig {
  provider: LLMProvider;
  model: string;
  api_key?: string | null;
  base_url?: string | null;
  fallback_chain?: LLMTargetSpec[];
}

export interface LLMOverrideConfig {
  presetId: string;
  provider: LLMProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
  fallbackChain: LLMTargetSpec[];
}

export interface CooldownSnapshot {
  provider: LLMProvider;
  model: string;
  remaining_seconds: number;
  reason: string;
}

export interface CooldownListResponse {
  cooldowns: CooldownSnapshot[];
}

export interface HealthResponse {
  status: string;
  service: string;
  version: string | null;
  environment: string | null;
}

export interface WhoAmIResponse {
  key_id: string;
  scopes: string[];
}

export interface ChunkingConfig {
  chunk_size: number;
  chunk_overlap: number;
}

export interface AnalysisOptions {
  task: AnalysisTask;
  language: string;
  max_output_tokens: number;
  temperature: number;
  chunking: ChunkingConfig;
  custom_instructions: string | null;
}

export interface DocumentSourceMetadata {
  title: string | null;
  author: string | null;
  tags: string[];
  classification: DocumentClassification;
}

export interface DocumentUploadMetadata {
  source: DocumentSourceMetadata;
  analysis: AnalysisOptions;
}

export interface DocumentAnalyzeRequest {
  analysis: AnalysisOptions;
  focus_questions: string[];
  llm_config?: LLMRuntimeConfig | null;
}

export interface DocumentSummaryResponse {
  document_id: string;
  filename: string;
  extension: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  char_count: number;
  word_count: number;
  page_count: number | null;
  metadata: DocumentUploadMetadata;
  owner_key_id: string;
  indexing_job_id: string | null;
  created_at: string;
}

export interface DocumentDetailResponse extends DocumentSummaryResponse {
  extracted_text: string;
  preview_chunks: string[];
}

export interface DocumentListResponse {
  items: DocumentSummaryResponse[];
  total: number;
  limit: number;
  offset: number;
}

export interface LLMUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

export interface DocumentAnalysisResponse {
  document_id: string;
  provider: LLMProvider;
  model: string;
  task: AnalysisTask;
  language: string;
  output: string;
  usage: LLMUsage;
  processed_chunks: number;
  request_id: string | null;
  failover_occurred?: boolean;
  attempted_models?: string[];
  cooldowns?: CooldownSnapshot[];
}

export interface JobResultSummary {
  document_id: string;
  chunk_count: number;
  word_count: number;
  top_keywords: string[];
  audit_digest: string;
}

export interface JobStatusResponse {
  job_id: string;
  job_type: 'post_upload_index';
  document_id: string;
  status: JobStatus;
  triggered_by_key_id: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  result: JobResultSummary | null;
  error: string | null;
}

export interface JobListResponse {
  items: JobStatusResponse[];
  total: number;
  limit: number;
  offset: number;
}

export interface ValidationDetailItem {
  loc: Array<string | number>;
  msg: string;
  type: string;
}

export interface ErrorBody {
  code: string;
  message: string;
  details: unknown | null;
  request_id: string | null;
}

export interface ErrorResponse {
  error: ErrorBody;
}

export interface StreamMetaEvent {
  document_id: string;
  provider: LLMProvider;
  model: string;
  task: AnalysisTask;
  request_id: string | null;
  failover_occurred?: boolean;
  attempted_models?: string[];
  cooldowns?: CooldownSnapshot[];
}

export interface StreamFailoverEvent {
  from_provider: LLMProvider;
  from_model: string;
  to_provider: LLMProvider;
  to_model: string;
  reason: string;
  retry_after_seconds: number;
}

export interface StreamTokenEvent {
  index: number;
  token: string;
}

export interface StreamDoneEvent {
  document_id: string;
  total_chunks: number;
  finished: boolean;
  provider?: LLMProvider;
  model?: string;
  failover_occurred?: boolean;
  attempted_models?: string[];
  cooldowns?: CooldownSnapshot[];
}

export interface StreamErrorEvent {
  code: string;
  message: string;
  request_id: string | null;
  details?: unknown | null;
}
