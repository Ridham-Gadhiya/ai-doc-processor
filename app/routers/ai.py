"""AI document analysis, Server-Sent Events (SSE) token streaming, and cooldown status endpoints."""

import asyncio
import contextlib
import json
import logging
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Request, status
from fastapi.responses import StreamingResponse
from pydantic import SecretStr

from app.core.exceptions import AppError, LLMServiceError
from app.core.security import AuthPrincipal, require_scopes
from app.schemas.ai import (
    CooldownListResponse,
    DocumentAnalysisResponse,
    LLMProviderName,
    LLMUsage,
    ModelCatalogResponse,
)
from app.schemas.documents import DocumentAnalyzeRequest
from app.services.document_store import DocumentStore, get_document_store
from app.services.llm_client import (
    LLMClient,
    LLMRuntimeOverride,
    ModelCooldownRegistry,
    get_cooldown_registry,
    get_llm_client,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/documents", tags=["ai"])
ai_status_router = APIRouter(prefix="/api/v1/ai", tags=["ai"])

_VALID_PROVIDERS: frozenset[str] = frozenset(
    {
        "mock",
        "openrouter",
        "groq",
        "gemini",
        "mistral",
        "ollama",
        "openai_compatible",
        "anthropic",
    }
)


def _extract_llm_override(
    x_llm_provider: Annotated[str | None, Header(alias="X-LLM-Provider")] = None,
    x_llm_api_key: Annotated[str | None, Header(alias="X-LLM-API-Key")] = None,
    x_llm_base_url: Annotated[str | None, Header(alias="X-LLM-Base-URL")] = None,
    x_llm_model: Annotated[str | None, Header(alias="X-LLM-Model")] = None,
) -> LLMRuntimeOverride | None:
    """Parse optional per-request BYOK LLM headers safely without logging secrets."""
    provider: LLMProviderName | None = None
    if x_llm_provider is not None and x_llm_provider.strip():
        cleaned = x_llm_provider.strip().lower()
        if cleaned not in _VALID_PROVIDERS:
            raise AppError(
                f"Unsupported X-LLM-Provider '{cleaned}'.",
                code="invalid_llm_provider",
                status_code=status.HTTP_400_BAD_REQUEST,
                details={"allowed_providers": sorted(_VALID_PROVIDERS)},
            )
        provider = cleaned  # type: ignore[assignment]

    secret_key = (
        SecretStr(x_llm_api_key.strip())
        if x_llm_api_key is not None and x_llm_api_key.strip()
        else None
    )
    base_url = x_llm_base_url.strip() if x_llm_base_url and x_llm_base_url.strip() else None
    model = x_llm_model.strip() if x_llm_model and x_llm_model.strip() else None

    if provider is None and secret_key is None and base_url is None and model is None:
        return None

    return LLMRuntimeOverride(
        provider=provider,
        api_key=secret_key,
        base_url=base_url,
        model=model,
    )


def _format_sse(event: str, data: dict[str, object]) -> str:
    """Format a Server-Sent Events frame cleanly."""
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@ai_status_router.get(
    "/cooldowns",
    response_model=CooldownListResponse,
    summary="List active free-tier model rate-limit cooldowns",
)
async def list_model_cooldowns(
    _principal: Annotated[AuthPrincipal, Depends(require_scopes("documents:read"))],
    cooldowns: Annotated[ModelCooldownRegistry, Depends(get_cooldown_registry)],
) -> CooldownListResponse:
    """Return models currently in temporary rate-limit or quota cooldown."""
    return CooldownListResponse(cooldowns=await cooldowns.list_active())


@ai_status_router.get(
    "/models",
    response_model=ModelCatalogResponse,
    summary="List accessible live chat models or curated free-tier models",
)
async def list_available_models(
    _principal: Annotated[AuthPrincipal, Depends(require_scopes("documents:read"))],
    llm_client: Annotated[LLMClient, Depends(get_llm_client)],
    llm_override: Annotated[LLMRuntimeOverride | None, Depends(_extract_llm_override)] = None,
) -> ModelCatalogResponse:
    """List live accessible models for the configured/override provider or free-tier defaults."""
    return await llm_client.discover_models(override=llm_override)


@router.post(
    "/{document_id}/analyze",
    response_model=DocumentAnalysisResponse,
    summary="Run asynchronous AI analysis on an uploaded document",
)
async def analyze_document(
    document_id: str,
    payload: DocumentAnalyzeRequest,
    request: Request,
    _principal: Annotated[AuthPrincipal, Depends(require_scopes("documents:read"))],
    store: Annotated[DocumentStore, Depends(get_document_store)],
    llm_client: Annotated[LLMClient, Depends(get_llm_client)],
    llm_override: Annotated[LLMRuntimeOverride | None, Depends(_extract_llm_override)] = None,
) -> DocumentAnalysisResponse:
    """Analyze a stored document using runtime BYOK LLM config and auto-failover."""
    doc = await store.get(document_id)
    result = await llm_client.analyze(doc, payload, override=llm_override)
    return DocumentAnalysisResponse(
        document_id=doc.document_id,
        provider=result.provider,
        model=result.model,
        task=payload.analysis.task,
        language=payload.analysis.language,
        output=result.output,
        usage=LLMUsage(
            prompt_tokens=result.prompt_tokens,
            completion_tokens=result.completion_tokens,
            total_tokens=result.total_tokens,
        ),
        processed_chunks=result.processed_chunks,
        request_id=getattr(request.state, "request_id", None),
        failover_occurred=result.failover_occurred,
        attempted_models=list(result.attempted_models),
        cooldowns=list(result.cooldowns),
    )


@router.post(
    "/{document_id}/stream",
    summary="Stream real-time AI analysis tokens via Server-Sent Events",
    responses={
        200: {
            "description": "Server-Sent Events token stream",
            "content": {"text/event-stream": {}},
        }
    },
)
async def stream_document_analysis(
    document_id: str,
    payload: DocumentAnalyzeRequest,
    request: Request,
    _principal: Annotated[AuthPrincipal, Depends(require_scopes("documents:read", "ai:stream"))],
    store: Annotated[DocumentStore, Depends(get_document_store)],
    llm_client: Annotated[LLMClient, Depends(get_llm_client)],
    llm_override: Annotated[LLMRuntimeOverride | None, Depends(_extract_llm_override)] = None,
) -> StreamingResponse:
    """Stream AI analysis tokens incrementally with automatic cooldown failover."""
    doc = await store.get(document_id)
    llm_client.validate_stream_ready(override=llm_override, runtime_config=payload.llm_config)
    request_id = getattr(request.state, "request_id", None)

    async def event_stream() -> AsyncIterator[str]:
        try:
            async with contextlib.aclosing(
                llm_client.stream_with_failover(
                    doc,
                    payload,
                    request_id=request_id,
                    override=llm_override,
                )
            ) as frames:
                async for frame in frames:
                    yield _format_sse(frame.event, frame.data)
        except asyncio.CancelledError:
            logger.info(
                "SSE client disconnected (document_id=%s request_id=%s)",
                doc.document_id,
                request_id,
            )
            raise
        except LLMServiceError as exc:
            yield _format_sse(
                "error",
                {
                    "code": exc.code,
                    "message": exc.message,
                    "details": exc.details,
                    "request_id": request_id,
                },
            )
        except Exception:
            logger.exception(
                "Unexpected error during SSE streaming (document_id=%s request_id=%s)",
                doc.document_id,
                request_id,
            )
            yield _format_sse(
                "error",
                {
                    "code": "internal_server_error",
                    "message": "An unexpected streaming error occurred.",
                    "request_id": request_id,
                },
            )

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
