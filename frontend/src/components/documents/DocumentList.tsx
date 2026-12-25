import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, FileText, RefreshCw } from 'lucide-react';
import type { ApiError } from '../../api/client';
import type { DocumentSummaryResponse } from '../../types/api';
import { ErrorBanner } from '../feedback/ErrorBanner';
import { SPRING_SNAPPY, STAGGER_ITEM } from '../motion/motionPresets';

export interface DocumentListProps {
  items: DocumentSummaryResponse[];
  total: number;
  limit: number;
  offset: number;
  selectedId: string | null;
  isLoading: boolean;
  error: ApiError | Error | null;
  isAuthenticated: boolean;
  canRead: boolean;
  principalKeyId?: string | null;
  onSelect: (documentId: string) => void;
  onPageChange: (nextOffset: number) => void;
  onRefresh: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export function DocumentList({
  items,
  total,
  limit,
  offset,
  selectedId,
  isLoading,
  error,
  isAuthenticated,
  canRead,
  principalKeyId,
  onSelect,
  onPageChange,
  onRefresh,
}: DocumentListProps) {
  const hasPrev = offset > 0;
  const hasNext = offset + limit < total;

  return (
    <motion.section
      variants={STAGGER_ITEM}
      aria-label="Uploaded document corpus"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        flex: 1,
        minHeight: 0,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <h2 style={{ margin: 0, fontSize: '13px', fontWeight: 600 }}>Corpus</h2>
          <span
            className="mono tabular-nums"
            style={{
              fontSize: '11px',
              padding: '1px 6px',
              borderRadius: 'var(--radius-pill)',
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            {total}
          </span>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={!isAuthenticated || !canRead || isLoading}
          aria-label="Refresh document list"
          style={{
            border: '1px solid var(--border-hairline)',
            backgroundColor: 'var(--bg-surface)',
            borderRadius: 'var(--radius-sm)',
            padding: '4px 7px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: '11px',
            color: 'var(--text-secondary)',
          }}
        >
          <RefreshCw size={12} />
          <span>Sync</span>
        </button>
      </div>

      {error && <ErrorBanner error={error} title="Corpus load failed" />}

      {!isAuthenticated ? (
        <div
          style={{
            padding: '16px 12px',
            borderRadius: 'var(--radius-md)',
            border: '1px dashed var(--border-strong)',
            color: 'var(--text-secondary)',
            fontSize: '12px',
          }}
        >
          Authenticate with an API key to view and inspect stored documents.
        </div>
      ) : !canRead ? (
        <div
          style={{
            padding: '16px 12px',
            borderRadius: 'var(--radius-md)',
            border: '1px dashed var(--status-error-border)',
            color: 'var(--status-error)',
            fontSize: '12px',
          }}
        >
          This key lacks the <code className="mono">documents:read</code> scope.
        </div>
      ) : isLoading && items.length === 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} aria-label="Loading corpus">
          {[0, 1, 2].map((skeleton) => (
            <div
              key={skeleton}
              aria-hidden="true"
              className="folio-skeleton"
              style={{
                height: '62px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-hairline)',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                gap: '7px',
              }}
            >
              <div style={{ width: '70%', height: '10px', borderRadius: '4px', backgroundColor: 'var(--bg-subtle)' }} />
              <div style={{ width: '48%', height: '8px', borderRadius: '4px', backgroundColor: 'var(--bg-subtle)' }} />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div
          style={{
            padding: '16px 12px',
            borderRadius: 'var(--radius-md)',
            border: '1px dashed var(--border-strong)',
            color: 'var(--text-secondary)',
            fontSize: '12px',
          }}
        >
          No documents yet. Upload a <code>.txt</code>, <code>.md</code>, or <code>.pdf</code> file above — or load a sample from the workspace.
        </div>
      ) : (
        <motion.ul
          initial="hidden"
          animate="visible"
          variants={{
            hidden: {},
            visible: { transition: { staggerChildren: 0.05 } },
          }}
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            overflowY: 'auto',
          }}
        >
          <AnimatePresence initial={false}>
            {items.map((doc) => {
              const isSelected = doc.document_id === selectedId;
              return (
                <motion.li
                  key={doc.document_id}
                  layout
                  variants={{
                    hidden: { opacity: 0, y: 10 },
                    visible: { opacity: 1, y: 0, transition: SPRING_SNAPPY },
                  }}
                  exit={{ opacity: 0, y: -4 }}
                  whileHover={{ x: 3 }}
                  transition={SPRING_SNAPPY}
                >
                  <motion.button
                    type="button"
                    onClick={() => onSelect(doc.document_id)}
                    aria-current={isSelected ? 'true' : undefined}
                    data-testid={`doc-item-${doc.document_id}`}
                    className="folio-interactive"
                    whileHover={{
                      borderColor: isSelected ? '#E4E4E7' : 'rgba(255, 255, 255, 0.24)',
                    }}
                    style={{
                      position: 'relative',
                      width: '100%',
                      textAlign: 'left',
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-md)',
                      border: `1px solid ${isSelected ? '#E4E4E7' : 'rgba(255, 255, 255, 0.07)'}`,
                      backgroundColor: isSelected ? '#1B1B1F' : 'var(--bg-card-carbon)',
                      boxShadow: 'var(--specular-top)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                  >
                  {isSelected && (
                    <motion.span
                      layoutId="active-document-dot"
                      transition={SPRING_SNAPPY}
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        top: '12px',
                        right: '10px',
                        width: '7px',
                        height: '7px',
                        borderRadius: '50%',
                        backgroundColor: 'var(--accent-primary)',
                      }}
                    />
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', paddingRight: '14px' }}>
                    <FileText
                      size={13}
                      color={isSelected ? 'var(--accent-primary)' : 'var(--text-secondary)'}
                      style={{ flexShrink: 0 }}
                    />
                    <span
                      style={{
                        fontSize: '12.5px',
                        fontWeight: 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {doc.metadata.source.title ?? doc.filename}
                    </span>
                  </div>

                  <div
                    className="mono tabular-nums"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '11px',
                      color: 'var(--text-secondary)',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span>{doc.extension.toUpperCase().replace('.', '')}</span>
                    <span>·</span>
                    <span>{doc.word_count.toLocaleString()} words</span>
                    <span>·</span>
                    <span>{formatBytes(doc.size_bytes)}</span>
                  </div>
                  </motion.button>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </motion.ul>
      )}

      {(hasPrev || hasNext) && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: '4px',
            fontSize: '11px',
            color: 'var(--text-secondary)',
          }}
        >
          <button
            type="button"
            disabled={!hasPrev}
            onClick={() => onPageChange(Math.max(0, offset - limit))}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              padding: '4px 8px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-hairline)',
              backgroundColor: 'var(--bg-surface)',
              opacity: hasPrev ? 1 : 0.45,
            }}
          >
            <ChevronLeft size={12} /> Prev
          </button>
          <span className="mono tabular-nums">
            {items.length === 0
              ? `0 of ${total}`
              : `${offset + 1}–${Math.min(offset + items.length, total)} of ${total}`}
          </span>
          <button
            type="button"
            disabled={!hasNext}
            onClick={() => onPageChange(offset + limit)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              padding: '4px 8px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-hairline)',
              backgroundColor: 'var(--bg-surface)',
              opacity: hasNext ? 1 : 0.45,
            }}
          >
            Next <ChevronRight size={12} />
          </button>
        </div>
      )}
      {isAuthenticated && principalKeyId && (
        <div
          style={{
            marginTop: 'auto',
            paddingTop: '10px',
            borderTop: '1px solid var(--border-hairline)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '11.5px',
            color: 'var(--text-muted)',
          }}
        >
          <span>Session</span>
          <span className="mono">{principalKeyId}</span>
        </div>
      )}
    </motion.section>
  );
}
