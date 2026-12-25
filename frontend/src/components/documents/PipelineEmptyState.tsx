import { useState, type MouseEvent } from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight, FileText, Loader2, UploadCloud } from 'lucide-react';
import { SAMPLE_DOCUMENTS, type SampleDocumentPreset } from '../../utils/sampleDocuments';
import { LUXURY_EASE, SPRING_SNAPPY, STAGGER_ITEM } from '../motion/motionPresets';

export interface PipelineEmptyStateProps {
  isAuthenticated: boolean;
  canWrite: boolean;
  isUploading?: boolean;
  onLoadSample?: (preset: SampleDocumentPreset) => void;
  onBrowseFiles?: () => void;
}

interface PipelineNodeSpec {
  id: 'ingest' | 'chunk' | 'embed' | 'audit';
  step: string;
  label: string;
  metric: string;
  detail: string;
}

const PIPELINE_NODES: readonly PipelineNodeSpec[] = [
  {
    id: 'ingest',
    step: '01',
    label: 'INGEST',
    metric: 'SHA-256 · PDF/MD/TXT',
    detail: 'Signature validation, isolated PDF extraction worker, and 5 MiB ceiling enforcement.',
  },
  {
    id: 'chunk',
    step: '02',
    label: 'CHUNK',
    metric: 'stride = size - overlap',
    detail: 'Deterministic overlapping text spans maintain semantic continuity across context edges.',
  },
  {
    id: 'embed',
    step: '03',
    label: 'EMBED',
    metric: 'Context Grounding',
    detail: 'Indexed spans map directly to citation ranges for trace-verified retrieval.',
  },
  {
    id: 'audit',
    step: '04',
    label: 'AUDIT',
    metric: 'SSE Token Stream',
    detail: 'Per-request workspace keys and auto-failover free LLM models stream verified insight.',
  },
];

interface SpotlightSampleCardProps {
  sample: SampleDocumentPreset;
  index: number;
  disabled: boolean;
  isLoading: boolean;
  onSelect: (sample: SampleDocumentPreset) => void;
}

function SpotlightSampleCard({
  sample,
  index,
  disabled,
  isLoading,
  onSelect,
}: SpotlightSampleCardProps) {
  const [cursor, setCursor] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  const handleMouseMove = (event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setCursor({
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      active: true,
    });
  };

  return (
    <motion.button
      type="button"
      data-testid={`sample-doc-${sample.id}`}
      disabled={disabled}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.48, delay: 0.14 + index * 0.06, ease: LUXURY_EASE }}
      whileHover={!disabled ? { y: -2, borderColor: 'rgba(255, 255, 255, 0.24)' } : undefined}
      whileTap={!disabled ? { scale: 0.985 } : undefined}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => setCursor((prev) => ({ ...prev, active: false }))}
      onClick={() => onSelect(sample)}
      style={{
        position: 'relative',
        overflow: 'hidden',
        textAlign: 'left',
        padding: '16px',
        borderRadius: 'var(--radius-md)',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        backgroundColor: 'var(--bg-card-carbon)',
        boxShadow: 'var(--shadow-sheet)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: '12px',
        minHeight: '128px',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.58 : 1,
        transition: 'border-color 200ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      {/* Cursor-tracking silver spotlight */}
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          opacity: cursor.active && !disabled ? 1 : 0,
          transition: 'opacity 220ms ease',
          background: `radial-gradient(240px circle at ${cursor.x}px ${cursor.y}px, rgba(255, 255, 255, 0.09), transparent 70%)`,
        }}
      />

      <div style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <span
          className="mono-tag"
          style={{
            padding: '3px 8px',
            borderRadius: 'var(--radius-pill)',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            backgroundColor: 'rgba(255, 255, 255, 0.04)',
            color: '#B4B4BC',
          }}
        >
          {sample.extension}
        </span>

        {isLoading ? (
          <Loader2 size={14} className="folio-spin" color="#E4E4E7" />
        ) : (
          <ArrowUpRight size={14} color="#8E8E93" aria-hidden="true" />
        )}
      </div>

      <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <span
          style={{
            fontSize: '13.5px',
            fontWeight: 600,
            color: '#F4F4F5',
            letterSpacing: '-0.01em',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <FileText size={13} color="#8E8E93" aria-hidden="true" />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {sample.title}
          </span>
        </span>
        <span style={{ fontSize: '12px', color: '#8E8E93', lineHeight: 1.45 }}>
          {sample.subtitle}
        </span>
      </div>

      <div
        className="mono-tag tabular-nums"
        style={{
          position: 'relative',
          color: '#8E8E93',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingTop: '8px',
          borderTop: '1px solid rgba(255, 255, 255, 0.06)',
        }}
      >
        <span>~{sample.wordCountEstimate} words</span>
        <span style={{ color: '#E4E4E7' }}>Run sample →</span>
      </div>
    </motion.button>
  );
}

