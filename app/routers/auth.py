"""Authentication diagnostics router for verifying credentials and granted scopes."""

from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict

from app.core.security import AuthPrincipal, get_current_principal

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


class WhoAmIResponse(BaseModel):
    """Non-sensitive caller identity and granted scopes."""

    model_config = ConfigDict(extra="forbid")

    key_id: str
    scopes: list[str]


@router.get(
    "/whoami",
    response_model=WhoAmIResponse,
    summary="Inspect authenticated caller identity and scopes",
)
async def get_whoami(
    principal: Annotated[AuthPrincipal, Depends(get_current_principal)],
) -> WhoAmIResponse:
    """Return the caller's non-secret key ID and sorted permission scopes."""
    return WhoAmIResponse(
        key_id=principal.key_id,
        scopes=sorted(principal.scopes),
    )
