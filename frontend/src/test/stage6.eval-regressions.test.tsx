import { StrictMode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { isFreeOpenRouterModel } from '../api/modelCatalog';
import { streamDocumentAnalysis } from '../api/sse';
import {
  buildStrictLLMRuntimeConfig,
  validateUploadFile,
} from '../api/validation';
import { StreamOutputPanel } from '../components/ai/StreamOutputPanel';
import { LLMKeyForm } from '../components/auth/LLMKeyForm';
import { DocumentInspector } from '../components/documents/DocumentInspector';
import { UploadDropzone } from '../components/documents/UploadDropzone';
import { useAiStream } from '../hooks/useAiStream';
import { useBackgroundJobs } from '../hooks/useBackgroundJobs';
import { useDocuments } from '../hooks/useDocuments';
import { useLLMConfig } from '../hooks/useLLMConfig';

describe('Stage 6 Eval Unit, Integration & Regression Suite', () => {
  it('auto-commits pending Q&A draft question on Run Batch/Stream and rejects empty Q&A', async () => {
    const user = userEvent.setup();
    const sentPayloads: Array<{ analysis?: { task?: string }; focus_questions?: string[] }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        analysis?: { task?: string };
        focus_questions?: string[];
      };
      sentPayloads.push(body);
      return new Response(
        JSON.stringify({
          document_id: 'doc_qa_1',
          provider: 'mock',
          model: 'mock-gpt-4o-mini',
          task: 'qa',
          language: 'en',
          output: '[Mock Q&A (en)] Answered directly from draft question.',
          usage: { prompt_tokens: 40, completion_tokens: 15, total_tokens: 55 },
          processed_chunks: 1,
          request_id: 'req_qa_1',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    function QaHarness() {
      const ai = useAiStream({
        credentials: { apiKey: 'dev-secret-key', mode: 'x-workspace-key' },
        selectedDocumentId: 'doc_qa_1',
      });
      return <StreamOutputPanel documentId="doc_qa_1" canRead={true} canStream={true} ai={ai} />;
    }

    render(<QaHarness />);

    await user.click(screen.getByTestId('task-pill-qa'));

    // 1. Clicking Run Batch with empty Q&A shows clear inline validation banner instead of silent request
    await user.click(screen.getByTestId('run-batch-btn'));
    expect(screen.getByRole('alert')).toHaveTextContent(/Enter a question in Focus Questions/i);
    expect(sentPayloads).toHaveLength(0);

    // 2. Typing question WITHOUT clicking + Add still commits & dispatches on Run Batch
    const qInput = screen.getByLabelText('New focus question');
    await user.type(qInput, 'What are the termination terms?');
    await user.click(screen.getByTestId('run-batch-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('ai-output-text')).toHaveTextContent(
        'Answered directly from draft question.',
      );
    });
    expect(sentPayloads[0]?.focus_questions).toEqual(['What are the termination terms?']);
    expect(qInput).toHaveValue('');
  });

  it('renders an explicit message when completion returns empty text instead of disappearing', async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          document_id: 'doc_empty_1',
          provider: 'openrouter',
          model: 'deepseek/deepseek-r1-0528:free',
          task: 'summarize',
          language: 'en',
          output: '',
          usage: { prompt_tokens: 100, completion_tokens: 0, total_tokens: 100 },
          processed_chunks: 1,
          request_id: 'req_empty_1',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    function EmptyHarness() {
      const ai = useAiStream({
        credentials: { apiKey: 'dev-secret-key', mode: 'x-workspace-key' },
        selectedDocumentId: 'doc_empty_1',
      });
      return <StreamOutputPanel documentId="doc_empty_1" canRead={true} canStream={true} ai={ai} />;
    }

    render(<EmptyHarness />);
    await user.click(screen.getByTestId('run-batch-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('ai-output-container')).toBeInTheDocument();
      expect(screen.getByTestId('ai-output-text')).toHaveTextContent(
        /No text output was returned by the selected model/i,
      );
    });
  });

  it('validates octet-stream MIME drops, DEL chars, server_default runtime config, non-JSON SSE errors, and non-:free OpenRouter IDs', async () => {
    // 1. application/octet-stream allowed for .md/.txt/.pdf so normalizeUploadFileMime can work
    const octetMd = new File(['# Hello'], 'readme.md', { type: 'application/octet-stream' });
    expect(validateUploadFile(octetMd)).toEqual({ valid: true, extension: '.md', error: null });

    // 2. ASCII DEL rejected in filename
    const delFile = new File(['bad'], 'bad\x7fname.txt', { type: 'text/plain' });
    expect(validateUploadFile(delFile).valid).toBe(false);

    // 3. server_default -> null & whitespace fallback_chain items filtered cleanly
    expect(
      buildStrictLLMRuntimeConfig({
        presetId: 'server_default',
        provider: 'mock',
        baseUrl: '',
        model: 'auto',
        apiKey: '',
        fallbackChain: [],
      }),
    ).toBeNull();
    expect(
      buildStrictLLMRuntimeConfig({
        presetId: 'openrouter',
        provider: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        model: 'openrouter/free',
        apiKey: 'sk-or-v1-key',
        fallbackChain: [
          { provider: 'openrouter', model: '   ', base_url: '   ' },
          { provider: 'openrouter', model: 'google/gemma-3-27b-it:free', base_url: '   ' },
        ],
      }),
    ).toEqual({
      provider: 'openrouter',
      model: 'openrouter/free',
      api_key: 'sk-or-v1-key',
      base_url: 'https://openrouter.ai/api/v1',
      fallback_chain: [
        { provider: 'openrouter', model: 'google/gemma-3-27b-it:free', base_url: null },
      ],
    });

    // 4. OpenRouter free filter rejects zero-cost non-:free preview IDs so :free suffix isn't mutated on 404
    expect(
      isFreeOpenRouterModel({
        id: 'vendor/experimental-alpha',
        pricing: { prompt: '0', completion: '0' },
        architecture: { output_modalities: ['text'] },
      }),
    ).toBe(false);

    // 5. Non-JSON event: error frame in SSE fires onErrorEvent cleanly
    const plainErrStream = new ReadableStream<Uint8Array>({
      start(ctrl) {
        ctrl.enqueue(new TextEncoder().encode('event: error\ndata: Bad Gateway upstream\n\n'));
        ctrl.close();
      },
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(plainErrStream, { status: 200 }),
    );
    const capturedErrors: string[] = [];
    await streamDocumentAnalysis(
      { apiKey: 'dev-secret-key', mode: 'x-workspace-key' },
      'doc_1',
      {
        analysis: {
          task: 'summarize',
          language: 'en',
          max_output_tokens: 256,
          temperature: 0.2,
          chunking: { chunk_size: 1000, chunk_overlap: 150 },
          custom_instructions: null,
        },
        focus_questions: [],
      },
      {
        onErrorEvent: (ev) => capturedErrors.push(ev.message),
      },
      new AbortController().signal,
    );
    expect(capturedErrors).toEqual(['Bad Gateway upstream']);
  });

  it('preserves Custom LLM Provider when typing an sk- key, validates Base URL, and preserves manual model across async catalog sync', async () => {
    const user = userEvent.setup();

    let resolveCatalog!: (res: Response) => void;
    const pendingCatalog = new Promise<Response>((resolve) => {
      resolveCatalog = resolve;
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('api.groq.com/openai/v1/models')) {
        return pendingCatalog;
      }
      return new Response('{}', { status: 200 });
    });

    function LlmHarness() {
      const llm = useLLMConfig();
      return (
        <div>
          <span data-testid="active-model">{llm.config.model}</span>
          <LLMKeyForm llm={llm} />
        </div>
      );
    }

    render(<LlmHarness />);

    // 1. Custom provider stays 'custom' when typing sk-... key and requires valid URL
    await user.selectOptions(screen.getByTestId('llm-preset-select'), 'custom');
    await user.type(screen.getByTestId('llm-api-key-input'), 'sk-custom-token');
    expect(screen.getByTestId('llm-preset-select')).toHaveValue('custom');
    expect(screen.getByTestId('save-llm-btn')).toBeDisabled();

    await user.type(screen.getByLabelText('Custom LLM Base URL'), 'https://my.proxy.test/v1');
    expect(screen.getByTestId('save-llm-btn')).toBeEnabled();

    // 2. Groq key pasted, user manually picks curated model before async /models fetch completes -> preserved!
    await user.selectOptions(screen.getByTestId('llm-preset-select'), 'unconfigured');
    await user.clear(screen.getByTestId('llm-api-key-input'));
    await user.type(screen.getByTestId('llm-api-key-input'), 'gsk_race_test_12345');

    await user.selectOptions(screen.getByTestId('llm-model-select'), 'llama-3.1-8b-instant');
    await user.click(screen.getByTestId('save-llm-btn'));
    expect(screen.getByTestId('active-model')).toHaveTextContent('llama-3.1-8b-instant');

    resolveCatalog(
      new Response(
        JSON.stringify({
          data: [
            { id: 'llama-3.3-70b-versatile', active: true, context_window: 131072 },
            { id: 'llama-3.1-8b-instant', active: true, context_window: 131072 },
          ],
        }),
        { status: 200 },
      ),
    );

    await waitFor(() => {
      expect(screen.getByTestId('key-validation-status')).toHaveTextContent(/Key verified/i);
    });
    expect(screen.getByTestId('active-model')).toHaveTextContent('llama-3.1-8b-instant');
  });

  it('handles job StrictMode count, failed document re-click retry, tab arrow focus, and remove-button keyboard bubbling', async () => {
    const user = userEvent.setup();

    // 1. StrictMode upsertJob does not double-count total
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/jobs?')) {
        return new Response(JSON.stringify({ items: [], total: 0, limit: 25, offset: 0 }), { status: 200 });
      }
      if (url.endsWith('/api/v1/jobs/job_strict')) {
        return new Response(
          JSON.stringify({
            job_id: 'job_strict',
            job_type: 'post_upload_index',
            document_id: 'doc_s',
            status: 'completed',
            triggered_by_key_id: 'key_dev',
            created_at: '2026-12-15T10:00:00Z',
            started_at: '2026-12-15T10:00:00Z',
            completed_at: '2026-12-15T10:00:01Z',
            result: { top_keywords: ['ok'], audit_digest: 'abcd', chunk_count: 1 },
            error: null,
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    function StrictJobsHarness() {
      const jobs = useBackgroundJobs({
        credentials: { apiKey: 'dev-secret-key', mode: 'x-workspace-key' },
        isAuthenticated: true,
        canReadJobs: true,
      });
      return (
        <div>
          <span data-testid="jobs-total">{jobs.total}</span>
          <button type="button" onClick={() => jobs.trackJob('job_strict')}>
            TrackOne
          </button>
        </div>
      );
    }

    render(
      <StrictMode>
        <StrictJobsHarness />
      </StrictMode>,
    );
    await user.click(screen.getByText('TrackOne'));
    await waitFor(() => {
      expect(screen.getByTestId('jobs-total')).toHaveTextContent('1');
    });

    // 2. Document re-click retries after transient detail error
    let detailAttempts = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/documents?')) {
        return new Response(JSON.stringify({ items: [], total: 0, limit: 15, offset: 0 }), { status: 200 });
      }
      if (url.endsWith('/api/v1/documents/doc_retry')) {
        detailAttempts += 1;
        if (detailAttempts === 1) {
          return new Response(JSON.stringify({ error: { code: 'temp', message: 'Retry me' } }), {
            status: 503,
          });
        }
        return new Response(
          JSON.stringify({
            document_id: 'doc_retry',
            filename: 'retry.txt',
            extension: '.txt',
            content_type: 'text/plain',
            size_bytes: 10,
            sha256: '0123456789abcdef',
            char_count: 10,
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
            indexing_job_id: null,
            created_at: '2026-12-15T10:00:00Z',
            extracted_text: 'Recovered body text',
            preview_chunks: ['Recovered body text'],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    });

    function RetryDocHarness() {
      const docs = useDocuments({
        credentials: { apiKey: 'dev-secret-key', mode: 'x-workspace-key' },
        isAuthenticated: true,
        canReadDocuments: true,
      });
      return (
        <div>
          <button type="button" onClick={() => docs.selectDocument('doc_retry')}>
            SelectDoc
          </button>
          <DocumentInspector
            document={docs.selectedDetail}
            isLoading={docs.isLoadingDetail}
            error={docs.detailError}
            isAuthenticated={true}
          />
        </div>
      );
    }

    render(<RetryDocHarness />);
    await user.click(screen.getByText('SelectDoc'));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Retry me');
    });
    await user.click(screen.getByText('SelectDoc'));
    await waitFor(() => {
      expect(screen.getByTestId('extracted-text-panel')).toHaveTextContent('Recovered body text');
    });

    // 3. ArrowRight moves focus to Preview Chunks tab
    const textTab = screen.getByRole('tab', { name: 'Extracted Text' });
    const chunksTab = screen.getByRole('tab', { name: /Preview Chunks/i });
    textTab.focus();
    fireEvent.keyDown(textTab, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(chunksTab);

    // 4. UploadDropzone Remove button Enter key does not bubble to open file picker
    render(
      <UploadDropzone
        isAuthenticated={true}
        canWrite={true}
        uploadStatus="idle"
        uploadProgress={null}
        uploadError={null}
        onUpload={async () => true}
        onResetFeedback={() => {}}
      />,
    );
    const fileInput = screen.getByTestId('upload-file-input') as HTMLInputElement;
    const inputClickSpy = vi.spyOn(fileInput, 'click');
    await user.upload(fileInput, new File(['abc'], 'a.txt', { type: 'text/plain' }));
    inputClickSpy.mockClear();

    const removeBtn = screen.getByRole('button', { name: 'Remove selected file' });
    removeBtn.focus();
    fireEvent.keyDown(removeBtn, { key: 'Enter' });
    fireEvent.click(removeBtn);
    expect(inputClickSpy).not.toHaveBeenCalled();
  });

  it('fetches live chat models for Mistral API keys and excludes embeddings/OCR models', async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('api.mistral.ai/v1/models')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'mistral-embed', capabilities: { completion_chat: false } },
              { id: 'mistral-ocr-latest', capabilities: { completion_chat: true } },
              { id: 'mistral-small-latest', name: 'Mistral Small', max_context_length: 32768 },
              { id: 'open-mistral-nemo', name: 'Open Mistral Nemo', max_context_length: 128000 },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    });

    function MistralHarness() {
      const llm = useLLMConfig();
      return (
        <div>
          <span data-testid="mistral-count">{llm.catalogModels.length}</span>
          <LLMKeyForm llm={llm} />
        </div>
      );
    }

    render(<MistralHarness />);
    await user.selectOptions(screen.getByTestId('llm-preset-select'), 'mistral');
    await user.type(screen.getByTestId('llm-api-key-input'), 'mistral_live_key_123456');

    await waitFor(() => {
      expect(screen.getByTestId('key-validation-status')).toHaveTextContent(/Key verified/i);
    });
    expect(screen.getByTestId('mistral-count')).toHaveTextContent('2');
    expect(screen.getByTestId('llm-model-select')).toHaveTextContent('Mistral Small');
    expect(screen.getByTestId('llm-model-select')).not.toHaveTextContent('mistral-embed');
  });
});
