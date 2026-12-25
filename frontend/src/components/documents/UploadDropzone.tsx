import { useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { motion } from 'framer-motion';
import { ChevronDown, ChevronRight, FileText, Lock, Plus, Upload, X } from 'lucide-react';
import {
  ALLOWED_EXTENSIONS,
  DEFAULT_UPLOAD_METADATA_DRAFT,
  buildStrictUploadMetadata,
  validateUploadFile,
  type UploadMetadataDraft,
} from '../../api/validation';
import type { ApiError } from '../../api/client';
import type { AnalysisTask, DocumentClassification, DocumentUploadMetadata } from '../../types/api';
import { ErrorBanner } from '../feedback/ErrorBanner';
import { ChunkStrideVisualizer } from '../motion/ChunkStrideVisualizer';
import { SPRING_SNAPPY, STAGGER_ITEM } from '../motion/motionPresets';
import { UploadProgressBar } from '../motion/UploadProgressBar';

export interface UploadDropzoneProps {
  isAuthenticated: boolean;
  canWrite: boolean;
  uploadStatus: 'idle' | 'uploading' | 'done' | 'error';
  uploadProgress: number | null;
  uploadError: ApiError | Error | null;
  onUpload: (file: File, metadata: DocumentUploadMetadata | null) => Promise<boolean>;
  onResetFeedback: () => void;
}

const CLASSIFICATIONS: readonly DocumentClassification[] = ['public', 'internal', 'confidential'];
const TASKS: readonly { value: AnalysisTask; label: string }[] = [
  { value: 'summarize', label: 'Summarize' },
  { value: 'extract_entities', label: 'Entities' },
  { value: 'classify', label: 'Classify' },
  { value: 'qa', label: 'Q&A' },
];

export function UploadDropzone({
  isAuthenticated,
  canWrite,
  uploadStatus,
  uploadProgress,
  uploadError,
  onUpload,
  onResetFeedback,
}: UploadDropzoneProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isDropHovered, setIsDropHovered] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const [showOptions, setShowOptions] = useState(false);
  const [draft, setDraft] = useState<UploadMetadataDraft>(DEFAULT_UPLOAD_METADATA_DRAFT);
  const [tagInput, setTagInput] = useState('');

  const handleFilePicked = (file: File | undefined) => {
    onResetFeedback();
    if (!file) {
      return;
    }
    const check = validateUploadFile(file);
    if (!check.valid) {
      setSelectedFile(null);
      setClientError(check.error);
      return;
    }
    setClientError(null);
    setSelectedFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (!isAuthenticated || !canWrite) {
      return;
    }
    handleFilePicked(event.dataTransfer.files?.[0]);
  };

  const handleAddTag = () => {
    const cleaned = tagInput.trim().toLowerCase();
    if (!cleaned) {
      return;
    }
    if (cleaned.length > 40) {
      setClientError('Each tag must be at most 40 characters.');
      return;
    }
    if (draft.tags.length >= 20) {
      setClientError('At most 20 tags are allowed.');
      return;
    }
    if (!draft.tags.includes(cleaned)) {
      setDraft((prev) => ({ ...prev, tags: [...prev.tags, cleaned] }));
    }
    setTagInput('');
    setClientError(null);
  };

  const handleTagKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      handleAddTag();
    }
  };

  const handleUploadSubmit = async () => {
    if (!selectedFile) {
      setClientError('Select a .txt, .md, or .pdf document first.');
      return;
    }
    const fileCheck = validateUploadFile(selectedFile);
    if (!fileCheck.valid) {
      setClientError(fileCheck.error);
      return;
    }
    let effectiveDraft = draft;
    const pendingTag = tagInput.trim().toLowerCase();
    if (pendingTag) {
      if (pendingTag.length > 40) {
        setClientError('Each tag must be at most 40 characters.');
        return;
      }
      if (!draft.tags.includes(pendingTag)) {
        if (draft.tags.length >= 20) {
          setClientError('At most 20 tags are allowed.');
          return;
        }
        effectiveDraft = { ...draft, tags: [...draft.tags, pendingTag] };
        setDraft(effectiveDraft);
      }
      setTagInput('');
    }
    const { payload, error } = buildStrictUploadMetadata(effectiveDraft);
    if (error || !payload) {
      setClientError(error ?? 'Invalid upload metadata.');
      return;
    }
    setClientError(null);
    const succeeded = await onUpload(selectedFile, payload);
    if (succeeded) {
      setSelectedFile(null);
    }
  };

  const disabledReason = !isAuthenticated
    ? 'Connect an API key in the header to upload documents.'
    : !canWrite
      ? 'Current API key lacks the documents:write scope.'
      : null;

  return (
    <motion.section
      variants={STAGGER_ITEM}
      aria-label="Document upload"
      style={{
        paddingBottom: '14px',
        borderBottom: '1px solid var(--border-hairline)',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0, fontSize: '13.5px', fontWeight: 600 }}>Ingest Document</h2>
        <span className="mono" style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
          .txt · .md · .pdf ≤ 5 MiB
        </span>
      </div>

      <motion.div
        role="button"
        tabIndex={disabledReason ? -1 : 0}
        aria-disabled={Boolean(disabledReason)}
        aria-label="Drop a document here or press Enter to browse"
        data-testid="upload-dropzone"
        whileHover={!disabledReason ? { scale: 1.005 } : undefined}
        animate={{ scale: isDragging ? 1.015 : 1 }}
        transition={SPRING_SNAPPY}
        onMouseEnter={() => {
          if (!disabledReason) {
            setIsDropHovered(true);
          }
        }}
        onMouseLeave={() => setIsDropHovered(false)}
        onDragEnter={(e) => {
          e.preventDefault();
          if (!disabledReason) {
            dragDepthRef.current += 1;
            setIsDragging(true);
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabledReason) {
            setIsDragging(true);
          }
        }}
        onDragLeave={() => {
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) {
            setIsDragging(false);
          }
        }}
        onDrop={handleDrop}
        onClick={() => {
          if (!disabledReason) {
            fileInputRef.current?.click();
          }
        }}
        onKeyDown={(e) => {
          if (!disabledReason && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        style={{
          border: `1.5px dashed ${
            isDragging
              ? 'rgba(244, 244, 245, 0.72)'
              : clientError
                ? 'var(--status-error)'
                : isDropHovered
                  ? 'rgba(255, 255, 255, 0.34)'
                  : 'rgba(255, 255, 255, 0.14)'
          }`,
          borderRadius: 'var(--radius-md)',
          backgroundColor: 'var(--bg-vault)',
          boxShadow: isDragging || isDropHovered
            ? 'inset 0 1px 0 0 rgba(255, 255, 255, 0.08), 0 0 30px rgba(255, 255, 255, 0.05)'
            : 'inset 0 1px 0 0 rgba(255, 255, 255, 0.04)',
          padding: '18px 14px',
          textAlign: 'center',
          cursor: disabledReason ? 'not-allowed' : 'pointer',
          opacity: disabledReason ? 0.72 : 1,
          transition:
            'border-color var(--duration-fast) var(--ease-editorial), background-color var(--duration-fast) var(--ease-editorial), box-shadow var(--duration-fast) var(--ease-editorial)',
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={ALLOWED_EXTENSIONS.join(',')}
          data-testid="upload-file-input"
          className="sr-only"
          disabled={Boolean(disabledReason)}
          onChange={(e) => {
            handleFilePicked(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {disabledReason ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
            <Lock size={16} color="var(--text-muted)" aria-hidden="true" />
            <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{disabledReason}</span>
          </div>
        ) : selectedFile ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              textAlign: 'left',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <FileText size={16} color="var(--accent-primary)" style={{ flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {selectedFile.name}
                </div>
                <div className="mono tabular-nums" style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                  {(selectedFile.size / 1024).toFixed(1)} KiB
                </div>
              </div>
            </div>
            <button
              type="button"
              aria-label="Remove selected file"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedFile(null);
                setClientError(null);
                onResetFeedback();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                }
              }}
              style={{
                border: '1px solid var(--border-hairline)',
                background: 'var(--bg-surface)',
                borderRadius: '4px',
                padding: '3px',
                display: 'inline-flex',
              }}
            >
              <X size={13} />
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px' }}>
            <motion.span
              animate={{ y: isDragging ? -4 : 0 }}
              transition={SPRING_SNAPPY}
              style={{ display: 'inline-flex' }}
            >
              <Upload size={17} color="var(--accent-primary)" aria-hidden="true" />
            </motion.span>
            <span style={{ fontSize: '12px', fontWeight: 500 }}>
              {isDragging ? 'Release to stage file' : (
                <>
                  Drop file here or <span style={{ color: 'var(--accent-primary)', fontWeight: 600 }}>browse</span>
                </>
              )}
            </span>
          </div>
        )}
      </motion.div>

      {/* Collapsible Upload Metadata & Chunking Drawer */}
      <div>
        <button
          type="button"
          onClick={() => setShowOptions((prev) => !prev)}
          aria-expanded={showOptions}
          data-testid="toggle-upload-metadata"
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '6px 8px',
            fontSize: '12px',
            fontWeight: 500,
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-hairline)',
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <span>Metadata &amp; Chunking Options</span>
          {showOptions ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>

        {showOptions && (
          <div
            data-testid="upload-metadata-drawer"
            style={{
              marginTop: '8px',
              padding: '10px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-hairline)',
              backgroundColor: 'var(--bg-canvas)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              fontSize: '12px',
            }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Source Title</span>
              <input
                type="text"
                maxLength={200}
                value={draft.title}
                onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                placeholder="Optional document title"
                style={{
                  padding: '5px 8px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Author</span>
              <input
                type="text"
                maxLength={120}
                value={draft.author}
                onChange={(e) => setDraft((p) => ({ ...p, author: e.target.value }))}
                placeholder="Optional author"
                style={{
                  padding: '5px 8px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-strong)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              />
            </label>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Classification</span>
              <div
                role="group"
                aria-label="Document classification"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '4px',
                  padding: '3px',
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'var(--bg-rail)',
                }}
              >
                {CLASSIFICATIONS.map((cls) => {
                  const active = draft.classification === cls;
                  return (
                    <button
                      key={cls}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setDraft((p) => ({ ...p, classification: cls }))}
                      style={{
                        padding: '4px 6px',
                        fontSize: '11px',
                        fontWeight: active ? 600 : 400,
                        border: 'none',
                        borderRadius: '4px',
                        textTransform: 'capitalize',
                        backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                      }}
                    >
                      {cls}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Tags ({draft.tags.length}/20)</span>
              <div style={{ display: 'flex', gap: '4px' }}>
                <input
                  type="text"
                  value={tagInput}
                  maxLength={40}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={handleTagKeyDown}
                  placeholder="Add tag + Enter"
                  style={{
                    flex: 1,
                    padding: '5px 8px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-strong)',
                    backgroundColor: 'var(--bg-surface)',
                  }}
                />
                <button
                  type="button"
                  onClick={handleAddTag}
                  aria-label="Add tag"
                  style={{
                    padding: '5px 8px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-hairline)',
                    backgroundColor: 'var(--bg-surface)',
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  <Plus size={13} />
                </button>
              </div>
              {draft.tags.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                  {draft.tags.map((tag) => (
                    <span
                      key={tag}
                      className="mono"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '10px',
                        padding: '2px 6px',
                        borderRadius: '4px',
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      {tag}
                      <button
                        type="button"
                        aria-label={`Remove tag ${tag}`}
                        onClick={() =>
                          setDraft((p) => ({ ...p, tags: p.tags.filter((t) => t !== tag) }))
                        }
                        style={{ border: 'none', background: 'transparent', padding: 0, display: 'inline-flex' }}
                      >
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Default Task</span>
                <select
                  value={draft.task}
                  onChange={(e) => setDraft((p) => ({ ...p, task: e.target.value as AnalysisTask }))}
                  style={{
                    padding: '5px 6px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-strong)',
                    backgroundColor: 'var(--bg-surface)',
                  }}
                >
                  {TASKS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Language (BCP-47)</span>
                <input
                  type="text"
                  value={draft.language}
                  maxLength={24}
                  onChange={(e) => setDraft((p) => ({ ...p, language: e.target.value }))}
                  className="mono"
                  style={{
                    padding: '5px 8px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-strong)',
                    backgroundColor: 'var(--bg-surface)',
                  }}
                />
              </label>
            </div>

            <ChunkStrideVisualizer chunkSize={draft.chunkSize} chunkOverlap={draft.chunkOverlap} />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  Chunk Size ({draft.chunkSize})
                </span>
                <input
                  type="range"
                  min={100}
                  max={8000}
                  step={50}
                  value={draft.chunkSize}
                  onChange={(e) => {
                    const nextSize = Number(e.target.value);
                    const maxOverlap = Math.floor(nextSize / 2);
                    setDraft((p) => ({
                      ...p,
                      chunkSize: nextSize,
                      chunkOverlap: Math.min(p.chunkOverlap, maxOverlap),
                    }));
                  }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  Overlap ({draft.chunkOverlap})
                </span>
                <input
                  type="range"
                  min={0}
                  max={Math.min(2000, Math.floor(draft.chunkSize / 2))}
                  step={10}
                  value={draft.chunkOverlap}
                  onChange={(e) => setDraft((p) => ({ ...p, chunkOverlap: Number(e.target.value) }))}
                />
              </label>
            </div>
          </div>
        )}
      </div>

      {uploadStatus === 'uploading' && (
        <UploadProgressBar
          progress={uploadProgress}
          status={uploadStatus}
          label={selectedFile?.name ?? 'Uploading document'}
        />
      )}

      {clientError && (
        <ErrorBanner
          error={clientError}
          title="Validation error"
          onDismiss={() => setClientError(null)}
        />
      )}

      {uploadError && (
        <ErrorBanner
          error={uploadError}
          title="Upload failed"
          onDismiss={onResetFeedback}
        />
      )}

      <motion.button
        type="button"
        data-testid="upload-submit-btn"
        className="folio-ink-cta"
        whileTap={!disabledReason && selectedFile && uploadStatus !== 'uploading' ? { scale: 0.98 } : undefined}
        disabled={Boolean(disabledReason) || !selectedFile || uploadStatus === 'uploading'}
        onClick={() => void handleUploadSubmit()}
        style={{
          width: '100%',
          padding: '9px 14px',
          borderRadius: 'var(--radius-sm)',
          border: 'none',
          fontSize: '12.5px',
          fontWeight: 600,
          opacity:
            Boolean(disabledReason) || !selectedFile || uploadStatus === 'uploading' ? 0.5 : 1,
        }}
      >
        {uploadStatus === 'uploading' ? 'Uploading & Parsing…' : 'Upload & Index Document'}
      </motion.button>
    </motion.section>
  );
}
