"""Environment-based application configuration using pydantic-settings."""

import hashlib
import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field, PrivateAttr, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

from app.schemas.ai import LLMProviderName

_SAMPLE_DEV_KEYS = frozenset({"dev-secret-key", "readonly-key"})


@dataclass(frozen=True, slots=True)
class KeyRecord:
    """Pre-hashed API key metadata for constant-time token verification."""

    key_id: str
    digest: bytes
    scopes: frozenset[str]


class Settings(BaseSettings):
    """Typed application settings loaded from environment variables and .env."""

    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[2] / ".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # Application
    app_name: str = "AI Document Processing API"
    app_version: str = "0.1.0"
    environment: Literal["development", "staging", "production", "test"] = "development"
    debug: bool = False
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"

    # CORS
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:3000", "http://localhost:8000"]
    )

    # Authentication (comma-separated entries: "<api_key>:<scope1>|<scope2>")
    # Fail closed by default; configure keys explicitly via .env or environment variables.
    api_keys: SecretStr = SecretStr("")

    # Upload limits
    max_file_size_bytes: int = Field(default=5 * 1024 * 1024, gt=0)
    allowed_extensions: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: [".txt", ".md", ".pdf"]
    )
    pdf_parse_timeout_seconds: float = Field(default=45.0, gt=0.0)

    # LLM integration
    llm_provider: LLMProviderName = "mock"
    llm_base_url: str = "https://api.openai.com/v1"
    llm_api_key: SecretStr = SecretStr("")
    llm_model: str = "gpt-4o-mini"
    llm_timeout_seconds: float = Field(default=60.0, gt=0.0)

    _compiled_key_records: tuple[KeyRecord, ...] = PrivateAttr(default=())

    @field_validator("cors_origins", "allowed_extensions", mode="before")
    @classmethod
    def _parse_str_list(cls, value: object) -> object:
        """Accept JSON arrays or comma-separated strings for list settings."""
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return []
            if stripped.startswith("["):
                return json.loads(stripped)
            return [item.strip() for item in stripped.split(",") if item.strip()]
        return value

    @field_validator("allowed_extensions")
    @classmethod
    def _normalize_extensions(cls, extensions: list[str]) -> list[str]:
        """Ensure all allowed file extensions are lowercase and dot-prefixed."""
        normalized: list[str] = []
        for ext in extensions:
            cleaned = ext.strip().lower()
            if not cleaned:
                continue
            normalized.append(cleaned if cleaned.startswith(".") else f".{cleaned}")
        return normalized

    @model_validator(mode="after")
    def _validate_environment_safety(self) -> "Settings":
        """Enforce hardened defaults in staging and production environments."""
        raw_keys = self._parse_raw_api_keys()
        if self.environment in ("staging", "production"):
            if self.debug:
                raise ValueError(f"DEBUG=true is not allowed in {self.environment} environment.")
            if not raw_keys or any(k in _SAMPLE_DEV_KEYS for k in raw_keys):
                raise ValueError(
                    f"{self.environment} environment requires explicit non-default API_KEYS."
                )
            if "*" in self.cors_origins:
                raise ValueError(
                    f"Wildcard '*' in CORS_ORIGINS is not allowed in {self.environment}."
                )

        records: list[KeyRecord] = []
        for raw_key, scopes in raw_keys.items():
            digest = hashlib.sha256(raw_key.encode("utf-8")).digest()
            key_id = f"key_{digest.hex()[:12]}"
            records.append(KeyRecord(key_id=key_id, digest=digest, scopes=scopes))
        self._compiled_key_records = tuple(records)
        return self

    def _parse_raw_api_keys(self) -> dict[str, frozenset[str]]:
        """Parse API_KEYS secret into a mapping of raw key -> granted scopes."""
        mapping: dict[str, frozenset[str]] = {}
        raw_value = self.api_keys.get_secret_value()
        for entry in raw_value.split(","):
            raw = entry.strip()
            if not raw:
                continue
            if ":" in raw:
                key, raw_scopes = raw.split(":", maxsplit=1)
                scopes = frozenset(s.strip() for s in raw_scopes.split("|") if s.strip())
            else:
                key = raw
                scopes = frozenset()
            cleaned_key = key.strip()
            if cleaned_key:
                mapping[cleaned_key] = scopes
        return mapping

    def get_key_records(self) -> tuple[KeyRecord, ...]:
        """Return pre-hashed API key records for constant-time authentication."""
        return self._compiled_key_records


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return a cached Settings instance for FastAPI dependency injection."""
    return Settings()
