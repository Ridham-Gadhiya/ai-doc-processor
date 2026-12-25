"""Isolated lightweight PDF extraction worker (no FastAPI/Pydantic imports)."""

import io
import struct
import zlib

import pypdf.filters as pypdf_filters
import pypdfium2 as pdfium
from pypdf import PdfReader
from pypdf.errors import DependencyError, LimitReachedError, PyPdfError
from pypdfium2 import PdfiumError

MAX_PDF_PAGES = 400
MAX_EXTRACTED_CHARS = 3_000_000
PDF_DECOMPRESS_LIMIT_BYTES = 25_000_000


def _extract_with_pypdf_fallback(
    raw_bytes: bytes,
) -> tuple[bool, str, int, str | None, int | None]:
    """Fallback extractor using pure-Python pypdf when PDFium cannot open a stream."""
    pypdf_filters.ZLIB_MAX_OUTPUT_LENGTH = PDF_DECOMPRESS_LIMIT_BYTES
    pypdf_filters.LZW_MAX_OUTPUT_LENGTH = PDF_DECOMPRESS_LIMIT_BYTES
    pypdf_filters.MAX_ARRAY_BASED_STREAM_OUTPUT_LENGTH = PDF_DECOMPRESS_LIMIT_BYTES
    pypdf_filters.MAX_DECLARED_STREAM_LENGTH = PDF_DECOMPRESS_LIMIT_BYTES

    try:
        reader = PdfReader(io.BytesIO(raw_bytes))
        if reader.is_encrypted:
            return (
                False,
                "Encrypted or password-protected PDF files are not supported.",
                0,
                "encrypted_pdf",
                400,
            )
        page_count = len(reader.pages)
        if page_count > MAX_PDF_PAGES:
            return (
                False,
                f"PDF exceeds maximum supported page count ({MAX_PDF_PAGES}).",
                0,
                "pdf_too_many_pages",
                400,
            )

        pages_text: list[str] = []
        total_chars = 0
        for page in reader.pages:
            extracted = (page.extract_text() or "").strip()
            if not extracted:
                continue
            total_chars += len(extracted)
            if total_chars > MAX_EXTRACTED_CHARS:
                return (
                    False,
                    "Extracted PDF text exceeds maximum allowed character budget.",
                    0,
                    "pdf_text_limit_exceeded",
                    413,
                )
            pages_text.append(extracted)
    except LimitReachedError:
        return (
            False,
            "PDF exceeded internal decompression safety limits.",
            0,
            "pdf_resource_limit",
            413,
        )
    except (
        DependencyError,
        PyPdfError,
        NotImplementedError,
        zlib.error,
        RecursionError,
        TypeError,
        OverflowError,
        struct.error,
        ValueError,
        KeyError,
        IndexError,
        AttributeError,
        ArithmeticError,
        RuntimeError,
    ):
        return (
            False,
            "Failed to parse PDF document; the file may be corrupted or unsupported.",
            0,
            "corrupted_pdf",
            400,
        )

    return True, "\n\n".join(pages_text), page_count, None, None


def extract_pdf_worker(
    raw_bytes: bytes,
) -> tuple[bool, str, int, str | None, int | None]:
    """Extract PDF text fast via PDFium with pypdf fallback and resource caps."""
    if not raw_bytes.startswith(b"%PDF-"):
        return (
            False,
            "File content does not match PDF signature (%PDF-).",
            0,
            "invalid_file_signature",
            415,
        )

    try:
        doc = pdfium.PdfDocument(raw_bytes)
    except PdfiumError as exc:
        msg = str(exc).lower()
        if "password" in msg or "encrypt" in msg:
            return (
                False,
                "Encrypted or password-protected PDF files are not supported.",
                0,
                "encrypted_pdf",
                400,
            )
        return _extract_with_pypdf_fallback(raw_bytes)
    except Exception:
        return _extract_with_pypdf_fallback(raw_bytes)

    try:
        page_count = len(doc)
        if page_count > MAX_PDF_PAGES:
            return (
                False,
                f"PDF exceeds maximum supported page count ({MAX_PDF_PAGES}).",
                0,
                "pdf_too_many_pages",
                400,
            )

        pages_text: list[str] = []
        total_chars = 0
        for page in doc:
            text_page = page.get_textpage()
            try:
                extracted = (text_page.get_text_bounded() or "").strip()
            finally:
                text_page.close()
                page.close()
            if not extracted:
                continue
            total_chars += len(extracted)
            if total_chars > MAX_EXTRACTED_CHARS:
                return (
                    False,
                    "Extracted PDF text exceeds maximum allowed character budget.",
                    0,
                    "pdf_text_limit_exceeded",
                    413,
                )
            pages_text.append(extracted)
        return True, "\n\n".join(pages_text), page_count, None, None
    except PdfiumError:
        return _extract_with_pypdf_fallback(raw_bytes)
    finally:
        doc.close()
