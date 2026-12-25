"""FastAPI application factory, middleware, exception handlers, and lifespan."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import get_settings
from app.core.exceptions import (
    MaxRequestBodyMiddleware,
    UnhandledExceptionMiddleware,
    register_exception_handlers,
)
from app.core.logging import RequestIDMiddleware, configure_logging
from app.routers.ai import ai_status_router
from app.routers.ai import router as ai_router
from app.routers.auth import router as auth_router
from app.routers.documents import router as documents_router
from app.routers.health import router as health_router
from app.routers.jobs import router as jobs_router
from app.services.background_jobs import JobStore
from app.services.document_parser import shutdown_pdf_executor
from app.services.document_store import DocumentStore
from app.services.llm_client import ModelCooldownRegistry


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Manage startup and shutdown of shared application resources."""
    settings = get_settings()
    app.state.document_store = DocumentStore()
    app.state.job_store = JobStore()
    app.state.model_cooldowns = ModelCooldownRegistry()
    app.state.llm_semaphore = asyncio.Semaphore(10)
    app.state.http_client = httpx.AsyncClient(
        timeout=httpx.Timeout(settings.llm_timeout_seconds),
        follow_redirects=False,
    )
    app.state.ready = True
    try:
        yield
    finally:
        app.state.ready = False
        await app.state.http_client.aclose()
        shutdown_pdf_executor()


def create_app() -> FastAPI:
    """Construct and configure the FastAPI application instance."""
    settings = get_settings()
    configure_logging(settings.log_level)

    is_prod = settings.environment == "production"
    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        debug=settings.debug,
        docs_url=None if is_prod else "/docs",
        redoc_url=None if is_prod else "/redoc",
        openapi_url=None if is_prod else "/openapi.json",
        description="Production-grade modular FastAPI service for AI document processing.",
        lifespan=lifespan,
    )

    register_exception_handlers(application)

    # Execution order (outermost to innermost):
    # RequestID -> CORS -> UnhandledException -> MaxRequestBody -> FastAPI Router
    application.add_middleware(
        MaxRequestBodyMiddleware,
        max_body_bytes=settings.max_file_size_bytes + 512 * 1024,
    )
    application.add_middleware(UnhandledExceptionMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            "X-Workspace-Key",
            "X-API-Key",
            "X-Request-ID",
            "X-LLM-Provider",
            "X-LLM-API-Key",
            "X-LLM-Base-URL",
            "X-LLM-Model",
        ],
        expose_headers=["X-Request-ID"],
    )
    application.add_middleware(RequestIDMiddleware)

    application.include_router(health_router)
    application.include_router(auth_router)
    application.include_router(documents_router)
    application.include_router(ai_router)
    application.include_router(ai_status_router)
    application.include_router(jobs_router)
    return application


app = create_app()
