import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, analyzeDocument, type AuthCredentials } from '../api/client';
import { streamDocumentAnalysis } from '../api/sse';
import type {
  CooldownSnapshot,
  DocumentAnalysisResponse,
  DocumentAnalyzeRequest,
  LLMOverrideConfig,
  LLMProvider,
  StreamDoneEvent,
  StreamFailoverEvent,
  StreamMetaEvent,
} from '../types/api';

export type AiExecutionStatus =
  | 'idle'
  | 'streaming'
  | 'completed'
  | 'cancelled'
  | 'batch_loading'
  | 'batch_completed'
  | 'error';

export interface AiStreamState {
  status: AiExecutionStatus;
  outputText: string;
  tokenCount: number;
  tokensPerSecond: number;
  meta: StreamMetaEvent | null;
  doneInfo: StreamDoneEvent | null;
  batchResult: DocumentAnalysisResponse | null;
  failoverEvent: StreamFailoverEvent | null;
  failoverOccurred: boolean;
  activeProvider: LLMProvider | null;
  activeModel: string | null;
  attemptedModels: string[];
  error: ApiError | Error | null;
  startStream: (documentId: string, payload: DocumentAnalyzeRequest) => Promise<void>;
  cancelStream: () => void;
  runBatchAnalyze: (documentId: string, payload: DocumentAnalyzeRequest) => Promise<void>;
  resetOutput: () => void;
}

