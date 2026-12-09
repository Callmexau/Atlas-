import asyncio
import json

import httpx
import pytest
from pydantic import ValidationError

from app.ai_router import AIProviderError, AIRouter
from app.config import Settings
from app.schemas import ChatRequest


def test_local_core_uses_only_loopback_and_never_falls_back(monkeypatch):
    settings = Settings(
        _env_file=None,
        atlas_local_core_enabled=True,
        atlas_local_core_model="qwen2.5:0.5b-instruct-q4_K_M",
        atlas_provider_fallbacks="openrouter,groq",
    )
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    requests = []

    def handle(request):
        requests.append(request)
        if request.url.host != "127.0.0.1":
            raise AssertionError("Local-only generation attempted a remote request.")
        return httpx.Response(200, json={"message": {"content": "Réponse locale."}})

    router = AIRouter(transport=httpx.MockTransport(handle))

    async def verify():
        return await router.generate_with_metadata(
            [{"role": "user", "content": "Bonjour."}],
            requested_provider="local",
        )

    result = asyncio.run(verify())
    assert result == (
        "Réponse locale.",
        "local",
        "qwen2.5:0.5b-instruct-q4_K_M",
        "local",
    )
    assert len(requests) == 1
    assert requests[0].url.path == "/api/chat"
    assert json.loads(requests[0].content)["keep_alive"] == "0"


def test_local_core_failure_is_returned_without_remote_fallback(monkeypatch):
    settings = Settings(
        _env_file=None,
        atlas_local_core_enabled=True,
        atlas_provider_fallbacks="openrouter,groq",
    )
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    requests = []

    def handle(request):
        requests.append(request.url)
        return httpx.Response(503)

    router = AIRouter(transport=httpx.MockTransport(handle))

    async def verify():
        with pytest.raises(AIProviderError, match="HTTP 503"):
            await router.generate_with_metadata(
                [{"role": "user", "content": "Bonjour."}],
                requested_provider="local",
            )

    asyncio.run(verify())
    assert requests == [httpx.URL("http://127.0.0.1:11434/api/chat")]


def test_local_only_chat_rejects_cloud_and_external_features():
    with pytest.raises(ValidationError):
        ChatRequest(
            content="Bonjour.",
            provider="groq",
            local_only=True,
        )
    with pytest.raises(ValidationError):
        ChatRequest(
            content="Bonjour.",
            local_only=True,
            knowledge_enabled=True,
        )
