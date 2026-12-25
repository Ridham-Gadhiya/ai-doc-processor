"""Structured logging configuration and streaming-safe Request-ID ASGI middleware."""

import logging
import re
from contextvars import ContextVar
from uuid import uuid4

from starlette.types import ASGIApp, Message, Receive, Scope, Send

_REQUEST_ID_CTX: ContextVar[str] = ContextVar("request_id", default="-")
_VALID_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


def get_current_request_id() -> str:
    """Return the active request ID for log correlation."""
    return _REQUEST_ID_CTX.get()


class _RequestIDLogFilter(logging.Filter):
    """Inject the current contextvar request_id into every log record."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = get_current_request_id()
        return True


def configure_logging(level: str = "INFO") -> None:
    """Configure root logging with a consistent request-aware format."""
    numeric_level = getattr(logging, level.upper(), logging.INFO)
    handler = logging.StreamHandler()
    handler.addFilter(_RequestIDLogFilter())
    handler.setFormatter(
        logging.Formatter(
            fmt="%(asctime)s | %(levelname)-8s | req=%(request_id)s | %(name)s | %(message)s",
            datefmt="%Y-%m-%dT%H:%M:%S",
        )
    )
    root = logging.getLogger()
    root.handlers.clear()
    root.setLevel(numeric_level)
    root.addHandler(handler)


def _sanitize_request_id(raw_value: str | None) -> str:
    """Accept a safe client-supplied X-Request-ID or generate a fresh UUID hex."""
    if raw_value and _VALID_REQUEST_ID_RE.fullmatch(raw_value):
        return raw_value
    return uuid4().hex


class RequestIDMiddleware:
    """Pure ASGI middleware that attaches X-Request-ID without buffering streams."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return

        incoming_id: str | None = None
        for header_name, header_val in scope.get("headers", ()):
            if header_name.lower() == b"x-request-id":
                incoming_id = header_val.decode("latin-1").strip()
                break

        request_id = _sanitize_request_id(incoming_id)
        scope.setdefault("state", {})["request_id"] = request_id
        token = _REQUEST_ID_CTX.set(request_id)

        async def send_with_request_id(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", ()))
                headers = [h for h in headers if h[0].lower() != b"x-request-id"]
                headers.append((b"x-request-id", request_id.encode("ascii")))
                message = {**message, "headers": headers}
            await send(message)

        try:
            await self.app(scope, receive, send_with_request_id)
        finally:
            _REQUEST_ID_CTX.reset(token)
