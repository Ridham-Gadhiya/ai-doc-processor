import { useState } from 'react';
import { AlertCircle, Check, Copy, X } from 'lucide-react';
import { ApiError } from '../../api/client';

export interface ErrorBannerProps {
  error: ApiError | Error | string | null;
  title?: string;
  onDismiss?: () => void;
}

export function ErrorBanner({ error, title, onDismiss }: ErrorBannerProps) {
  const [copiedReqId, setCopiedReqId] = useState(false);

  if (!error) {
    return null;
  }

  const isApiErr = error instanceof ApiError;
  const message = typeof error === 'string' ? error : error.message;
  const code = isApiErr ? error.code : null;
  const requestId = isApiErr ? error.requestId : null;
  const validationErrors = isApiErr ? error.validationErrors : [];
  const missingScopes =
    isApiErr &&
    error.details &&
    typeof error.details === 'object' &&
    !Array.isArray(error.details) &&
    Array.isArray((error.details as Record<string, unknown>).missing_scopes)
      ? ((error.details as Record<string, unknown>).missing_scopes as string[])
      : [];

  const handleCopyRequestId = async () => {
    if (!requestId || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(requestId);
      setCopiedReqId(true);
      window.setTimeout(() => setCopiedReqId(false), 1500);
    } catch {
      // Ignore clipboard denials
    }
  };

  return (
    <div
      role="alert"
      data-testid="error-banner"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        padding: '12px 14px',
        borderRadius: 'var(--radius-md)',
        backgroundColor: 'var(--status-error-bg)',
        border: '1px solid var(--status-error-border)',
        color: 'var(--status-error)',
        fontSize: '13px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', minWidth: 0 }}>
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} aria-hidden="true" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 600 }}>{title ?? 'Request error'}</span>
              {code && (
                <code
                  className="mono"
                  style={{
                    fontSize: '11px',
                    padding: '1px 6px',
                    borderRadius: '4px',
                    backgroundColor: 'var(--bg-chip-muted)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  {code}
                </code>
              )}
              {isApiErr && error.status > 0 && (
                <span className="mono tabular-nums" style={{ fontSize: '11px', opacity: 0.85 }}>
                  HTTP {error.status}
                </span>
              )}
            </div>
            <p style={{ margin: 0, color: 'var(--text-primary)', lineHeight: 1.45 }}>{message}</p>
          </div>
        </div>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss error"
            style={{
              border: 'none',
              background: 'transparent',
              color: 'var(--status-error)',
              padding: '2px',
              borderRadius: '4px',
              display: 'inline-flex',
            }}
          >
            <X size={15} />
          </button>
        )}
      </div>

      {validationErrors.length > 0 && (
        <ul
          style={{
            margin: '0 0 0 24px',
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            fontSize: '12px',
            color: 'var(--text-primary)',
          }}
        >
          {validationErrors.map((item, idx) => (
            <li key={`${item.loc.join('.')}-${idx}`}>
              <code className="mono" style={{ fontSize: '11px', fontWeight: 600 }}>
                {item.loc.join('.')}
              </code>
              : {item.msg}
            </li>
          ))}
        </ul>
      )}

      {missingScopes.length > 0 && (
        <div
          style={{
            marginLeft: '24px',
            fontSize: '12px',
            color: 'var(--text-primary)',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            flexWrap: 'wrap',
          }}
        >
          <span>Missing scope(s):</span>
          {missingScopes.map((scope) => (
            <code
              key={scope}
              className="mono"
              style={{
                fontSize: '11px',
                padding: '1px 6px',
                borderRadius: '4px',
                backgroundColor: 'var(--bg-subtle)',
                border: '1px solid var(--status-error-border)',
              }}
            >
              {scope}
            </code>
          ))}
        </div>
      )}

      {requestId && (
        <div
          style={{
            marginLeft: '24px',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '11px',
            color: 'var(--text-secondary)',
          }}
        >
          <span>Request ID:</span>
          <code className="mono">{requestId}</code>
          <button
            type="button"
            onClick={() => void handleCopyRequestId()}
            aria-label="Copy request ID"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '2px 6px',
              fontSize: '11px',
              borderRadius: '4px',
              border: '1px solid var(--status-error-border)',
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
            }}
          >
            {copiedReqId ? <Check size={11} /> : <Copy size={11} />}
            <span>{copiedReqId ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
