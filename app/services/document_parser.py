"""Upload validation, non-blocking text extraction, and chunking utilities."""

import asyncio
import hashlib
import multiprocessing
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from dataclasses import dataclass
from pathlib import Path

from fastapi import UploadFile, status
from starlette.concurrency import run_in_threadpool

from app.core.config import Settings
from app.core.exceptions import FileValidationError
from app.schemas.documents import ChunkingConfig
from app.services._pdf_worker import MAX_EXTRACTED_CHARS, extract_pdf_worker

_READ_CHUNK_SIZE = 64 * 1024  # 64 KiB streaming read window
_MAX_CHUNKS = 20_000

_EXTENSION_MIME_MAP: dict[str, frozenset[str]] = {
    ".txt": frozenset({"text/plain"}),
    ".md": frozenset({"text/plain", "text/markdown", "text/x-markdown"}),
    ".pdf": frozenset({"application/pdf"}),
}

_PDF_EXECUTOR: ProcessPoolExecutor | None = None
_PDF_EXECUTOR_LOCK: asyncio.Lock | None = None


def _get_pdf_executor() -> ProcessPoolExecutor:
    """Lazily initialize an isolated process pool for untrusted PDF parsing."""
    global _PDF_EXECUTOR
    if _PDF_EXECUTOR is None:
        ctx = multiprocessing.get_context("spawn")
        _PDF_EXECUTOR = ProcessPoolExecutor(max_workers=2, mp_context=ctx)
    return _PDF_EXECUTOR


def _reset_pdf_executor(*, force_kill: bool = False) -> None:
    """Shut down the PDF worker pool, optionally terminating hung worker processes."""
    global _PDF_EXECUTOR
    executor = _PDF_EXECUTOR
    _PDF_EXECUTOR = None
    if executor is None:
        return
    if force_kill:
        for proc in list(getattr(executor, "_processes", {}).values()):
            if proc.is_alive():
                proc.terminate()
        executor.shutdown(wait=False, cancel_futures=True)
    else:
        executor.shutdown(wait=True, cancel_futures=True)


def shutdown_pdf_executor() -> None:
    """Cleanly shut down any active PDF worker pool on application exit."""
    _reset_pdf_executor(force_kill=False)


def _get_pdf_lock() -> asyncio.Lock:
    global _PDF_EXECUTOR_LOCK
    if _PDF_EXECUTOR_LOCK is None:
        _PDF_EXECUTOR_LOCK = asyncio.Lock()
    return _PDF_EXECUTOR_LOCK


@dataclass(frozen=True, slots=True)
class ParsedDocument:
    """Validated and extracted document artifact ready for storage and AI analysis."""

    filename: str
    extension: str
    content_type: str
    size_bytes: int
    sha256: str
    text: str
    char_count: int
    word_count: int
    page_count: int | None
    chunks: list[str]


def _sanitize_filename(raw_filename: str | None) -> tuple[str, str]:
    """Validate and sanitize uploaded filename across POSIX and Windows separators."""
    if not raw_filename or any(ord(ch) < 32 or ord(ch) == 127 for ch in raw_filename):
        raise FileValidationError(
            "Uploaded file must have a valid filename without control characters.",
            code="invalid_filename",
        )

    segments = raw_filename.replace("\\", "/").split("/")
    cleaned = segments[-1].strip()
    if not cleaned or cleaned in {".", ".."} or cleaned.startswith("."):
        raise FileValidationError(
            "Uploaded file must have a valid non-hidden filename.",
            code="invalid_filename",
        )
    if len(cleaned) > 255:
        raise FileValidationError(
            "Filename exceeds the maximum allowed length of 255 characters.",
            code="invalid_filename",
        )

    extension = Path(cleaned).suffix.lower()
    if not extension:
        raise FileValidationError(
            "Uploaded file must include a file extension.",
            code="missing_extension",
        )
    return cleaned, extension


def _normalize_mime_type(raw_content_type: str | None) -> str:
    """Extract normalized media type without optional charset/boundary parameters."""
    if not raw_content_type:
        return ""
    return raw_content_type.split(";", maxsplit=1)[0].strip().lower()


def _validate_extension_and_mime(
    extension: str,
    content_type: str,
    allowed_extensions: list[str],
) -> None:
    """Verify extension allowlist and fail-closed extension-to-MIME consistency."""
    if extension not in allowed_extensions:
        raise FileValidationError(
            f"File extension '{extension}' is not supported.",
            code="unsupported_file_type",
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            details={"allowed_extensions": allowed_extensions},
        )

    allowed_mimes = _EXTENSION_MIME_MAP.get(extension)
    if allowed_mimes is None:
        raise FileValidationError(
            f"File extension '{extension}' has no registered parser.",
            code="unsupported_file_type",
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
        )
    if content_type not in allowed_mimes:
        raise FileValidationError(
            f"MIME type '{content_type or 'missing'}' is invalid for '{extension}' files.",
            code="invalid_mime_type",
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            details={"expected_mime_types": sorted(allowed_mimes)},
        )


