"""Dependency-based API key and Bearer token authentication with scope guards."""

import hashlib
import hmac
from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Security
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import KeyRecord, Settings, get_settings
from app.core.exceptions import AuthenticationError, AuthorizationError

_api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)
_workspace_key_header = APIKeyHeader(name="X-Workspace-Key", auto_error=False)
_bearer_scheme = HTTPBearer(auto_error=False)


@dataclass(frozen=True, slots=True)
class AuthPrincipal:
    """Authenticated caller identity without exposing raw secret credentials."""

    key_id: str
    scopes: frozenset[str]


def _verify_token(
    presented: str,
    records: tuple[KeyRecord, ...],
) -> AuthPrincipal | None:
    """Compare SHA-256 digest of presented token against pre-hashed records."""
    if not presented or not records:
        return None

    presented_digest = hashlib.sha256(presented.encode("utf-8")).digest()
    matched: KeyRecord | None = None

    # Fixed 32-byte digest comparison across all records avoids length & order leaks.
    for record in records:
        if hmac.compare_digest(presented_digest, record.digest):
            matched = record

    if matched is None:
        return None
    return AuthPrincipal(key_id=matched.key_id, scopes=matched.scopes)


async def get_current_principal(
    settings: Annotated[Settings, Depends(get_settings)],
    api_key: Annotated[str | None, Security(_api_key_header)] = None,
    workspace_key: Annotated[str | None, Security(_workspace_key_header)] = None,
    bearer: Annotated[HTTPAuthorizationCredentials | None, Security(_bearer_scheme)] = None,
) -> AuthPrincipal:
    """Authenticate caller via X-API-Key, X-Workspace-Key, or Authorization: Bearer."""
    candidates = [
        tok.strip()
        for tok in (
            api_key,
            workspace_key,
            bearer.credentials if bearer and bearer.credentials else None,
        )
        if tok and tok.strip()
    ]

    if not candidates:
        raise AuthenticationError(
            "Missing X-API-Key, X-Workspace-Key, or Bearer authentication token."
        )

    first = candidates[0]
    for other in candidates[1:]:
        if not hmac.compare_digest(first.encode("utf-8"), other.encode("utf-8")):
            raise AuthenticationError("Conflicting credentials provided in authentication headers.")

    principal = _verify_token(first, settings.get_key_records())
    if principal is None:
        raise AuthenticationError("Invalid authentication credentials.")

    return principal


def require_scopes(*required_scopes: str) -> Callable[[AuthPrincipal], AuthPrincipal]:
    """Build a FastAPI dependency enforcing that the caller holds all required scopes."""
    required = frozenset(required_scopes)

    def _scope_guard(
        principal: Annotated[AuthPrincipal, Depends(get_current_principal)],
    ) -> AuthPrincipal:
        missing = required - principal.scopes
        if missing:
            raise AuthorizationError(
                f"Missing required scope(s): {', '.join(sorted(missing))}",
                details={
                    "required_scopes": sorted(required),
                    "missing_scopes": sorted(missing),
                },
            )
        return principal

    return _scope_guard
