"""Standardized JSON error response schemas."""

from typing import Any

from pydantic import BaseModel, ConfigDict


class ErrorBody(BaseModel):
    """Structured error payload returned inside every error response."""

    model_config = ConfigDict(extra="forbid")

    code: str
    message: str
    details: Any | None = None
    request_id: str | None = None


class ErrorResponse(BaseModel):
    """Top-level JSON error envelope."""

    model_config = ConfigDict(extra="forbid")

    error: ErrorBody