export function useAiStream(params: {
  credentials: AuthCredentials;
  selectedDocumentId: string | null;
  llmOverride?: LLMOverrideConfig | null;
  onCooldownsUpdated?: (cooldowns: CooldownSnapshot[]) => void;
}): AiStreamState {
  const { credentials, selectedDocumentId, llmOverride = null, onCooldownsUpdated } = params;
  const stableCredentials = useMemo(
    () => ({ apiKey: credentials.apiKey, mode: credentials.mode }),
    [credentials.apiKey, credentials.mode],
  );
  const stableLlm = useMemo(
    () =>
      llmOverride
        ? {
            presetId: llmOverride.presetId,
            provider: llmOverride.provider,
            baseUrl: llmOverride.baseUrl,
            model: llmOverride.model,
            apiKey: llmOverride.apiKey,
            fallbackChain: llmOverride.fallbackChain,
          }
        : null,
    [
      llmOverride?.presetId,
      llmOverride?.provider,
      llmOverride?.baseUrl,
      llmOverride?.model,
      llmOverride?.apiKey,
      llmOverride?.fallbackChain,
    ],
  );

  const [status, setStatus] = useState<AiExecutionStatus>('idle');
  const [outputText, setOutputText] = useState('');
  const [tokenCount, setTokenCount] = useState(0);
  const [tokensPerSecond, setTokensPerSecond] = useState(0);
  const [meta, setMeta] = useState<StreamMetaEvent | null>(null);
  const [doneInfo, setDoneInfo] = useState<StreamDoneEvent | null>(null);
  const [batchResult, setBatchResult] = useState<DocumentAnalysisResponse | null>(null);
  const [failoverEvent, setFailoverEvent] = useState<StreamFailoverEvent | null>(null);
  const [failoverOccurred, setFailoverOccurred] = useState(false);
  const [activeProvider, setActiveProvider] = useState<LLMProvider | null>(null);
  const [activeModel, setActiveModel] = useState<string | null>(null);
  const [attemptedModels, setAttemptedModels] = useState<string[]>([]);
  const [error, setError] = useState<ApiError | Error | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const resetOutput = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus('idle');
    setOutputText('');
    setTokenCount(0);
    setTokensPerSecond(0);
    setMeta(null);
    setDoneInfo(null);
    setBatchResult(null);
    setFailoverEvent(null);
    setFailoverOccurred(false);
    setActiveProvider(null);
    setActiveModel(null);
    setAttemptedModels([]);
    setError(null);
  }, []);

  useEffect(() => {
    resetOutput();
    return () => {
      const controller = abortRef.current;
      abortRef.current = null;
      controller?.abort();
    };
  }, [selectedDocumentId, resetOutput]);

  const cancelStream = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setStatus((prev) => (prev === 'streaming' || prev === 'batch_loading' ? 'cancelled' : prev));
    }
  }, []);

  const syncCooldownsFromError = useCallback(
    (details: unknown) => {
      if (
        onCooldownsUpdated &&
        details &&
        typeof details === 'object' &&
        !Array.isArray(details) &&
        Array.isArray((details as Record<string, unknown>).cooldowns)
      ) {
        onCooldownsUpdated((details as Record<string, unknown>).cooldowns as CooldownSnapshot[]);
      }
    },
    [onCooldownsUpdated],
  );

  const startStream = useCallback(
    async (documentId: string, payload: DocumentAnalyzeRequest) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setStatus('streaming');
      setOutputText('');
      setTokenCount(0);
      setTokensPerSecond(0);
      setMeta(null);
      setDoneInfo(null);
      setBatchResult(null);
      setFailoverEvent(null);
      setFailoverOccurred(false);
      setActiveProvider(null);
      setActiveModel(null);
      setAttemptedModels([]);
      setError(null);

      const startedAt = performance.now();
      let receivedTokens = 0;
      let sawStreamError = false;

      try {
        await streamDocumentAnalysis(
          stableCredentials,
          documentId,
          payload,
          {
            onMeta: (event) => {
              if (abortRef.current !== controller) {
                return;
              }
              setMeta(event);
              setActiveProvider(event.provider);
              setActiveModel(event.model);
              setFailoverOccurred(Boolean(event.failover_occurred));
              setAttemptedModels(event.attempted_models ?? [event.model]);
              if (event.cooldowns && onCooldownsUpdated) {
                onCooldownsUpdated(event.cooldowns);
              }
            },
            onFailover: (event) => {
              if (abortRef.current !== controller) {
                return;
              }
              setFailoverEvent(event);
              setFailoverOccurred(true);
            },
            onToken: (event) => {
              if (abortRef.current !== controller) {
                return;
              }
              receivedTokens += 1;
              const elapsedSec = Math.max(0.05, (performance.now() - startedAt) / 1000);
              setOutputText((prev) => prev + event.token);
              setTokenCount(receivedTokens);
              setTokensPerSecond(receivedTokens / elapsedSec);
            },
            onDone: (event) => {
              if (abortRef.current !== controller) {
                return;
              }
              setDoneInfo(event);
              if (event.provider) setActiveProvider(event.provider);
              if (event.model) setActiveModel(event.model);
              if (typeof event.failover_occurred === 'boolean') {
                setFailoverOccurred(event.failover_occurred);
              }
              if (event.attempted_models) {
                setAttemptedModels(event.attempted_models);
              }
              if (event.cooldowns && onCooldownsUpdated) {
                onCooldownsUpdated(event.cooldowns);
              }
            },
            onErrorEvent: (event) => {
              if (abortRef.current !== controller) {
                return;
              }
              sawStreamError = true;
              syncCooldownsFromError(event.details);
              setError(
                new ApiError({
                  status: 502,
                  code: event.code,
                  message: event.message,
                  details: event.details,
                  requestId: event.request_id,
                }),
              );
              setStatus('error');
            },
          },
          controller.signal,
          stableLlm,
        );

        if (abortRef.current === controller && !sawStreamError) {
          setStatus('completed');
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (abortRef.current === controller) {
            setStatus('cancelled');
          }
          return;
        }
        if (abortRef.current === controller) {
          if (err instanceof ApiError) {
            syncCooldownsFromError(err.details);
          }
          setError(err instanceof Error ? err : new Error('Streaming failed unexpectedly.'));
          setStatus('error');
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [onCooldownsUpdated, stableCredentials, stableLlm, syncCooldownsFromError],
  );

  const runBatchAnalyze = useCallback(
    async (documentId: string, payload: DocumentAnalyzeRequest) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setStatus('batch_loading');
      setOutputText('');
      setTokenCount(0);
      setTokensPerSecond(0);
      setMeta(null);
      setDoneInfo(null);
      setBatchResult(null);
      setFailoverEvent(null);
      setFailoverOccurred(false);
      setActiveProvider(null);
      setActiveModel(null);
      setAttemptedModels([]);
      setError(null);

      try {
        const result = await analyzeDocument(
          stableCredentials,
          documentId,
          payload,
          controller.signal,
          stableLlm,
        );
        if (abortRef.current !== controller) {
          return;
        }
        setBatchResult(result);
        setOutputText(result.output);
        setTokenCount(result.usage.completion_tokens);
        setActiveProvider(result.provider);
        setActiveModel(result.model);
        setFailoverOccurred(Boolean(result.failover_occurred));
        setAttemptedModels(result.attempted_models ?? [result.model]);
        if (result.cooldowns && onCooldownsUpdated) {
          onCooldownsUpdated(result.cooldowns);
        }
        setStatus('batch_completed');
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (abortRef.current === controller) {
            setStatus('cancelled');
          }
          return;
        }
        if (abortRef.current === controller) {
          if (err instanceof ApiError) {
            syncCooldownsFromError(err.details);
          }
          setError(err instanceof Error ? err : new Error('Batch analysis failed.'));
          setStatus('error');
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [onCooldownsUpdated, stableCredentials, stableLlm, syncCooldownsFromError],
  );

  return {
    status,
    outputText,
    tokenCount,
    tokensPerSecond,
    meta,
    doneInfo,
    batchResult,
    failoverEvent,
    failoverOccurred,
    activeProvider,
    activeModel,
    attemptedModels,
    error,
    startStream,
    cancelStream,
    runBatchAnalyze,
    resetOutput,
  };
}
