import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  getDocument,
  listDocuments,
  uploadDocument,
  type AuthCredentials,
} from '../api/client';
import type {
  DocumentDetailResponse,
  DocumentSummaryResponse,
  DocumentUploadMetadata,
} from '../types/api';

export interface DocumentsState {
  items: DocumentSummaryResponse[];
  total: number;
  limit: number;
  offset: number;
  isLoadingList: boolean;
  listError: ApiError | Error | null;
  selectedId: string | null;
  selectedDetail: DocumentDetailResponse | null;
  isLoadingDetail: boolean;
  detailError: ApiError | Error | null;
  uploadStatus: 'idle' | 'uploading' | 'done' | 'error';
  uploadProgress: number | null;
  uploadError: ApiError | Error | null;
  refreshList: (nextOffset?: number) => Promise<void>;
  selectDocument: (documentId: string) => void;
  upload: (
    file: File,
    metadata: DocumentUploadMetadata | null,
    onJobQueued?: (jobId: string, doc: DocumentSummaryResponse) => void,
  ) => Promise<DocumentSummaryResponse | null>;
  resetUploadFeedback: () => void;
}

export function useDocuments(params: {
  credentials: AuthCredentials;
  isAuthenticated: boolean;
  canReadDocuments: boolean;
  pageSize?: number;
}): DocumentsState {
  const { credentials, isAuthenticated, canReadDocuments, pageSize = 15 } = params;
  const stableCredentials = useMemo(
    () => ({ apiKey: credentials.apiKey, mode: credentials.mode }),
    [credentials.apiKey, credentials.mode],
  );

  const [items, setItems] = useState<DocumentSummaryResponse[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [listError, setListError] = useState<ApiError | Error | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectionNonce, setSelectionNonce] = useState(0);
  const [selectedDetail, setSelectedDetail] = useState<DocumentDetailResponse | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<ApiError | Error | null>(null);

  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'done' | 'error'>('idle');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<ApiError | Error | null>(null);

  const listAbortRef = useRef<AbortController | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const refreshList = useCallback(
    async (nextOffset = offset) => {
      if (!isAuthenticated || !canReadDocuments) {
        listAbortRef.current?.abort();
        listAbortRef.current = null;
        setItems([]);
        setTotal(0);
        setListError(null);
        return;
      }

      listAbortRef.current?.abort();
      const controller = new AbortController();
      listAbortRef.current = controller;

      setIsLoadingList(true);
      setListError(null);
      try {
        const res = await listDocuments(
          stableCredentials,
          { limit: pageSize, offset: nextOffset },
          controller.signal,
        );
        if (listAbortRef.current !== controller) {
          return;
        }
        setItems(res.items);
        setTotal(res.total);
        setOffset(res.offset);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (listAbortRef.current !== controller) {
          return;
        }
        setListError(err instanceof Error ? err : new Error('Failed to load documents.'));
      } finally {
        if (listAbortRef.current === controller) {
          setIsLoadingList(false);
        }
      }
    },
    [canReadDocuments, stableCredentials, isAuthenticated, offset, pageSize],
  );

  const loadDetail = useCallback(
    async (documentId: string) => {
      if (!isAuthenticated || !canReadDocuments) {
        return;
      }
      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;

      setSelectedDetail(null);
      setIsLoadingDetail(true);
      setDetailError(null);
      try {
        const detail = await getDocument(stableCredentials, documentId, controller.signal);
        if (detailAbortRef.current !== controller) {
          return;
        }
        setSelectedDetail(detail);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (detailAbortRef.current !== controller) {
          return;
        }
        setSelectedDetail(null);
        setDetailError(err instanceof Error ? err : new Error('Failed to load document details.'));
      } finally {
        if (detailAbortRef.current === controller) {
          setIsLoadingDetail(false);
        }
      }
    },
    [canReadDocuments, stableCredentials, isAuthenticated],
  );

  useEffect(() => {
    if (!isAuthenticated || !canReadDocuments) {
      listAbortRef.current?.abort();
      listAbortRef.current = null;
      detailAbortRef.current?.abort();
      detailAbortRef.current = null;
      setItems([]);
      setTotal(0);
      setSelectedId(null);
      setSelectedDetail(null);
      return;
    }
    void refreshList(0);
    return () => {
      const controller = listAbortRef.current;
      listAbortRef.current = null;
      controller?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, canReadDocuments, stableCredentials]);

  useEffect(() => {
    if (!selectedId) {
      detailAbortRef.current?.abort();
      detailAbortRef.current = null;
      setSelectedDetail(null);
      setDetailError(null);
      setIsLoadingDetail(false);
      return;
    }
    void loadDetail(selectedId);
    return () => {
      const controller = detailAbortRef.current;
      detailAbortRef.current = null;
      controller?.abort();
    };
  }, [loadDetail, selectedId, selectionNonce]);

  useEffect(() => {
    return () => {
      const controller = uploadAbortRef.current;
      uploadAbortRef.current = null;
      controller?.abort();
    };
  }, []);

  const selectDocument = useCallback((documentId: string) => {
    setSelectedDetail((prev) => (prev?.document_id === documentId ? prev : null));
    setDetailError(null);
    setSelectedId(documentId);
    setSelectionNonce((n) => n + 1);
  }, []);

  const resetUploadFeedback = useCallback(() => {
    setUploadStatus('idle');
    setUploadProgress(null);
    setUploadError(null);
  }, []);

  const upload = useCallback(
    async (
      file: File,
      metadata: DocumentUploadMetadata | null,
      onJobQueued?: (jobId: string, doc: DocumentSummaryResponse) => void,
    ): Promise<DocumentSummaryResponse | null> => {
      uploadAbortRef.current?.abort();
      const controller = new AbortController();
      uploadAbortRef.current = controller;

      setUploadStatus('uploading');
      setUploadProgress(0);
      setUploadError(null);

      try {
        const summary = await uploadDocument(stableCredentials, file, metadata, {
          onProgress: (pct) => {
            if (uploadAbortRef.current === controller) {
              setUploadProgress(pct);
            }
          },
          signal: controller.signal,
        });
        if (uploadAbortRef.current !== controller) {
          return null;
        }
        setUploadStatus('done');
        setUploadProgress(100);
        if (summary.indexing_job_id && onJobQueued) {
          onJobQueued(summary.indexing_job_id, summary);
        }
        if (canReadDocuments) {
          await refreshList(0);
          setSelectedId(summary.document_id);
        }
        return summary;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (uploadAbortRef.current === controller) {
            setUploadStatus('idle');
          }
          return null;
        }
        if (uploadAbortRef.current === controller) {
          setUploadStatus('error');
          setUploadError(err instanceof Error ? err : new Error('Document upload failed.'));
        }
        return null;
      } finally {
        if (uploadAbortRef.current === controller) {
          uploadAbortRef.current = null;
        }
      }
    },
    [canReadDocuments, stableCredentials, refreshList],
  );

  return {
    items,
    total,
    limit: pageSize,
    offset,
    isLoadingList,
    listError,
    selectedId,
    selectedDetail,
    isLoadingDetail,
    detailError,
    uploadStatus,
    uploadProgress,
    uploadError,
    refreshList,
    selectDocument,
    upload,
    resetUploadFeedback,
  };
}
