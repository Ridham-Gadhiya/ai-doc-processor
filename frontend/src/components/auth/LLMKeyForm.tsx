import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Eye, EyeOff, RefreshCw, Sparkles, Trash2, XCircle } from 'lucide-react';
import {
  DEFAULT_LLM_CONFIG,
  LLM_PRESETS,
  buildFallbackChainFromModels,
  detectPresetFromApiKey,
  enforceOpenRouterFreeModel,
  type LLMConfigState,
} from '../../hooks/useLLMConfig';
import type { LLMOverrideConfig, LLMProvider } from '../../types/api';

export interface LLMKeyFormProps {
  llm: LLMConfigState;
  inputTestId?: string;
  selectTestId?: string;
  saveTestId?: string;
  onSaved?: () => void;
}

const KEY_SYNC_DEBOUNCE_MS = 180;

export function LLMKeyForm({
  llm,
  inputTestId = 'llm-api-key-input',
  selectTestId = 'llm-preset-select',
  saveTestId = 'save-llm-btn',
  onSaved,
}: LLMKeyFormProps) {
  const [draft, setDraft] = useState<LLMOverrideConfig>(llm.config);
  const [showKey, setShowKey] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [autoDetectedLabel, setAutoDetectedLabel] = useState<string | null>(null);
  const lastSyncedKeyRef = useRef<string>('');
  const manualModelRef = useRef<string | null>(null);
  const prevExternalPresetRef = useRef<string>(llm.config.presetId);

  useEffect(() => {
    if (!savedMsg) {
      return;
    }
    const timer = window.setTimeout(() => setSavedMsg(null), 1800);
    return () => window.clearTimeout(timer);
  }, [savedMsg]);

  // Sync local draft only when external config transitions back to unconfigured (e.g. Clear button)
  useEffect(() => {
    const prevPreset = prevExternalPresetRef.current;
    prevExternalPresetRef.current = llm.config.presetId;
    if (prevPreset !== 'unconfigured' && llm.config.presetId === 'unconfigured') {
      lastSyncedKeyRef.current = '';
      manualModelRef.current = null;
      setAutoDetectedLabel(null);
      setDraft(DEFAULT_LLM_CONFIG);
    }
  }, [llm.config.presetId]);

  const activePreset = LLM_PRESETS.find((p) => p.id === draft.presetId) ?? null;
  const isUnconfigured = draft.presetId === 'unconfigured' || !activePreset;
  const isOpenRouter = draft.presetId === 'openrouter';
  const isCustomPreset = draft.presetId === 'custom';
  const supportsCatalog = Boolean(activePreset?.supportsLiveModelCatalog);
  const isCustomBaseUrlValid =
    !isCustomPreset || /^https?:\/\/[^/\s]+/i.test(draft.baseUrl.trim());

  // Debounced live key verification + /models catalog fetch after user stops typing/pasting
  useEffect(() => {
    if (!supportsCatalog || !activePreset) {
      return;
    }
    const trimmedKey = draft.apiKey.trim();
    const signature = `${activePreset.id}:${trimmedKey}`;
    if (trimmedKey.length < 8 || lastSyncedKeyRef.current === signature) {
      return;
    }

    const timer = window.setTimeout(() => {
      lastSyncedKeyRef.current = signature;
      void llm.syncCatalogFor(activePreset.id, trimmedKey, {
        autoActivate: true,
        preferredModel: manualModelRef.current ?? undefined,
      });
    }, KEY_SYNC_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [activePreset, draft.apiKey, llm, supportsCatalog]);

  const handlePresetChange = (presetId: string) => {
    setSavedMsg(null);
    setAutoDetectedLabel(null);
    lastSyncedKeyRef.current = '';
    manualModelRef.current = null;
    if (presetId === 'unconfigured') {
      setDraft(DEFAULT_LLM_CONFIG);
      return;
    }
    const preset = LLM_PRESETS.find((p) => p.id === presetId);
    if (!preset) {
      return;
    }
    const nextDraft: LLMOverrideConfig = {
      presetId: preset.id,
      provider: preset.provider,
      baseUrl: preset.defaultBaseUrl,
      model: preset.defaultModel,
      apiKey: draft.apiKey,
      fallbackChain: [],
    };
    setDraft(nextDraft);
    if (preset.supportsLiveModelCatalog) {
      const trimmedKey = draft.apiKey.trim();
      lastSyncedKeyRef.current = `${preset.id}:${trimmedKey}`;
      void llm.syncCatalogFor(preset.id, trimmedKey, {
        autoActivate: Boolean(trimmedKey),
      });
    }
  };

  const handleKeyChange = (rawNextKey: string) => {
    setSavedMsg(null);
    manualModelRef.current = null;
    const detected = detectPresetFromApiKey(rawNextKey);

    if (detected) {
      const matchedPreset = LLM_PRESETS.find((p) => p.id === detected.presetId);
      if (matchedPreset && draft.presetId !== 'custom') {
        setAutoDetectedLabel(`Detected ${matchedPreset.label}`);
        if (draft.presetId !== matchedPreset.id) {
          llm.primeCatalogFor?.(matchedPreset.id);
        }
        setDraft((prev) => ({
          presetId: matchedPreset.id,
          provider: matchedPreset.provider,
          baseUrl: matchedPreset.defaultBaseUrl,
          model: prev.presetId === matchedPreset.id ? prev.model : 'auto',
          apiKey: rawNextKey,
          fallbackChain: prev.presetId === matchedPreset.id ? prev.fallbackChain : [],
        }));
        return;
      }
    }

    setAutoDetectedLabel(null);
    setDraft((prev) => ({ ...prev, apiKey: rawNextKey }));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (isUnconfigured || !activePreset || !isCustomBaseUrlValid) {
      return;
    }
    const normalizedModel = isOpenRouter
      ? enforceOpenRouterFreeModel(draft.model || 'auto')
      : draft.model || 'auto';
    manualModelRef.current = normalizedModel;
    const dynamicChain = supportsCatalog
      ? buildFallbackChainFromModels(
          activePreset.provider,
          llm.catalogModels,
          normalizedModel === 'auto' ? undefined : normalizedModel,
        )
      : draft.fallbackChain;

    const nextToSave: LLMOverrideConfig = {
      ...draft,
      model: normalizedModel,
      fallbackChain: dynamicChain,
    };
    llm.saveConfig(nextToSave);
    setSavedMsg(`Saved ${activePreset.label} for this browser session.`);
    onSaved?.();
  };

  return (
    <form
      onSubmit={handleSubmit}
      style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12px' }}
    >
      {/* Always-visible API Key input for Zero-Config paste & auto-detect */}
      <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
          <span style={{ color: 'var(--text-secondary)' }}>
            API Key (paste to auto-detect provider)
          </span>
          {autoDetectedLabel && (
            <span
              data-testid="auto-detected-badge"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '11px',
                fontWeight: 600,
                color: 'var(--accent-stream)',
              }}
            >
              <Sparkles size={11} />
              {autoDetectedLabel}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <input
            type={showKey ? 'text' : 'password'}
            aria-label="LLM API Key"
            data-testid={inputTestId}
            value={draft.apiKey}
            onChange={(e) => handleKeyChange(e.target.value)}
            placeholder={activePreset?.keyPlaceholder ?? 'Paste gsk_, sk-or-v1-, AIza…'}
            autoComplete="off"
            className="mono"
            style={{
              flex: 1,
              minWidth: 0,
              padding: '7px 10px',
              fontSize: '12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-surface)',
            }}
          />
          <button
            type="button"
            onClick={() => setShowKey((prev) => !prev)}
            aria-label={showKey ? 'Hide LLM API key' : 'Show LLM API key'}
            style={{
              padding: '6px 8px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-hairline)',
              backgroundColor: 'var(--bg-surface)',
              display: 'inline-flex',
              alignItems: 'center',
            }}
          >
            {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </div>
      </label>

      <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <span style={{ color: 'var(--text-secondary)' }}>Select LLM</span>
        <select
          aria-label="Select LLM"
          data-testid={selectTestId}
          value={draft.presetId}
          onChange={(e) => handlePresetChange(e.target.value)}
          style={{
            padding: '7px 8px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-strong)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          <option value="unconfigured">Select LLM &amp; API Key…</option>
          {LLM_PRESETS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.label}
            </option>
          ))}
        </select>
      </label>

      {activePreset && (
        <p style={{ margin: 0, fontSize: '11.5px', color: 'var(--text-secondary)' }}>
          {activePreset.helperNote}
        </p>
      )}

      {/* Key Validation & Live Catalog Status */}
      {supportsCatalog && (llm.keyValidation !== 'idle' || llm.isLoadingCatalog) && (
        <div
          data-testid="key-validation-status"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '5px 8px',
            borderRadius: 'var(--radius-sm)',
            fontSize: '11.5px',
            backgroundColor:
              llm.keyValidation === 'invalid'
                ? 'var(--status-error-bg)'
                : llm.keyValidation === 'valid'
                  ? 'var(--status-ok-bg)'
                  : 'var(--bg-subtle)',
            border: `1px solid ${
              llm.keyValidation === 'invalid'
                ? 'var(--status-error-border)'
                : llm.keyValidation === 'valid'
                  ? 'var(--status-ok-border)'
                  : 'var(--border-hairline)'
            }`,
            color:
              llm.keyValidation === 'invalid'
                ? 'var(--status-error)'
                : llm.keyValidation === 'valid'
                  ? 'var(--status-ok)'
                  : 'var(--text-secondary)',
          }}
        >
          {llm.keyValidation === 'valid' ? (
            <CheckCircle2 size={13} />
          ) : llm.keyValidation === 'invalid' ? (
            <XCircle size={13} />
          ) : (
            <RefreshCw size={12} />
          )}
          <span>
            {llm.isLoadingCatalog
              ? 'Verifying key & loading live free models…'
              : llm.validationMessage ??
                (llm.keyValidation === 'valid'
                  ? `Key verified · ${llm.catalogModels.length} ${llm.catalogSource} free chat models`
                  : 'Using curated free models')}
          </span>
        </div>
      )}

      {/* Dynamic Model Dropdown for Live-Catalog Providers (OpenRouter, Groq, Gemini) */}
      {supportsCatalog && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ color: 'var(--text-secondary)' }}>
              Free Chat Models ({llm.catalogModels.length} · {llm.catalogSource})
            </span>
            <button
              type="button"
              onClick={() => {
                const trimmedKey = draft.apiKey.trim();
                lastSyncedKeyRef.current = `${activePreset!.id}:${trimmedKey}`;
                void llm.syncCatalogFor(activePreset!.id, trimmedKey, {
                  autoActivate: Boolean(trimmedKey),
                });
              }}
              disabled={llm.isLoadingCatalog}
              aria-label="Refresh free models"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '3px 8px',
                fontSize: '11px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-hairline)',
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
              }}
            >
              <RefreshCw size={10} />
              <span>{llm.isLoadingCatalog ? 'Loading…' : 'Sync'}</span>
            </button>
          </div>

          <select
            aria-label="Free Chat Model"
            data-testid="llm-model-select"
            value={draft.model || 'auto'}
            onChange={(e) => {
              const nextModel = isOpenRouter
                ? enforceOpenRouterFreeModel(e.target.value)
                : e.target.value;
              manualModelRef.current = nextModel;
              setDraft((prev) => ({
                ...prev,
                model: nextModel,
                fallbackChain: buildFallbackChainFromModels(
                  activePreset!.provider,
                  llm.catalogModels,
                  nextModel === 'auto' ? undefined : nextModel,
                ),
              }));
            }}
            className="mono"
            style={{
              padding: '7px 8px',
              fontSize: '11.5px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-surface)',
            }}
          >
            <option value="auto">
              Auto (Smart Switch · {llm.catalogModels.length} free models)
            </option>
            {llm.catalogModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.contextLength ? ` (${Math.round(m.contextLength / 1000)}k ctx)` : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      {isCustomPreset && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Protocol</span>
            <select
              aria-label="Custom LLM Protocol"
              value={draft.provider}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, provider: e.target.value as LLMProvider }))
              }
              style={{
                padding: '6px 8px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
              }}
            >
              <option value="openai_compatible">OpenAI-Compatible</option>
              <option value="anthropic">Anthropic</option>
              <option value="gemini">Google Gemini</option>
            </select>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Base URL</span>
            <input
              type="url"
              aria-label="Custom LLM Base URL"
              value={draft.baseUrl}
              onChange={(e) => setDraft((prev) => ({ ...prev, baseUrl: e.target.value }))}
              placeholder="https://api.example.com/v1"
              className="mono"
              style={{
                padding: '6px 8px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
              }}
            />
          </label>

          <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Model ID (or auto)</span>
            <input
              type="text"
              aria-label="Custom Model ID"
              value={draft.model}
              onChange={(e) => setDraft((prev) => ({ ...prev, model: e.target.value }))}
              placeholder="auto"
              className="mono"
              style={{
                padding: '6px 8px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-surface)',
              }}
            />
          </label>
        </div>
      )}

      {savedMsg && (
        <p
          role="status"
          style={{
            margin: 0,
            fontSize: '12px',
            color: 'var(--status-ok)',
            backgroundColor: 'var(--status-ok-bg)',
            border: '1px solid var(--status-ok-border)',
            borderRadius: 'var(--radius-sm)',
            padding: '6px 8px',
          }}
        >
          {savedMsg}
        </p>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginTop: 'auto' }}>
        <button
          type="button"
          onClick={() => {
            lastSyncedKeyRef.current = '';
            llm.clearConfig();
            setDraft(DEFAULT_LLM_CONFIG);
            setAutoDetectedLabel(null);
            setSavedMsg('Cleared LLM configuration.');
          }}
          disabled={!llm.isConfigured && isUnconfigured && !draft.apiKey}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '6px 10px',
            fontSize: '12px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-hairline)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-secondary)',
          }}
        >
          <Trash2 size={13} />
          <span>Clear</span>
        </button>

        <button
          type="submit"
          data-testid={saveTestId}
          disabled={
            isUnconfigured ||
            !isCustomBaseUrlValid ||
            (Boolean(activePreset?.requiresKey) && !draft.apiKey.trim())
          }
          style={{
            padding: '7px 14px',
            fontSize: '12px',
            fontWeight: 600,
            borderRadius: 'var(--radius-sm)',
            border: 'none',
            backgroundColor: 'var(--accent-stream)',
            color: 'var(--text-on-accent)',
            opacity:
              isUnconfigured ||
              !isCustomBaseUrlValid ||
              (Boolean(activePreset?.requiresKey) && !draft.apiKey.trim())
                ? 0.55
                : 1,
          }}
        >
          Save LLM &amp; Key
        </button>
      </div>
    </form>
  );
}
