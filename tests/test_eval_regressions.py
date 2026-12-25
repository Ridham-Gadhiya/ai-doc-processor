"""Comprehensive unit, integration, and regression suite from adversarial eval."""

import json
import logging
from collections.abc import AsyncIterator
from concurrent.futures.process import BrokenProcessPool

import httpx
import pytest
from fastapi import FastAPI
from pydantic import SecretStr

from app.core.config import Settings, get_settings
from app.core.exceptions import LLMServiceError
from app.services import document_parser
from app.services.llm_client import _validate_base_url
from tests.conftest import build_minimal_pdf, upload_sample_text


async def test_del_control_char_rejected_in_filename(
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """Filenames containing ASCII DEL (0x7f) must be rejected cleanly with 400."""
    resp = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("bad\x7fname.txt", b"hello", "text/plain")},
    )
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == "invalid_filename"


async def test_pdf_broken_process_pool_recovers_cleanly(
    monkeypatch: pytest.MonkeyPatch,
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """BrokenProcessPool resets _PDF_EXECUTOR so subsequent valid PDF uploads succeed."""
    pdf_bytes = build_minimal_pdf("PDF Pool Recovery Content")
    reset_calls: list[bool] = []
    real_reset = document_parser._reset_pdf_executor
    real_get_executor = document_parser._get_pdf_executor

    class BrokenOnceExecutor:
        def submit(self, *_args: object, **_kwargs: object) -> object:
            raise BrokenProcessPool("simulated worker crash")

    state = {"broken": True}

    def fake_get_executor() -> object:
        if state["broken"]:
            state["broken"] = False
            return BrokenOnceExecutor()
        return real_get_executor()

    def spy_reset(*, force_kill: bool = False) -> None:
        reset_calls.append(force_kill)
        real_reset(force_kill=force_kill)

    monkeypatch.setattr(document_parser, "_get_pdf_executor", fake_get_executor)
    monkeypatch.setattr(document_parser, "_reset_pdf_executor", spy_reset)

    failed = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("crash.pdf", pdf_bytes, "application/pdf")},
    )
    assert failed.status_code == 400
    assert failed.json()["error"]["code"] == "document_parse_failed"
    assert reset_calls == [True]

    recovered = await async_client.post(
        "/api/v1/documents/upload",
        headers=full_headers,
        files={"file": ("ok.pdf", pdf_bytes, "application/pdf")},
    )
    assert recovered.status_code == 201
    assert recovered.json()["filename"] == "ok.pdf"


async def test_runtime_chunking_override_rechunks_stored_document(
    app_instance: FastAPI,
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """Changing chunk_size/chunk_overlap on /analyze re-chunks doc.text at runtime."""
    long_text = ("alpha beta gamma delta epsilon zeta eta theta " * 15).strip().encode("utf-8")
    uploaded = await upload_sample_text(
        async_client,
        full_headers,
        filename="long.txt",
        content=long_text,
    )
    doc_id = str(uploaded["document_id"])
    char_count = uploaded["char_count"]
    assert isinstance(char_count, int) and char_count > 400

    observed_chunk_count: list[int] = []
    seen_prompt: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        seen_prompt.append(str(body["messages"][1]["content"]))
        observed_chunk_count.append(seen_prompt[-1].count("\n\n---\n\n") + 1)
        return httpx.Response(
            200,
            json={
                "model": "llama-3.3-70b-versatile",
                "choices": [{"message": {"content": "Re-chunked analysis complete."}}],
                "usage": {"prompt_tokens": 50, "completion_tokens": 10, "total_tokens": 60},
            },
        )

    await app_instance.state.http_client.aclose()
    app_instance.state.http_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))

    resp = await async_client.post(
        f"/api/v1/documents/{doc_id}/analyze",
        headers=full_headers,
        json={
            "analysis": {
                "task": "qa",
                "chunking": {"chunk_size": 100, "chunk_overlap": 20},
            },
            "focus_questions": ["What letters appear?"],
            "llm_config": {
                "provider": "groq",
                "model": "llama-3.3-70b-versatile",
                "api_key": "gsk_runtime_chunk_test",
                "fallback_chain": [],
            },
        },
    )
    assert resp.status_code == 200
    assert resp.json()["processed_chunks"] > 1
    assert observed_chunk_count == [resp.json()["processed_chunks"]]
    assert "<focus_questions>" in seen_prompt[0]
    assert "What letters appear?" in seen_prompt[0]


