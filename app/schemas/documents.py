"""Strict Pydantic v2 request and response schemas for document processing."""

import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.ai import LLMRuntimeConfig

_LANGUAGE_CODE_RE = re.compile(r"^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,2}$")


class ChunkingConfig(BaseModel):
    """Configuration controlling how extracted document text is split into chunks."""

    model_config = ConfigDict(extra="forbid")

    chunk_size: int = Field(default=1000, ge=100, le=8000)
    chunk_overlap: int = Field(default=150, ge=0, le=2000)

    @model_validator(mode="after")
    def _validate_overlap(self) -> "ChunkingConfig":
        """Ensure chunk_overlap leaves at least half of chunk_size as forward stride."""
        if self.chunk_overlap > self.chunk_size // 2:
            raise ValueError(
                "chunk_overlap must be at most half of chunk_size to guarantee forward progress."
            )
        return self


class AnalysisOptions(BaseModel):
    """Nested AI processing instructions and generation parameters."""

    model_config = ConfigDict(extra="forbid")

    task: Literal["summarize", "extract_entities", "classify", "qa"] = "summarize"
    language: str = Field(default="en", min_length=2, max_length=24)
    max_output_tokens: int = Field(default=512, ge=32, le=4096)
    temperature: float = Field(default=0.2, ge=0.0, le=1.0)
    chunking: ChunkingConfig = Field(default_factory=ChunkingConfig)
    custom_instructions: str | None = Field(default=None, max_length=1000)

    @field_validator("language", mode="before")
    @classmethod
    def _strip_language(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    @field_validator("language")
    @classmethod
    def _validate_language(cls, value: str) -> str:
        """Validate and normalize BCP-47 language tags (e.g. 'en', 'en-US', 'zh-Hans-CN')."""
        if not _LANGUAGE_CODE_RE.fullmatch(value):
            raise ValueError("language must be a valid language tag such as 'en' or 'en-US'.")
        return value.lower()

    @field_validator("custom_instructions", mode="before")
    @classmethod
    def _normalize_instructions(cls, value: object) -> object:
        """Trim optional custom instructions and collapse blank strings to None."""
        if isinstance(value, str):
            return value.strip() or None
        return value


class DocumentSourceMetadata(BaseModel):
    """Descriptive metadata describing an uploaded document's origin and tags."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    author: str | None = Field(default=None, max_length=120)
    tags: list[str] = Field(default_factory=list, max_length=20)
    classification: Literal["public", "internal", "confidential"] = "internal"

    @field_validator("title", "author", mode="before")
    @classmethod
    def _strip_optional_text(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip() or None
        return value

    @field_validator("tags")
    @classmethod
    def _normalize_tags(cls, tags: list[str]) -> list[str]:
        """Normalize tags to lowercase, deduplicate, and enforce length bounds."""
        seen: set[str] = set()
        normalized: list[str] = []
        for raw_tag in tags:
            cleaned = raw_tag.strip().lower()
            if not cleaned:
                continue
            if len(cleaned) > 40:
                raise ValueError("Each tag must be at most 40 characters.")
            if cleaned not in seen:
                seen.add(cleaned)
                normalized.append(cleaned)
        return normalized


class DocumentUploadMetadata(BaseModel):
    """Top-level nested metadata payload accepted alongside file uploads."""

    model_config = ConfigDict(extra="forbid")

    source: DocumentSourceMetadata = Field(default_factory=DocumentSourceMetadata)
    analysis: AnalysisOptions = Field(default_factory=AnalysisOptions)


class DocumentAnalyzeRequest(BaseModel):
    """Nested JSON request payload for analyzing or streaming an uploaded document."""

    model_config = ConfigDict(extra="forbid")

    analysis: AnalysisOptions = Field(default_factory=AnalysisOptions)
    focus_questions: list[str] = Field(default_factory=list, max_length=10)
    llm_config: LLMRuntimeConfig | None = Field(default=None)

    @field_validator("focus_questions")
    @classmethod
    def _validate_questions(cls, questions: list[str]) -> list[str]:
        """Ensure focus questions are non-empty, trimmed, and bounded in length."""
        cleaned_list: list[str] = []
        for q in questions:
            cleaned = q.strip()
            if not cleaned:
                raise ValueError("focus_questions cannot contain blank entries.")
            if len(cleaned) > 300:
                raise ValueError("Each focus question must be at most 300 characters.")
            cleaned_list.append(cleaned)
        return cleaned_list


class DocumentSummaryResponse(BaseModel):
    """Public metadata summary returned after uploading or listing documents."""

    model_config = ConfigDict(extra="forbid")

    document_id: str
    filename: str
    extension: str
    content_type: str
    size_bytes: int
    sha256: str
    char_count: int
    word_count: int
    page_count: int | None = None
    metadata: DocumentUploadMetadata
    owner_key_id: str
    indexing_job_id: str | None = None
    created_at: datetime


class DocumentDetailResponse(DocumentSummaryResponse):
    """Detailed document response including extracted text and chunk previews."""

    extracted_text: str
    preview_chunks: list[str]


class DocumentListResponse(BaseModel):
    """Paginated list of stored documents."""

    model_config = ConfigDict(extra="forbid")

    items: list[DocumentSummaryResponse]
    total: int
    limit: int
    offset: int
