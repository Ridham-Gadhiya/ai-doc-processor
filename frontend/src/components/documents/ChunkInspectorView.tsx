import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Layers, Search } from 'lucide-react';
import type { DocumentDetailResponse } from '../../types/api';
import { ChunkStrideVisualizer } from '../motion/ChunkStrideVisualizer';
import { STAGGER_ITEM } from '../motion/motionPresets';

export interface ChunkInspectorViewProps {
  document: DocumentDetailResponse | null;
  onGoToWorkspace: () => void;
}

export function ChunkInspectorView({ document, onGoToWorkspace }: ChunkInspectorViewProps) {
  const [query, setQuery] = useState('');

  if (!document) {
    return (
      <motion.section
        variants={STAGGER_ITEM}
        initial="hidden"
        animate="visible"
        className="workbench-folio-sheet"
        data-testid="chunk-inspector-empty"
        style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div>
            <h2 className="editorial-serif" style={{ margin: '0 0 4px', fontSize: '26px', lineHeight: 1.15 }}>
              Chunk Inspector
            </h2>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
              Inspect chunk stride geometry and sliding overlap windows across uploaded documents.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToWorkspace}
            className="folio-interactive"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-subtle)',
              fontSize: '12px',
              fontWeight: 600,
            }}
          >
            <span>Go to Workspace</span>
            <ArrowRight size={13} />
          </button>
        </div>

        <ChunkStrideVisualizer chunkSize={1000} chunkOverlap={150} />
      </motion.section>
    );
  }

  const normalizedQuery = query.trim().toLowerCase();
  const filteredChunks = document.preview_chunks
    .map((text, index) => ({ index, text }))
    .filter((item) => !normalizedQuery || item.text.toLowerCase().includes(normalizedQuery));

  const { chunk_size: chunkSize, chunk_overlap: chunkOverlap } = document.metadata.analysis.chunking;
  const stride = Math.max(1, chunkSize - chunkOverlap);

  return (
    <motion.section
      variants={STAGGER_ITEM}
      initial="hidden"
      animate="visible"
      className="workbench-folio-sheet"
      data-testid="chunk-inspector-view"
      style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: '12px',
          flexWrap: 'wrap',
          paddingBottom: '12px',
          borderBottom: '1px solid var(--border-hairline)',
        }}
      >
        <div>
          <h2 className="editorial-serif" style={{ margin: '0 0 4px', fontSize: '26px', lineHeight: 1.15 }}>
            {document.metadata.source.title ?? document.filename} — Chunks
          </h2>
          <div className="mono tabular-nums" style={{ fontSize: '11.5px', color: 'var(--text-secondary)', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <span>{document.preview_chunks.length} chunks</span>
            <span>·</span>
            <span>window {chunkSize} ch</span>
            <span>·</span>
            <span>overlap {chunkOverlap} ch</span>
            <span>·</span>
            <span>stride {stride} ch</span>
          </div>
        </div>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-strong)', backgroundColor: 'var(--bg-canvas)' }}>
          <Search size={13} color="var(--text-secondary)" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter passages…"
            aria-label="Filter document chunks"
            style={{
              border: 'none',
              background: 'transparent',
              outline: 'none',
              fontSize: '12px',
              width: '170px',
            }}
          />
        </label>
      </div>

      <ChunkStrideVisualizer chunkSize={chunkSize} chunkOverlap={chunkOverlap} />

      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {filteredChunks.length === 0 ? (
          <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--text-secondary)' }}>
            No chunks matched &ldquo;{query}&rdquo;.
          </p>
        ) : (
          filteredChunks.map((chunk) => (
            <article
              key={chunk.index}
              style={{
                padding: '14px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--bg-canvas)',
                border: '1px solid var(--border-hairline)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                <span className="mono tabular-nums" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 600, color: 'var(--accent-primary)' }}>
                  <Layers size={12} />
                  Chunk #{chunk.index + 1}
                </span>
                <span className="mono tabular-nums">
                  {chunk.text.length} chars · offset ~{chunk.index * stride}
                </span>
              </div>
              <p className="prose-measure" style={{ margin: 0, fontSize: '13px', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                {chunk.text}
              </p>
            </article>
          ))
        )}
      </div>
    </motion.section>
  );
}
