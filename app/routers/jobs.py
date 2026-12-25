"""Endpoints for inspecting post-upload background indexing and audit jobs."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.core.security import AuthPrincipal, require_scopes
from app.schemas.jobs import JobListResponse, JobStatusResponse
from app.services.background_jobs import JobRecord, JobStore, get_job_store

router = APIRouter(prefix="/api/v1/jobs", tags=["jobs"])


def _to_job_response(job: JobRecord) -> JobStatusResponse:
    """Convert internal JobRecord into strict JobStatusResponse."""
    return JobStatusResponse(
        job_id=job.job_id,
        job_type=job.job_type,
        document_id=job.document_id,
        status=job.status,
        triggered_by_key_id=job.triggered_by_key_id,
        created_at=job.created_at,
        started_at=job.started_at,
        completed_at=job.completed_at,
        result=job.result,
        error=job.error,
    )


@router.get(
    "",
    response_model=JobListResponse,
    summary="List background processing jobs",
)
async def list_jobs(
    _principal: Annotated[AuthPrincipal, Depends(require_scopes("jobs:read"))],
    job_store: Annotated[JobStore, Depends(get_job_store)],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> JobListResponse:
    """Return a paginated list of post-upload background jobs."""
    items, total = await job_store.list_paginated(limit=limit, offset=offset)
    return JobListResponse(
        items=[_to_job_response(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{job_id}",
    response_model=JobStatusResponse,
    summary="Get status and results of a background job",
)
async def get_job_status(
    job_id: str,
    _principal: Annotated[AuthPrincipal, Depends(require_scopes("jobs:read"))],
    job_store: Annotated[JobStore, Depends(get_job_store)],
) -> JobStatusResponse:
    """Fetch a tracked background job by ID."""
    job = await job_store.get(job_id)
    return _to_job_response(job)
