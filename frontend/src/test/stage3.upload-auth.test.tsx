import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { buildAuthHeaders, parseApiErrorPayload } from '../api/client';
import {
  DEFAULT_UPLOAD_METADATA_DRAFT,
  MAX_FILE_SIZE_BYTES,
  buildStrictAnalyzeRequest,
  buildStrictUploadMetadata,
  validateUploadFile,
} from '../api/validation';
import { App } from '../App';
import { UploadDropzone } from '../components/documents/UploadDropzone';

describe('Stage 3 Validation, Auth Headers & Upload Metadata', () => {
  it('builds mutually exclusive auth headers without sending both', () => {
    expect(buildAuthHeaders({ apiKey: 'dev-secret-key', mode: 'x-workspace-key' })).toEqual({
      'X-Workspace-Key': 'dev-secret-key',
    });
    expect(buildAuthHeaders({ apiKey: 'dev-secret-key', mode: 'x-api-key' })).toEqual({
      'X-API-Key': 'dev-secret-key',
    });
    expect(buildAuthHeaders({ apiKey: 'dev-secret-key', mode: 'bearer' })).toEqual({
      Authorization: 'Bearer dev-secret-key',
    });
    expect(buildAuthHeaders({ apiKey: '   ', mode: 'x-workspace-key' })).toEqual({});
  });

  it('validates upload file extension, empty size, MIME, and 5 MiB boundary', () => {
    const validTxt = new File(['hello world'], 'notes.txt', { type: 'text/plain' });
    expect(validateUploadFile(validTxt).valid).toBe(true);

    // Windows browsers often leave .md MIME type empty
    const validMdEmptyMime = new File(['# Heading'], 'readme.md', { type: '' });
    expect(validateUploadFile(validMdEmptyMime).valid).toBe(true);

    const badExt = new File(['binary'], 'malware.exe', { type: 'application/octet-stream' });
    expect(validateUploadFile(badExt).valid).toBe(false);
    expect(validateUploadFile(badExt).error).toMatch(/Unsupported extension/i);

    const emptyFile = new File([], 'empty.txt', { type: 'text/plain' });
    expect(validateUploadFile(emptyFile).valid).toBe(false);
    expect(validateUploadFile(emptyFile).error).toMatch(/empty/i);

    const oversized = new File([new Uint8Array(MAX_FILE_SIZE_BYTES + 1)], 'huge.pdf', {
      type: 'application/pdf',
    });
    expect(validateUploadFile(oversized).valid).toBe(false);
    expect(validateUploadFile(oversized).error).toMatch(/exceeds the 5\.00 MiB/i);
  });

  it('enforces strict extra=forbid upload metadata keys and chunking bounds', () => {
    const { payload, error } = buildStrictUploadMetadata({
      ...DEFAULT_UPLOAD_METADATA_DRAFT,
      title: '  Quarterly Audit  ',
      tags: ['Finance', 'finance', ' Q4 '],
      language: 'EN-us',
      chunkSize: 1000,
      chunkOverlap: 200,
    });
    expect(error).toBeNull();
    expect(payload).toEqual({
      source: {
        title: 'Quarterly Audit',
        author: null,
        tags: ['finance', 'q4'],
        classification: 'internal',
      },
      analysis: {
        task: 'summarize',
        language: 'en-us',
        max_output_tokens: 512,
        temperature: 0.2,
        chunking: {
          chunk_size: 1000,
          chunk_overlap: 200,
        },
        custom_instructions: null,
      },
    });

    const badOverlap = buildStrictUploadMetadata({
      ...DEFAULT_UPLOAD_METADATA_DRAFT,
      chunkSize: 500,
      chunkOverlap: 300,
    });
    expect(badOverlap.payload).toBeNull();
    expect(badOverlap.error).toMatch(/at most half/i);

    const badLang = buildStrictUploadMetadata({
      ...DEFAULT_UPLOAD_METADATA_DRAFT,
      language: 'english_invalid!',
    });
    expect(badLang.payload).toBeNull();
    expect(badLang.error).toMatch(/BCP-47/i);
  });

  it('builds strict DocumentAnalyzeRequest without unmodeled keys', () => {
    const res = buildStrictAnalyzeRequest(
      {
        task: 'qa',
        language: 'en',
        maxOutputTokens: 256,
        temperature: 0.35,
        chunkSize: 1000,
        chunkOverlap: 150,
        customInstructions: '  Be concise. ',
      },
      ['What is the key date?', '   ', 'Who signed it?'],
    );
    expect(res.error).toBeNull();
    expect(res.payload).toEqual({
      analysis: {
        task: 'qa',
        language: 'en',
        max_output_tokens: 256,
        temperature: 0.35,
        chunking: { chunk_size: 1000, chunk_overlap: 150 },
        custom_instructions: 'Be concise.',
      },
      focus_questions: ['What is the key date?', 'Who signed it?'],
    });
  });

  it('parses FastAPI ErrorResponse envelope including 422 details and request_id', () => {
    const err = parseApiErrorPayload(
      422,
      JSON.stringify({
        error: {
          code: 'validation_error',
          message: 'Request validation failed.',
          details: [
            {
              loc: ['body', 'metadata', 'analysis', 'chunking', 'chunk_overlap'],
              msg: 'Value error, chunk_overlap must be at most half of chunk_size',
              type: 'value_error',
            },
          ],
          request_id: 'req-abc-123',
        },
      }),
    );
    expect(err.code).toBe('validation_error');
    expect(err.requestId).toBe('req-abc-123');
    expect(err.validationErrors).toHaveLength(1);
    expect(err.validationErrors[0]?.loc).toContain('chunk_overlap');
  });

  it('authenticates via /api/v1/auth/whoami, displays scopes, and loads corpus', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.endsWith('/health')) {
        return new Response(
          JSON.stringify({ status: 'ok', service: 'AI Document Processing API', version: '0.1.0', environment: 'development' }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/auth/whoami')) {
        return new Response(
          JSON.stringify({
            key_id: 'key_readonly01',
            scopes: ['documents:read', 'jobs:read'],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/documents?')) {
        return new Response(
          JSON.stringify({ items: [], total: 0, limit: 15, offset: 0 }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    render(<App />);

    const keyInput = screen.getByLabelText('API Key');
    await user.type(keyInput, 'readonly-key');
    await user.click(screen.getByRole('button', { name: 'Verify Session' }));

    await waitFor(() => {
      expect(screen.getByText('key_readonly01')).toBeInTheDocument();
    });

    // Scope-gated upload dropzone should explain missing documents:write scope
    expect(screen.getByText(/lacks the documents:write scope/i)).toBeInTheDocument();
  });

  it('rejects invalid file extensions client-side in UploadDropzone', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const onUpload = vi.fn().mockResolvedValue(undefined);
    render(
      <UploadDropzone
        isAuthenticated={true}
        canWrite={true}
        uploadStatus="idle"
        uploadProgress={null}
        uploadError={null}
        onUpload={onUpload}
        onResetFeedback={vi.fn()}
      />,
    );

    const input = screen.getByTestId('upload-file-input') as HTMLInputElement;
    // Bypass accept attribute filter to test validation directly
    const badFile = new File(['hello'], 'archive.zip', { type: 'application/zip' });
    await user.upload(input, badFile);

    expect(screen.getByRole('alert')).toHaveTextContent(/Unsupported extension/i);
    expect(onUpload).not.toHaveBeenCalled();
  });
});
