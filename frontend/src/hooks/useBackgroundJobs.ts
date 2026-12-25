import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, getJobStatus, listJobs, type AuthCredentials } from '../api/client';
import type { JobStatusResponse } from '../types/api';

export interface BackgroundJobsState {
  jobs: JobStatusResponse[];
  total: number;
  isLoading: boolean;
  error: ApiError | Error | null;
  activeCount: number;
  refreshJobs: () => Promise<void>;
  trackJob: (jobId: string) => void;
  getJobForDocument: (documentId: string | null) => JobStatusResponse | null;
}

const POLL_INTERVAL_MS = 900;
const MAX_CONSECUTIVE_POLL_ERRORS = 3;

function isTerminal(status: JobStatusResponse['status']): boolean {
  return status === 'completed' || status === 'failed';
}

export function useBackgroundJobs(params: {
  credentials: AuthCredentials;
  isAuthenticated: boolean;
  canReadJobs: boolean;
}): BackgroundJobsState {
  const { credentials, isAuthenticated, canReadJobs } = params;
  const stableCredentials = useMemo(
    () => ({ apiKey: credentials.apiKey, mode: credentials.mode }),
    [credentials.apiKey, credentials.mode],
  );

  const [jobs, setJobs] = useState<JobStatusResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [trackedIds, setTrackedIds] = useState<string[]>([]);

  const trackedIdsRef = useRef<string[]>([]);
  trackedIdsRef.current = trackedIds;

  const listAbortRef = useRef<AbortController | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const knownJobIdsRef = useRef<Set<string>>(new Set());

  const upsertJob = useCallback((updated: JobStatusResponse) => {
    const isNew = !knownJobIdsRef.current.has(updated.job_id);
    if (isNew) {
      knownJobIdsRef.current.add(updated.job_id);
      setTotal((t) => t + 1);
    }
    setJobs((prev) => {
      const idx = prev.findIndex((item) => item.job_id === updated.job_id);
      if (idx === -1) {
        return [updated, ...prev];
      }
      const next = [...prev];
      next[idx] = updated;
      return next;
    });
  }, []);

  const refreshJobs = useCallback(async () => {
    if (!isAuthenticated || !canReadJobs) {
      listAbortRef.current?.abort();
      listAbortRef.current = null;
      setJobs([]);
      setTotal(0);
      setError(null);
      return;
    }

    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;

    setIsLoading(true);
    setError(null);
    try {
      const res = await listJobs(stableCredentials, { limit: 25, offset: 0 }, controller.signal);
      if (listAbortRef.current !== controller) {
        return;
      }
      setJobs(res.items);
      setTotal(res.total);
      const stillActive = res.items
        .filter((item) => !isTerminal(item.status))
        .map((item) => item.job_id);
      if (stillActive.length > 0) {
        setTrackedIds((prev) => Array.from(new Set([...prev, ...stillActive])));
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (listAbortRef.current === controller) {
        setError(err instanceof Error ? err : new Error('Failed to load background jobs.'));
      }
    } finally {
      if (listAbortRef.current === controller) {
        setIsLoading(false);
      }
    }
  }, [canReadJobs, stableCredentials, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || !canReadJobs) {
      listAbortRef.current?.abort();
      listAbortRef.current = null;
      pollAbortRef.current?.abort();
      pollAbortRef.current = null;
      setJobs([]);
      setTotal(0);
      setTrackedIds([]);
      setError(null);
      return;
    }
    void refreshJobs();
    return () => {
      const listCtrl = listAbortRef.current;
      listAbortRef.current = null;
      listCtrl?.abort();
      const pollCtrl = pollAbortRef.current;
      pollAbortRef.current = null;
      pollCtrl?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, canReadJobs, stableCredentials]);

  const trackJob = useCallback((jobId: string) => {
    if (!jobId) {
      return;
    }
    setTrackedIds((prev) => (prev.includes(jobId) ? prev : [jobId, ...prev]));
  }, []);

  const hasTrackedJobs = trackedIds.length > 0;

  // Non-overlapping recursive setTimeout poll loop while tracked jobs remain active
  useEffect(() => {
    if (!isAuthenticated || !canReadJobs || !hasTrackedJobs) {
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;
    let consecutiveErrors = 0;

    const runCycle = async () => {
      const idsToPoll = [...trackedIdsRef.current];
      if (cancelled || idsToPoll.length === 0) {
        return;
      }

      pollAbortRef.current?.abort();
      const controller = new AbortController();
      pollAbortRef.current = controller;

      const settled = await Promise.allSettled(
        idsToPoll.map(async (jobId) => ({
          jobId,
          snapshot: await getJobStatus(stableCredentials, jobId, controller.signal),
        })),
      );

      if (cancelled || pollAbortRef.current !== controller) {
        return;
      }

      const terminalIds: string[] = [];
      let authBlocked = false;
      let cycleError: ApiError | Error | null = null;

      for (let i = 0; i < settled.length; i += 1) {
        const result = settled[i];
        const jobId = idsToPoll[i];
        if (!result || !jobId) {
          continue;
        }
        if (result.status === 'fulfilled') {
          consecutiveErrors = 0;
          setError(null);
          upsertJob(result.value.snapshot);
          if (isTerminal(result.value.snapshot.status)) {
            terminalIds.push(jobId);
          }
        } else {
          const err = result.reason;
          if (err instanceof DOMException && err.name === 'AbortError') {
            return;
          }
          if (err instanceof ApiError && err.status === 404) {
            terminalIds.push(jobId);
            continue;
          }
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            authBlocked = true;
            cycleError = err;
            break;
          }
          cycleError = err instanceof Error ? err : new Error('Background job polling failed.');
        }
      }

      if (terminalIds.length > 0) {
        setTrackedIds((prev) => prev.filter((id) => !terminalIds.includes(id)));
      }

      if (authBlocked) {
        setError(cycleError);
        setTrackedIds([]);
        return;
      }

      if (cycleError) {
        consecutiveErrors += 1;
        setError(cycleError);
        if (consecutiveErrors >= MAX_CONSECUTIVE_POLL_ERRORS) {
          setTrackedIds([]);
          return;
        }
      }

      const remaining = trackedIdsRef.current.filter((id) => !terminalIds.includes(id));
      if (!cancelled && remaining.length > 0) {
        timerId = window.setTimeout(() => {
          void runCycle();
        }, POLL_INTERVAL_MS);
      }
    };

    void runCycle();

    return () => {
      cancelled = true;
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      const ctrl = pollAbortRef.current;
      pollAbortRef.current = null;
      ctrl?.abort();
    };
  }, [canReadJobs, hasTrackedJobs, isAuthenticated, stableCredentials, upsertJob]);

  const activeCount = useMemo(
    () => jobs.filter((job) => !isTerminal(job.status)).length,
    [jobs],
  );

  const getJobForDocument = useCallback(
    (documentId: string | null): JobStatusResponse | null => {
      if (!documentId) {
        return null;
      }
      return jobs.find((job) => job.document_id === documentId) ?? null;
    },
    [jobs],
  );

  return {
    jobs,
    total: Math.max(total, jobs.length),
    isLoading,
    error,
    activeCount,
    refreshJobs,
    trackJob,
    getJobForDocument,
  };
}
