import { useState } from 'react';
import { motion } from 'framer-motion';
import { SlidersHorizontal } from 'lucide-react';
import type { AnalysisTask } from '../../types/api';
import { ChunkStrideVisualizer } from '../motion/ChunkStrideVisualizer';
import { SPRING_SNAPPY } from '../motion/motionPresets';
import { FocusQuestionsEditor } from './FocusQuestionsEditor';

export interface AnalysisParameterDraft {
  task: AnalysisTask;
  language: string;
  maxOutputTokens: number;
  temperature: number;
  chunkSize: number;
  chunkOverlap: number;
  customInstructions: string;
  focusQuestions: string[];
  questionDraft: string;
}

export const DEFAULT_ANALYSIS_DRAFT: AnalysisParameterDraft = {
  task: 'summarize',
  language: 'en',
  maxOutputTokens: 512,
  temperature: 0.2,
  chunkSize: 1000,
  chunkOverlap: 150,
  customInstructions: '',
  focusQuestions: [],
  questionDraft: '',
};

export interface AnalysisControlsProps {
  value: AnalysisParameterDraft;
  onChange: (next: AnalysisParameterDraft) => void;
  disabled?: boolean;
}

const TASKS: readonly { value: AnalysisTask; label: string }[] = [
  { value: 'summarize', label: 'Summarize' },
  { value: 'extract_entities', label: 'Entities' },
  { value: 'classify', label: 'Classify' },
  { value: 'qa', label: 'Q&A' },
];

export function AnalysisControls({ value, onChange, disabled = false }: AnalysisControlsProps) {
  const [showAdvanced, setShowAdvanced] = useState(false);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '10px',
          flexWrap: 'wrap',
        }}
      >
        <div
          role="group"
          aria-label="Analysis task"
          style={{
            display: 'inline-flex',
            gap: '4px',
            padding: '3px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--bg-rail)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          {TASKS.map((item) => {
            const active = value.task === item.value;
            return (
              <button
                key={item.value}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                data-testid={`task-pill-${item.value}`}
                onClick={() => onChange({ ...value, task: item.value })}
                style={{
                  position: 'relative',
                  padding: '6px 12px',
                  fontSize: '12px',
                  fontWeight: active ? 600 : 500,
                  border: 'none',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  zIndex: 1,
                }}
              >
                {active && (
                  <motion.span
                    layoutId="analysis-task-pill"
                    transition={SPRING_SNAPPY}
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      borderRadius: 'var(--radius-sm)',
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-hairline)',
                      zIndex: -1,
                    }}
                  />
                )}
                {item.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setShowAdvanced((prev) => !prev)}
          aria-expanded={showAdvanced}
          data-testid="toggle-analysis-params"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '6px 10px',
            fontSize: '12px',
            fontWeight: 500,
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-hairline)',
            backgroundColor: showAdvanced ? 'var(--bg-rail)' : 'var(--bg-subtle)',
          }}
        >
          <SlidersHorizontal size={13} />
          <span>Parameters</span>
          <span className="mono tabular-nums" style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
            {value.language} · t={value.temperature.toFixed(1)} · {value.maxOutputTokens} tok
          </span>
        </button>
      </div>

      {(showAdvanced || value.task === 'qa') && (
        <FocusQuestionsEditor
          questions={value.focusQuestions}
          draftValue={value.questionDraft}
          onDraftChange={(nextDraft) => onChange({ ...value, questionDraft: nextDraft })}
          onCommitQuestion={(nextQuestions) =>
            onChange({ ...value, focusQuestions: nextQuestions, questionDraft: '' })
          }
          emphasized={value.task === 'qa'}
          disabled={disabled}
          onChange={(nextQuestions) => onChange({ ...value, focusQuestions: nextQuestions })}
        />
      )}

      {showAdvanced && (
        <div
          data-testid="analysis-parameters-drawer"
          style={{
            padding: '12px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--bg-canvas)',
            border: '1px solid var(--border-hairline)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            fontSize: '12px',
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: '12px',
            }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Language (BCP-47)</span>
              <input
                type="text"
                value={value.language}
                maxLength={24}
                disabled={disabled}
                onChange={(e) => onChange({ ...value, language: e.target.value })}
                className="mono"
                style={{
                  padding: '6px 8px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                Temperature ({value.temperature.toFixed(2)})
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                disabled={disabled}
                value={value.temperature}
                onChange={(e) => onChange({ ...value, temperature: Number(e.target.value) })}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                Max Output Tokens ({value.maxOutputTokens})
              </span>
              <input
                type="range"
                min={32}
                max={4096}
                step={32}
                disabled={disabled}
                value={value.maxOutputTokens}
                onChange={(e) => onChange({ ...value, maxOutputTokens: Number(e.target.value) })}
              />
            </label>
          </div>

          <ChunkStrideVisualizer chunkSize={value.chunkSize} chunkOverlap={value.chunkOverlap} />

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '12px',
            }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                Chunk Size ({value.chunkSize})
              </span>
              <input
                type="range"
                min={100}
                max={8000}
                step={50}
                disabled={disabled}
                value={value.chunkSize}
                onChange={(e) => {
                  const nextSize = Number(e.target.value);
                  const maxOverlap = Math.floor(nextSize / 2);
                  onChange({
                    ...value,
                    chunkSize: nextSize,
                    chunkOverlap: Math.min(value.chunkOverlap, maxOverlap),
                  });
                }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                Chunk Overlap ({value.chunkOverlap})
              </span>
              <input
                type="range"
                min={0}
                max={Math.min(2000, Math.floor(value.chunkSize / 2))}
                step={10}
                disabled={disabled}
                value={value.chunkOverlap}
                onChange={(e) => onChange({ ...value, chunkOverlap: Number(e.target.value) })}
              />
            </label>
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
              <span>Custom Instructions</span>
              <span className="mono tabular-nums" style={{ fontSize: '11px' }}>
                {value.customInstructions.length}/1000
              </span>
            </div>
            <textarea
              rows={2}
              maxLength={1000}
              disabled={disabled}
              value={value.customInstructions}
              onChange={(e) => onChange({ ...value, customInstructions: e.target.value })}
              placeholder="Optional analyst guidance (e.g. 'Focus on risk clauses and dates')"
              style={{
                padding: '7px 9px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
                resize: 'vertical',
              }}
            />
          </label>
        </div>
      )}
    </div>
  );
}
