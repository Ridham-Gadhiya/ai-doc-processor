import { motion, useReducedMotion } from 'framer-motion';
import type { LLMUsage } from '../../types/api';
import { BASE_TRANSITION } from './motionPresets';

export interface TokenSplitBarProps {
  usage: LLMUsage;
}

export function TokenSplitBar({ usage }: TokenSplitBarProps) {
  const prefersReducedMotion = useReducedMotion();
  const safeTotal = Math.max(1, usage.total_tokens || usage.prompt_tokens + usage.completion_tokens);
  const promptPct = Math.round((usage.prompt_tokens / safeTotal) * 100);
  const completionPct = Math.max(0, 100 - promptPct);

  return (
    <div
      data-testid="token-split-bar"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        padding: '10px 12px',
        borderRadius: 'var(--radius-md)',
        backgroundColor: 'var(--bg-subtle)',
        border: '1px solid var(--border-hairline)',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: '11px',
          color: 'var(--text-secondary)',
        }}
      >
        <span>Token Accounting</span>
        <span className="mono tabular-nums" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
          {usage.total_tokens.toLocaleString()} total
        </span>
      </div>

      <svg
        width="100%"
        height="10"
        viewBox="0 0 300 10"
        preserveAspectRatio="none"
        role="img"
        aria-label={`Prompt tokens ${usage.prompt_tokens}, completion tokens ${usage.completion_tokens}`}
      >
        <rect x="0" y="0" width="300" height="10" rx="5" fill="var(--bg-hover)" />
        <motion.rect
          x="0"
          y="0"
          height="10"
          rx="5"
          fill="var(--text-primary)"
          initial={false}
          animate={{ width: (promptPct / 100) * 300 }}
          transition={prefersReducedMotion ? { duration: 0 } : BASE_TRANSITION}
        />
        <motion.rect
          y="0"
          height="10"
          rx="3"
          fill="var(--text-muted)"
          initial={false}
          animate={{
            x: (promptPct / 100) * 300,
            width: Math.max(0, (completionPct / 100) * 300),
          }}
          transition={prefersReducedMotion ? { duration: 0 } : BASE_TRANSITION}
        />
      </svg>

      <div
        className="mono tabular-nums"
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: '11px',
          color: 'var(--text-secondary)',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <span
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '2px',
              backgroundColor: 'var(--text-primary)',
            }}
          />
          Prompt: {usage.prompt_tokens.toLocaleString()} ({promptPct}%)
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <span
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '2px',
              backgroundColor: 'var(--text-muted)',
            }}
          />
          Completion: {usage.completion_tokens.toLocaleString()} ({completionPct}%)
        </span>
      </div>
    </div>
  );
}