export function PipelineEmptyState({
  isAuthenticated,
  canWrite,
  isUploading = false,
  onLoadSample,
  onBrowseFiles,
}: PipelineEmptyStateProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<PipelineNodeSpec['id']>('ingest');
  const [loadingSampleId, setLoadingSampleId] = useState<string | null>(null);

  const selectedNode: PipelineNodeSpec =
    PIPELINE_NODES.find((node) => node.id === selectedNodeId) ?? {
      id: 'ingest',
      step: '01',
      label: 'INGEST',
      metric: 'SHA-256 · PDF/MD/TXT',
      detail: 'Signature validation, isolated PDF extraction worker, and 5 MiB ceiling enforcement.',
    };

  const handleSampleTrigger = (sample: SampleDocumentPreset) => {
    if (!onLoadSample || !isAuthenticated || !canWrite || isUploading) {
      return;
    }
    setLoadingSampleId(sample.id);
    onLoadSample(sample);
  };

  return (
    <motion.section
      variants={STAGGER_ITEM}
      initial="hidden"
      animate="visible"
      data-testid="inspector-empty-state"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '24px',
        padding: '12px 4px 20px',
      }}
    >
      {/* Open Atmospheric Dark Stage Hero (Zero Outer Box Clutter) */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          maxWidth: '640px',
        }}
      >
        <h1
          className="editorial-serif"
          style={{
            margin: 0,
            fontSize: 'clamp(2.25rem, 4.2vw, 3.45rem)',
            fontWeight: 400,
            letterSpacing: '-0.03em',
            lineHeight: 1.05,
            color: '#F4F4F5',
          }}
        >
          Intelligence, distilled from raw documents.
        </h1>

        <p
          style={{
            margin: 0,
            fontSize: '14px',
            lineHeight: 1.65,
            color: '#8E8E93',
            maxWidth: '52ch',
            textWrap: 'pretty',
          }}
        >
          Upload a technical specification, board memorandum, or PDF into the obsidian vault on the
          left — or trigger one of the live fixtures below to inspect chunking and live token streaming.
        </p>

        {isAuthenticated && onBrowseFiles && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', paddingTop: '4px', flexWrap: 'wrap' }}>
            <motion.button
              type="button"
              onClick={onBrowseFiles}
              disabled={!canWrite || isUploading}
              whileHover={canWrite ? { scale: 1.01 } : undefined}
              whileTap={canWrite ? { scale: 0.98 } : undefined}
              transition={SPRING_SNAPPY}
              className="folio-ink-cta"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                padding: '9px 16px',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                fontSize: '12.5px',
                fontWeight: 600,
                opacity: canWrite ? 1 : 0.55,
              }}
            >
              <UploadCloud size={14} aria-hidden="true" />
              <span>Browse Local Document</span>
            </motion.button>
            <span className="mono-tag" style={{ color: '#8E8E93' }}>
              .TXT · .MD · .PDF UP TO 5 MIB
            </span>
          </div>
        )}
      </div>

      {/* Live Kinetic Pipeline Graphic: 01 INGEST -> 02 CHUNK -> 03 EMBED -> 04 AUDIT */}
      <div
        data-testid="live-pipeline-preview"
        style={{
          position: 'relative',
          paddingTop: '18px',
          borderTop: '1px solid rgba(255, 255, 255, 0.08)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <span className="mono-tag" style={{ color: '#B4B4BC' }}>
            KINETIC PIPELINE TOPOLOGY
          </span>
          <span className="mono-tag tabular-nums" style={{ color: '#8E8E93' }}>
            STAGE {selectedNode.step} · {selectedNode.metric}
          </span>
        </div>

        {/* Interactive Node Row with Thin SVG Hairlines & Animated Silver Pulses */}
        <div
          style={{
            position: 'relative',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: '12px',
            alignItems: 'center',
          }}
        >
          {/* Underlying SVG hairline beam spanning horizontally on wide viewports */}
          <svg
            aria-hidden="true"
            viewBox="0 0 800 24"
            preserveAspectRatio="none"
            style={{
              position: 'absolute',
              left: '8%',
              right: '8%',
              top: '50%',
              transform: 'translateY(-50%)',
              width: '84%',
              height: '24px',
              pointerEvents: 'none',
              zIndex: 0,
            }}
          >
            <line
              x1="0"
              y1="12"
              x2="800"
              y2="12"
              stroke="#52525B"
              strokeOpacity="0.55"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
            <motion.rect
              y="10.5"
              width="72"
              height="3"
              rx="1.5"
              fill="url(#folioSilverPulse)"
              initial={{ x: -72 }}
              animate={{ x: 800 }}
              transition={{
                duration: 2.8,
                repeat: Number.POSITIVE_INFINITY,
                ease: 'linear',
              }}
            />
            <defs>
              <linearGradient id="folioSilverPulse" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="rgba(244,244,245,0)" />
                <stop offset="50%" stopColor="rgba(244,244,245,0.92)" />
                <stop offset="100%" stopColor="rgba(244,244,245,0)" />
              </linearGradient>
            </defs>
          </svg>

          {PIPELINE_NODES.map((node) => {
            const isActive = node.id === selectedNode.id;
            return (
              <motion.button
                key={node.id}
                type="button"
                data-testid={`pipeline-node-${node.id}`}
                onClick={() => setSelectedNodeId(node.id)}
                whileHover={{ y: -2, borderColor: 'rgba(255, 255, 255, 0.28)' }}
                whileTap={{ scale: 0.985 }}
                transition={{ duration: 0.28, ease: LUXURY_EASE }}
                style={{
                  position: 'relative',
                  zIndex: 1,
                  textAlign: 'left',
                  padding: '13px 14px',
                  borderRadius: 'var(--radius-md)',
                  border: `1px solid ${isActive ? 'rgba(244, 244, 245, 0.36)' : 'rgba(255, 255, 255, 0.08)'}`,
                  backgroundColor: isActive ? '#1C1C20' : '#161619',
                  boxShadow: isActive
                    ? 'inset 0 1px 0 0 rgba(255, 255, 255, 0.14), 0 8px 24px -12px rgba(0, 0, 0, 0.8)'
                    : 'inset 0 1px 0 0 rgba(255, 255, 255, 0.05)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span
                    className="mono-tag"
                    style={{
                      color: isActive ? '#F4F4F5' : '#8E8E93',
                      fontWeight: 600,
                    }}
                  >
                    {node.step} {node.label}
                  </span>
                  <motion.span
                    aria-hidden="true"
                    animate={
                      isActive
                        ? { scale: [1, 1.35, 1], opacity: [0.65, 1, 0.65] }
                        : { scale: 1, opacity: 0.35 }
                    }
                    transition={{ duration: 2.0, repeat: Number.POSITIVE_INFINITY, ease: 'easeInOut' }}
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      backgroundColor: isActive ? '#F4F4F5' : '#8E8E93',
                    }}
                  />
                </div>
                <span
                  className="mono tabular-nums"
                  style={{
                    fontSize: '11px',
                    color: '#B4B4BC',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {node.metric}
                </span>
              </motion.button>
            );
          })}
        </div>

        {/* Selected Stage Description */}
        <motion.div
          key={selectedNode.id}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: LUXURY_EASE }}
          style={{
            paddingTop: '10px',
            borderTop: '1px solid rgba(255, 255, 255, 0.06)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: '12.5px', color: '#B4B4BC', lineHeight: 1.5 }}>
            {selectedNode.detail}
          </span>
          <span className="mono-tag" style={{ color: '#8E8E93' }}>
            {selectedNode.metric}
          </span>
        </motion.div>
      </div>

      {/* One-Click Dark Glass Sample Document Triggers */}
      {isAuthenticated && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span className="mono-tag" style={{ color: '#B4B4BC' }}>
              ONE-CLICK SAMPLE FIXTURES
            </span>
            {!canWrite && (
              <span className="mono-tag" style={{ color: '#8E8E93' }}>
                READ-ONLY SESSION — WRITE SCOPE REQUIRED
              </span>
            )}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '12px',
            }}
          >
            {SAMPLE_DOCUMENTS.map((sample, index) => (
              <SpotlightSampleCard
                key={sample.id}
                sample={sample}
                index={index}
                disabled={!canWrite || isUploading}
                isLoading={isUploading && loadingSampleId === sample.id}
                onSelect={handleSampleTrigger}
              />
            ))}
          </div>
        </div>
      )}
    </motion.section>
  );
}
