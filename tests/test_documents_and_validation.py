"""Tests for nested Pydantic schemas, document upload validation, and document routes."""

import json
import os
import time
import zlib

import httpx
import pytest
from fastapi import FastAPI
from pydantic import SecretStr, ValidationError

from app.core.config import Settings, get_settings
from app.core.exceptions import FileValidationError
from app.schemas.documents import ChunkingConfig, DocumentAnalyzeRequest
from app.services.document_parser import chunk_text
from app.services.document_store import DocumentStore
from tests.conftest import build_minimal_pdf, upload_sample_text


def test_nested_schema_validators_enforce_bounds_and_extra_forbid() -> None:
    """Nested schemas should validate overlap, forbid extras, and trim questions."""
    with pytest.raises(ValidationError):
        ChunkingConfig(chunk_size=100, chunk_overlap=51)

    with pytest.raises(ValidationError):
        DocumentAnalyzeRequest.model_validate({"unknown_field": 123})

    with pytest.raises(ValidationError):
        DocumentAnalyzeRequest(focus_questions=["   "])

    valid = DocumentAnalyzeRequest(
        analysis={"task": "qa", "language": "zh-Hans-CN", "custom_instructions": "  be brief  "},
        focus_questions=["  What is the goal?  "],
    )
    assert valid.analysis.language == "zh-hans-cn"
    assert valid.analysis.custom_instructions == "be brief"
    assert valid.focus_questions == ["What is the goal?"]


async def test_upload_txt_with_nested_metadata_and_tag_normalization(
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """Uploading .txt with nested metadata should normalize fields and persist record."""
    metadata = {
        "source": {
            "title": "  Design Spec  ",
            "author": "  Preneel  ",
            "tags": ["FastAPI", "ai", "fastapi", "  "],
            "classification": "confidential",
        },
        "analysis": {
            "task": "classify",
            "language": "en-US",
            "chunking": {"chunk_size": 120, "chunk_overlap": 40},
        },
    }
    body = await upload_sample_text(
        async_client,
        full_headers,
        filename="design.txt",
        content=b"FastAPI modular document architecture. " * 6,
        metadata=metadata,
    )
    assert body["filename"] == "design.txt"
    assert body["extension"] == ".txt"
    assert body["indexing_job_id"]
    meta = body["metadata"]
    assert isinstance(meta, dict)
    assert meta["source"]["title"] == "Design Spec"
    assert meta["source"]["tags"] == ["fastapi", "ai"]
    assert meta["analysis"]["language"] == "en-us"


async def test_upload_markdown_and_pdf_extract_text(
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
    reader_headers: dict[str, str],
) -> None:
    """Markdown and valid PDF uploads should extract text cleanly."""
    md_resp = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("readme.md", b"# Title\n\nMarkdown body text.", "text/markdown")},
    )
    assert md_resp.status_code == 201
    assert md_resp.json()["extension"] == ".md"

    pdf_bytes = build_minimal_pdf("Hello from PyPDF extraction test")
    pdf_resp = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("report.pdf", pdf_bytes, "application/pdf")},
    )
    assert pdf_resp.status_code == 201
    pdf_summary = pdf_resp.json()
    assert pdf_summary["page_count"] == 1

    detail_resp = await async_client.get(
        f"/api/v1/documents/{pdf_summary['document_id']}",
        headers=reader_headers,
    )
    assert detail_resp.status_code == 200
    assert "Hello from PyPDF extraction test" in detail_resp.json()["extracted_text"]


async def test_upload_sanitizes_path_traversal_filename(
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """Path traversal prefixes should be stripped down to safe basename."""
    body = await upload_sample_text(
        async_client,
        full_headers,
        filename="..\\..\\etc\\notes.txt",
        content=b"Safe sanitized content.",
    )
    assert body["filename"] == "notes.txt"


async def test_upload_rejects_invalid_nested_metadata_json(
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """Malformed or schema-violating multipart metadata must return 422."""
    response = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("doc.txt", b"hello world", "text/plain")},
        data={
            "metadata": json.dumps(
                {"analysis": {"chunking": {"chunk_size": 100, "chunk_overlap": 80}}}
            )
        },
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


async def test_upload_rejects_bad_extensions_mimes_and_signatures(
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """Disallowed extensions, MIME spoofing, and fake PDFs must be rejected."""
    bad_ext = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("script.py", b"print(1)", "text/plain")},
    )
    assert bad_ext.status_code == 415
    assert bad_ext.json()["error"]["code"] == "unsupported_file_type"

    bad_mime = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("doc.pdf", b"%PDF-1.4", "text/plain")},
    )
    assert bad_mime.status_code == 415
    assert bad_mime.json()["error"]["code"] == "invalid_mime_type"

    bad_sig = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("doc.pdf", b"not actually a pdf", "application/pdf")},
    )
    assert bad_sig.status_code == 415
    assert bad_sig.json()["error"]["code"] == "invalid_file_signature"

    corrupt_pdf = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("broken.pdf", b"%PDF-1.4\ngarbage-stream", "application/pdf")},
    )
    assert corrupt_pdf.status_code == 400
    assert corrupt_pdf.json()["error"]["code"] == "corrupted_pdf"


