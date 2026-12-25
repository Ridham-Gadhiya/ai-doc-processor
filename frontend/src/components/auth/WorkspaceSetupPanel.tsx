import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { Cpu, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import type { AuthSessionState } from '../../hooks/useAuthSession';
import type { LLMConfigState } from '../../hooks/useLLMConfig';
import type { AuthHeaderMode } from '../../types/api';
import { STAGGER_ITEM } from '../motion/motionPresets';
import { LLMKeyForm } from './LLMKeyForm';

export interface WorkspaceSetupPanelProps {
  session: AuthSessionState;
  llm?: LLMConfigState;
}

export function WorkspaceSetupPanel({ session, llm }: WorkspaceSetupPanelProps) {
  const [workspaceKey, setWorkspaceKey] = useState(session.credentials.apiKey);
  const [showWorkspaceKey, setShowWorkspaceKey] = useState(false);

  useEffect(() => {
    setWorkspaceKey(session.credentials.apiKey);
  }, [session.credentials.apiKey]);

  const handleWorkspaceSubmit = async (event: FormEvent) => {
    event.preventDefault();
    await session.verify(workspaceKey, session.credentials.mode);
  };

  const handleModeChange = (mode: AuthHeaderMode) => {
    session.setMode(mode, { reverify: false });
  };

  return (
    <motion.section
      variants={STAGGER_ITEM}
      initial="hidden"
      animate="visible"
      className="workbench-folio-sheet"
      data-testid="workspace-setup-panel"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '18px',
        padding: '26px',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
          paddingBottom: '14px',
          borderBottom: '1px solid var(--border-hairline)',
        }}
      >
        <h2
          className="editorial-serif"
          style={{ margin: 0, fontSize: '28px', lineHeight: 1.15, color: 'var(--text-primary)' }}
        >
          Workspace Access &amp; Select LLM
        </h2>
        <p className="prose-measure" style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
          Unlock the workspace with your session key, then paste a provider key for live model switching.
        </p>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '24px',
          alignItems: 'start',
        }}
      >
        <form
          onSubmit={(e) => void handleWorkspaceSubmit(e)}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <KeyRound size={16} color="var(--accent-primary)" />
            <strong style={{ fontSize: '13.5px', fontWeight: 600 }}>1. Workspace API Key</strong>
          </div>

          <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-secondary)' }}>
            Enter your workspace credential (for local development: <code className="mono">dev-secret-key</code>).
          </p>

          <div
            role="group"
            aria-label="Authentication header mode"
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '4px',
              padding: '3px',
              borderRadius: 'var(--radius-sm)',
              backgroundColor: 'var(--bg-rail)',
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
                    padding: '6px 8px',
                    fontSize: '11px',
                    fontWeight: active ? 600 : 400,
                    borderRadius: '4px',
                    border: 'none',
                    backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {mode === 'x-workspace-key' ? 'X-Workspace-Key' : 'Bearer Token'}
                </button>
              );
            })}
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Workspace Key</span>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                type={showWorkspaceKey ? 'text' : 'password'}
                value={workspaceKey}
                onChange={(e) => setWorkspaceKey(e.target.value)}
                placeholder="dev-secret-key"
                aria-label="API Key"
                autoComplete="off"
                className="mono"
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: '8px 10px',
                  fontSize: '12px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-canvas)',
                }}
              />
              <button
                type="button"
                onClick={() => setShowWorkspaceKey((prev) => !prev)}
                aria-label={showWorkspaceKey ? 'Hide workspace key' : 'Show workspace key'}
                className="folio-interactive"
                style={{
                  padding: '6px 8px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-hairline)',
                  backgroundColor: 'var(--bg-subtle)',
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                {showWorkspaceKey ? <EyeOff size={14} /> : <Eye size={14} />}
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
              {/^(sk-|sk-ant-|AIza|gsk_|sk-or-|xai-)/.test(workspaceKey.trim()) && (
                <span style={{ color: 'var(--text-primary)', fontSize: '11.5px' }}>
                  That looks like an LLM key — select your provider &amp; paste it in{' '}
                  <strong>2. Select LLM &amp; API Key</strong> on the right, and enter{' '}
                  <code className="mono">dev-secret-key</code> here.
                </span>
              )}
            </div>
          )}

          <motion.button
            type="submit"
            className="folio-ink-cta"
            whileTap={{ scale: 0.98 }}
            disabled={!workspaceKey.trim() || session.status === 'verifying'}
            style={{
              marginTop: 'auto',
              padding: '9px 14px',
              fontSize: '12.5px',
              fontWeight: 600,
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              opacity: !workspaceKey.trim() || session.status === 'verifying' ? 0.55 : 1,
            }}
          >
            <ShieldCheck size={14} />
            <span>{session.status === 'verifying' ? 'Verifying…' : 'Verify Session'}</span>
          </motion.button>
        </form>

        {llm && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              paddingLeft: '4px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Cpu size={16} color="var(--accent-stream)" />
              <strong style={{ fontSize: '13.5px', fontWeight: 600 }}>
                2. Select LLM &amp; API Key
              </strong>
            </div>

            <LLMKeyForm
              llm={llm}
              inputTestId="homepage-llm-api-key"
              selectTestId="homepage-llm-preset"
              saveTestId="homepage-save-llm-btn"
            />
          </div>
        )}
      </div>
    </motion.section>
  );
}
