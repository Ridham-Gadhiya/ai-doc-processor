"""Pydantic v2 schemas for asynchronous background job tracking."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

JobStatus = Literal["queued", "processing", "completed", "failed"]


class JobResultSummary(BaseModel):
    """Structured output produced by post-upload indexing and audit tasks."""

    model_config = ConfigDict(extra="forbid")

    document_id: str
    chunk_count: int
    word_count: int
    top_keywords: list[str]
    audit_digest: str


class JobStatusResponse(BaseModel):
    """Status snapshot of a tracked background processing job."""

    model_config = ConfigDict(extra="forbid")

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


class JobListResponse(BaseModel):
    """Paginated list of tracked background jobs."""

    model_config = ConfigDict(extra="forbid")

    items: list[JobStatusResponse]
    total: int
    limit: int
    offset: int
