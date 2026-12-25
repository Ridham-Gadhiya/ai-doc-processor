"""Async-safe bounded in-memory document store managed through FastAPI lifespan."""

import asyncio
from collections import OrderedDict
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import uuid4

from fastapi import Request

from app.core.exceptions import DocumentNotFoundError
from app.schemas.documents import DocumentUploadMetadata
from app.services.document_parser import ParsedDocument

_DEFAULT_MAX_DOCUMENTS = 500


@dataclass(frozen=True, slots=True)
class StoredDocument:
    """Persisted document record combining parsed text with caller metadata."""

    document_id: str
    filename: str
    extension: str
    content_type: str
    size_bytes: int
    sha256: str
    text: str
    char_count: int
    word_count: int
    page_count: int | None
    chunks: list[str]
    metadata: DocumentUploadMetadata
    owner_key_id: str
    created_at: datetime


class DocumentStore:
    """Concurrency-safe bounded in-memory workspace repository.

    Note: Documents are shared across authorized keys within the service workspace
    (e.g. a `documents:write` key uploads and a `documents:read` key inspects),
    while `owner_key_id` is persisted for auditability.
    """

    def __init__(self, max_documents: int = _DEFAULT_MAX_DOCUMENTS) -> None:
        if max_documents <= 0:
            raise ValueError("max_documents must be a positive integer.")
        self._lock = asyncio.Lock()
        self._max_documents = max_documents
        self._records: OrderedDict[str, StoredDocument] = OrderedDict()

    async def create(
        self,
        *,
        parsed: ParsedDocument,
        metadata: DocumentUploadMetadata,
        owner_key_id: str,
    ) -> StoredDocument:
        """Store a newly parsed document, evicting oldest entry if at capacity."""
        record = StoredDocument(
            document_id=f"doc_{uuid4().hex[:16]}",
            filename=parsed.filename,
            extension=parsed.extension,
            content_type=parsed.content_type,
            size_bytes=parsed.size_bytes,
            sha256=parsed.sha256,
            text=parsed.text,
            char_count=parsed.char_count,
            word_count=parsed.word_count,
            page_count=parsed.page_count,
            chunks=list(parsed.chunks),
            metadata=metadata,
            owner_key_id=owner_key_id,
            created_at=datetime.now(tz=UTC),
        )
        async with self._lock:
            while len(self._records) >= self._max_documents:
                self._records.popitem(last=False)
            self._records[record.document_id] = record
        return record

    async def get(self, document_id: str) -> StoredDocument:
        """Fetch a stored document by ID or raise DocumentNotFoundError."""
        async with self._lock:
            record = self._records.get(document_id)
        if record is None:
            raise DocumentNotFoundError(document_id)
        return record

    async def list_paginated(
        self,
        *,
        limit: int,
        offset: int,
    ) -> tuple[list[StoredDocument], int]:
        """Return newest-first slice of stored documents and total count."""
        async with self._lock:
            ordered = list(reversed(self._records.values()))
            total = len(ordered)
            return ordered[offset : offset + limit], total


def get_document_store(request: Request) -> DocumentStore:
    """FastAPI dependency returning the lifespan-initialized DocumentStore."""
    store: DocumentStore = request.app.state.document_store
    return store
