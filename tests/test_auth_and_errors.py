"""Tests for environment configuration, auth guards, request IDs, and error envelopes."""

from collections.abc import AsyncIterator

import httpx
import pytest
from fastapi import FastAPI
from pydantic import SecretStr, ValidationError

from app.core.config import Settings, get_settings


async def test_health_returns_ok_and_echoes_request_id(
    async_client: httpx.AsyncClient,
) -> None:
    """Health endpoint should succeed and preserve valid X-Request-ID headers."""
    response = await async_client.get("/health", headers={"X-Request-ID": "trace-123_abc"})
    assert response.status_code == 200
    assert response.headers["x-request-id"] == "trace-123_abc"
    body = response.json()
    assert body["status"] == "ok"
    assert body["environment"] == "test"
    assert body["version"] == "0.1.0"


async def test_health_hides_version_and_environment_in_production(
    app_instance: FastAPI,
    async_client: httpx.AsyncClient,
) -> None:
    """Production health response should omit environment and version metadata."""
    prod_settings = Settings(
        _env_file=None,
        environment="production",
        debug=False,
        api_keys=SecretStr("prod-strong-key-123:documents:read"),
        cors_origins=["https://app.example.com"],
    )
    app_instance.dependency_overrides[get_settings] = lambda: prod_settings

    response = await async_client.get("/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "AI Document Processing API",
        "version": None,
        "environment": None,
    }


async def test_invalid_request_id_is_replaced(async_client: httpx.AsyncClient) -> None:
    """Malformed X-Request-ID values should be replaced with a generated UUID hex."""
    response = await async_client.get("/health", headers={"X-Request-ID": "bad header value!"})
    assert response.status_code == 200
    generated = response.headers["x-request-id"]
    assert generated != "bad header value!"
    assert len(generated) == 32


async def test_whoami_requires_valid_credentials(async_client: httpx.AsyncClient) -> None:
    """Missing or invalid tokens must fail with standardized 401 envelope."""
    missing_resp = await async_client.get("/api/v1/auth/whoami")
    assert missing_resp.status_code == 401
    assert missing_resp.headers["www-authenticate"] == "Bearer"
    assert missing_resp.json()["error"]["code"] == "authentication_failed"

    bad_resp = await async_client.get(
        "/api/v1/auth/whoami",
        headers={"X-API-Key": "wrong-key"},
    )
    assert bad_resp.status_code == 401
    assert bad_resp.json()["error"]["code"] == "authentication_failed"


async def test_whoami_accepts_x_api_key_and_bearer(
    async_client: httpx.AsyncClient,
) -> None:
    """Both X-API-Key and Authorization Bearer authentication should succeed."""
    api_key_resp = await async_client.get(
        "/api/v1/auth/whoami",
        headers={"X-API-Key": "reader-key"},
    )
    assert api_key_resp.status_code == 200
    assert api_key_resp.json()["scopes"] == ["documents:read", "jobs:read"]
    assert api_key_resp.json()["key_id"].startswith("key_")

    bearer_resp = await async_client.get(
        "/api/v1/auth/whoami",
        headers={"Authorization": "Bearer reader-key"},
    )
    assert bearer_resp.status_code == 200
    assert bearer_resp.json() == api_key_resp.json()


async def test_conflicting_non_ascii_headers_return_401_not_500(
    async_client: httpx.AsyncClient,
) -> None:
    """Conflicting headers with non-ASCII bytes must safely return 401."""
    response = await async_client.get(
        "/api/v1/auth/whoami",
        headers=[(b"x-api-key", b"full-key"), (b"authorization", b"Bearer \xe9")],
    )
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "authentication_failed"


async def test_scope_guard_forbids_missing_write_scope(
    async_client: httpx.AsyncClient,
    reader_headers: dict[str, str],
) -> None:
    """Authenticated callers missing required scopes should receive 403."""
    response = await async_client.post(
        "/api/v1/documents/upload",
        headers=reader_headers,
        files={"file": ("note.txt", b"hello", "text/plain")},
    )
    assert response.status_code == 403
    body = response.json()
    assert body["error"]["code"] == "insufficient_scope"
    assert body["error"]["details"]["missing_scopes"] == ["documents:write"]


