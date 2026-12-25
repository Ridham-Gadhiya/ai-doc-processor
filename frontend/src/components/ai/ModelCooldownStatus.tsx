import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRightLeft, Clock, Cpu, Sparkles } from 'lucide-react';
import type { CooldownSnapshot, LLMProvider, StreamFailoverEvent } from '../../types/api';
import { BASE_TRANSITION } from '../motion/motionPresets';

export interface ModelCooldownStatusProps {
  configuredLabel: string;
  isConfigured: boolean;
  activeProvider: LLMProvider | null;
  activeModel: string | null;
  failoverOccurred: boolean;
  failoverEvent: StreamFailoverEvent | null;
  cooldowns: CooldownSnapshot[];
  onConfigure?: () => void;
}

export function ModelCooldownStatus({
  configuredLabel,
  isConfigured,
  activeProvider,
  activeModel,
  failoverOccurred,
  failoverEvent,
  cooldowns,
  onConfigure,
}: ModelCooldownStatusProps) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div
      data-testid="model-cooldown-status"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        padding: '10px 12px',
        borderRadius: 'var(--radius-md)',
        backgroundColor: 'var(--bg-subtle)',
        border: `1px solid ${failoverOccurred ? 'var(--status-warn-border)' : 'var(--border-hairline)'}`,
        fontSize: '12px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <Cpu
            size={14}
            color={isConfigured ? 'var(--accent-stream)' : 'var(--accent-primary)'}
            aria-hidden="true"
          />
          <span style={{ color: 'var(--text-secondary)' }}>LLM:</span>
          <strong className="mono" style={{ fontSize: '11.5px', color: 'var(--text-primary)' }}>
            {activeModel && activeProvider
              ? `${activeProvider} · ${activeModel}`
              : configuredLabel}
          </strong>
          {isConfigured && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '10.5px',
                padding: '1px 6px',
                borderRadius: 'var(--radius-pill)',
                backgroundColor: 'var(--accent-stream-tint)',
                border: '1px solid var(--accent-stream-border)',
                color: 'var(--accent-stream)',
                fontWeight: 600,
              }}
            >
              <Sparkles size={10} />
              Smart Free Routing
            </span>
          )}
        </div>

        {onConfigure && (
          <button
            type="button"
            onClick={onConfigure}
            style={{
              border: '1px solid var(--border-hairline)',
              backgroundColor: 'var(--bg-surface)',
              borderRadius: 'var(--radius-sm)',
              padding: '3px 9px',
              fontSize: '11px',
              fontWeight: 500,
              color: 'var(--accent-stream)',
            }}
          >
            {isConfigured ? 'Change LLM & Key' : 'Select LLM & API Key'}
          </button>
        )}
      </div>

      <AnimatePresence>
        {failoverOccurred && (
          <motion.div
            data-testid="failover-notice"
            initial={prefersReducedMotion ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={BASE_TRANSITION}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 9px',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--status-warn-bg)',
              border: '1px solid var(--status-warn-border)',
              color: 'var(--status-warn)',
              fontSize: '11.5px',
            }}
          >
            <ArrowRightLeft size={13} style={{ flexShrink: 0 }} />
            <span>
              {failoverEvent
                ? `Auto-failover: switched from ${failoverEvent.from_model} (${failoverEvent.reason}) to ${failoverEvent.to_model}.`
                : `Auto-failover switched to ${activeModel ?? 'fallback model'} after rate-limit/error.`}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {cooldowns.length > 0 && (
        <div
          data-testid="cooldown-badges"
          style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '11px',
              color: 'var(--text-secondary)',
            }}
          >
            <Clock size={11} />
            Cooling down:
          </span>
          {cooldowns.map((cd) => (
            <span
              key={`${cd.provider}-${cd.model}`}
              className="mono tabular-nums"
              style={{
                fontSize: '10.5px',
                padding: '2px 7px',
                borderRadius: 'var(--radius-pill)',
                backgroundColor: 'var(--status-warn-bg)',
                border: '1px solid var(--status-warn-border)',
                color: 'var(--status-warn)',
              }}
            >
              {cd.model} · {Math.ceil(cd.remaining_seconds)}s ({cd.reason})
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
