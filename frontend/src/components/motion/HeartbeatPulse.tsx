import { motion, useReducedMotion } from 'framer-motion';
import type { HealthState } from '../../hooks/useHealthHeartbeat';

export interface HeartbeatPulseProps {
  state: HealthState;
  latencyMs: number | null;
  environment?: string | null;
  serviceName?: string | null;
  compact?: boolean;
  expanded?: boolean;
  onRefresh?: () => void;
}

const STATE_CONFIG: Record<
  HealthState,
  { label: string; dot: string }
> = {
  ok: {
    label: 'API Healthy',
    dot: 'var(--status-heartbeat-dot)',
  },
  checking: {
    label: 'Probing',
    dot: 'var(--text-secondary)',
  },
  degraded: {
    label: 'Degraded',
    dot: 'var(--text-muted)',
  },
  unreachable: {
    label: 'Offline',
    dot: 'var(--zinc-line)',
  },
};

export function HeartbeatPulse({
  state,
  latencyMs,
  environment,
  serviceName,
  compact = false,
  expanded,
  onRefresh,
}: HeartbeatPulseProps) {
  const prefersReducedMotion = useReducedMotion();
  const cfg = STATE_CONFIG[state];
  const shouldPulse = !prefersReducedMotion && (state === 'ok' || state === 'checking');

  return (
    <button
      type="button"
      onClick={onRefresh}
      aria-expanded={expanded}
      title={
        serviceName
          ? `${serviceName} — ${cfg.label} · Connection & Scopes`
          : `${cfg.label} · Connection & Scopes`
      }
      aria-label={`Backend status: ${cfg.label}${latencyMs !== null ? `, ${latencyMs} milliseconds` : ''}`}
      data-testid="health-heartbeat"
      data-health-state={state}
      className="folio-interactive"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '8px',
        padding: '6px 12px',
        borderRadius: 'var(--radius-pill)',
        border: '1px solid var(--border-hairline)',
        backgroundColor: '#0F0F11',
        boxShadow: 'var(--specular-top)',
        color: 'var(--text-primary)',
        fontSize: '12px',
        fontWeight: 500,
        lineHeight: 1.1,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '8px',
          height: '8px',
          flexShrink: 0,
        }}
      >
        {shouldPulse && (
          <motion.span
            style={{
              position: 'absolute',
              inset: -2,
              borderRadius: '50%',
              backgroundColor: cfg.dot,
            }}
            animate={{ scale: [0.9, 1.9, 0.9], opacity: [0.55, 0, 0.55] }}
            transition={{
              duration: state === 'checking' ? 1.1 : 3.0,
              repeat: Number.POSITIVE_INFINITY,
              ease: 'easeOut',
            }}
          />
        )}
        <span
          style={{
            width: '6px',
            height: '6px',
            borderRadius: '50%',
            backgroundColor: cfg.dot,
            position: 'relative',
          }}
        />
      </span>

      <span className={compact ? 'sr-only' : undefined}>{cfg.label}</span>

      <span
        className="mono tabular-nums"
        style={{
          fontSize: '11px',
          letterSpacing: '0.08em',
          color: 'var(--text-secondary)',
        }}
      >
        {latencyMs !== null ? `${latencyMs}ms` : compact ? cfg.label : '--'}
      </span>

      {!compact && environment && (
        <span
          className="mono-tag"
          style={{
            padding: '2px 6px',
            borderRadius: '4px',
            backgroundColor: 'var(--bg-card-carbon)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          {environment}
        </span>
      )}
    </button>
  );
}
