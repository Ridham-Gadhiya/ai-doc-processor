"""Shared pytest fixtures for isolated FastAPI + httpx.AsyncClient testing."""

import json
from collections.abc import AsyncIterator

import httpx
import pytest
from fastapi import FastAPI
from pydantic import SecretStr

from app.core.config import Settings, get_settings
from app.main import create_app


def build_minimal_pdf(text: str = "FastAPI PDF Document Content") -> bytes:
    """Construct a valid single-page PDF containing extractable ASCII text."""
    escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream_data = f"BT\n/F1 12 Tf\n72 720 Td\n({escaped}) Tj\nET\n".encode("ascii")

    objects: list[bytes] = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        (
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
        ),
        (b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"),
        (
            f"5 0 obj\n<< /Length {len(stream_data)} >>\nstream\n".encode("ascii")
            + stream_data
            + b"endstream\nendobj\n"
        ),
    ]

    buffer = bytearray(b"%PDF-1.4\n")
    offsets: list[int] = [0]
    for obj in objects:
        offsets.append(len(buffer))
        buffer.extend(obj)

    xref_offset = len(buffer)
    buffer.extend(f"xref\n0 {len(offsets)}\n".encode("ascii"))
    buffer.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        buffer.extend(f"{offset:010d} 00000 n \n".encode("ascii"))
    buffer.extend(
        (
            f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_offset}\n%%EOF\n"
        ).encode("ascii")
    )
    return bytes(buffer)


@pytest.fixture
def test_settings() -> Settings:
    """Provide deterministic test settings without reading local .env secrets."""
    return Settings(
        _env_file=None,
        environment="test",
        debug=False,
        log_level="WARNING",
        max_file_size_bytes=4096,
        allowed_extensions=[".txt", ".md", ".pdf"],
        api_keys=SecretStr(
            "full-key:documents:read|documents:write|ai:stream|jobs:read,"
            "reader-key:documents:read|jobs:read,"
            "stream-only-key:ai:stream"
        ),
        llm_provider="mock",
        llm_model="gpt-4o-mini",
        llm_timeout_seconds=5.0,
    )


@pytest.fixture
async def app_instance(test_settings: Settings) -> AsyncIterator[FastAPI]:
    """Create an isolated FastAPI app with active lifespan state per test."""
    application = create_app()
    application.dependency_overrides[get_settings] = lambda: test_settings
    async with application.router.lifespan_context(application):
        yield application
    application.dependency_overrides.clear()


@pytest.fixture
async def async_client(app_instance: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    """Provide an httpx.AsyncClient bound directly to the ASGI app."""
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app_instance),
        base_url="http://testserver",
    ) as client:
        yield client


@pytest.fixture
def full_headers() -> dict[str, str]:
    """Auth headers granting all read, write, stream, and job scopes."""
    return {"X-API-Key": "full-key"}


@pytest.fixture
def reader_headers() -> dict[str, str]:
    """Auth headers granting only read and job scopes."""
    return {"X-API-Key": "reader-key"}


@pytest.fixture
def stream_only_headers() -> dict[str, str]:
    """Auth headers granting only ai:stream without documents:read."""
    return {"X-API-Key": "stream-only-key"}


async def upload_sample_text(
    client: httpx.AsyncClient,
    headers: dict[str, str],
    *,
    filename: str = "sample.txt",
    content: bytes = b"FastAPI async document processing with Pydantic validation.",
    metadata: dict[str, object] | None = None,
) -> dict[str, object]:
    """Helper to upload a sample text document and return the parsed JSON body."""
    data = {"metadata": json.dumps(metadata)} if metadata is not None else None
    response = await client.post(
        "/api/v1/documents/upload",
        headers=headers,
        files={"file": (filename, content, "text/plain")},
        data=data,
    )
    assert response.status_code == 201, response.text
    payload: dict[str, object] = response.json()
    return payload
