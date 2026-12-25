import { motion } from 'framer-motion';
import { ArrowRight, CheckCircle2, Clock, RefreshCw, XCircle } from 'lucide-react';
import type { BackgroundJobsState } from '../../hooks/useBackgroundJobs';
import type { JobStatusResponse } from '../../types/api';
import { ErrorBanner } from '../feedback/ErrorBanner';
import { STAGGER_ITEM } from '../motion/motionPresets';

export interface AuditJobsViewProps {
  jobsState: BackgroundJobsState;
  canReadJobs: boolean;
  onSelectDocument: (documentId: string) => void;
}

function StatusPill({ status }: { status: JobStatusResponse['status'] }) {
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
        fontSize: '11px',
        fontWeight: 600,
        padding: '2px 8px',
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

export function AuditJobsView({ jobsState, canReadJobs, onSelectDocument }: AuditJobsViewProps) {
  return (
    <motion.section
      variants={STAGGER_ITEM}
      initial="hidden"
      animate="visible"
      className="workbench-folio-sheet"
      data-testid="audit-jobs-view"
      style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap',
          paddingBottom: '12px',
          borderBottom: '1px solid var(--border-hairline)',
        }}
      >
        <div>
          <h2 className="editorial-serif" style={{ margin: '0 0 4px', fontSize: '26px', lineHeight: 1.15 }}>
            Audit &amp; Background Jobs
          </h2>
          <span className="mono tabular-nums" style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
            {jobsState.total} indexed job{jobsState.total === 1 ? '' : 's'} · {jobsState.activeCount} active
          </span>
        </div>

        <button
          type="button"
          disabled={!canReadJobs || jobsState.isLoading}
          onClick={() => void jobsState.refreshJobs()}
          className="folio-interactive"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '7px 12px',
            fontSize: '12px',
            fontWeight: 500,
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-hairline)',
            backgroundColor: 'var(--bg-subtle)',
          }}
        >
          <RefreshCw size={12} />
          <span>{jobsState.isLoading ? 'Syncing…' : 'Refresh Jobs'}</span>
        </button>
      </div>

      {!canReadJobs ? (
        <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
          Authenticate with a Workspace Key holding the <code className="mono">jobs:read</code> scope to view background audit digests.
        </p>
      ) : (
        <>
          {jobsState.error && <ErrorBanner error={jobsState.error} title="Jobs fetch failed" />}

          {jobsState.jobs.length === 0 ? (
            <div
              style={{
                padding: '20px',
                borderRadius: 'var(--radius-md)',
                border: '1px dashed var(--border-strong)',
                color: 'var(--text-secondary)',
                fontSize: '13px',
              }}
            >
              No background indexing jobs recorded yet. Uploading a manuscript or loading a sample document enqueues an automatic keyword-audit digest.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {jobsState.jobs.map((job) => (
                <article
                  key={job.job_id}
                  style={{
                    padding: '14px',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--bg-canvas)',
                    border: '1px solid var(--border-hairline)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <code className="mono" style={{ fontSize: '12px', fontWeight: 600 }}>
                      {job.job_id}
                    </code>
                    <StatusPill status={job.status} />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                    <span className="mono">document: {job.document_id}</span>
                    <button
                      type="button"
                      onClick={() => onSelectDocument(job.document_id)}
                      className="folio-interactive"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '4px 9px',
                        fontSize: '11.5px',
                        fontWeight: 600,
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-hairline)',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--accent-primary)',
                      }}
                    >
                      <span>Open in Workspace</span>
                      <ArrowRight size={12} />
                    </button>
                  </div>

                  {job.result && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', paddingTop: '6px', borderTop: '1px solid var(--border-hairline)' }}>
                      {job.result.top_keywords.map((kw) => (
                        <span
                          key={kw}
                          className="mono"
                          style={{
                            fontSize: '11px',
                            padding: '2px 7px',
                            borderRadius: '4px',
                            backgroundColor: 'var(--bg-surface)',
                            border: '1px solid var(--border-hairline)',
                          }}
                        >
                          #{kw}
                        </span>
                      ))}
                      <span className="mono" style={{ fontSize: '11px', color: 'var(--text-secondary)', marginLeft: 'auto' }}>
                        digest {job.result.audit_digest} · {job.result.chunk_count} chunks
                      </span>
                    </div>
                  )}

                  {job.error && (
                    <p style={{ margin: 0, fontSize: '12px', color: 'var(--status-error)' }}>
                      {job.error}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </motion.section>
  );
}
