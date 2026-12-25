import { Activity } from 'lucide-react';

export interface JobTrackerPillProps {
  activeCount: number;
  totalCount: number;
  isOpen: boolean;
  disabled?: boolean;
  onToggle: () => void;
}

export function JobTrackerPill({
  activeCount,
  totalCount,
  isOpen,
  disabled = false,
  onToggle,
}: JobTrackerPillProps) {
  const hasActive = activeCount > 0;

  return (
    <button
      type="button"
      data-testid="job-tracker-pill"
      disabled={disabled}
      aria-expanded={isOpen}
      onClick={onToggle}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '7px',
        padding: '5px 10px',
        borderRadius: 'var(--radius-pill)',
        border: `1px solid ${hasActive ? 'var(--status-warn-border)' : 'var(--border-hairline)'}`,
        backgroundColor: hasActive ? 'var(--status-warn-bg)' : 'var(--bg-subtle)',
        color: hasActive ? 'var(--status-warn)' : 'var(--text-primary)',
        fontSize: '12px',
        fontWeight: 500,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Activity size={13} aria-hidden="true" />
      <span>Jobs</span>
      <span
        className="mono tabular-nums"
        style={{
          fontSize: '11px',
          padding: '1px 6px',
          borderRadius: 'var(--radius-pill)',
          backgroundColor: 'var(--bg-subtle)',
        }}
      >
        {hasActive ? `${activeCount} active` : totalCount}
      </span>
    </button>
  );
}
