"""Document upload, inspection, and listing endpoints."""

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Form, Query, UploadFile, status
from pydantic import ValidationError

from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.core.security import AuthPrincipal, require_scopes
from app.schemas.documents import (
    DocumentDetailResponse,
    DocumentListResponse,
    DocumentSummaryResponse,
    DocumentUploadMetadata,
)
from app.services.background_jobs import JobStore, get_job_store, run_post_upload_indexing
from app.services.document_parser import parse_and_validate_upload
from app.services.document_store import DocumentStore, StoredDocument, get_document_store

router = APIRouter(prefix="/api/v1/documents", tags=["documents"])


def _parse_upload_metadata(raw_metadata: str | None) -> DocumentUploadMetadata:
    """Validate optional JSON multipart metadata with uniform 422 error formatting."""
    if raw_metadata is None or not raw_metadata.strip():
        return DocumentUploadMetadata()
    try:
        return DocumentUploadMetadata.model_validate_json(raw_metadata)
    except ValidationError as exc:
        cleaned_errors = [
            {
                "loc": ["body", "metadata", *err.get("loc", ())],
                "msg": str(err.get("msg", "Validation error")),
                "type": str(err.get("type", "value_error")),
            }
            for err in exc.errors()
        ]
        raise AppError(
            "Request validation failed.",
            code="validation_error",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            details=cleaned_errors,
        ) from exc


def _to_summary_response(
    doc: StoredDocument,
    *,
    indexing_job_id: str | None = None,
) -> DocumentSummaryResponse:
    """Convert internal StoredDocument into public DocumentSummaryResponse."""
    return DocumentSummaryResponse(
        document_id=doc.document_id,
        filename=doc.filename,
        extension=doc.extension,
        content_type=doc.content_type,
        size_bytes=doc.size_bytes,
        sha256=doc.sha256,
        char_count=doc.char_count,
        word_count=doc.word_count,
        page_count=doc.page_count,
        metadata=doc.metadata,
        owner_key_id=doc.owner_key_id,
        indexing_job_id=indexing_job_id,
        created_at=doc.created_at,
    )


@router.post(
    "/upload",
    response_model=DocumentSummaryResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Upload and validate a document (.txt, .md, .pdf)",
)
async def upload_document(
    file: UploadFile,
    background_tasks: BackgroundTasks,
    principal: Annotated[AuthPrincipal, Depends(require_scopes("documents:write"))],
    settings: Annotated[Settings, Depends(get_settings)],
    store: Annotated[DocumentStore, Depends(get_document_store)],
    job_store: Annotated[JobStore, Depends(get_job_store)],
    metadata: Annotated[str | None, Form()] = None,
) -> DocumentSummaryResponse:
    """Validate uploaded file, extract text, persist, and enqueue background indexing."""
    try:
        parsed_metadata = _parse_upload_metadata(metadata)
        parsed_doc = await parse_and_validate_upload(
            file,
            settings=settings,
            chunking=parsed_metadata.analysis.chunking,
        )
    finally:
        await file.close()

    stored = await store.create(
        parsed=parsed_doc,
        metadata=parsed_metadata,
        owner_key_id=principal.key_id,
    )
    job = await job_store.enqueue(
        document_id=stored.document_id,
        triggered_by_key_id=principal.key_id,
    )
    background_tasks.add_task(
        run_post_upload_indexing,
        job.job_id,
        stored.document_id,
        store,
        job_store,
    )
    return _to_summary_response(stored, indexing_job_id=job.job_id)


@router.get(
    "",
    response_model=DocumentListResponse,
    summary="List uploaded documents",
)
async def list_documents(
    _principal: Annotated[AuthPrincipal, Depends(require_scopes("documents:read"))],
    store: Annotated[DocumentStore, Depends(get_document_store)],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> DocumentListResponse:
    """Return a paginated list of uploaded documents."""
    items, total = await store.list_paginated(limit=limit, offset=offset)
    return DocumentListResponse(
        items=[_to_summary_response(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{document_id}",
    response_model=DocumentDetailResponse,
    summary="Get document details and extracted text",
)
async def get_document(
    document_id: str,
    _principal: Annotated[AuthPrincipal, Depends(require_scopes("documents:read"))],
    store: Annotated[DocumentStore, Depends(get_document_store)],
) -> DocumentDetailResponse:
    """Fetch a stored document by ID including extracted text and chunk previews."""
    doc = await store.get(document_id)
    return DocumentDetailResponse(
        document_id=doc.document_id,
        filename=doc.filename,
        extension=doc.extension,
        content_type=doc.content_type,
        size_bytes=doc.size_bytes,
        sha256=doc.sha256,
        char_count=doc.char_count,
        word_count=doc.word_count,
        page_count=doc.page_count,
        metadata=doc.metadata,
        owner_key_id=doc.owner_key_id,
        created_at=doc.created_at,
        extracted_text=doc.text,
        preview_chunks=doc.chunks[:5],
    )
