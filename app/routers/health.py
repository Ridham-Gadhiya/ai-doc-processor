"""Health check router for liveness and readiness probes."""

from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict

from app.core.config import Settings, get_settings

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    """Response schema returned by the health probe endpoint."""

    model_config = ConfigDict(extra="forbid")

    status: str
    service: str
    version: str | None = None
    environment: str | None = None


@router.get("/health", response_model=HealthResponse, summary="Service health check")
async def get_health(
    settings: Annotated[Settings, Depends(get_settings)],
) -> HealthResponse:
    """Return basic service liveness status without leaking production internals."""
    is_prod = settings.environment == "production"
    return HealthResponse(
        status="ok",
        service=settings.app_name,
        version=None if is_prod else settings.app_version,
        environment=None if is_prod else settings.environment,
    )