async def test_upload_rejects_empty_binary_and_oversize_files(
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """Empty files, null-byte payloads, and oversized files must be rejected."""
    empty_resp = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("empty.txt", b"", "text/plain")},
    )
    assert empty_resp.status_code == 400
    assert empty_resp.json()["error"]["code"] == "empty_file"

    null_resp = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("binary.txt", b"hello\x00world", "text/plain")},
    )
    assert null_resp.status_code == 415
    assert null_resp.json()["error"]["code"] == "invalid_text_content"

    oversize_resp = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("huge.txt", b"X" * 5000, "text/plain")},
    )
    assert oversize_resp.status_code == 413
    assert oversize_resp.json()["error"]["code"] == "file_too_large"


async def test_list_documents_pagination_and_missing_document_404(
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
    reader_headers: dict[str, str],
) -> None:
    """Document listing should paginate cleanly and missing IDs should return 404."""
    await upload_sample_text(async_client, full_headers, filename="first.txt", content=b"First doc")
    await upload_sample_text(
        async_client, full_headers, filename="second.txt", content=b"Second doc"
    )

    list_resp = await async_client.get(
        "/api/v1/documents?limit=1&offset=0",
        headers=reader_headers,
    )
    assert list_resp.status_code == 200
    data = list_resp.json()
    assert data["total"] == 2
    assert len(data["items"]) == 1
    assert data["items"][0]["filename"] == "second.txt"

    missing_resp = await async_client.get(
        "/api/v1/documents/doc_missing123",
        headers=reader_headers,
    )
    assert missing_resp.status_code == 404
    assert missing_resp.json()["error"]["code"] == "document_not_found"


async def test_upload_allows_consecutive_dots_and_rejects_bom_only(
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """Benign double-dot filenames should succeed while BOM-only files fail as empty."""
    ok_body = await upload_sample_text(
        async_client,
        full_headers,
        filename="report..v2.txt",
        content=b"\xef\xbb\xbfValid content after BOM.",
    )
    assert ok_body["filename"] == "report..v2.txt"

    bom_only = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("bom.txt", b"\xef\xbb\xbf", "text/plain")},
    )
    assert bom_only.status_code == 400
    assert bom_only.json()["error"]["code"] == "empty_document_text"


def test_chunk_text_rejects_exceeding_max_chunks_instead_of_truncating() -> None:
    """Documents exceeding _MAX_CHUNKS must raise 422 instead of truncating silently."""
    with pytest.raises(FileValidationError) as exc_info:
        chunk_text("a" * 1_050_000, ChunkingConfig(chunk_size=100, chunk_overlap=50))
    assert exc_info.value.code == "chunk_limit_exceeded"
    assert exc_info.value.status_code == 422


def test_large_document_default_chunking_handles_2mb_text() -> None:
    """2.2M-char document with default chunk_size=1000 must chunk cleanly."""
    chunks = chunk_text("x" * 2_200_000, ChunkingConfig(chunk_size=1000, chunk_overlap=150))
    assert len(chunks) > 2000


def test_document_store_rejects_non_positive_capacity() -> None:
    """DocumentStore should reject max_documents <= 0 at initialization."""
    with pytest.raises(ValueError):
        DocumentStore(max_documents=0)


