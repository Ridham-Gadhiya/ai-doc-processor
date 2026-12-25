import { useRef, useState, type ReactNode } from 'react';
import { Check, Copy, FileSearch, Hash, Layers } from 'lucide-react';
import type { ApiError } from '../../api/client';
import type { DocumentDetailResponse, JobStatusResponse } from '../../types/api';
import { ErrorBanner } from '../feedback/ErrorBanner';

export interface DocumentInspectorProps {
  document: DocumentDetailResponse | null;
  isLoading: boolean;
  error: ApiError | Error | null;
  isAuthenticated: boolean;
  linkedJob?: JobStatusResponse | null;
  studioSlot?: ReactNode;
  unauthenticatedSlot?: ReactNode;
  emptySlot?: ReactNode;
}

export function DocumentInspector({
  document,
  isLoading,
  error,
  isAuthenticated,
  linkedJob,
  studioSlot,
  unauthenticatedSlot,
  emptySlot,
}: DocumentInspectorProps) {
  const [activeTab, setActiveTab] = useState<'text' | 'chunks'>('text');
  const [copiedHash, setCopiedHash] = useState(false);
  const textTabRef = useRef<HTMLButtonElement | null>(null);
  const chunksTabRef = useRef<HTMLButtonElement | null>(null);

  const handleCopySha = async (sha: string) => {
    if (!navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(sha);
      setCopiedHash(true);
      window.setTimeout(() => setCopiedHash(false), 1400);
    } catch {
      // Ignore clipboard failures
    }
  };

  if (error) {
    return <ErrorBanner error={error} title="Unable to load document" />;
  }

  if (isLoading && !document) {
    return (
      <section className="workbench-folio-sheet" aria-busy="true">
        <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '13px' }}>
          Loading extracted folio content…
        </p>
      </section>
    );
  }

  if (!document) {
    if (!isAuthenticated && unauthenticatedSlot) {
      return <>{unauthenticatedSlot}</>;
    }
    if (emptySlot) {
      return <>{emptySlot}</>;
    }
    return (
      <section
        className="workbench-folio-sheet"
        data-testid="inspector-empty-state"
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: '10px',
          padding: '28px 24px',
        }}
      >
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: 'var(--text-secondary)' }}>
          <FileSearch size={18} color="var(--accent-primary)" />
          <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)' }}>
            {isAuthenticated ? 'Select or upload a document to inspect' : 'Connect an API key to begin'}
          </h2>
        </div>
        <p className="prose-measure" style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
          {isAuthenticated
            ? 'Choose an existing document from the corpus rail or drop a .txt, .md, or .pdf file to inspect extracted text, chunk boundaries, background audit keywords, and live AI analysis.'
            : '1. Click Connect API Key in the top bar and enter a Workspace Key from your backend .env (API_KEYS). 2. Optionally click Server Default → LLM Key (Any Provider) to use OpenAI, Anthropic, Gemini, Groq, Ollama, or any custom LLM key.'}
        </p>
      </section>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <section className="workbench-folio-sheet" data-testid="document-inspector">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '14px',
            flexWrap: 'wrap',
            paddingBottom: '14px',
            borderBottom: '1px solid var(--border-hairline)',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <h2
                className="editorial-serif"
                style={{ margin: 0, fontSize: '28px', lineHeight: 1.12, color: 'var(--text-primary)' }}
              >
                {document.metadata.source.title ?? document.filename}
              </h2>
              <span
                className="mono"
                style={{
                  fontSize: '11px',
                  padding: '2px 7px',
                  borderRadius: '4px',
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                  textTransform: 'uppercase',
                }}
              >
                {document.metadata.source.classification}
              </span>
            </div>

            <div
              className="mono tabular-nums"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
                fontSize: '11.5px',
                color: 'var(--text-secondary)',
              }}
            >
              <span>{document.filename}</span>
              <span>·</span>
              <span>{document.word_count.toLocaleString()} words</span>
              <span>·</span>
              <span>{document.char_count.toLocaleString()} chars</span>
              <span>·</span>
              <span>{document.size_bytes.toLocaleString()} B</span>
              {document.page_count !== null && (
                <>
                  <span>·</span>
                  <span>{document.page_count} pages</span>
                </>
              )}
            </div>

            {document.metadata.source.tags.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '2px' }}>
                {document.metadata.source.tags.map((tag) => (
                  <span
                    key={tag}
                    className="mono"
                    style={{
                      fontSize: '11px',
                      padding: '2px 8px',
                      borderRadius: 'var(--radius-pill)',
                      backgroundColor: 'var(--bg-rail)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleCopySha(document.sha256)}
            title={`SHA-256: ${document.sha256}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 9px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-hairline)',
              backgroundColor: 'var(--bg-subtle)',
              fontSize: '11px',
              color: 'var(--text-secondary)',
            }}
          >
            <Hash size={12} />
            <span className="mono">{document.sha256.slice(0, 14)}…</span>
            {copiedHash ? <Check size={12} color="var(--status-ok)" /> : <Copy size={12} />}
          </button>
        </div>

        {linkedJob && linkedJob.result && (
          <div
            data-testid="linked-job-audit"
            style={{
              marginTop: '12px',
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--status-ok-bg)',
              border: '1px solid var(--status-ok-border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px',
              fontSize: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <strong style={{ color: 'var(--status-ok)' }}>Indexed Keywords:</strong>
              {linkedJob.result.top_keywords.map((kw) => (
                <span
                  key={kw}
                  className="mono"
                  style={{
                    fontSize: '11px',
                    padding: '1px 6px',
                    borderRadius: '4px',
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--status-ok-border)',
                  }}
                >
                  {kw}
                </span>
              ))}
            </div>
            <span className="mono" style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
              audit {linkedJob.result.audit_digest} · {linkedJob.result.chunk_count} chunks
            </span>
          </div>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            marginTop: '14px',
            marginBottom: '10px',
          }}
        >
          <div
            role="tablist"
            aria-label="Document view mode"
            style={{
              display: 'inline-flex',
              gap: '4px',
              padding: '3px',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--bg-rail)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <button
              ref={textTabRef}
              type="button"
              role="tab"
              id="tab-extracted-text"
              aria-controls="panel-extracted-text"
              aria-selected={activeTab === 'text'}
              onClick={() => setActiveTab('text')}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  e.preventDefault();
                  setActiveTab('chunks');
                  chunksTabRef.current?.focus();
                }
              }}
              style={{
                padding: '5px 10px',
                fontSize: '12px',
                fontWeight: activeTab === 'text' ? 600 : 400,
                border: 'none',
                borderRadius: '4px',
                backgroundColor: activeTab === 'text' ? 'var(--bg-surface)' : 'transparent',
              }}
            >
              Extracted Text
            </button>
            <button
              ref={chunksTabRef}
              type="button"
              role="tab"
              id="tab-preview-chunks"
              aria-controls="panel-preview-chunks"
              aria-selected={activeTab === 'chunks'}
              onClick={() => setActiveTab('chunks')}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  e.preventDefault();
                  setActiveTab('text');
                  textTabRef.current?.focus();
                }
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                fontSize: '12px',
                fontWeight: activeTab === 'chunks' ? 600 : 400,
                border: 'none',
                borderRadius: '4px',
                backgroundColor: activeTab === 'chunks' ? 'var(--bg-surface)' : 'transparent',
              }}
            >
              <Layers size={12} />
              <span>Preview Chunks ({document.preview_chunks.length})</span>
            </button>
          </div>

          <span className="mono tabular-nums" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            chunk {document.metadata.analysis.chunking.chunk_size} / overlap{' '}
            {document.metadata.analysis.chunking.chunk_overlap}
          </span>
        </div>

        {activeTab === 'text' ? (
          <div
            role="tabpanel"
            id="panel-extracted-text"
            aria-labelledby="tab-extracted-text"
            data-testid="extracted-text-panel"
            className="prose-measure"
            style={{
              minHeight: '140px',
              maxHeight: '420px',
              overflowY: 'auto',
              padding: '16px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--bg-canvas)',
              border: '1px solid var(--border-hairline)',
              whiteSpace: 'pre-wrap',
              fontSize: '14px',
              lineHeight: 1.65,
            }}
          >
            {document.extracted_text}
          </div>
        ) : (
          <div
            role="tabpanel"
            id="panel-preview-chunks"
            aria-labelledby="tab-preview-chunks"
            data-testid="preview-chunks-panel"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              minHeight: '140px',
              maxHeight: '420px',
              overflowY: 'auto',
            }}
          >
            {document.preview_chunks.map((chunk, idx) => (
              <div
                key={idx}
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: 'var(--bg-canvas)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <div
                  className="mono tabular-nums"
                  style={{
                    fontSize: '10.5px',
                    color: 'var(--text-secondary)',
                    marginBottom: '4px',
                  }}
                >
                  Chunk #{idx + 1} · {chunk.length} chars
                </div>
                <p
                  className="prose-measure"
                  style={{ margin: 0, fontSize: '12.5px', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}
                >
                  {chunk}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {studioSlot}
    </div>
  );
}
