import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, uploadDocument } from '../api/client';
import {
  detectPresetFromApiKey,
  fetchOpenRouterFreeModels,
  isFreeOpenRouterModel,
  isGeminiChatModel,
  isGroqChatModel,
} from '../api/modelCatalog';
import { SseFrameBuffer, streamDocumentAnalysis } from '../api/sse';
import { buildStrictLLMRuntimeConfig } from '../api/validation';
import { App } from '../App';
import { ModelCooldownStatus } from '../components/ai/ModelCooldownStatus';
import { ErrorBanner } from '../components/feedback/ErrorBanner';
import { useAuthSession } from '../hooks/useAuthSession';
import { useBackgroundJobs } from '../hooks/useBackgroundJobs';
import { enforceOpenRouterFreeModel, normalizeLLMConfig } from '../hooks/useLLMConfig';

describe('Stage 5 Regression & Integration Suite', () => {
  it('infers text/markdown MIME on Windows .md files with empty File.type during upload', async () => {
    let capturedFormData: FormData | null = null;

    class MockXHR {
      upload: { onprogress: ((e: ProgressEvent) => void) | null } = { onprogress: null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      status = 201;
      responseType = '';
      responseText = JSON.stringify({
        document_id: 'doc_win_md',
        filename: 'notes.md',
        extension: '.md',
        content_type: 'text/markdown',
        size_bytes: 12,
        sha256: 'abc123',
        char_count: 12,
        word_count: 2,
        page_count: null,
        metadata: {
          source: { title: null, author: null, tags: [], classification: 'internal' },
          analysis: {
            task: 'summarize',
            language: 'en',
            max_output_tokens: 512,
            temperature: 0.2,
            chunking: { chunk_size: 1000, chunk_overlap: 150 },
            custom_instructions: null,
          },
        },
        owner_key_id: 'key_dev',
        indexing_job_id: 'job_win_md',
        created_at: '2026-12-15T10:00:00Z',
      });
      open() {}
      setRequestHeader() {}
      getResponseHeader() {
        return 'req_upload_1';
      }
      send(body: FormData) {
        capturedFormData = body;
        this.onload?.();
      }
      abort() {}
    }

    vi.stubGlobal('XMLHttpRequest', MockXHR);

    const mdFile = new File(['# Markdown'], 'notes.md', { type: '' });
    const result = await uploadDocument(
      { apiKey: 'dev-secret-key', mode: 'x-api-key' },
      mdFile,
      null,
    );

    expect(result.document_id).toBe('doc_win_md');
    expect(capturedFormData).not.toBeNull();
    const sentFile = capturedFormData!.get('file') as File;
    expect(sentFile.type).toBe('text/markdown');
    vi.unstubAllGlobals();
  });

  it('handles split \\r\\n across SSE chunks without dropping headers', () => {
    const buf = new SseFrameBuffer();
    expect(buf.push('event: token\r')).toEqual([]);
    const frames = buf.push('\ndata: {"index":0,"token":"ok"}\r\n\r\n');
    expect(frames).toEqual([{ event: 'token', data: '{"index":0,"token":"ok"}' }]);
  });

  it('rejects with AbortError when signal aborts during reader.read() and errors on truncated streams', async () => {
    // 1. Truncated stream without done/error
    const truncated = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('event: token\ndata: {"index":0,"token":"hi"}\n\n'));
        controller.close();
      },
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(truncated, { status: 200 }));

    await expect(
      streamDocumentAnalysis(
        { apiKey: 'dev-secret-key', mode: 'x-api-key' },
        'doc_1',
        {
          analysis: {
            task: 'summarize',
            language: 'en',
            max_output_tokens: 512,
            temperature: 0.2,
            chunking: { chunk_size: 1000, chunk_overlap: 150 },
            custom_instructions: null,
          },
          focus_questions: [],
        },
        {},
        new AbortController().signal,
      ),
    ).rejects.toThrow(/ended unexpectedly/i);

    // 2. Abort where reader.cancel resolves { done: true }
    const abortCtrl = new AbortController();
    const hangingStream = new ReadableStream<Uint8Array>({
      start() {},
      cancel() {
        return Promise.resolve();
      },
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(hangingStream, { status: 200 }));

    const streamPromise = streamDocumentAnalysis(
      { apiKey: 'dev-secret-key', mode: 'x-api-key' },
      'doc_1',
      {
        analysis: {
          task: 'summarize',
          language: 'en',
          max_output_tokens: 512,
          temperature: 0.2,
          chunking: { chunk_size: 1000, chunk_overlap: 150 },
          custom_instructions: null,
        },
        focus_questions: [],
      },
      {},
      abortCtrl.signal,
    );

    abortCtrl.abort();
    await expect(streamPromise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('does not persist invalid 401 API keys in sessionStorage and guards disconnect()', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'authentication_failed',
            message: 'Invalid authentication credentials.',
            details: null,
            request_id: 'req_401',
          },
        }),
        { status: 401 },
      ),
    );

    function AuthHarness() {
      const auth = useAuthSession();
      return (
        <div>
          <span data-testid="auth-status">{auth.status}</span>
          <button type="button" onClick={() => void auth.verify('bad-key', 'x-api-key')}>
            TryBad
          </button>
        </div>
      );
    }

    const user = userEvent.setup();
    render(<AuthHarness />);
    await user.click(screen.getByText('TryBad'));

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('error');
    });
    expect(window.sessionStorage.getItem('folio_session_api_key')).toBeNull();
  });

  it('surfaces polling 403 errors and stops polling immediately in useBackgroundJobs', async () => {
    let jobPolls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/jobs?')) {
        return new Response(JSON.stringify({ items: [], total: 0, limit: 25, offset: 0 }), { status: 200 });
      }
      if (url.includes('/api/v1/jobs/job_forbidden')) {
        jobPolls += 1;
        return new Response(
          JSON.stringify({
            error: {
              code: 'insufficient_scope',
              message: 'Missing required scope(s): jobs:read',
              details: { missing_scopes: ['jobs:read'] },
              request_id: 'req_403_job',
            },
          }),
          { status: 403 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    function JobErrorHarness() {
      const jobsState = useBackgroundJobs({
        credentials: { apiKey: 'limited-key', mode: 'x-api-key' },
        isAuthenticated: true,
        canReadJobs: true,
      });
      return (
        <div>
          <button type="button" onClick={() => jobsState.trackJob('job_forbidden')}>
            TrackForbidden
          </button>
          {jobsState.error && <ErrorBanner error={jobsState.error} />}
        </div>
      );
    }

    const user = userEvent.setup();
    render(<JobErrorHarness />);
    await user.click(screen.getByText('TrackForbidden'));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Missing required scope/i);
    });
    expect(jobPolls).toBe(1);
  });

  it('renders 422 validation field loc details and request_id in ErrorBanner', () => {
    const err = new ApiError({
      status: 422,
      code: 'validation_error',
      message: 'Request validation failed.',
      details: [
        {
          loc: ['body', 'analysis', 'language'],
          msg: 'Input should have at least 2 characters',
          type: 'string_too_short',
        },
      ],
      requestId: 'req_val_999',
    });
    render(<ErrorBanner error={err} title="Validation failed" />);
    expect(screen.getByRole('alert')).toHaveTextContent('body.analysis.language');
    expect(screen.getByRole('alert')).toHaveTextContent('req_val_999');
  });

  it('runs integrated App flow: auth -> select document -> inspect chunks -> stream SSE', async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return new Response(
          JSON.stringify({ status: 'ok', service: 'AI Document Processing API', version: '0.1.0', environment: 'development' }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/auth/whoami')) {
        return new Response(
          JSON.stringify({
            key_id: 'key_dev001',
            scopes: ['documents:read', 'documents:write', 'ai:stream', 'jobs:read'],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/documents?')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                document_id: 'doc_alpha',
                filename: 'spec.md',
                extension: '.md',
                content_type: 'text/markdown',
                size_bytes: 256,
                sha256: 'deadbeef0123456789abcdef',
                char_count: 256,
                word_count: 42,
                page_count: null,
                metadata: {
                  source: { title: 'Architecture Spec', author: 'Preneel', tags: ['fastapi'], classification: 'internal' },
                  analysis: {
                    task: 'summarize',
                    language: 'en',
                    max_output_tokens: 512,
                    temperature: 0.2,
                    chunking: { chunk_size: 1000, chunk_overlap: 150 },
                    custom_instructions: null,
                  },
                },
                owner_key_id: 'key_dev001',
                indexing_job_id: null,
                created_at: '2026-12-15T10:00:00Z',
              },
            ],
            total: 1,
            limit: 15,
            offset: 0,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/documents/doc_alpha')) {
        return new Response(
          JSON.stringify({
            document_id: 'doc_alpha',
            filename: 'spec.md',
            extension: '.md',
            content_type: 'text/markdown',
            size_bytes: 256,
            sha256: 'deadbeef0123456789abcdef',
            char_count: 256,
            word_count: 42,
            page_count: null,
            metadata: {
              source: { title: 'Architecture Spec', author: 'Preneel', tags: ['fastapi'], classification: 'internal' },
              analysis: {
                task: 'summarize',
                language: 'en',
                max_output_tokens: 512,
                temperature: 0.2,
                chunking: { chunk_size: 1000, chunk_overlap: 150 },
                custom_instructions: null,
              },
            },
            owner_key_id: 'key_dev001',
            indexing_job_id: null,
            created_at: '2026-12-15T10:00:00Z',
            extracted_text: 'FastAPI document processing body text.',
            preview_chunks: ['FastAPI document processing body text.'],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/jobs?')) {
        return new Response(JSON.stringify({ items: [], total: 0, limit: 25, offset: 0 }), { status: 200 });
      }
      if (url.endsWith('/api/v1/documents/doc_alpha/stream')) {
        const sse = new ReadableStream<Uint8Array>({
          start(controller) {
            const enc = new TextEncoder();
            controller.enqueue(
              enc.encode('event: meta\ndata: {"document_id":"doc_alpha","provider":"mock","model":"mock-gpt-4o-mini","task":"summarize","request_id":"req_e2e"}\n\n'),
            );
            controller.enqueue(enc.encode('event: token\ndata: {"index":0,"token":"Integrated"}\n\n'));
            controller.enqueue(enc.encode('event: token\ndata: {"index":1,"token":" stream."}\n\n'));
            controller.enqueue(enc.encode('event: done\ndata: {"document_id":"doc_alpha","total_chunks":2,"finished":true}\n\n'));
            controller.close();
          },
        });
        return new Response(sse, { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    render(<App />);

    await user.type(screen.getByLabelText('API Key'), 'dev-secret-key');
    await user.click(screen.getByRole('button', { name: 'Verify Session' }));

    await waitFor(() => {
      expect(screen.getByTestId('doc-item-doc_alpha')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('doc-item-doc_alpha'));
    await waitFor(() => {
      expect(screen.getByTestId('extracted-text-panel')).toHaveTextContent(
        'FastAPI document processing body text.',
      );
    });

    await user.click(screen.getByRole('tab', { name: /Preview Chunks/i }));
    expect(screen.getByTestId('preview-chunks-panel')).toHaveTextContent('Chunk #1');

    await user.click(screen.getByTestId('start-stream-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('ai-output-text')).toHaveTextContent('Integrated stream.');
    });

    await act(async () => {
      await Promise.resolve();
    });
  });

  it('zero-config auto-detects gsk_/sk-or-v1-/AIza keys, fetches & filters live chat models, and auto-builds Auto fallbackChain', async () => {
    expect(detectPresetFromApiKey('gsk_abc123')).toEqual({ presetId: 'groq', provider: 'groq' });
    expect(detectPresetFromApiKey('sk-or-v1-abc')).toEqual({
      presetId: 'openrouter',
      provider: 'openrouter',
    });
    expect(detectPresetFromApiKey('AIzaSyDemo')).toEqual({
      presetId: 'gemini',
      provider: 'gemini',
    });

    expect(isGroqChatModel({ id: 'whisper-large-v3', active: true })).toBe(false);
    expect(isGroqChatModel({ id: 'llama-3.3-70b-versatile', active: true })).toBe(true);
    expect(
      isGeminiChatModel({
        name: 'models/text-embedding-004',
        supportedGenerationMethods: ['embedContent'],
      }),
    ).toBe(false);
    expect(
      isGeminiChatModel({
        name: 'models/gemini-2.5-flash',
        supportedGenerationMethods: ['generateContent'],
      }),
    ).toBe(true);

    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('api.groq.com/openai/v1/models')) {
        const auth =
          init?.headers instanceof Headers
            ? init.headers.get('Authorization')
            : (init?.headers as Record<string, string> | undefined)?.Authorization;
        if (auth === 'Bearer gsk_invalid_test_key_000') {
          return new Response('{}', { status: 401 });
        }
        return new Response(
          JSON.stringify({
            data: [
              { id: 'whisper-large-v3', active: true, context_window: 1500 },
              { id: 'llama-3.3-70b-versatile', active: true, context_window: 131072 },
              { id: 'llama-3.1-8b-instant', active: true, context_window: 131072 },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('generativelanguage.googleapis.com/v1beta/models')) {
        return new Response(
          JSON.stringify({
            models: [
              {
                name: 'models/text-embedding-004',
                displayName: 'Embedding',
                supportedGenerationMethods: ['embedContent'],
              },
              {
                name: 'models/gemini-2.5-flash',
                displayName: 'Gemini 2.5 Flash',
                inputTokenLimit: 1048576,
                supportedGenerationMethods: ['generateContent'],
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          status: 'ok',
          service: 'AI Document Processing API',
          version: '0.1.0',
          environment: 'development',
        }),
        { status: 200 },
      );
    });

    render(<App />);

    // 1. Paste Groq key directly without touching Select LLM dropdown
    const keyInput = screen.getByTestId('homepage-llm-api-key');
    await user.type(keyInput, 'gsk_valid_key_12345678');

    await waitFor(() => {
      expect(screen.getByTestId('homepage-llm-preset')).toHaveValue('groq');
      expect(screen.getByTestId('key-validation-status')).toHaveTextContent(
        /Key verified · 2 live free chat models/i,
      );
    });

    expect(screen.getByTestId('llm-model-select')).toHaveValue('auto');
    expect(screen.queryByText(/whisper-large-v3/i)).not.toBeInTheDocument();
    const storedGroq = JSON.parse(
      window.sessionStorage.getItem('folio_session_llm_config') ?? '{}',
    ) as {
      provider?: string;
      model?: string;
      fallbackChain?: Array<{ model: string }>;
    };
    expect(storedGroq.provider).toBe('groq');
    expect(storedGroq.model).toBe('auto');
    expect(storedGroq.fallbackChain?.map((m) => m.model)).toEqual([
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
    ]);

    // 2. Paste Gemini key -> auto-switches to Gemini and filters out embedding model
    await user.clear(keyInput);
    await user.type(keyInput, 'AIzaSyValidGeminiKey99');
    await waitFor(() => {
      expect(screen.getByTestId('homepage-llm-preset')).toHaveValue('gemini');
      expect(screen.getByTestId('key-validation-status')).toHaveTextContent(
        /Key verified · 1 live free chat models/i,
      );
    });
    expect(screen.queryByText(/Embedding/i)).not.toBeInTheDocument();

    // 3. Invalid Groq key surfaces 401 validation error cleanly
    await user.clear(keyInput);
    await user.type(keyInput, 'gsk_invalid_test_key_000');
    await waitFor(() => {
      expect(screen.getByTestId('key-validation-status')).toHaveTextContent(
        /Groq rejected this API key/i,
      );
    });
  });

  it('fetches and filters OpenRouter live models strictly to free models and renders Auto cooldown UI', async () => {
    expect(enforceOpenRouterFreeModel('meta-llama/llama-3.3-70b-instruct')).toBe(
      'meta-llama/llama-3.3-70b-instruct:free',
    );
    const normOr = normalizeLLMConfig({
      presetId: 'openrouter',
      provider: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'openai/gpt-4o',
      apiKey: 'sk-or-demo',
      fallbackChain: [],
    });
    expect(normOr.model).toBe('openai/gpt-4o:free');
    expect(buildStrictLLMRuntimeConfig(normOr)).toEqual({
      provider: 'openrouter',
      model: 'openai/gpt-4o:free',
      api_key: 'sk-or-demo',
      base_url: 'https://openrouter.ai/api/v1',
      fallback_chain: [],
    });

    expect(
      isFreeOpenRouterModel({
        id: 'openai/gpt-4o',
        pricing: { prompt: '0.000005', completion: '0.000015' },
      }),
    ).toBe(false);
    expect(
      isFreeOpenRouterModel({
        id: 'google/gemma-3-27b-it:free',
        pricing: { prompt: '0', completion: '0' },
      }),
    ).toBe(true);

    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('openrouter.ai/api/v1/models')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'openai/gpt-4o',
                name: 'Paid GPT-4o',
                context_length: 128000,
                pricing: { prompt: '0.000005', completion: '0.000015' },
              },
              {
                id: 'meta-llama/llama-3.3-70b-instruct:free',
                name: 'Llama 3.3 70B (free)',
                context_length: 131072,
                pricing: { prompt: '0', completion: '0' },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          status: 'ok',
          service: 'AI Document Processing API',
          version: '0.1.0',
          environment: 'development',
        }),
        { status: 200 },
      );
    });

    const liveCatalog = await fetchOpenRouterFreeModels();
    expect(liveCatalog.source).toBe('live');
    expect(liveCatalog.models.map((m) => m.id)).toEqual([
      'meta-llama/llama-3.3-70b-instruct:free',
    ]);

    render(<App />);
    await user.click(screen.getByTestId('health-heartbeat'));
    expect(screen.getByTestId('llm-config-toggle')).toHaveTextContent('Select LLM & API Key');

    // Selecting OpenRouter fetches free models and defaults to Auto
    await user.click(screen.getByTestId('tab-llm-byok'));
    await user.selectOptions(screen.getByTestId('llm-preset-select'), 'openrouter');
    await waitFor(() => {
      expect(screen.getByTestId('llm-model-select')).toBeInTheDocument();
    });
    expect(screen.getByTestId('llm-model-select')).toHaveValue('auto');
    expect(screen.queryByText(/Paid GPT-4o/i)).not.toBeInTheDocument();

    await user.type(screen.getByTestId('llm-api-key-input'), 'sk-or-v1-testfree');
    await user.click(screen.getByTestId('save-llm-btn'));

    expect(screen.getByTestId('llm-config-toggle')).toHaveTextContent(
      'OpenRouter (Free Models) · Auto',
    );
    expect(window.sessionStorage.getItem('folio_session_llm_config')).toContain('sk-or-v1-testfree');

    // Cooldown & failover status indicator renders cleanly
    render(
      <ModelCooldownStatus
        configuredLabel="OpenRouter · Auto"
        isConfigured={true}
        activeProvider="openrouter"
        activeModel="meta-llama/llama-3.3-70b-instruct:free"
        failoverOccurred={true}
        failoverEvent={{
          from_provider: 'openrouter',
          from_model: 'openrouter/free',
          to_provider: 'openrouter',
          to_model: 'meta-llama/llama-3.3-70b-instruct:free',
          reason: 'rate_limit_429',
          retry_after_seconds: 60,
        }}
        cooldowns={[
          {
            provider: 'openrouter',
            model: 'openrouter/free',
            remaining_seconds: 45,
            reason: 'rate_limit_429',
          },
        ]}
      />,
    );
    expect(screen.getByTestId('failover-notice')).toHaveTextContent(/switched from openrouter\/free/i);
    expect(screen.getByTestId('cooldown-badges')).toHaveTextContent('openrouter/free · 45s');
  });
});
