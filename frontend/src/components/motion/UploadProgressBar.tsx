import { motion, useReducedMotion } from 'framer-motion';
import { BASE_TRANSITION } from './motionPresets';

export interface UploadProgressBarProps {
  progress: number | null;
  status: 'idle' | 'uploading' | 'done' | 'error';
  label?: string;
}

export function UploadProgressBar({ progress, status, label }: UploadProgressBarProps) {
  const prefersReducedMotion = useReducedMotion();
  const clamped = progress === null ? 0 : Math.max(0, Math.min(100, Math.round(progress)));
  const isIndeterminate = status === 'uploading' && progress === null;

  const fillColor =
    status === 'error'
      ? 'var(--status-error)'
      : status === 'done'
        ? 'var(--status-ok)'
        : 'var(--accent-primary)';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      {label && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '12px',
            color: 'var(--text-secondary)',
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {label}
          </span>
          <span className="mono tabular-nums" style={{ fontSize: '11px' }}>
            {isIndeterminate ? 'Uploading…' : `${clamped}%`}
          </span>
        </div>
      )}

      <div
        role="progressbar"
        aria-label={label ?? 'Upload progress'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={isIndeterminate ? undefined : clamped}
        style={{
          position: 'relative',
          height: '6px',
          width: '100%',
          overflow: 'hidden',
          borderRadius: 'var(--radius-pill)',
          backgroundColor: 'var(--bg-hover)',
          border: '1px solid var(--border-hairline)',
        }}
      >
        {isIndeterminate && !prefersReducedMotion ? (
          <motion.div
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              width: '38%',
              borderRadius: 'var(--radius-pill)',
              backgroundColor: fillColor,
            }}
            animate={{ x: ['-100%', '280%'] }}
            transition={{
              duration: 1.1,
              repeat: Number.POSITIVE_INFINITY,
              ease: 'easeInOut',
            }}
          />
        ) : (
          <motion.div
            style={{
              height: '100%',
              borderRadius: 'var(--radius-pill)',
              backgroundColor: fillColor,
              transformOrigin: 'left center',
            }}
            initial={false}
            animate={{
              width: isIndeterminate ? '60%' : `${clamped}%`,
            }}
            transition={prefersReducedMotion ? { duration: 0 } : BASE_TRANSITION}
          />
        )}
      </div>
    </div>
  );
}
