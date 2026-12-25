"""Background task execution and bounded async-safe job status tracking."""

import asyncio
import hashlib
import logging
import re
from collections import Counter, OrderedDict
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from typing import Literal
from uuid import uuid4

from fastapi import Request
from starlette.concurrency import run_in_threadpool

from app.core.exceptions import AppError, JobNotFoundError
from app.schemas.jobs import JobResultSummary, JobStatus
from app.services.document_store import DocumentStore

logger = logging.getLogger(__name__)

_DEFAULT_MAX_JOBS = 1000
_TOKEN_RE = re.compile(r"[A-Za-z0-9]{3,}")
_STOPWORDS = frozenset(
    {
        "the",
        "and",
        "for",
        "with",
        "that",
        "this",
        "from",
        "are",
        "was",
        "were",
        "will",
        "have",
        "has",
        "had",
        "not",
        "but",
        "you",
        "your",
        "can",
        "all",
        "into",
        "about",
        "its",
        "use",
        "using",
    }
)


@dataclass(frozen=True, slots=True)
class JobRecord:
    """Immutable state snapshot for a background processing task."""

    job_id: str
    job_type: Literal["post_upload_index"]
    document_id: str
    status: JobStatus
    triggered_by_key_id: str
    created_at: datetime
    started_at: datetime | None = None
    completed_at: datetime | None = None
    result: JobResultSummary | None = None
    error: str | None = None


class JobStore:
    """Concurrency-safe bounded in-memory background job tracker."""

    def __init__(self, max_jobs: int = _DEFAULT_MAX_JOBS) -> None:
        if max_jobs <= 0:
            raise ValueError("max_jobs must be a positive integer.")
        self._lock = asyncio.Lock()
        self._max_jobs = max_jobs
        self._records: OrderedDict[str, JobRecord] = OrderedDict()

    async def enqueue(
        self,
        *,
        document_id: str,
        triggered_by_key_id: str,
        job_type: Literal["post_upload_index"] = "post_upload_index",
    ) -> JobRecord:
        """Create and store a queued background job entry."""
        record = JobRecord(
            job_id=f"job_{uuid4().hex[:16]}",
            job_type=job_type,
            document_id=document_id,
            status="queued",
            triggered_by_key_id=triggered_by_key_id,
            created_at=datetime.now(tz=UTC),
        )
        async with self._lock:
            while len(self._records) >= self._max_jobs:
                self._records.popitem(last=False)
            self._records[record.job_id] = record
        return record

    async def mark_processing(self, job_id: str) -> None:
        """Transition job state to processing with start timestamp."""
        async with self._lock:
            current = self._records.get(job_id)
            if current is None:
                return
            self._records[job_id] = replace(
                current,
                status="processing",
                started_at=datetime.now(tz=UTC),
            )

    async def mark_completed(self, job_id: str, result: JobResultSummary) -> None:
        """Transition job state to completed with structured result payload."""
        async with self._lock:
            current = self._records.get(job_id)
            if current is None:
                return
            self._records[job_id] = replace(
                current,
                status="completed",
                completed_at=datetime.now(tz=UTC),
                result=result,
                error=None,
            )

    async def mark_failed(self, job_id: str, error: str) -> None:
        """Transition job state to failed with sanitized error description."""
        async with self._lock:
            current = self._records.get(job_id)
            if current is None:
                return
            self._records[job_id] = replace(
                current,
                status="failed",
                completed_at=datetime.now(tz=UTC),
                error=error,
            )

    async def get(self, job_id: str) -> JobRecord:
        """Fetch a tracked job by ID or raise JobNotFoundError."""
        async with self._lock:
            record = self._records.get(job_id)
        if record is None:
            raise JobNotFoundError(job_id)
        return record

    async def list_paginated(self, *, limit: int, offset: int) -> tuple[list[JobRecord], int]:
        """Return newest-first slice of background jobs and total count."""
        async with self._lock:
            ordered = list(reversed(self._records.values()))
            total = len(ordered)
            return ordered[offset : offset + limit], total


def get_job_store(request: Request) -> JobStore:
    """FastAPI dependency returning the lifespan-initialized JobStore."""
    store: JobStore = request.app.state.job_store
    return store


def _build_index_summary_sync(
    *,
    document_id: str,
    text: str,
    chunk_count: int,
    word_count: int,
    sha256: str,
) -> JobResultSummary:
    """Extract top keywords and an audit digest off the event loop."""
    tokens = [tok.lower() for tok in _TOKEN_RE.findall(text) if tok.lower() not in _STOPWORDS]
    top_keywords = [word for word, _ in Counter(tokens).most_common(8)]
    audit_payload = f"{document_id}:{sha256}:{chunk_count}:{','.join(top_keywords)}"
    audit_digest = hashlib.sha256(audit_payload.encode("utf-8")).hexdigest()[:24]
    return JobResultSummary(
        document_id=document_id,
        chunk_count=chunk_count,
        word_count=word_count,
        top_keywords=top_keywords,
        audit_digest=audit_digest,
    )


async def run_post_upload_indexing(
    job_id: str,
    document_id: str,
    document_store: DocumentStore,
    job_store: JobStore,
) -> None:
    """Execute post-upload indexing and audit logging inside BackgroundTasks."""
    await job_store.mark_processing(job_id)
    try:
        doc = await document_store.get(document_id)
        summary = await run_in_threadpool(
            _build_index_summary_sync,
            document_id=doc.document_id,
            text=doc.text,
            chunk_count=len(doc.chunks),
            word_count=doc.word_count,
            sha256=doc.sha256,
        )
        await job_store.mark_completed(job_id, summary)
        logger.info(
            "Completed post-upload indexing job=%s document=%s keywords=%s",
            job_id,
            document_id,
            summary.top_keywords,
        )
    except asyncio.CancelledError:
        logger.warning("Background indexing cancelled job=%s document=%s", job_id, document_id)
        await job_store.mark_failed(job_id, "Background indexing task was cancelled.")
        raise
    except AppError as exc:
        logger.warning(
            "Background indexing failed job=%s document=%s code=%s",
            job_id,
            document_id,
            exc.code,
        )
        await job_store.mark_failed(job_id, exc.message)
    except Exception:
        logger.exception("Background indexing failed job=%s document=%s", job_id, document_id)
        await job_store.mark_failed(job_id, "Internal indexing error occurred.")