async def _read_bounded_bytes(upload: UploadFile, max_bytes: int) -> bytes:
    """Read uploaded file incrementally, aborting early if max_bytes is exceeded."""
    chunks: list[bytes] = []
    total_bytes = 0

    while True:
        chunk = await upload.read(_READ_CHUNK_SIZE)
        if not chunk:
            break
        total_bytes += len(chunk)
        if total_bytes > max_bytes:
            raise FileValidationError(
                f"File size exceeds the maximum allowed limit of {max_bytes} bytes.",
                code="file_too_large",
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                details={"max_file_size_bytes": max_bytes},
            )
        chunks.append(chunk)

    if total_bytes == 0:
        raise FileValidationError(
            "Uploaded file is empty.",
            code="empty_file",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    return b"".join(chunks)


def _extract_plain_text_sync(raw_bytes: bytes) -> str:
    """Decode plain-text or Markdown bytes strictly as UTF-8, stripping leading BOM."""
    if b"\x00" in raw_bytes:
        raise FileValidationError(
            "Binary null bytes are not allowed in text or Markdown files.",
            code="invalid_text_content",
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
        )
    try:
        decoded = raw_bytes.decode("utf-8").lstrip("\ufeff")
    except UnicodeDecodeError as exc:
        raise FileValidationError(
            "Text file must be valid UTF-8 encoded.",
            code="invalid_encoding",
            status_code=status.HTTP_400_BAD_REQUEST,
        ) from exc

    if len(decoded) > MAX_EXTRACTED_CHARS:
        raise FileValidationError(
            "Document text exceeds maximum allowed character budget.",
            code="text_limit_exceeded",
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
        )
    return decoded


def chunk_text(text: str, config: ChunkingConfig) -> list[str]:
    """Split text into overlapping character windows, rejecting silent truncation."""
    normalized = text.strip()
    if not normalized:
        return []

    step = config.chunk_size - config.chunk_overlap
    chunks: list[str] = []
    start = 0
    while start < len(normalized):
        if len(chunks) >= _MAX_CHUNKS:
            raise FileValidationError(
                f"Document produces more than {_MAX_CHUNKS} chunks with "
                f"chunk_size={config.chunk_size}; increase chunk_size.",
                code="chunk_limit_exceeded",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        end = start + config.chunk_size
        chunks.append(normalized[start:end])
        if end >= len(normalized):
            break
        start += step
    return chunks


def _finalize_text_sync(
    raw_bytes: bytes,
    *,
    extracted_text: str | None,
    chunking: ChunkingConfig,
) -> tuple[str, str, list[str]]:
    """Compute hash, decode plain text if needed, and chunk off the event loop."""
    sha256_hex = hashlib.sha256(raw_bytes).hexdigest()
    raw_text = extracted_text if extracted_text is not None else _extract_plain_text_sync(raw_bytes)
    cleaned_text = raw_text.strip()
    if not cleaned_text:
        raise FileValidationError(
            "Document contains no extractable text content.",
            code="empty_document_text",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    chunks = chunk_text(cleaned_text, chunking)
    return sha256_hex, cleaned_text, chunks


async def parse_and_validate_upload(
    upload: UploadFile,
    *,
    settings: Settings,
    chunking: ChunkingConfig,
) -> ParsedDocument:
    """Validate upload metadata, size, signature, and extract normalized text."""
    filename, extension = _sanitize_filename(upload.filename)
    content_type = _normalize_mime_type(upload.content_type)
    _validate_extension_and_mime(extension, content_type, settings.allowed_extensions)

    raw_bytes = await _read_bounded_bytes(upload, settings.max_file_size_bytes)

    page_count: int | None = None
    pdf_text: str | None = None
    if extension == ".pdf":
        if not raw_bytes.startswith(b"%PDF-"):
            raise FileValidationError(
                "File content does not match PDF signature (%PDF-).",
                code="invalid_file_signature",
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            )
        loop = asyncio.get_running_loop()
        async with _get_pdf_lock():
            executor = _get_pdf_executor()
            try:
                ok, payload, page_count, err_code, err_status = await asyncio.wait_for(
                    loop.run_in_executor(executor, extract_pdf_worker, raw_bytes),
                    timeout=settings.pdf_parse_timeout_seconds,
                )
            except TimeoutError as exc:
                _reset_pdf_executor(force_kill=True)
                raise FileValidationError(
                    "Document parsing timed out.",
                    code="document_parse_timeout",
                    status_code=status.HTTP_400_BAD_REQUEST,
                ) from exc
            except (BrokenProcessPool, OSError) as exc:
                _reset_pdf_executor(force_kill=True)
                raise FileValidationError(
                    "PDF parser worker crashed while reading document.",
                    code="document_parse_failed",
                    status_code=status.HTTP_400_BAD_REQUEST,
                ) from exc
        if not ok:
            raise FileValidationError(
                payload,
                code=err_code or "corrupted_pdf",
                status_code=err_status or status.HTTP_400_BAD_REQUEST,
            )
        pdf_text = payload

    sha256_hex, cleaned_text, chunks = await run_in_threadpool(
        _finalize_text_sync,
        raw_bytes,
        extracted_text=pdf_text,
        chunking=chunking,
    )

    return ParsedDocument(
        filename=filename,
        extension=extension,
        content_type=content_type,
        size_bytes=len(raw_bytes),
        sha256=sha256_hex,
        text=cleaned_text,
        char_count=len(cleaned_text),
        word_count=len(cleaned_text.split()),
        page_count=page_count,
        chunks=chunks,
    )
