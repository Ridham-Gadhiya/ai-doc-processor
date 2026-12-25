"""Pydantic v2 schemas for dynamic LLM routing, cooldowns, and AI analysis responses."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr

LLMProviderName = Literal[
    "mock",
    "openrouter",
    "groq",
    "gemini",
    "mistral",
    "ollama",
    "openai_compatible",
    "anthropic",
]


class LLMTargetSpec(BaseModel):
    """Explicit provider/model candidate inside a runtime fallback chain."""

    model_config = ConfigDict(extra="forbid")

    provider: LLMProviderName
    model: str = Field(min_length=1, max_length=160)
    base_url: str | None = Field(default=None, max_length=500)


class LLMRuntimeConfig(BaseModel):
    """Per-request user LLM selection and fallback chain; secrets are masked via SecretStr."""

    model_config = ConfigDict(extra="forbid")

    provider: LLMProviderName = "mock"
    model: str = Field(default="auto", min_length=1, max_length=160)
    api_key: SecretStr | None = Field(default=None, repr=False)
    base_url: str | None = Field(default=None, max_length=500)
    fallback_chain: list[LLMTargetSpec] = Field(default_factory=list, max_length=10)


class CooldownSnapshot(BaseModel):
    """Active rate-limit or quota cooldown snapshot for a free-tier model."""

    model_config = ConfigDict(extra="forbid")

    provider: LLMProviderName
    model: str
    remaining_seconds: float
    reason: str


class CooldownListResponse(BaseModel):
    """List of models currently in temporary cooldown."""

    model_config = ConfigDict(extra="forbid")

    cooldowns: list[CooldownSnapshot]


class ModelCatalogItem(BaseModel):
    """Available or recommended chat model returned by model discovery."""

    model_config = ConfigDict(extra="forbid")

    id: str
    name: str
    provider: LLMProviderName
    free_tier: bool = True
    context_length: int | None = None


class ModelCatalogResponse(BaseModel):
    """Response payload listing accessible live models or curated free-tier presets."""

    model_config = ConfigDict(extra="forbid")

    provider: LLMProviderName
    source: Literal["live", "curated"]
    active_model: str
    models: list[ModelCatalogItem]
    message: str | None = None


class LLMUsage(BaseModel):
    """Token accounting metadata for an AI generation call."""

    model_config = ConfigDict(extra="forbid")

    prompt_tokens: int
    completion_tokens: int
    total_tokens: int


class DocumentAnalysisResponse(BaseModel):
    """Structured response returned by non-streaming document analysis."""

    model_config = ConfigDict(extra="forbid")

    document_id: str
    provider: LLMProviderName
    model: str
    task: Literal["summarize", "extract_entities", "classify", "qa"]
    language: str
    output: str
    usage: LLMUsage
    processed_chunks: int
    request_id: str | None = None
    failover_occurred: bool = False
    attempted_models: list[str] = Field(default_factory=list)
    cooldowns: list[CooldownSnapshot] = Field(default_factory=list)