async def test_reasoning_empty_and_500_failover_and_exhaustion_cooldowns(
    app_instance: FastAPI,
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """Reasoning-only responses, empty streams, 500s, and pre-token SSE errors fail over."""
    uploaded = await upload_sample_text(async_client, full_headers, content=b"Failover eval doc.")
    doc_id = str(uploaded["document_id"])

    mode = "reasoning_and_500"

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        model = str(body["model"])
        if mode == "reasoning_and_500":
            if body.get("stream"):
                if model == "deepseek/deepseek-r1-0528:free":
                    # SSE reasoning-only stream with 0 content tokens
                    sse = (
                        b'data: {"choices":[{"delta":{"content":null,'
                        b'"reasoning":"thinking..."}}]}\n\n'
                        b"data: [DONE]\n\n"
                    )
                    return httpx.Response(
                        200, content=sse, headers={"content-type": "text/event-stream"}
                    )
                if model == "google/gemma-3-27b-it:free":
                    # Pre-token mid-stream JSON error frame (HTTP 200)
                    sse = b'data: {"error":{"code":429,"message":"Provider limit"}}\n\n'
                    return httpx.Response(
                        200, content=sse, headers={"content-type": "text/event-stream"}
                    )
                sse = (
                    b'data: {"choices":[{"delta":{"content":"Stream "}}]}\n\n'
                    b'data: {"choices":[{"delta":{"content":"recovered!"}}]}\n\n'
                    b"data: [DONE]\n\n"
                )
                return httpx.Response(
                    200, content=sse, headers={"content-type": "text/event-stream"}
                )

            # Batch mode
            if model == "deepseek/deepseek-r1-0528:free":
                return httpx.Response(
                    200,
                    json={
                        "model": model,
                        "choices": [
                            {"message": {"content": None, "reasoning": "ran out of tokens"}}
                        ],
                    },
                )
            if model == "google/gemma-3-27b-it:free":
                return httpx.Response(500, json={"error": {"message": "upstream 500"}})
            return httpx.Response(
                200,
                json={
                    "model": model,
                    "choices": [{"message": {"content": "Q&A fallback succeeded"}}],
                    "usage": {"prompt_tokens": 20, "completion_tokens": 5, "total_tokens": 25},
                },
            )

        # Total exhaustion mode
        return httpx.Response(502, json={"error": {"message": "bad gateway"}})

    await app_instance.state.http_client.aclose()
    app_instance.state.http_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))

    chain_payload = {
        "analysis": {"task": "qa"},
        "focus_questions": ["Summarize main obligation?"],
        "llm_config": {
            "provider": "openrouter",
            "model": "auto",
            "api_key": "sk-or-v1-evaltest",
            "fallback_chain": [
                {"provider": "openrouter", "model": "deepseek/deepseek-r1-0528:free"},
                {"provider": "openrouter", "model": "google/gemma-3-27b-it:free"},
                {"provider": "openrouter", "model": "meta-llama/llama-3.3-70b-instruct:free"},
            ],
        },
    }

    # 1. Batch fails over from reasoning-null (model 1) and 500 (model 2) -> succeeds on model 3
    batch_resp = await async_client.post(
        f"/api/v1/documents/{doc_id}/analyze",
        headers=full_headers,
        json=chain_payload,
    )
    assert batch_resp.status_code == 200
    body = batch_resp.json()
    assert body["failover_occurred"] is True
    assert body["model"] == "meta-llama/llama-3.3-70b-instruct:free"
    assert body["output"] == "Q&A fallback succeeded"
    assert len(body["cooldowns"]) == 2

    # Clear cooldowns before streaming test
    app_instance.state.model_cooldowns = type(app_instance.state.model_cooldowns)()

    # 2. SSE fails over across empty reasoning stream -> 200 error JSON frame -> model 3 tokens
    events: list[str] = []
    tokens: list[str] = []
    async with async_client.stream(
        "POST",
        f"/api/v1/documents/{doc_id}/stream",
        headers=full_headers,
        json=chain_payload,
    ) as stream_resp:
        assert stream_resp.status_code == 200
        async for line in stream_resp.aiter_lines():
            if line.startswith("event:"):
                events.append(line.removeprefix("event:").strip())
            elif line.startswith("data:"):
                data = json.loads(line.removeprefix("data:").strip())
                if "token" in data:
                    tokens.append(str(data["token"]))

    assert "meta" in events
    assert "failover" in events
    assert "done" in events
    assert "".join(tokens) == "Stream recovered!"

    # 3. Total exhaustion includes recorded cooldowns inside error.details
    app_instance.state.model_cooldowns = type(app_instance.state.model_cooldowns)()
    mode = "exhaust"
    exhaust_resp = await async_client.post(
        f"/api/v1/documents/{doc_id}/analyze",
        headers=full_headers,
        json={
            "analysis": {"task": "summarize"},
            "llm_config": {
                "provider": "groq",
                "model": "auto",
                "api_key": "gsk_exhaust",
                "fallback_chain": [
                    {"provider": "groq", "model": "llama-3.3-70b-versatile"},
                    {"provider": "groq", "model": "llama-3.1-8b-instant"},
                ],
            },
        },
    )
    assert exhaust_resp.status_code == 502
    exhaust_details = exhaust_resp.json()["error"]["details"]
    assert isinstance(exhaust_details, dict)
    assert len(exhaust_details["cooldowns"]) == 2


