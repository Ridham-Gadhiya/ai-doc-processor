import { useId } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { FAST_TRANSITION } from './motionPresets';

export interface ChunkStrideVisualizerProps {
  chunkSize: number;
  chunkOverlap: number;
}

export function ChunkStrideVisualizer({ chunkSize, chunkOverlap }: ChunkStrideVisualizerProps) {
  const patternId = useId();
  const prefersReducedMotion = useReducedMotion();
  const safeSize = Math.max(100, chunkSize);
  const maxOverlap = Math.floor(safeSize / 2);
  const safeOverlap = Math.max(0, Math.min(chunkOverlap, safeSize));
  const stride = Math.max(1, safeSize - safeOverlap);
  const isValid = chunkOverlap <= maxOverlap;

  // Render 4 sequential chunks inside a 320px viewport
  const svgWidth = 320;
  const totalSpan = safeSize + 3 * stride;
  const scale = (svgWidth - 16) / totalSpan;
  const chunkWidth = Math.max(24, safeSize * scale);
  const stridePx = stride * scale;
  const overlapPx = Math.max(0, safeOverlap * scale);

  const chunks = [0, 1, 2, 3];

  return (
    <div
      data-testid="chunk-stride-visualizer"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        padding: '10px 12px',
        borderRadius: 'var(--radius-md)',
        backgroundColor: 'var(--bg-subtle)',
        border: `1px solid ${isValid ? 'var(--border-hairline)' : 'var(--status-error-border)'}`,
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
        <span>Chunk Stride Geometry</span>
        <span
          className="mono tabular-nums"
          style={{
            color: isValid ? 'var(--text-primary)' : 'var(--status-error)',
            fontWeight: 500,
          }}
        >
          stride {stride} ch · max overlap {maxOverlap}
        </span>
      </div>

      <svg
        width="100%"
        height="46"
        viewBox="0 0 320 46"
        role="img"
        aria-label={`Chunk stride preview: chunk size ${safeSize}, overlap ${safeOverlap}, forward stride ${stride}`}
      >
        <defs>
          <pattern
            id={patternId}
            width="6"
            height="6"
            patternTransform="rotate(45 0 0)"
            patternUnits="userSpaceOnUse"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="6"
              stroke={isValid ? 'var(--accent-primary)' : 'var(--status-error)'}
              strokeWidth="1.5"
              strokeOpacity="0.55"
            />
          </pattern>
        </defs>

        {chunks.map((idx) => {
          const x = 8 + idx * stridePx;
          const y = idx % 2 === 0 ? 4 : 22;
          return (
            <g key={idx}>
              <motion.rect
                x={x}
                y={y}
                width={chunkWidth}
                height={14}
                rx={3}
                fill="var(--bg-surface)"
                stroke={isValid ? 'var(--text-primary)' : 'var(--status-error)'}
                strokeWidth="1"
                strokeOpacity="0.42"
                initial={false}
                animate={{ x, width: chunkWidth }}
                transition={prefersReducedMotion ? { duration: 0 } : FAST_TRANSITION}
              />
              {idx > 0 && overlapPx > 1 && (
                <motion.rect
                  x={x}
                  y={4}
                  width={overlapPx}
                  height={32}
                  rx={2}
                  fill={`url(#${patternId})`}
                  initial={false}
                  animate={{ x, width: overlapPx }}
                  transition={prefersReducedMotion ? { duration: 0 } : FAST_TRANSITION}
                />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
