import { motion, useReducedMotion } from 'framer-motion';
import { FAST_TRANSITION } from './motionPresets';

export interface TokenWaveformProps {
  isStreaming: boolean;
  tokenCount: number;
  tokensPerSecond?: number;
}

const BAR_COUNT = 16;
const BASE_WEIGHTS = [0.35, 0.55, 0.8, 0.45, 0.92, 0.65, 0.4, 0.88, 0.72, 0.5, 0.95, 0.6, 0.42, 0.78, 0.54, 0.36];

export function TokenWaveform({
  isStreaming,
  tokenCount,
  tokensPerSecond = 0,
}: TokenWaveformProps) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div
      data-testid="token-waveform"
      data-streaming={isStreaming ? 'true' : 'false'}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '10px',
      }}
    >
      <svg
        width="128"
        height="24"
        viewBox="0 0 128 24"
        role="img"
        aria-label={
          isStreaming
            ? `Streaming active, ${tokenCount} tokens received`
            : `Stream idle, ${tokenCount} tokens`
        }
      >
        {BASE_WEIGHTS.map((weight, idx) => {
          const x = idx * 8 + 1;
          const phaseOffset = (tokenCount + idx * 3) % 7;
          const activeRatio = isStreaming
            ? Math.min(1, 0.32 + ((weight + phaseOffset * 0.09) % 0.68))
            : tokenCount > 0
              ? Math.max(0.18, weight * 0.45)
              : 0.16;

          const barHeight = Math.round(activeRatio * 20);
          const y = 12 - barHeight / 2;

          return (
            <motion.rect
              key={idx}
              x={x}
              width={4}
              rx={2}
              fill={isStreaming ? 'var(--accent-stream)' : 'var(--border-strong)'}
              initial={false}
              animate={{
                height: barHeight,
                y,
                opacity: isStreaming ? 0.92 : 0.65,
              }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : {
                      ...FAST_TRANSITION,
                      delay: isStreaming ? (idx % 4) * 0.015 : 0,
                    }
              }
            />
          );
        })}
      </svg>

      <div
        className="mono tabular-nums"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          fontSize: '11px',
          color: isStreaming ? 'var(--accent-stream)' : 'var(--text-secondary)',
        }}
      >
        <span>{tokenCount} tok</span>
        {isStreaming && tokensPerSecond > 0 && (
          <span>{tokensPerSecond.toFixed(1)} tok/s</span>
        )}
      </div>
    </div>
  );
}

export { BAR_COUNT as TOKEN_WAVEFORM_BAR_COUNT };
