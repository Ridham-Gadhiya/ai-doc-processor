import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Clock, RefreshCw, X, XCircle } from 'lucide-react';
import type { BackgroundJobsState } from '../../hooks/useBackgroundJobs';
import type { JobStatusResponse } from '../../types/api';
import { ErrorBanner } from '../feedback/ErrorBanner';
import { PANEL_TRANSITION } from '../motion/motionPresets';

export interface JobTrackerDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  jobsState: BackgroundJobsState;
  canReadJobs: boolean;
  onSelectDocument?: (documentId: string) => void;
}

function StatusBadge({ status }: { status: JobStatusResponse['status'] }) {
  const styles: Record<
    JobStatusResponse['status'],
    { bg: string; border: string; color: string; label: string }
  > = {
    queued: {
      bg: 'var(--status-warn-bg)',
      border: 'var(--status-warn-border)',
      color: 'var(--status-warn)',
      label: 'Queued',
    },
    processing: {
      bg: 'var(--accent-stream-tint)',
      border: 'var(--accent-stream-border)',
      color: 'var(--accent-stream)',
      label: 'Processing',
    },
    completed: {
      bg: 'var(--status-ok-bg)',
      border: 'var(--status-ok-border)',
      color: 'var(--status-ok)',
      label: 'Completed',
    },
    failed: {
      bg: 'var(--status-error-bg)',
      border: 'var(--status-error-border)',
      color: 'var(--status-error)',
      label: 'Failed',
    },
  };
  const cfg = styles[status];

  return (
    <span
      className="mono"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        fontSize: '10.5px',
        fontWeight: 600,
        padding: '2px 7px',
        borderRadius: 'var(--radius-pill)',
        backgroundColor: cfg.bg,
        border: `1px solid ${cfg.border}`,
        color: cfg.color,
      }}
    >
      {status === 'completed' ? (
        <CheckCircle2 size={11} />
      ) : status === 'failed' ? (
        <XCircle size={11} />
      ) : (
        <Clock size={11} />
      )}
      {cfg.label}
    </span>
  );
}

export function JobTrackerDrawer({
  isOpen,
  onClose,
  jobsState,
  canReadJobs,
  onSelectDocument,
}: JobTrackerDrawerProps) {
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={PANEL_TRANSITION}
            onClick={onClose}
            aria-hidden="true"
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 70,
              backgroundColor: 'var(--bg-overlay)',
            }}
          />

          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="Background indexing jobs"
            data-testid="job-tracker-drawer"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={PANEL_TRANSITION}
            style={{
              position: 'fixed',
              top: 0,
              right: 0,
              bottom: 0,
              zIndex: 75,
              width: 'min(420px, 94vw)',
              backgroundColor: 'var(--bg-surface)',
              borderLeft: '1px solid var(--border-hairline)',
              boxShadow: 'var(--shadow-drawer)',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 16px',
                borderBottom: '1px solid var(--border-hairline)',
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 600 }}>
                  Background Indexing Jobs
                </h2>
                <span className="mono tabular-nums" style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                  {jobsState.total} tracked · {jobsState.activeCount} active
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <button
                  type="button"
                  disabled={!canReadJobs || jobsState.isLoading}
                  onClick={() => void jobsState.refreshJobs()}
                  aria-label="Refresh jobs"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '5px 8px',
                    fontSize: '11px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-hairline)',
                    backgroundColor: 'var(--bg-subtle)',
                  }}
                >
                  <RefreshCw size={12} />
                  <span>Refresh</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close jobs drawer"
                  style={{
                    border: '1px solid var(--border-hairline)',
                    backgroundColor: 'var(--bg-subtle)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '5px',
                    display: 'inline-flex',
                  }}
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {!canReadJobs ? (
                <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                  Your API key requires the <code className="mono">jobs:read</code> scope to view background jobs.
                </p>
              ) : (
                <>
                  {jobsState.error && <ErrorBanner error={jobsState.error} title="Jobs fetch failed" />}

                  {jobsState.jobs.length === 0 ? (
                    <div
                      style={{
                        padding: '18px 14px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px dashed var(--border-strong)',
                        fontSize: '12.5px',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      No background jobs recorded yet. Uploading a document enqueues an automatic keyword-indexing and audit-digest job.
                    </div>
                  ) : (
                    jobsState.jobs.map((job) => (
                      <article
                        key={job.job_id}
                        data-testid={`job-card-${job.job_id}`}
                        style={{
                          padding: '12px',
                          borderRadius: 'var(--radius-md)',
                          backgroundColor: 'var(--bg-canvas)',
                          border: '1px solid var(--border-hairline)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                          <code className="mono" style={{ fontSize: '11.5px', fontWeight: 600 }}>
                            {job.job_id}
                          </code>
                          <StatusBadge status={job.status} />
                        </div>

                        <div
                          className="mono tabular-nums"
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            fontSize: '11px',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <span>doc: {job.document_id}</span>
                          {onSelectDocument && (
                            <button
                              type="button"
                              onClick={() => {
                                onSelectDocument(job.document_id);
                                onClose();
                              }}
                              style={{
                                border: 'none',
                                background: 'transparent',
                                padding: 0,
                                color: 'var(--accent-primary)',
                                fontSize: '11px',
                                fontWeight: 500,
                              }}
                            >
                              Inspect folio
                            </button>
                          )}
                        </div>

                        {job.result && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '11.5px' }}>
                            <div className="mono tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                              {job.result.chunk_count} chunks · {job.result.word_count.toLocaleString()} words · digest{' '}
                              {job.result.audit_digest}
                            </div>
                            {job.result.top_keywords.length > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                {job.result.top_keywords.map((kw) => (
                                  <span
                                    key={kw}
                                    className="mono"
                                    style={{
                                      fontSize: '10.5px',
                                      padding: '1px 6px',
                                      borderRadius: '4px',
                                      backgroundColor: 'var(--bg-surface)',
                                      border: '1px solid var(--border-hairline)',
                                    }}
                                  >
                                    {kw}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {job.error && (
                          <p style={{ margin: 0, fontSize: '12px', color: 'var(--status-error)' }}>
                            {job.error}
                          </p>
                        )}
                      </article>
                    ))
                  )}
                </>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
