import { useState, type KeyboardEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';

export interface FocusQuestionsEditorProps {
  questions: string[];
  onChange: (next: string[]) => void;
  draftValue?: string;
  onDraftChange?: (nextDraft: string) => void;
  onCommitQuestion?: (nextQuestions: string[]) => void;
  emphasized?: boolean;
  disabled?: boolean;
}

export function FocusQuestionsEditor({
  questions,
  onChange,
  draftValue,
  onDraftChange,
  onCommitQuestion,
  emphasized = false,
  disabled = false,
}: FocusQuestionsEditorProps) {
  const [internalDraft, setInternalDraft] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const draft = draftValue ?? internalDraft;
  const setDraft = onDraftChange ?? setInternalDraft;

  const handleAdd = () => {
    if (disabled) {
      return;
    }
    const trimmed = draft.trim();
    if (!trimmed) {
      return;
    }
    if (trimmed.length > 300) {
      setInputError('Focus question must be at most 300 characters.');
      return;
    }
    if (questions.length >= 10) {
      setInputError('At most 10 focus questions are allowed.');
      return;
    }
    const nextQuestions = [...questions, trimmed];
    if (onCommitQuestion) {
      onCommitQuestion(nextQuestions);
    } else {
      onChange(nextQuestions);
      setDraft('');
    }
    setInputError(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleAdd();
    }
  };

  return (
    <div
      data-testid="focus-questions-editor"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        padding: '10px 12px',
        borderRadius: 'var(--radius-md)',
        border: `1px solid ${emphasized ? 'var(--accent-stream-border)' : 'var(--border-hairline)'}`,
        backgroundColor: emphasized ? 'var(--accent-stream-tint)' : 'var(--bg-canvas)',
        opacity: disabled ? 0.72 : 1,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '12px', fontWeight: 600 }}>
          Focus Questions {emphasized ? '(Required for Q&A)' : '(Optional)'}
        </span>
        <span className="mono tabular-nums" style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
          {questions.length}/10 {draft.trim() ? '· ready to run' : ''}
        </span>
      </div>

      <div style={{ display: 'flex', gap: '6px' }}>
        <input
          type="text"
          value={draft}
          maxLength={300}
          disabled={disabled}
          onChange={(e) => {
            setDraft(e.target.value);
            if (inputError) {
              setInputError(null);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder="Ask a specific question about the document… (run directly or Add multiple)"
          aria-label="New focus question"
          style={{
            flex: 1,
            padding: '6px 9px',
            fontSize: '12px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-strong)',
            backgroundColor: 'var(--bg-surface)',
          }}
        />
        <button
          type="button"
          onClick={handleAdd}
          disabled={disabled || !draft.trim() || questions.length >= 10}
          aria-label="Add focus question"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '6px 10px',
            fontSize: '12px',
            fontWeight: 500,
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-hairline)',
            backgroundColor: 'var(--bg-surface)',
            opacity: disabled || !draft.trim() || questions.length >= 10 ? 0.5 : 1,
          }}
        >
          <Plus size={13} />
          <span>Add</span>
        </button>
      </div>

      {inputError && (
        <span role="alert" style={{ fontSize: '11px', color: 'var(--status-error)' }}>
          {inputError}
        </span>
      )}

      {questions.length > 0 && (
        <ul
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
          }}
        >
          {questions.map((q, idx) => (
            <li
              key={`${idx}-${q.slice(0, 12)}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '5px 8px',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-hairline)',
                fontSize: '12px',
              }}
            >
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{q}</span>
              <button
                type="button"
                disabled={disabled}
                aria-label={`Remove question ${idx + 1}`}
                onClick={() => onChange(questions.filter((_, i) => i !== idx))}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-muted)',
                  padding: '2px',
                  display: 'inline-flex',
                  flexShrink: 0,
                }}
              >
                <Trash2 size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