async def test_gemini_thought_filtering_no_trailing_blank_line_and_safety_failover(
    app_instance: FastAPI,
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """Gemini thought=True parts are hidden, EOF w/o blank line works, and SAFETY fails over."""
    uploaded = await upload_sample_text(async_client, full_headers, content=b"Gemini test.")
    doc_id = str(uploaded["document_id"])

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "gemini-2.5-pro" in url:
            if "streamGenerateContent" in url:
                return httpx.Response(
                    200,
                    content=b'data: {"candidates":[{"finishReason":"SAFETY"}]}\n\n',
                    headers={"content-type": "text/event-stream"},
                )
            return httpx.Response(200, json={"candidates": [{"finishReason": "SAFETY"}]})

        if "streamGenerateContent" in url:
            # No trailing \n\n blank line after last SSE frame, plus thought=True part
            sse = (
                b'data: {"candidates":[{"content":{"parts":'
                b'[{"thought":true,"text":"secret plan"}]}}]}\n\n'
                b'data: {"candidates":[{"content":{"parts":[{"text":"Visible Gemini"}]}}]}\n'
            )
            return httpx.Response(200, content=sse, headers={"content-type": "text/event-stream"})

        return httpx.Response(
            200,
            json={
                "modelVersion": "gemini-2.5-flash",
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"thought": True, "text": "internal scratchpad"},
                                {"text": "Clean Gemini Answer"},
                            ]
                        }
                    }
                ],
            },
        )

    await app_instance.state.http_client.aclose()
    app_instance.state.http_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))

    payload = {
        "analysis": {"task": "qa"},
        "focus_questions": ["What does Gemini return?"],
        "llm_config": {
            "provider": "gemini",
            "model": "auto",
            "api_key": "AIzaSyGeminiEvalKey",
            "fallback_chain": [
                {"provider": "gemini", "model": "gemini-2.5-pro"},
                {"provider": "gemini", "model": "gemini-2.5-flash"},
            ],
        },
    }

    batch_resp = await async_client.post(
        f"/api/v1/documents/{doc_id}/analyze",
        headers=full_headers,
        json=payload,
    )
    assert batch_resp.status_code == 200
    assert batch_resp.json()["output"] == "Clean Gemini Answer"
    assert "internal scratchpad" not in batch_resp.json()["output"]

    app_instance.state.model_cooldowns = type(app_instance.state.model_cooldowns)()
    events: list[str] = []
    tokens: list[str] = []
    async with async_client.stream(
        "POST",
        f"/api/v1/documents/{doc_id}/stream",
        headers=full_headers,
        json=payload,
    ) as stream_resp:
        assert stream_resp.status_code == 200
        async for line in stream_resp.aiter_lines():
            if line.startswith("event:"):
                events.append(line.removeprefix("event:").strip())
            elif line.startswith("data:"):
                data = json.loads(line.removeprefix("data:").strip())
                if "token" in data:
                    tokens.append(str(data["token"]))

    assert "done" in events
    assert "error" not in events
    assert "".join(tokens) == "Visible Gemini"


