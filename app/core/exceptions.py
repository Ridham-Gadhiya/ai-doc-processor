"""Custom exception hierarchy and global FastAPI exception handlers."""

import contextlib
import logging
from typing import Any

from fastapi import FastAPI, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Receive, Scope, Send

from app.schemas.errors import ErrorBody, ErrorResponse

logger = logging.getLogger(__name__)


class AppError(Exception):
    """Base application exception rendered into the standard JSON error envelope."""

    def __init__(
        self,
        message: str,
        *,
        code: str = "app_error",
        status_code: int = status.HTTP_400_BAD_REQUEST,
        details: Any | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code
        self.details = details
        self.headers = headers


class AuthenticationError(AppError):
    """Raised when credentials are missing, malformed, or invalid."""

    def __init__(
        self,
        message: str = "Invalid or missing authentication credentials.",
        *,
        details: Any | None = None,
    ) -> None:
        super().__init__(
            message,
            code="authentication_failed",
            status_code=status.HTTP_401_UNAUTHORIZED,
            details=details,
            headers={"WWW-Authenticate": "Bearer"},
        )


class AuthorizationError(AppError):
    """Raised when an authenticated principal lacks required scopes."""

    def __init__(
        self,
        message: str = "You do not have permission to perform this action.",
        *,
        details: Any | None = None,
    ) -> None:
        super().__init__(
            message,
            code="insufficient_scope",
            status_code=status.HTTP_403_FORBIDDEN,
            details=details,
        )


class FileValidationError(AppError):
    """Raised when an uploaded file fails extension, MIME, size, or content checks."""

    def __init__(
        self,
        message: str,
        *,
        code: str = "invalid_file",
        status_code: int = status.HTTP_400_BAD_REQUEST,
        details: Any | None = None,
    ) -> None:
        super().__init__(
            message,
            code=code,
            status_code=status_code,
            details=details,
        )


class DocumentNotFoundError(AppError):
    """Raised when a requested document cannot be located."""

    def __init__(self, document_id: str) -> None:
        super().__init__(
            f"Document '{document_id}' was not found.",
            code="document_not_found",
            status_code=status.HTTP_404_NOT_FOUND,
            details={"document_id": document_id},
        )


class JobNotFoundError(AppError):
    """Raised when a requested background job ID cannot be located."""

    def __init__(self, job_id: str) -> None:
        super().__init__(
            f"Background job '{job_id}' was not found.",
            code="job_not_found",
            status_code=status.HTTP_404_NOT_FOUND,
            details={"job_id": job_id},
        )


class LLMServiceError(AppError):
    """Raised when an upstream LLM call fails or returns an invalid payload."""

    def __init__(
        self,
        message: str = "Upstream LLM provider failed to process the request.",
        *,
        status_code: int = status.HTTP_502_BAD_GATEWAY,
        details: Any | None = None,
    ) -> None:
        super().__init__(
            message,
            code="llm_service_error",
            status_code=status_code,
            details=details,
        )


def _get_request_id(request: Request) -> str | None:
    """Safely extract the request ID attached by RequestIDMiddleware."""
    return getattr(request.state, "request_id", None)


def _error_json_response(
    *,
    request_id: str | None,
    status_code: int,
    code: str,
    message: str,
    details: Any | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    """Build a JSONResponse adhering to ErrorResponse."""
    payload = ErrorResponse(
        error=ErrorBody(
            code=code,
            message=message,
            details=jsonable_encoder(details) if details is not None else None,
            request_id=request_id,
        )
    )
    return JSONResponse(
        status_code=status_code,
        content=payload.model_dump(),
        headers=headers,
    )


class _PayloadTooLargeError(BaseException):
    """Internal signal raised when streaming request body exceeds max_body_bytes.

    Subclasses BaseException so FastAPI's Exception handler does not catch and log
    a spurious 500 traceback before MaxRequestBodyMiddleware emits HTTP 413.
    """


class MaxRequestBodyMiddleware:
    """ASGI pre-guard capping incoming request bodies before multipart spooling."""

    def __init__(self, app: ASGIApp, *, max_body_bytes: int) -> None:
        self.app = app
        self.max_body_bytes = max_body_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = scope.get("state", {}).get("request_id")
        for name, value in scope.get("headers", ()):
            if name.lower() == b"content-length":
                try:
                    content_length = int(value.decode("ascii"))
                except ValueError:
                    content_length = -1
                if content_length > self.max_body_bytes:
                    response = _error_json_response(
                        request_id=request_id,
                        status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                        code="payload_too_large",
                        message=f"Request body exceeds limit of {self.max_body_bytes} bytes.",
                    )
                    await response(scope, receive, send)
                    return

        received_bytes = 0
        exceeded = False
        response_started = False

        async def bounded_receive() -> dict[str, Any]:
            nonlocal received_bytes, exceeded
            message = await receive()
            if message["type"] == "http.request":
                received_bytes += len(message.get("body", b""))
                if received_bytes > self.max_body_bytes:
                    exceeded = True
                    raise _PayloadTooLargeError()
            return dict(message)

        async def tracking_send(message: dict[str, Any]) -> None:
            nonlocal response_started
            if exceeded and not response_started:
                # Suppress downstream 400 body-parse errors triggered by our abort.
                return
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        with contextlib.suppress(_PayloadTooLargeError):
            await self.app(scope, bounded_receive, tracking_send)  # type: ignore[arg-type]

        if exceeded and not response_started:
            response = _error_json_response(
                request_id=request_id,
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                code="payload_too_large",
                message=f"Request body exceeds limit of {self.max_body_bytes} bytes.",
            )
            await response(scope, receive, send)


class UnhandledExceptionMiddleware:
    """Inner ASGI boundary so 500 responses still pass through CORS and RequestID."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        response_started = False

        async def tracking_send(message: dict[str, Any]) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, receive, tracking_send)  # type: ignore[arg-type]
        except Exception as exc:
            request_id = scope.get("state", {}).get("request_id")
            logger.exception(
                "Unhandled exception during request processing (request_id=%s)",
                request_id,
                exc_info=exc,
            )
            if response_started:
                raise
            response = _error_json_response(
                request_id=request_id,
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                code="internal_server_error",
                message="An unexpected internal error occurred.",
            )
            await response(scope, receive, send)


def register_exception_handlers(app: FastAPI) -> None:
    """Register global exception handlers for consistent JSON error envelopes."""

    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
        return _error_json_response(
            request_id=_get_request_id(request),
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            details=exc.details,
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        cleaned_errors = [
            {
                "loc": list(err.get("loc", ())),
                "msg": str(err.get("msg", "Validation error")),
                "type": str(err.get("type", "value_error")),
            }
            for err in exc.errors()
        ]
        return _error_json_response(
            request_id=_get_request_id(request),
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            code="validation_error",
            message="Request validation failed.",
            details=cleaned_errors,
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        return _error_json_response(
            request_id=_get_request_id(request),
            status_code=exc.status_code,
            code=f"http_{exc.status_code}",
            message=str(exc.detail),
            headers=dict(exc.headers) if exc.headers else None,
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        request_id = _get_request_id(request)
        logger.exception(
            "Unhandled exception during request processing (request_id=%s)",
            request_id,
            exc_info=exc,
        )
        return _error_json_response(
            request_id=request_id,
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            code="internal_server_error",
            message="An unexpected internal error occurred.",
        )
