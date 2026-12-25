import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, fetchWhoAmI, type AuthCredentials } from '../api/client';
import type { AuthHeaderMode, WhoAmIResponse } from '../types/api';

const SESSION_KEY_STORAGE = 'folio_session_api_key';
const SESSION_MODE_STORAGE = 'folio_session_auth_mode';

export type AuthStatus = 'unauthenticated' | 'verifying' | 'authenticated' | 'error';

export interface AuthSessionState {
  credentials: AuthCredentials;
  status: AuthStatus;
  principal: WhoAmIResponse | null;
  error: ApiError | Error | null;
  verify: (nextKey?: string, nextMode?: AuthHeaderMode) => Promise<WhoAmIResponse | null>;
  setMode: (mode: AuthHeaderMode, options?: { reverify?: boolean }) => void;
  disconnect: () => void;
  hasScope: (scope: string) => boolean;
  hasAllScopes: (...scopes: string[]) => boolean;
}

function readSessionStorage(key: string): string {
  try {
    return window.sessionStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeSessionStorage(key: string, value: string): void {
  try {
    if (value) {
      window.sessionStorage.setItem(key, value);
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore restricted storage environments
  }
}

export function useAuthSession(): AuthSessionState {
  const initialKey = readSessionStorage(SESSION_KEY_STORAGE);
  const storedMode = readSessionStorage(SESSION_MODE_STORAGE);
  const initialMode: AuthHeaderMode =
    storedMode === 'bearer'
      ? 'bearer'
      : storedMode === 'x-api-key'
        ? 'x-api-key'
        : 'x-workspace-key';

  const [credentials, setCredentials] = useState<AuthCredentials>({
    apiKey: initialKey,
    mode: initialMode,
  });
  const [status, setStatus] = useState<AuthStatus>(initialKey ? 'verifying' : 'unauthenticated');
  const [principal, setPrincipal] = useState<WhoAmIResponse | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const verify = useCallback(
    async (nextKey?: string, nextMode?: AuthHeaderMode): Promise<WhoAmIResponse | null> => {
      const apiKey = (nextKey ?? credentials.apiKey).trim();
      const mode = nextMode ?? credentials.mode;

      abortRef.current?.abort();
      abortRef.current = null;

      if (!apiKey) {
        setCredentials({ apiKey: '', mode });
        writeSessionStorage(SESSION_KEY_STORAGE, '');
        setPrincipal(null);
        setError(null);
        setStatus('unauthenticated');
        return null;
      }

      const controller = new AbortController();
      abortRef.current = controller;

      setCredentials({ apiKey, mode });
      writeSessionStorage(SESSION_MODE_STORAGE, mode);
      setStatus('verifying');
      setError(null);

      try {
        const whoami = await fetchWhoAmI({ apiKey, mode }, controller.signal);
        if (abortRef.current !== controller) {
          return null;
        }
        // Persist credential to sessionStorage only after server verifies it
        writeSessionStorage(SESSION_KEY_STORAGE, apiKey);
        setPrincipal(whoami);
        setStatus('authenticated');
        return whoami;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return null;
        }
        if (abortRef.current !== controller) {
          return null;
        }
        writeSessionStorage(SESSION_KEY_STORAGE, '');
        setPrincipal(null);
        setStatus('error');
        setError(err instanceof Error ? err : new Error('Authentication failed.'));
        return null;
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [credentials.apiKey, credentials.mode],
  );

  useEffect(() => {
    if (initialKey) {
      void verify(initialKey, initialMode);
    }
    return () => {
      const controller = abortRef.current;
      abortRef.current = null;
      controller?.abort();
    };
    // Run only once on mount if sessionStorage already holds a key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setMode = useCallback(
    (mode: AuthHeaderMode, options: { reverify?: boolean } = {}) => {
      setCredentials((prev) => ({ ...prev, mode }));
      writeSessionStorage(SESSION_MODE_STORAGE, mode);
      const shouldReverify = options.reverify ?? Boolean(credentials.apiKey.trim() && status === 'authenticated');
      if (shouldReverify && credentials.apiKey.trim()) {
        void verify(credentials.apiKey, mode);
      }
    },
    [credentials.apiKey, status, verify],
  );

  const disconnect = useCallback(() => {
    const controller = abortRef.current;
    abortRef.current = null;
    controller?.abort();
    writeSessionStorage(SESSION_KEY_STORAGE, '');
    setCredentials((prev) => ({ ...prev, apiKey: '' }));
    setPrincipal(null);
    setError(null);
    setStatus('unauthenticated');
  }, []);

  const hasScope = useCallback(
    (scope: string): boolean => {
      return Boolean(principal?.scopes.includes(scope));
    },
    [principal],
  );

  const hasAllScopes = useCallback(
    (...scopes: string[]): boolean => {
      if (!principal) {
        return false;
      }
      return scopes.every((s) => principal.scopes.includes(s));
    },
    [principal],
  );

  return {
    credentials,
    status,
    principal,
    error,
    verify,
    setMode,
    disconnect,
    hasScope,
    hasAllScopes,
  };
}