async def test_mixed_provider_key_isolation_header_switch_cors_ssrf_and_chunked_413_logging(
    app_instance: FastAPI,
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Verify cross-provider key isolation, header overrides, CORS, SSRF & 413 logging."""
    uploaded = await upload_sample_text(async_client, full_headers, content=b"Security test.")
    doc_id = str(uploaded["document_id"])

    seen_urls: list[str] = []
    seen_models: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_urls.append(str(request.url))
        body = json.loads(request.content.decode("utf-8"))
        seen_models.append(str(body["model"]))
        # Cross-provider fallback from openrouter -> groq must omit OpenRouter auth header
        if "api.groq.com" in str(request.url):
            assert request.headers.get("authorization") != "Bearer sk-or-SECRET"
        return httpx.Response(
            200,
            json={
                "model": body["model"],
                "choices": [{"message": {"content": "Groq response"}}],
            },
        )

    await app_instance.state.http_client.aclose()
    app_instance.state.http_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))

    # 1. X-LLM-Provider: groq must NOT inherit body openrouter base_url or openrouter/free model
    switch_resp = await async_client.post(
        f"/api/v1/documents/{doc_id}/analyze",
        headers={**full_headers, "X-LLM-Provider": "groq", "X-LLM-API-Key": "gsk_override_key"},
        json={
            "analysis": {"task": "summarize"},
            "llm_config": {
                "provider": "openrouter",
                "model": "openrouter/free",
                "base_url": "https://openrouter.ai/api/v1",
                "api_key": "sk-or-should-not-hit-groq",
                "fallback_chain": [],
            },
        },
    )
    assert switch_resp.status_code == 200
    assert seen_urls[0] == "https://api.groq.com/openai/v1/chat/completions"
    assert seen_models[0] == "llama-3.3-70b-versatile"

    # 2. CORS exposes X-Request-ID
    cors_resp = await async_client.get(
        "/health",
        headers={"Origin": "http://localhost:3000"},
    )
    assert cors_resp.status_code == 200
    assert "x-request-id" in cors_resp.headers.get("access-control-expose-headers", "").lower()

    # 3. SSRF blocked in production
    for bad_url in (
        "https://127.0.0.1/v1",
        "https://169.254.169.254/latest",
        "https://10.0.0.5/v1",
        "https://localhost/v1",
    ):
        with pytest.raises(LLMServiceError):
            _validate_base_url(bad_url, "production")

    # 4. Chunked 413 does not log spurious unhandled 500 errors
    async def huge_chunks() -> AsyncIterator[bytes]:
        for _ in range(100):
            yield b"x" * 65_536

    with caplog.at_level(logging.ERROR, logger="app.core.exceptions"):
        chunked_resp = await async_client.post(
            "/api/v1/documents/doc_missing/analyze",
            headers={**full_headers, "Content-Type": "application/json"},
            content=huge_chunks(),
        )
    assert chunked_resp.status_code == 413
    assert "Unhandled exception during request processing" not in caplog.text


async def test_ollama_keyless_primary_not_blocked_by_cross_provider_fallback_on_stream(
    app_instance: FastAPI,
    async_client: httpx.AsyncClient,
    full_headers: dict[str, str],
) -> None:
    """Local ollama stream starts even when fallback_chain lists keyless cloud target."""
    uploaded = await upload_sample_text(async_client, full_headers, content=b"Ollama doc.")
    doc_id = str(uploaded["document_id"])

    def handler(_request: httpx.Request) -> httpx.Response:
        sse = (
            b'data: {"choices":[{"delta":{"content":"Local "}}]}\n\n'
            b'data: {"choices":[{"delta":{"content":"Ollama"}}]}\n\n'
            b"data: [DONE]\n\n"
        )
        return httpx.Response(200, content=sse, headers={"content-type": "text/event-stream"})

    await app_instance.state.http_client.aclose()
    app_instance.state.http_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))

    tokens: list[str] = []
    async with async_client.stream(
        "POST",
        f"/api/v1/documents/{doc_id}/stream",
        headers=full_headers,
        json={
            "analysis": {"task": "summarize"},
            "llm_config": {
                "provider": "ollama",
                "model": "llama3.2",
                "base_url": "http://localhost:11434/v1",
                "fallback_chain": [{"provider": "openrouter", "model": "openrouter/free"}],
            },
        },
    ) as stream_resp:
        assert stream_resp.status_code == 200
        async for line in stream_resp.aiter_lines():
            if line.startswith("data:"):
                parsed = json.loads(line.removeprefix("data:").strip())
                if "token" in parsed:
                    tokens.append(str(parsed["token"]))
    assert "".join(tokens) == "Local Ollama"

    # Also ensure key inference works even if server default is non-mock
    custom_settings = Settings(
        _env_file=None,
        environment="test",
        llm_provider="openai_compatible",
        llm_base_url="https://llm.example.test/v1",
        llm_api_key=SecretStr("sk-default"),
        api_keys=SecretStr("full-key:documents:read|documents:write|ai:stream|jobs:read"),
    )
    app_instance.dependency_overrides[get_settings] = lambda: custom_settings
    called_urls: list[str] = []

    def groq_handler(request: httpx.Request) -> httpx.Response:
        called_urls.append(str(request.url))
        return httpx.Response(
            200,
            json={"model": "llama-3.3-70b-versatile", "choices": [{"message": {"content": "ok"}}]},
        )

    await app_instance.state.http_client.aclose()
    app_instance.state.http_client = httpx.AsyncClient(transport=httpx.MockTransport(groq_handler))

    inferred_resp = await async_client.post(
        f"/api/v1/documents/{doc_id}/analyze",
        headers={**full_headers, "X-LLM-API-Key": "gsk_inferred_key"},
        json={"analysis": {"task": "summarize"}},
    )
    assert inferred_resp.status_code == 200
    assert called_urls == ["https://api.groq.com/openai/v1/chat/completions"]
