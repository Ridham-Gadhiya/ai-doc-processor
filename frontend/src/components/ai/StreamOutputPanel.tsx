import { useEffect, useState } from 'react';
import { Check, Copy, Play, Radio, Square } from 'lucide-react';
import { buildStrictAnalyzeRequest } from '../../api/validation';
import type { AiStreamState } from '../../hooks/useAiStream';
import type { CooldownSnapshot, LLMOverrideConfig } from '../../types/api';
import { ErrorBanner } from '../feedback/ErrorBanner';
import { TokenSplitBar } from '../motion/TokenSplitBar';
import { TokenWaveform } from '../motion/TokenWaveform';
import {
  AnalysisControls,
  DEFAULT_ANALYSIS_DRAFT,
  type AnalysisParameterDraft,
} from './AnalysisControls';
import { ModelCooldownStatus } from './ModelCooldownStatus';

export interface StreamOutputPanelProps {
  documentId: string;
  canRead: boolean;
  canStream: boolean;
  ai: AiStreamState;
  llmConfig?: LLMOverrideConfig | null;
  activeLlmLabel?: string;
  isLlmConfigured?: boolean;
  cooldowns?: CooldownSnapshot[];
  onConfigureLlm?: () => void;
}

export function StreamOutputPanel({
  documentId,
  canRead,
  canStream,
  ai,
  llmConfig = null,
  activeLlmLabel,
  isLlmConfigured = false,
  cooldowns = [],
  onConfigureLlm,
}: StreamOutputPanelProps) {
  const [params, setParams] = useState<AnalysisParameterDraft>(DEFAULT_ANALYSIS_DRAFT);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [copiedOutput, setCopiedOutput] = useState(false);

  useEffect(() => {
    setValidationError(null);
  }, [documentId]);

  const isStreaming = ai.status === 'streaming';
  const isBatchLoading = ai.status === 'batch_loading';
  const isBusy = isStreaming || isBatchLoading;

  const preparePayload = () => {
    const pendingDraft = params.questionDraft.trim();
    let effectiveQuestions = params.focusQuestions;
    if (pendingDraft) {
      if (pendingDraft.length > 300) {
        setValidationError('Focus question must be at most 300 characters.');
        return null;
      }
      if (effectiveQuestions.length >= 10) {
        setValidationError('At most 10 focus questions are allowed.');
        return null;
      }
      effectiveQuestions = effectiveQuestions.includes(pendingDraft)
        ? effectiveQuestions
        : [...effectiveQuestions, pendingDraft];
      setParams((prev) => ({
        ...prev,
        focusQuestions: effectiveQuestions,
        questionDraft: '',
      }));
    }

    const { payload, error } = buildStrictAnalyzeRequest(
      {
        task: params.task,
        language: params.language,
        maxOutputTokens: params.maxOutputTokens,
        temperature: params.temperature,
        chunkSize: params.chunkSize,
        chunkOverlap: params.chunkOverlap,
        customInstructions: params.customInstructions,
      },
      effectiveQuestions,
      llmConfig,
    );
    if (error || !payload) {
      setValidationError(error ?? 'Invalid analysis parameters.');
      return null;
    }
    setValidationError(null);
    return payload;
  };

  const handleStream = () => {
    const payload = preparePayload();
    if (!payload) {
      return;
    }
    void ai.startStream(documentId, payload);
  };

  const handleBatch = () => {
    const payload = preparePayload();
    if (!payload) {
      return;
    }
    void ai.runBatchAnalyze(documentId, payload);
  };

  const handleCopyOutput = async () => {
    if (!ai.outputText || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(ai.outputText);
      setCopiedOutput(true);
      window.setTimeout(() => setCopiedOutput(false), 1400);
    } catch {
      // Ignore clipboard failures
    }
  };

  const activeProvider = ai.activeProvider ?? ai.batchResult?.provider ?? ai.meta?.provider ?? null;
  const activeModel = ai.activeModel ?? ai.batchResult?.model ?? ai.meta?.model ?? null;
  const activeRequestId = ai.batchResult?.request_id ?? ai.meta?.request_id ?? null;

  return (
    <section
      className="workbench-folio-sheet"
      data-testid="ai-studio-panel"
      aria-label="AI analysis and live streaming studio"
      style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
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
        <div>
          <h3 style={{ margin: '0 0 2px', fontSize: '15px', fontWeight: 600 }}>
            AI Analysis &amp; Stream Studio
          </h3>
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-secondary)' }}>
            Execute live SSE token streaming or structured batch analysis with automatic free-tier failover.
          </p>
        </div>

        <TokenWaveform
          isStreaming={isStreaming}
          tokenCount={ai.tokenCount}
          tokensPerSecond={ai.tokensPerSecond}
        />
      </div>

      {(activeLlmLabel || cooldowns.length > 0 || ai.failoverOccurred) && (
        <ModelCooldownStatus
          configuredLabel={activeLlmLabel ?? 'Select LLM & API Key'}
          isConfigured={isLlmConfigured}
          activeProvider={activeProvider}
          activeModel={activeModel}
          failoverOccurred={ai.failoverOccurred}
          failoverEvent={ai.failoverEvent}
          cooldowns={cooldowns}
          onConfigure={onConfigureLlm}
        />
      )}

      <AnalysisControls value={params} onChange={setParams} disabled={isBusy} />

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        {isStreaming ? (
          <button
            type="button"
            data-testid="stop-stream-btn"
            onClick={ai.cancelStream}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              fontSize: '12.5px',
              fontWeight: 600,
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--status-error-border)',
              backgroundColor: 'var(--status-error-bg)',
              color: 'var(--status-error)',
            }}
          >
            <Square size={13} fill="currentColor" />
            <span>Stop Stream</span>
          </button>
        ) : (
          <button
            type="button"
            data-testid="start-stream-btn"
            disabled={!canRead || !canStream || isBatchLoading}
            onClick={handleStream}
            title={!canStream ? 'Requires ai:stream scope' : 'Stream tokens via POST SSE'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              fontSize: '12.5px',
              fontWeight: 600,
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              backgroundColor: 'var(--accent-stream)',
              color: 'var(--text-on-accent)',
              opacity: !canRead || !canStream || isBatchLoading ? 0.5 : 1,
            }}
          >
            <Radio size={14} />
            <span>Stream Live</span>
          </button>
        )}

        <button
          type="button"
          data-testid="run-batch-btn"
          disabled={!canRead || isBusy}
          onClick={handleBatch}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 14px',
            fontSize: '12.5px',
            fontWeight: 600,
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-strong)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-primary)',
            opacity: !canRead || isBusy ? 0.5 : 1,
          }}
        >
          <Play size={13} />
          <span>{isBatchLoading ? 'Analyzing…' : 'Run Batch'}</span>
        </button>

        {!canStream && (
          <span style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>
            Live streaming requires the <code className="mono">ai:stream</code> scope; batch analysis remains available.
          </span>
        )}
      </div>

      {validationError && (
        <ErrorBanner
          error={validationError}
          title="Invalid analysis parameters"
          onDismiss={() => setValidationError(null)}
        />
      )}

      {ai.error && (
        <ErrorBanner error={ai.error} title="Analysis error" onDismiss={ai.resetOutput} />
      )}

      {(ai.outputText ||
        isStreaming ||
        isBatchLoading ||
        ai.status === 'cancelled' ||
        ai.status === 'completed' ||
        ai.status === 'batch_completed') && (
        <div
          data-testid="ai-output-container"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            padding: '14px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--bg-canvas)',
            border: `1px solid ${isStreaming ? 'var(--accent-stream-border)' : 'var(--border-hairline)'}`,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
              fontSize: '11px',
              color: 'var(--text-secondary)',
            }}
          >
            <div className="mono" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span
                style={{
                  fontWeight: 600,
                  color:
                    ai.status === 'streaming'
                      ? 'var(--accent-stream)'
                      : ai.status === 'cancelled'
                        ? 'var(--status-warn)'
                        : 'var(--status-ok)',
                  textTransform: 'uppercase',
                }}
              >
                {ai.status.replace('_', ' ')}
              </span>
              {activeProvider && <span>{activeProvider}</span>}
              {activeModel && <span>· {activeModel}</span>}
              {ai.doneInfo && <span>· {ai.doneInfo.total_chunks} chunks</span>}
              {activeRequestId && <span>· req {activeRequestId.slice(0, 12)}</span>}
            </div>

            {ai.outputText && (
              <button
                type="button"
                onClick={() => void handleCopyOutput()}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '3px 8px',
                  fontSize: '11px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-hairline)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                {copiedOutput ? <Check size={11} color="var(--status-ok)" /> : <Copy size={11} />}
                <span>{copiedOutput ? 'Copied' : 'Copy'}</span>
              </button>
            )}
          </div>

          <div
            aria-live="polite"
            data-testid="ai-output-text"
            className="prose-measure"
            style={{
              fontSize: '13.5px',
              lineHeight: 1.65,
              whiteSpace: 'pre-wrap',
              color: 'var(--text-primary)',
              minHeight: '42px',
            }}
          >
            {isBatchLoading && !ai.outputText
              ? 'Running analysis…'
              : ai.outputText
                ? ai.outputText
                : !isStreaming && ai.status !== 'cancelled'
                  ? 'No text output was returned by the selected model. Try another model or adjust parameters.'
                  : ''}
            {isStreaming && (
              <span
                aria-hidden="true"
                style={{
                  display: 'inline-block',
                  width: '7px',
                  height: '14px',
                  marginLeft: '3px',
                  verticalAlign: 'text-bottom',
                  backgroundColor: 'var(--accent-stream)',
                }}
              />
            )}
          </div>

          {ai.batchResult && <TokenSplitBar usage={ai.batchResult.usage} />}
        </div>
      )}
    </section>
  );
}
