import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, Cpu, Eye, EyeOff, KeyRound, Lock, LogOut, RefreshCw, ShieldCheck, X } from 'lucide-react';
import type { AuthSessionState } from '../../hooks/useAuthSession';
import type { HealthHeartbeatSnapshot } from '../../hooks/useHealthHeartbeat';
import type { LLMConfigState } from '../../hooks/useLLMConfig';
import type { AuthHeaderMode } from '../../types/api';
import { LLMKeyForm } from './LLMKeyForm';

export interface AuthSessionBarProps {
  session: AuthSessionState;
  llm?: LLMConfigState;
  health?: HealthHeartbeatSnapshot;
  openSignal?: { tab: 'workspace' | 'llm' | 'telemetry'; nonce: number } | null;
  onPopoverOpenChange?: (isOpen: boolean) => void;
}

const KNOWN_SCOPES = ['documents:read', 'documents:write', 'ai:stream', 'jobs:read'] as const;

export function AuthSessionBar({
  session,
  llm,
  health,
  openSignal,
  onPopoverOpenChange,
}: AuthSessionBarProps) {
  const [draftKey, setDraftKey] = useState(session.credentials.apiKey);
  const [showKey, setShowKey] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'workspace' | 'llm'>('workspace');

  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraftKey(session.credentials.apiKey);
  }, [session.credentials.apiKey]);

  useEffect(() => {
    onPopoverOpenChange?.(isOpen);
  }, [isOpen, onPopoverOpenChange]);

  useEffect(() => {
    if (!openSignal) {
      return;
    }
    if (openSignal.tab === 'telemetry') {
      setIsOpen((prev) => !prev);
    } else {
      setActiveTab(openSignal.tab);
      setIsOpen(true);
    }
  }, [openSignal]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-testid="health-heartbeat"]')) {
        return;
      }
      if (containerRef.current && !containerRef.current.contains(target)) {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [isOpen]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const result = await session.verify(draftKey, session.credentials.mode);
    if (result) {
      setIsOpen(false);
    }
  };

  const handleModeChange = (mode: AuthHeaderMode) => {
    const matchesVerified =
      session.status === 'authenticated' &&
      draftKey.trim() === session.credentials.apiKey.trim();
    session.setMode(mode, { reverify: matchesVerified });
  };

  const isAuthenticated = session.status === 'authenticated' && session.principal !== null;

  return (
    <div ref={containerRef} style={{ position: 'static' }}>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="Connection and Scopes Popover"
          data-testid="auth-session-popover"
          style={{
            position: 'absolute',
            top: 'calc(100% + 10px)',
            right: 0,
            zIndex: 60,
            width: 'min(420px, calc(100vw - 24px))',
            maxHeight: 'calc(100vh - 88px)',
            overflowY: 'auto',
            padding: '18px',
            borderRadius: 'var(--radius-lg)',
            backgroundColor: '#0F0F11',
            backdropFilter: 'blur(40px)',
            WebkitBackdropFilter: 'blur(40px)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            boxShadow: 'var(--shadow-popover)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {isAuthenticated ? (
                <ShieldCheck size={15} color="var(--text-primary)" />
              ) : (
                <KeyRound size={15} color="var(--text-secondary)" />
              )}
              <strong style={{ fontSize: '13.5px', fontWeight: 600 }}>Connection &amp; Scopes</strong>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close connection popover"
              className="folio-interactive"
              style={{
                border: '1px solid var(--border-hairline)',
                backgroundColor: 'var(--bg-card-carbon)',
                borderRadius: 'var(--radius-sm)',
                padding: '5px',
                display: 'inline-flex',
                alignItems: 'center',
              }}
            >
              <X size={14} />
            </button>
          </div>

          <div
            data-testid="telemetry-summary-band"
            style={{
              padding: '12px',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--bg-card-carbon)',
              border: '1px solid var(--border-hairline)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              fontSize: '12px',
            }}
          >
            {health && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="mono-tag" style={{ color: 'var(--text-muted)' }}>
                    Engine
                  </span>
                  <span className="mono-tag" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                    {health.state} {health.latencyMs !== null ? `· ${health.latencyMs}ms` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={health.refresh}
                  aria-label="Re-probe backend health"
                  className="folio-interactive"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    fontSize: '11px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-hairline)',
                    backgroundColor: '#0F0F11',
                  }}
                >
                  <RefreshCw size={11} />
                  <span>Probe</span>
                </button>
              </div>
            )}

            {llm && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <span className="mono-tag" style={{ color: 'var(--text-muted)' }}>
                  LLM Engine
                </span>
                <span
                  data-testid="llm-config-toggle"
                  className="mono"
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 500,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Cpu size={12} color="var(--text-secondary)" />
                  {llm.activeLabel}
                </span>
              </div>
            )}

            {isAuthenticated && session.principal ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', paddingTop: '6px', borderTop: '1px solid var(--border-hairline)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="mono-tag" style={{ color: 'var(--text-muted)' }}>
                    Key ID
                  </span>
                  <span className="mono" style={{ fontSize: '11.5px', fontWeight: 600 }} data-testid="popover-principal-id">
                    {session.principal.key_id}
                  </span>
                </div>
                <div aria-label="Granted scopes" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {KNOWN_SCOPES.map((scope) => {
                    const granted = session.principal?.scopes.includes(scope) ?? false;
                    return (
                      <div
                        key={scope}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '4px 8px',
                          borderRadius: '6px',
                          backgroundColor: granted ? 'rgba(255, 255, 255, 0.05)' : 'transparent',
                          border: '1px solid var(--border-hairline)',
                        }}
                      >
                        <span className="mono-tag" style={{ color: granted ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                          {scope}
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: granted ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                          {granted ? <Check size={11} /> : <Lock size={11} />}
                          {granted ? 'Granted' : 'Denied'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                <span className="mono-tag" style={{ color: 'var(--text-muted)' }}>Workspace</span>
                <span className="mono">Not connected</span>
              </div>
            )}
          </div>

          {llm && (
            <div
              role="tablist"
              aria-label="Credential type"
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '4px',
                padding: '3px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--bg-card-carbon)',
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'workspace'}
                onClick={() => setActiveTab('workspace')}
                style={{
                  padding: '6px 8px',
                  fontSize: '12px',
                  fontWeight: activeTab === 'workspace' ? 600 : 400,
                  border: 'none',
                  borderRadius: '6px',
                  backgroundColor: activeTab === 'workspace' ? 'rgba(255, 255, 255, 0.1)' : 'transparent',
                }}
              >
                Workspace Key
              </button>
              <button
                type="button"
                role="tab"
                data-testid="tab-llm-byok"
                aria-selected={activeTab === 'llm'}
                onClick={() => setActiveTab('llm')}
                style={{
                  padding: '6px 8px',
                  fontSize: '12px',
                  fontWeight: activeTab === 'llm' ? 600 : 400,
                  border: 'none',
                  borderRadius: '6px',
                  backgroundColor: activeTab === 'llm' ? 'rgba(255, 255, 255, 0.1)' : 'transparent',
                }}
              >
                Select LLM &amp; API Key
              </button>
            </div>
          )}

          {activeTab === 'workspace' || !llm ? (
            <>
              <div
                role="group"
                aria-label="Authentication header mode"
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '4px',
                  padding: '3px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-card-carbon)',
                }}
              >
                {(['x-workspace-key', 'bearer'] as const).map((mode) => {
                  const active = session.credentials.mode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => handleModeChange(mode)}
                      aria-pressed={active}
                      className="mono"
                      style={{
                        padding: '5px 8px',
                        fontSize: '11px',
                        fontWeight: active ? 600 : 400,
                        borderRadius: '6px',
                        border: 'none',
                        backgroundColor: active ? 'rgba(255, 255, 255, 0.1)' : 'transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {mode === 'x-workspace-key' ? 'X-Workspace-Key' : 'Bearer Token'}
                    </button>
                  );
                })}
              </div>

              <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>
                    Workspace Access Key (this browser session only)
                  </span>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={draftKey}
                      onChange={(e) => setDraftKey(e.target.value)}
                      placeholder="dev-secret-key"
                      aria-label="API Key"
                      autoComplete="off"
                      className="mono"
                      style={{
                        flex: 1,
                        minWidth: 0,
                        padding: '7px 10px',
                        fontSize: '12px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-vault)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((prev) => !prev)}
                      aria-label={showKey ? 'Hide API key' : 'Show API key'}
                      className="folio-interactive"
                      style={{
                        padding: '6px 8px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-hairline)',
                        backgroundColor: 'var(--bg-card-carbon)',
                        display: 'inline-flex',
                        alignItems: 'center',
                      }}
                    >
                      {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </label>

                {session.error && (
                  <div
                    role="alert"
                    style={{
                      fontSize: '12px',
                      color: 'var(--status-error)',
                      backgroundColor: 'var(--status-error-bg)',
                      border: '1px solid var(--status-error-border)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '7px 9px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                  >
                    <span>{session.error.message}</span>
                    {/^(sk-|sk-ant-|AIza|gsk_|sk-or-|xai-)/.test(draftKey.trim()) && (
                      <span style={{ color: 'var(--text-primary)', fontSize: '11.5px' }}>
                        That looks like an LLM key. Enter <code className="mono">dev-secret-key</code>{' '}
                        here, and paste your LLM key in <strong>Select LLM &amp; API Key</strong>.
                      </span>
                    )}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftKey('');
                      session.disconnect();
                    }}
                    disabled={!session.credentials.apiKey && !draftKey}
                    className="folio-interactive"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '6px 10px',
                      fontSize: '12px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-hairline)',
                      backgroundColor: 'var(--bg-card-carbon)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <LogOut size={13} />
                    <span>Clear</span>
                  </button>

                  <button
                    type="submit"
                    disabled={!draftKey.trim() || session.status === 'verifying'}
                    className="folio-ink-cta"
                    style={{
                      padding: '6px 14px',
                      fontSize: '12px',
                      fontWeight: 600,
                      borderRadius: 'var(--radius-sm)',
                      border: 'none',
                      opacity: !draftKey.trim() || session.status === 'verifying' ? 0.5 : 1,
                    }}
                  >
                    {session.status === 'verifying' ? 'Verifying…' : 'Verify Session'}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <LLMKeyForm llm={llm} />
          )}
        </div>
      )}
    </div>
  );
}
