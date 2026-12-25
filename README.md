# AI Document Processing API

A modular, production-grade **FastAPI** application (Python 3.11+) for uploading and validating documents (`.txt`, `.md`, `.pdf`), running asynchronous LLM analysis, streaming real-time tokens via Server-Sent Events (SSE), and tracking post-upload background indexing jobs.

## Features

- **Modular Architecture**: `app/core`, `app/schemas`, `app/services`, `app/routers`, `app/main.py` with `lifespan` resource pooling and CORS.
- **Typed Environment Configuration**: `pydantic-settings` (`BaseSettings`) with `.env` support, `SecretStr` secrets, and staging/production safety checks.
- **Scoped Dependency Authentication**: `Depends()` guard supporting `X-API-Key` and `Authorization: Bearer <token>` with constant-time SHA-256 verification and `require_scopes(...)`.
- **Strict Nested Pydantic v2 Schemas**: `ConfigDict(extra="forbid")`, nested chunking/analysis/metadata models, and custom field/model validators.
- **Hardened Upload Validation**: Cross-platform filename sanitization, extension + MIME verification, `%PDF-` signature validation, chunked size limits + ASGI body pre-guard, and threadpool `pypdf` extraction.
- **Async LLM & SSE Streaming**: Lifespan-managed `httpx.AsyncClient` with `mock` (zero-credit local default) and `openai_compatible` modes, concurrency semaphore, and `StreamingResponse` SSE endpoint.
- **Background Processing**: `BackgroundTasks` post-upload keyword indexing and audit hashing with async-safe `JobStore` tracking.
- **Global Error Envelope**: Consistent `{"error": {"code", "message", "details", "request_id"}}` JSON responses and pure-ASGI `X-Request-ID` tracing.

## Quickstart

```powershell
cd d:\Study\Project\ai-doc-processor
uv sync
Copy-Item .env.example .env
uv run uvicorn app.main:app --reload
```

Open interactive Swagger docs at `http://127.0.0.1:8000/docs` and authorize with `dev-secret-key` (from `.env`).

## Endpoints & Required Scopes

| Method | Path | Scope | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Service liveness check |
| `GET` | `/api/v1/auth/whoami` | Any valid key | Caller `key_id` & scopes |
| `POST` | `/api/v1/documents/upload` | `documents:write` | Upload `.txt`/`.md`/`.pdf` + queue indexing job |
| `GET` | `/api/v1/documents` | `documents:read` | Paginated document list |
| `GET` | `/api/v1/documents/{id}` | `documents:read` | Document details & extracted text |
| `POST` | `/api/v1/documents/{id}/analyze` | `documents:read` | Non-streaming async LLM analysis |
| `POST` | `/api/v1/documents/{id}/stream` | `documents:read` + `ai:stream` | Real-time SSE token streaming |
| `GET` | `/api/v1/jobs` | `jobs:read` | Paginated background jobs |
| `GET` | `/api/v1/jobs/{job_id}` | `jobs:read` | Background job status & index stats |

## Verification

```powershell
uv run pytest -v
uv run ruff check .
uv run ruff format --check .
uv run mypy app tests
```