async def test_compressed_pdf_bomb_hits_decompression_limit(
    app_instance: FastAPI,
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """Small FlateDecode PDF expanding past 3M extracted chars must abort cleanly with 413."""
    app_instance.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None,
        environment="test",
        max_file_size_bytes=128000,
        api_keys=SecretStr("full-key:documents:read|documents:write|ai:stream|jobs:read"),
    )
    # 80 pages * 300 lines * 150 chars = 3,600,000 chars compressed to a few KB
    line = b"(" + (b"A" * 150) + b") Tj T*\n"
    raw_stream = b"BT /F1 4 Tf 5 TL 10 1980 Td\n" + (line * 300) + b"ET\n"
    compressed = zlib.compress(raw_stream, level=9)
    pages = 80
    kids = " ".join(f"{3 + i * 2} 0 R" for i in range(pages))
    font_id = 3 + pages * 2
    objects: list[bytes] = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        f"2 0 obj\n<< /Type /Pages /Kids [{kids}] /Count {pages} >>\nendobj\n".encode("ascii"),
    ]
    for i in range(pages):
        p_id = 3 + i * 2
        c_id = p_id + 1
        objects.append(
            (
                f"{p_id} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 2000 2000] "
                f"/Resources << /Font << /F1 {font_id} 0 R >> >> /Contents {c_id} 0 R >>\nendobj\n"
            ).encode("ascii")
        )
        objects.append(
            f"{c_id} 0 obj\n<< /Length {len(compressed)} /Filter /FlateDecode >>\nstream\n".encode(
                "ascii"
            )
            + compressed
            + b"\nendstream\nendobj\n"
        )
    objects.append(
        f"{font_id} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n".encode(
            "ascii"
        )
    )
    buf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(buf))
        buf.extend(obj)
    xref_pos = len(buf)
    buf.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        buf.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    buf.extend(
        f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )

    resp = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("bomb.pdf", bytes(buf), "application/pdf")},
    )
    assert resp.status_code == 413
    assert resp.json()["error"]["code"] in {"pdf_resource_limit", "pdf_text_limit_exceeded"}


async def test_large_multipage_pdf_parses_fast_without_timeout(
    app_instance: FastAPI,
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """Realistic ~0.8+ MB 180-page PDF must upload and parse quickly without timing out."""
    app_instance.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None,
        environment="test",
        max_file_size_bytes=5 * 1024 * 1024,
        api_keys=SecretStr("full-key:documents:read|documents:write|ai:stream|jobs:read"),
    )

    pages = 180
    kids = " ".join(f"{3 + i * 2} 0 R" for i in range(pages))
    objects: list[bytes] = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        f"2 0 obj\n<< /Type /Pages /Kids [{kids}] /Count {pages} >>\nendobj\n".encode("ascii"),
    ]
    font_id = 3 + pages * 2
    for i in range(pages):
        p_id = 3 + i * 2
        c_id = p_id + 1
        lines = [
            f"(Page {i} Line {ln}: {os.urandom(32).hex()}) Tj T*\n".encode("ascii")
            for ln in range(45)
        ]
        raw_stream = b"BT /F1 10 Tf 12 TL 50 750 Td\n" + b"".join(lines) + b"ET\n"
        compressed = zlib.compress(raw_stream)
        objects.append(
            (
                f"{p_id} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                f"/Resources << /Font << /F1 {font_id} 0 R >> >> /Contents {c_id} 0 R >>\nendobj\n"
            ).encode("ascii")
        )
        objects.append(
            f"{c_id} 0 obj\n<< /Length {len(compressed)} /Filter /FlateDecode >>\nstream\n".encode(
                "ascii"
            )
            + compressed
            + b"\nendstream\nendobj\n"
        )
    objects.append(
        f"{font_id} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n".encode(
            "ascii"
        )
    )
    buf = bytearray(b"%PDF-1.4\n")
    offs = [0]
    for obj in objects:
        offs.append(len(buf))
        buf.extend(obj)
    xp = len(buf)
    buf.extend(f"xref\n0 {len(offs)}\n0000000000 65535 f \n".encode("ascii"))
    for o in offs[1:]:
        buf.extend(f"{o:010d} 00000 n \n".encode("ascii"))
    buf.extend(
        f"trailer\n<< /Size {len(offs)} /Root 1 0 R >>\nstartxref\n{xp}\n%%EOF\n".encode("ascii")
    )

    started = time.perf_counter()
    resp = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("large_report.pdf", bytes(buf), "application/pdf")},
    )
    elapsed = time.perf_counter() - started
    assert resp.status_code == 201, resp.text
    assert resp.json()["page_count"] == 180
    assert elapsed < 10.0
