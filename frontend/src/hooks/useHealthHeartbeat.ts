import { useCallback, useEffect, useRef, useState } from 'react';
import type { HealthResponse } from '../types/api';

export type HealthState = 'checking' | 'ok' | 'degraded' | 'unreachable';

export interface HealthHeartbeatSnapshot {
  state: HealthState;
  data: HealthResponse | null;
  latencyMs: number | null;
  lastCheckedAt: string | null;
  errorMessage: string | null;
  refresh: () => void;
}

const DEFAULT_POLL_INTERVAL_MS = 15_000;

export function useHealthHeartbeat(pollIntervalMs = DEFAULT_POLL_INTERVAL_MS): HealthHeartbeatSnapshot {
  const [state, setState] = useState<HealthState>('checking');
  const [data, setData] = useState<HealthResponse | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const activeControllerRef = useRef<AbortController | null>(null);

  const checkHealth = useCallback(async () => {
    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;

    const start = performance.now();
    try {
      const response = await fetch('/health', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      const elapsed = Math.max(1, Math.round(performance.now() - start));

      if (!response.ok) {
        setState('degraded');
        setLatencyMs(elapsed);
        setErrorMessage(`Health probe returned HTTP ${response.status}`);
        setLastCheckedAt(new Date().toISOString());
        return;
      }

      const payload = (await response.json()) as HealthResponse;
      setData(payload);
      setLatencyMs(elapsed);
      setState(payload.status === 'ok' ? 'ok' : 'degraded');
      setErrorMessage(payload.status === 'ok' ? null : `Service status: ${payload.status}`);
      setLastCheckedAt(new Date().toISOString());
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setState('unreachable');
      setLatencyMs(null);
      setErrorMessage(err instanceof Error ? err.message : 'Unable to reach backend /health');
      setLastCheckedAt(new Date().toISOString());
    }
  }, []);

  useEffect(() => {
    void checkHealth();
    const intervalId = window.setInterval(() => {
      void checkHealth();
    }, pollIntervalMs);

    return () => {
      window.clearInterval(intervalId);
      activeControllerRef.current?.abort();
    };
  }, [checkHealth, pollIntervalMs]);

  return {
    state,
    data,
    latencyMs,
    lastCheckedAt,
    errorMessage,
    refresh: () => {
      void checkHealth();
    },
  };
}
