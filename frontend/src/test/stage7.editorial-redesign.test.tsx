import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App';

describe('Stage 7 Obsidian Monochrome Workspace & Kinetic Pipeline Stage', () => {
  it('enforces dark obsidian theme without theme toggle and opens Connection & Scopes popover', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'ok',
          service: 'AI Document Processing API',
          version: '0.1.0',
          environment: 'development',
        }),
        { status: 200 },
      ),
    );

    render(<App />);

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(screen.queryByTestId('theme-toggle')).not.toBeInTheDocument();
    expect(screen.getByTestId('nav-tab-workspace')).toHaveTextContent('Studio');
    expect(screen.getByTestId('nav-tab-chunks')).toHaveTextContent('Corpus');
    expect(screen.getByTestId('nav-tab-jobs')).toHaveTextContent('Telemetry');

    // Compact dark-glass System Pill opens Connection & Scopes popover
    await user.click(screen.getByTestId('health-heartbeat'));
    await waitFor(() => {
      expect(screen.getByTestId('auth-session-popover')).toBeInTheDocument();
      expect(screen.getByTestId('telemetry-summary-band')).toBeInTheDocument();
    });
  });

  it('switches Studio, Corpus, and Telemetry tabs and interacts with Kinetic Pipeline nodes', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'ok',
          service: 'AI Document Processing API',
          version: '0.1.0',
          environment: 'development',
        }),
        { status: 200 },
      ),
    );

    render(<App />);

    expect(
      screen.getByRole('heading', { name: 'Intelligence, distilled from raw documents.' }),
    ).toBeInTheDocument();

    // Interactive kinetic pipeline node switching (01 INGEST -> 02 CHUNK -> 03 EMBED -> 04 AUDIT)
    expect(screen.getByTestId('pipeline-node-ingest')).toHaveTextContent('01 INGEST');
    expect(screen.getByTestId('pipeline-node-chunk')).toHaveTextContent('02 CHUNK');
    expect(screen.getByTestId('pipeline-node-embed')).toHaveTextContent('03 EMBED');
    expect(screen.getByTestId('pipeline-node-audit')).toHaveTextContent('04 AUDIT');

    await user.click(screen.getByTestId('pipeline-node-chunk'));
    expect(screen.getByTestId('live-pipeline-preview')).toHaveTextContent('stride = size - overlap');

    await user.click(screen.getByTestId('nav-tab-chunks'));
    expect(screen.getByTestId('chunk-inspector-empty')).toBeInTheDocument();

    await user.click(screen.getByTestId('nav-tab-jobs'));
    expect(screen.getByTestId('audit-jobs-view')).toBeInTheDocument();

    await user.click(screen.getByTestId('nav-tab-workspace'));
    expect(screen.getByTestId('workspace-setup-panel')).toBeInTheDocument();
  });

  it('renders authenticated empty stage and uploads System_Architecture.pdf sample cleanly', async () => {
    const user = userEvent.setup();
    let uploadedFilename = '';
    let uploadedMime = '';
    let uploadedSize = 0;

    class SampleMockXHR {
      upload: { onprogress: ((e: ProgressEvent) => void) | null } = { onprogress: null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      status = 201;
      responseType = '';
      responseText = '';
      open() {}
      setRequestHeader() {}
      getResponseHeader() {
        return 'req_sample_pdf';
      }
      send(body: FormData) {
        const sent = body.get('file') as File;
        uploadedFilename = sent.name;
        uploadedMime = sent.type;
        uploadedSize = sent.size;
        this.responseText = JSON.stringify({
          document_id: 'doc_sample_pdf',
          filename: sent.name,
          extension: '.pdf',
          content_type: 'application/pdf',
          size_bytes: sent.size,
          sha256: 'samplehash0000111122223333',
          char_count: 420,
          word_count: 64,
          page_count: 1,
          metadata: {
            source: {
              title: 'System Architecture Specification',
              author: 'Platform Systems',
              tags: ['architecture', 'pdf-worker'],
              classification: 'internal',
            },
            analysis: {
              task: 'summarize',
              language: 'en',
              max_output_tokens: 512,
              temperature: 0.2,
              chunking: { chunk_size: 360, chunk_overlap: 60 },
              custom_instructions: null,
            },
          },
          owner_key_id: 'key_dev',
          indexing_job_id: null,
          created_at: '2026-12-17T10:00:00Z',
        });
        this.onload?.();
      }
      abort() {}
    }

    vi.stubGlobal('XMLHttpRequest', SampleMockXHR);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/health')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            service: 'AI Doc API',
            version: '0.1.0',
            environment: 'development',
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/auth/whoami')) {
        return new Response(
          JSON.stringify({
            key_id: 'key_dev',
            scopes: ['documents:read', 'documents:write', 'ai:stream', 'jobs:read'],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/documents?')) {
        return new Response(JSON.stringify({ items: [], total: 0, limit: 15, offset: 0 }), {
          status: 200,
        });
      }
      if (url.endsWith('/api/v1/documents/doc_sample_pdf')) {
        return new Response(
          JSON.stringify({
            document_id: 'doc_sample_pdf',
            filename: 'System_Architecture.pdf',
            extension: '.pdf',
            content_type: 'application/pdf',
            size_bytes: 512,
            sha256: 'samplehash0000111122223333',
            char_count: 420,
            word_count: 64,
            page_count: 1,
            metadata: {
              source: {
                title: 'System Architecture Specification',
                author: 'Platform Systems',
                tags: ['architecture', 'pdf-worker'],
                classification: 'internal',
              },
              analysis: {
                task: 'summarize',
                language: 'en',
                max_output_tokens: 512,
                temperature: 0.2,
                chunking: { chunk_size: 360, chunk_overlap: 60 },
                custom_instructions: null,
              },
            },
            owner_key_id: 'key_dev',
            indexing_job_id: null,
            created_at: '2026-12-17T10:00:00Z',
            extracted_text: 'Folio Distributed Ingest & Vector Pipeline sample content.',
            preview_chunks: ['Folio Distributed Ingest & Vector Pipeline sample content.'],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/jobs?')) {
        return new Response(JSON.stringify({ items: [], total: 0, limit: 25, offset: 0 }), {
          status: 200,
        });
      }
      return new Response('{}', { status: 404 });
    });

    render(<App />);
    await user.type(screen.getByLabelText('API Key'), 'dev-secret-key');
    await user.click(screen.getByRole('button', { name: 'Verify Session' }));

    await waitFor(() => {
      expect(screen.getByTestId('inspector-empty-state')).toBeInTheDocument();
      expect(screen.getByTestId('sample-doc-system-architecture')).toBeInTheDocument();
      expect(screen.getByTestId('sample-doc-q4-board-memo')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('sample-doc-system-architecture'));
    await waitFor(() => {
      expect(screen.getByTestId('document-inspector')).toBeInTheDocument();
      expect(screen.getByTestId('extracted-text-panel')).toHaveTextContent(
        'Folio Distributed Ingest & Vector Pipeline sample content.',
      );
    });
    expect(uploadedFilename).toBe('System_Architecture.pdf');
    expect(uploadedMime).toBe('application/pdf');
    expect(uploadedSize).toBeGreaterThan(250);
    vi.unstubAllGlobals();
  });
});
