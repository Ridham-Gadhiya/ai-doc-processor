import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SseFrameBuffer, streamDocumentAnalysis } from '../api/sse';
import { StreamOutputPanel } from '../components/ai/StreamOutputPanel';
import { JobTrackerDrawer } from '../components/jobs/JobTrackerDrawer';
import { useAiStream } from '../hooks/useAiStream';
import { useBackgroundJobs } from '../hooks/useBackgroundJobs';

function makeReadableStream(chunks: string[], delayMs = 0): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const chunk of chunks) {
        if (delayMs > 0) {
          await new Promise((r) => setTimeout(r, delayMs));
        }
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe('Stage 4 SSE Streaming, Batch Analyze & Background Job Tracker', () => {
  it('parses SSE frames cleanly across split chunks and CRLF boundaries', () => {
    const buffer = new SseFrameBuffer();
    const part1 = buffer.push('event: meta\r\ndata: {"document_id":"doc_1"');
    expect(part1).toEqual([]);

    const part2 = buffer.push(',"provider":"mock"}\r\n\r\nevent: token\ndata: {"index":0,"token":"Hello"}\n\n');
    expect(part2).toHaveLength(2);
    expect(part2[0]).toEqual({ event: 'meta', data: '{"document_id":"doc_1","provider":"mock"}' });
    expect(part2[1]).toEqual({ event: 'token', data: '{"index":0,"token":"Hello"}' });

    const part3 = buffer.push('event: done\ndata: {"finished":true}');
    expect(part3).toEqual([]);
    expect(buffer.flush()).toEqual([{ event: 'done', data: '{"finished":true}' }]);
  });

  it('streams meta, token, and done events via POST SSE ReadableStream', async () => {
    const stream = makeReadableStream([
      'event: meta\ndata: {"document_id":"doc_1","provider":"mock","model":"mock-gpt-4o-mini","task":"summarize","request_id":"req_1"}\n\n',
      'event: token\ndata: {"index":0,"token":"Hello"}\n\n',
      'event: token\ndata: {"index":1,"token":" world"}\n\n',
      'event: done\ndata: {"document_id":"doc_1","total_chunks":2,"finished":true}\n\n',
    ]);

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    );

    const events: string[] = [];
    const controller = new AbortController();

    await streamDocumentAnalysis(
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
      {
        onMeta: (m) => events.push(`meta:${m.model}`),
        onToken: (t) => events.push(`token:${t.token}`),
        onDone: (d) => events.push(`done:${d.total_chunks}`),
      },
      controller.signal,
    );

    expect(events).toEqual([
      'meta:mock-gpt-4o-mini',
      'token:Hello',
      'token: world',
      'done:2',
    ]);
  });

  it('renders StreamOutputPanel live streaming, cancellation, and batch TokenSplitBar', async () => {
    const user = userEvent.setup();

    function StudioHarness() {
      const ai = useAiStream({
        credentials: { apiKey: 'dev-secret-key', mode: 'x-api-key' },
        selectedDocumentId: 'doc_abc',
      });
      return (
        <StreamOutputPanel
          documentId="doc_abc"
          canRead={true}
          canStream={true}
          ai={ai}
        />
      );
    }

    // 1. Live stream held open deterministically until Stop Stream is clicked
    let closeGate!: () => void;
    const gatePromise = new Promise<void>((resolve) => {
      closeGate = resolve;
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/stream')) {
        const signal = init?.signal;
        const slowStream = new ReadableStream<Uint8Array>({
          async start(controller) {
            const enc = new TextEncoder();
            controller.enqueue(
              enc.encode(
                'event: meta\ndata: {"document_id":"doc_abc","provider":"mock","model":"mock-gpt-4o-mini","task":"summarize","request_id":"req_stream_1"}\n\n',
              ),
            );
            controller.enqueue(enc.encode('event: token\ndata: {"index":0,"token":"Partial"}\n\n'));
            signal?.addEventListener(
              'abort',
              () => {
                closeGate();
                try {
                  controller.close();
                } catch {
                  // Already closed
                }
              },
              { once: true },
            );
            await gatePromise;
          },
        });
        return new Response(slowStream, { status: 200 });
      }
      if (url.endsWith('/analyze')) {
        return new Response(
          JSON.stringify({
            document_id: 'doc_abc',
            provider: 'mock',
            model: 'mock-gpt-4o-mini',
            task: 'qa',
            language: 'en',
            output: '[Mock Q&A (en)] Clear answer from batch endpoint.',
            usage: { prompt_tokens: 180, completion_tokens: 60, total_tokens: 240 },
            processed_chunks: 2,
            request_id: 'req_batch_99',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });

    render(<StudioHarness />);

    await user.click(screen.getByTestId('start-stream-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('ai-output-text')).toHaveTextContent('Partial');
    });

    await user.click(screen.getByTestId('stop-stream-btn'));
    await waitFor(() => {
      expect(screen.getByText(/cancelled/i)).toBeInTheDocument();
    });

    // 2. Switch to Q&A, add a focus question, and run Batch Analyze
    await user.click(screen.getByTestId('task-pill-qa'));
    await user.type(screen.getByLabelText('New focus question'), 'What is the SLA?');
    await user.click(screen.getByRole('button', { name: 'Add focus question' }));
    await user.click(screen.getByTestId('run-batch-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('ai-output-text')).toHaveTextContent('Clear answer from batch endpoint.');
    });
    expect(screen.getByTestId('token-split-bar')).toHaveTextContent('240 total');
    expect(screen.getByTestId('token-split-bar')).toHaveTextContent('Prompt: 180 (75%)');
    expect(screen.getByTestId('token-split-bar')).toHaveTextContent('Completion: 60 (25%)');
  });

  it('polls background jobs non-blockingly until completed and renders keywords/digest', async () => {
    vi.useFakeTimers();

    let pollCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/jobs?')) {
        return new Response(JSON.stringify({ items: [], total: 0, limit: 25, offset: 0 }), {
          status: 200,
        });
      }
      if (url.endsWith('/api/v1/jobs/job_123')) {
        pollCount += 1;
        if (pollCount === 1) {
          return new Response(
            JSON.stringify({
              job_id: 'job_123',
              job_type: 'post_upload_index',
              document_id: 'doc_99',
              status: 'processing',
              triggered_by_key_id: 'key_dev',
              created_at: '2026-12-15T10:00:00Z',
              started_at: '2026-12-15T10:00:01Z',
              completed_at: null,
              result: null,
              error: null,
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            job_id: 'job_123',
            job_type: 'post_upload_index',
            document_id: 'doc_99',
            status: 'completed',
            triggered_by_key_id: 'key_dev',
            created_at: '2026-12-15T10:00:00Z',
            started_at: '2026-12-15T10:00:01Z',
            completed_at: '2026-12-15T10:00:02Z',
            result: {
              document_id: 'doc_99',
              chunk_count: 3,
              word_count: 412,
              top_keywords: ['fastapi', 'streaming', 'audit'],
              audit_digest: 'digest_deadbeef1234',
            },
            error: null,
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    function JobsHarness() {
      const jobsState = useBackgroundJobs({
        credentials: { apiKey: 'dev-secret-key', mode: 'x-api-key' },
        isAuthenticated: true,
        canReadJobs: true,
      });

      return (
        <div>
          <button type="button" onClick={() => jobsState.trackJob('job_123')}>
            Track
          </button>
          <JobTrackerDrawer
            isOpen={true}
            onClose={() => {}}
            jobsState={jobsState}
            canReadJobs={true}
          />
        </div>
      );
    }

    render(<JobsHarness />);

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      screen.getByText('Track').click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText('Processing')).toBeInTheDocument();

    // Advance poll timer once -> transitions to completed
    await act(async () => {
      await vi.advanceTimersByTimeAsync(950);
    });

    expect(screen.getByText('Completed')).toBeInTheDocument();
    expect(screen.getByText('fastapi')).toBeInTheDocument();
    expect(screen.getByText(/digest_deadbeef1234/)).toBeInTheDocument();

    // Advance timers further -> polling must have stopped once terminal
    const countAfterComplete = pollCount;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(pollCount).toBe(countAfterComplete);

    vi.useRealTimers();
  });
});