async def test_unknown_route_returns_standard_error_envelope(
    async_client: httpx.AsyncClient,
) -> None:
    """404 HTTP errors must normalize into the global ErrorResponse schema."""
    response = await async_client.get("/api/v1/nonexistent")
    assert response.status_code == 404
    body = response.json()
    assert body["error"]["code"] == "http_404"
    assert body["error"]["request_id"] == response.headers["x-request-id"]


async def test_unhandled_exception_preserves_cors_and_request_id(
    app_instance: FastAPI,
    async_client: httpx.AsyncClient,
) -> None:
    """Unhandled exceptions must return safe 500 JSON with CORS and X-Request-ID."""

    @app_instance.get("/_test/explode")
    async def explode() -> None:
        raise RuntimeError("sensitive-internal-secret")

    response = await async_client.get(
        "/_test/explode",
        headers={"Origin": "http://localhost:3000", "X-Request-ID": "err-trace-1"},
    )
    assert response.status_code == 500
    assert response.headers["x-request-id"] == "err-trace-1"
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert "sensitive-internal-secret" not in response.text
    assert response.json() == {
        "error": {
            "code": "internal_server_error",
            "message": "An unexpected internal error occurred.",
            "details": None,
            "request_id": "err-trace-1",
        }
    }


@pytest.mark.parametrize(
    ("env", "kwargs"),
    [
        ("production", {"debug": True, "api_keys": SecretStr("strong-key:documents:read")}),
        ("production", {"debug": False, "api_keys": SecretStr("")}),
        ("staging", {"debug": False, "api_keys": SecretStr("dev-secret-key:documents:read")}),
        (
            "production",
            {
                "debug": False,
                "api_keys": SecretStr("strong-key:documents:read"),
                "cors_origins": ["*"],
            },
        ),
    ],
)
def test_production_and_staging_safety_validators(
    env: str,
    kwargs: dict[str, object],
) -> None:
    """Staging and production must reject debug mode, dev keys, or wildcard CORS."""
    with pytest.raises(ValidationError):
        Settings(_env_file=None, environment=env, **kwargs)  # type: ignore[arg-type]


def test_settings_parses_comma_separated_env_lists(monkeypatch: pytest.MonkeyPatch) -> None:
    """Comma-separated CORS_ORIGINS and ALLOWED_EXTENSIONS must load cleanly from env."""
    monkeypatch.setenv("CORS_ORIGINS", "http://localhost:3000, https://app.example.com")
    monkeypatch.setenv("ALLOWED_EXTENSIONS", ".txt, md")
    settings = Settings(_env_file=None)
    assert settings.cors_origins == ["http://localhost:3000", "https://app.example.com"]
    assert settings.allowed_extensions == [".txt", ".md"]


async def test_chunked_oversize_body_without_content_length_returns_413(
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """Chunked request bodies exceeding middleware cap must return 413, not 400."""

    async def large_stream() -> AsyncIterator[bytes]:
        chunk = b"a" * (512 * 1024)
        for _ in range(13):  # ~6.5 MiB > default 5 MiB + 512 KiB cap
            yield chunk

    response = await async_client.post(
        "/api/v1/documents/doc_missing/analyze",
        headers={**full_headers, "Content-Type": "application/json"},
        content=large_stream(),
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"


async def test_x_workspace_key_auth_and_conflict_checks(
    async_client: httpx.AsyncClient,
) -> None:
    """X-Workspace-Key should authenticate cleanly and reject conflicting credentials."""
    ok_resp = await async_client.get(
        "/api/v1/auth/whoami",
        headers={"X-Workspace-Key": "full-key"},
    )
    assert ok_resp.status_code == 200
    assert "ai:stream" in ok_resp.json()["scopes"]

    conflict_resp = await async_client.get(
        "/api/v1/auth/whoami",
        headers={"X-Workspace-Key": "full-key", "Authorization": "Bearer reader-key"},
    )
    assert conflict_resp.status_code == 401
    assert conflict_resp.json()["error"]["code"] == "authentication_failed"
