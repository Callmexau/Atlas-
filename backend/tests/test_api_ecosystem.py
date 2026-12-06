import asyncio
import json

import httpx
import pytest

from app.ai_router import AIProviderError, AIRouter
from app.config import Settings
from app.modules.email import EmailDeliveryError, ResendEmailService


PROVIDERS = (
    "groq",
    "gemini",
    "openrouter",
    "mistral",
    "xai",
    "openai",
    "anthropic",
    "nvidia_nim",
    "cerebras",
    "together",
    "deepseek",
)


def configured_settings(**overrides):
    values = {
        "_env_file": None,
        "atlas_default_provider": "groq",
    }
    for provider in PROVIDERS:
        values[f"{provider}_api_key"] = f"test-{provider}-key"
        values[f"{provider}_model"] = f"test-{provider}-model"
        values[f"{provider}_enabled"] = True
    values.update(overrides)
    return Settings(**values)


def provider_response(request):
    if "generativelanguage.googleapis.com" in request.url.host:
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {"content": {"parts": [{"text": "Gemini response."}]}}
                ],
                "usageMetadata": {
                    "promptTokenCount": 11,
                    "candidatesTokenCount": 7,
                },
            },
        )
    if "anthropic.com" in request.url.host:
        return httpx.Response(
            200,
            json={
                "content": [{"type": "text", "text": "Anthropic response."}],
                "usage": {"input_tokens": 13, "output_tokens": 8},
            },
        )
    return httpx.Response(
        200,
        json={
            "choices": [{"message": {"content": "OpenAI-compatible response."}}],
            "usage": {"prompt_tokens": 17, "completion_tokens": 9},
        },
    )


@pytest.mark.parametrize("provider", PROVIDERS)
def test_router_adapts_each_supported_provider(provider, monkeypatch):
    settings = configured_settings()
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    requests = []
    from app.modules.identity import identity_system_prompt

    core_prompt = identity_system_prompt()

    def handle(request):
        requests.append(request)
        return provider_response(request)

    router = AIRouter(transport=httpx.MockTransport(handle))

    async def verify():
        result = await router.generate(
            [
                {"role": "system", "content": core_prompt},
                {"role": "user", "content": "Bonjour."},
            ],
            requested_provider=provider,
        )
        assert result == (
            "Gemini response."
            if provider == "gemini"
            else "Anthropic response."
            if provider == "anthropic"
            else "OpenAI-compatible response.",
            provider,
            "live",
        )
        assert len(requests) == 1
        payload = json.loads(requests[0].content)
        if provider == "gemini":
            sent_prompt = payload["system_instruction"]["parts"][0]["text"]
        elif provider == "anthropic":
            sent_prompt = payload["system"]
        else:
            sent_prompt = payload["messages"][0]["content"]
        assert core_prompt in sent_prompt
        assert "profil biographique est conservé localement" in sent_prompt
        assert "Jaced Exaucé Jackson LOUNTADILADIO" not in sent_prompt
        assert "1999-06-02" not in sent_prompt
        assert "Pointe-Noire, Congo" not in sent_prompt
        assert "Ne présente pas l’interlocuteur actuel comme le créateur" in sent_prompt
        assert f"Fournisseur d’inférence : {provider}" in sent_prompt
        assert (
            f"Identifiant de modèle transmis : test-{provider}-model"
            in sent_prompt
        )
        summary = router.usage_summary()[provider]
        assert getattr(settings, f"{provider}_api_key") not in str(result)
        assert summary["successes"] == 1
        assert summary["estimated_cost_usd"] is None

    asyncio.run(verify())
    if provider == "gemini":
        assert requests[0].headers["x-goog-api-key"] == settings.gemini_api_key
    elif provider == "anthropic":
        assert requests[0].headers["x-api-key"] == settings.anthropic_api_key
        assert requests[0].headers["anthropic-version"] == "2023-06-01"
    else:
        assert requests[0].headers["authorization"] == (
            f"Bearer {getattr(settings, f'{provider}_api_key')}"
        )


def test_router_returns_the_exact_model_used_in_response_metadata(monkeypatch):
    settings = configured_settings(groq_model="openai/gpt-oss-20b")
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    requests = []

    def handle(request):
        requests.append(request)
        return provider_response(request)

    router = AIRouter(transport=httpx.MockTransport(handle))

    async def verify():
        result = await router.generate_with_metadata(
            [{"role": "user", "content": "metadata test"}],
            requested_provider="groq",
        )
        assert result == (
            "OpenAI-compatible response.",
            "groq",
            "openai/gpt-oss-20b",
            "live",
        )
        assert json.loads(requests[0].content)["model"] == "openai/gpt-oss-20b"
        assert requests[0].url.host == "api.groq.com"
        assert requests[0].headers["authorization"] == (
            f"Bearer {settings.groq_api_key}"
        )

    asyncio.run(verify())


@pytest.mark.parametrize("provider", PROVIDERS)
def test_explicit_provider_connection_test_checks_one_adapter_without_returning_keys(
    provider, monkeypatch
):
    settings = configured_settings()
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    requests = []

    def handle(request):
        requests.append(request)
        return httpx.Response(200, json={"data": []})

    router = AIRouter(transport=httpx.MockTransport(handle))

    async def verify():
        result = await router.test_connection(provider)
        assert result["status"] == "connected"
        assert result["configured"] is True
        assert getattr(settings, f"{provider}_api_key") not in str(result)

    asyncio.run(verify())
    assert len(requests) == 1
    if provider == "anthropic":
        assert requests[0].headers["anthropic-version"] == "2023-06-01"
    elif provider == "gemini":
        assert requests[0].headers["x-goog-api-key"] == settings.gemini_api_key
    else:
        assert requests[0].headers["authorization"] == (
            f"Bearer {getattr(settings, f'{provider}_api_key')}"
        )


def test_provider_readiness_status_does_not_call_any_provider(monkeypatch):
    settings = configured_settings()
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    calls = []

    def handle(request):
        calls.append(request)
        return provider_response(request)

    router = AIRouter(transport=httpx.MockTransport(handle))
    result = router.connection_status("groq")
    assert result["status"] == "not_tested"
    assert result["configured"] is True
    assert calls == []

    async def verify_explicit_test():
        result = await router.test_connection("groq")
        assert result["status"] == "connected"

    asyncio.run(verify_explicit_test())
    status = router.connection_status("groq")
    assert status["status"] == "tested"
    assert "historique" in status["detail"]
    assert len(calls) == 1


def test_router_fails_over_only_on_retryable_provider_failure_and_reports_usage(
    monkeypatch,
):
    settings = configured_settings(
        atlas_provider_fallbacks="openrouter,mistral",
        atlas_model_pricing_json=(
            '{"openrouter/test-openrouter-model":'
            '{"input_per_million_usd":2,"output_per_million_usd":3}}'
        ),
    )
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    requested_hosts = []
    request_payloads = []

    def handle(request):
        requested_hosts.append(request.url.host)
        request_payloads.append(json.loads(request.content))
        if request.url.host == "api.groq.com":
            return httpx.Response(429, headers={"Retry-After": "4"})
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": "Fallback response."}}],
                "usage": {
                    "prompt_tokens": 10,
                    "completion_tokens": 5,
                    "cost": 0.00004,
                },
            },
        )

    router = AIRouter(transport=httpx.MockTransport(handle))

    async def verify():
        result = await router.generate(
            [{"role": "user", "content": "Question."}],
            requested_provider="groq",
        )
        assert result == ("Fallback response.", "openrouter", "live")

    asyncio.run(verify())
    assert requested_hosts == ["api.groq.com", "openrouter.ai"]
    assert (
        "Fournisseur d’inférence : groq"
        in request_payloads[0]["messages"][0]["content"]
    )
    assert (
        "Identifiant de modèle transmis : test-groq-model"
        in request_payloads[0]["messages"][0]["content"]
    )
    assert (
        "Fournisseur d’inférence : openrouter"
        in request_payloads[1]["messages"][0]["content"]
    )
    assert (
        "Identifiant de modèle transmis : test-openrouter-model"
        in request_payloads[1]["messages"][0]["content"]
    )
    usage = router.usage_summary()["openrouter"]
    assert usage["prompt_tokens"] == 10
    assert usage["completion_tokens"] == 5
    assert usage["estimated_cost_usd"] == 0.000035
    assert usage["reported_cost_usd"] == 0.00004


@pytest.mark.parametrize("status_code", [402, 404])
def test_router_falls_back_when_provider_has_no_credits_or_model(
    status_code, monkeypatch
):
    settings = configured_settings(atlas_provider_fallbacks="openrouter")
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    requested_hosts = []

    def handle(request):
        requested_hosts.append(request.url.host)
        if request.url.host == "api.groq.com":
            return httpx.Response(status_code)
        return provider_response(request)

    router = AIRouter(transport=httpx.MockTransport(handle))

    async def verify():
        result = await router.generate(
            [{"role": "user", "content": "Question."}],
            requested_provider="groq",
        )
        assert result == ("OpenAI-compatible response.", "openrouter", "live")

    asyncio.run(verify())
    assert requested_hosts == ["api.groq.com", "openrouter.ai"]


def test_router_uses_ready_providers_as_fallback_when_no_list_is_configured(
    monkeypatch,
):
    settings = configured_settings(
        atlas_provider_fallbacks="",
        gemini_enabled=False,
        mistral_enabled=False,
        xai_enabled=False,
        openai_enabled=False,
        anthropic_enabled=False,
        nvidia_nim_enabled=False,
        cerebras_enabled=False,
        together_enabled=False,
        deepseek_enabled=False,
    )
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    requested_hosts = []

    def handle(request):
        requested_hosts.append(request.url.host)
        if request.url.host == "api.groq.com":
            return httpx.Response(429)
        return provider_response(request)

    router = AIRouter(transport=httpx.MockTransport(handle))

    async def verify():
        result = await router.generate(
            [{"role": "user", "content": "Question."}],
            requested_provider="groq",
        )
        assert result[1] == "openrouter"

    asyncio.run(verify())
    assert requested_hosts == ["api.groq.com", "openrouter.ai"]


def test_task_routing_uses_only_selected_providers(monkeypatch):
    settings = configured_settings(
        atlas_task_providers_json='{"research":["deepseek","cerebras"]}',
        atlas_routing_strategy="priority",
    )
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    requested_hosts = []

    def handle(request):
        requested_hosts.append(request.url.host)
        if request.url.host == "api.deepseek.com":
            return httpx.Response(429)
        return provider_response(request)

    router = AIRouter(transport=httpx.MockTransport(handle))

    async def verify():
        result = await router.generate(
            [{"role": "user", "content": "Compare the research."}],
            task="research",
        )
        assert result[1] == "cerebras"

    asyncio.run(verify())
    assert requested_hosts == ["api.deepseek.com", "api.cerebras.ai"]
    assert router.usage_summary()["openrouter"]["requests"] == 0
    assert router.usage_summary()["mistral"]["requests"] == 0


def test_cost_fallback_prefers_configured_lower_cost_provider(monkeypatch):
    settings = configured_settings(
        atlas_provider_fallbacks="openrouter,mistral",
        atlas_routing_strategy="cost",
        atlas_model_pricing_json=(
            '{"openrouter/test-openrouter-model":'
            '{"input_per_million_usd":4,"output_per_million_usd":4},'
            '"mistral/test-mistral-model":'
            '{"input_per_million_usd":1,"output_per_million_usd":1}}'
        ),
    )
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    requested_hosts = []

    def handle(request):
        requested_hosts.append(request.url.host)
        if request.url.host == "api.groq.com":
            return httpx.Response(429)
        return provider_response(request)

    router = AIRouter(transport=httpx.MockTransport(handle))

    async def verify():
        result = await router.generate(
            [{"role": "user", "content": "Question."}],
            requested_provider="groq",
        )
        assert result[1] == "mistral"

    asyncio.run(verify())
    assert requested_hosts == ["api.groq.com", "api.mistral.ai"]


def test_router_does_not_fail_over_for_rejected_credentials(monkeypatch):
    settings = configured_settings(atlas_provider_fallbacks="openrouter")
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    requested_hosts = []

    def handle(request):
        requested_hosts.append(request.url.host)
        return httpx.Response(401)

    router = AIRouter(transport=httpx.MockTransport(handle))

    async def verify():
        with pytest.raises(AIProviderError, match="clé API rejetée"):
            await router.generate(
                [{"role": "user", "content": "Question."}],
                requested_provider="groq",
            )

    asyncio.run(verify())
    assert requested_hosts == ["api.groq.com"]


def test_image_input_does_not_fall_back_to_unverified_model_capabilities(monkeypatch):
    settings = configured_settings(atlas_provider_fallbacks="groq")
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    requested_hosts = []

    def handle(request):
        requested_hosts.append(request.url.host)
        return httpx.Response(429)

    router = AIRouter(transport=httpx.MockTransport(handle))

    async def verify():
        with pytest.raises(AIProviderError, match="quota ou limite de débit"):
            await router.generate(
                [
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": "Describe this image."},
                            {"type": "image", "mime_type": "image/png", "data": "aW1hZ2U="},
                        ],
                    }
                ],
                requested_provider="gemini",
                task="image_analysis",
            )

    asyncio.run(verify())
    assert requested_hosts == ["generativelanguage.googleapis.com"]


def test_router_does_not_request_disabled_or_unconfigured_provider(monkeypatch):
    settings = configured_settings(openai_enabled=False)
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    router = AIRouter(transport=httpx.MockTransport(provider_response))

    async def verify():
        with pytest.raises(AIProviderError, match="désactivé"):
            await router.generate(
                [{"role": "user", "content": "Question."}],
                requested_provider="openai",
            )

    asyncio.run(verify())
    assert router.usage_summary()["openai"]["requests"] == 0


def test_router_classifies_provider_billing_and_retired_model_errors():
    router = AIRouter()
    billing_error = router._response_error(
        "mistral",
        httpx.Response(402, request=httpx.Request("POST", "https://api.mistral.ai")),
    )
    retired_model_error = router._response_error(
        "gemini",
        httpx.Response(
            404,
            request=httpx.Request("POST", "https://generativelanguage.googleapis.com"),
        ),
    )
    assert "facturation" in str(billing_error)
    assert "modèle ou ressource indisponible" in str(retired_model_error)
    assert billing_error.retryable is True
    assert retired_model_error.retryable is True


def test_gemini_model_path_strips_the_api_models_prefix(monkeypatch):
    settings = configured_settings(gemini_model="models/gemini-test-model")
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    requests = []

    def handle(request):
        requests.append(request)
        return provider_response(request)

    router = AIRouter(transport=httpx.MockTransport(handle))

    async def verify():
        result = await router.generate(
            [{"role": "user", "content": "Question."}],
            requested_provider="gemini",
        )
        assert result[1] == "gemini"

    asyncio.run(verify())
    assert requests[0].url.path == (
        "/v1beta/models/gemini-test-model:generateContent"
    )


def test_provider_status_reports_disabled_without_network(monkeypatch):
    settings = configured_settings(openai_enabled=False)
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    router = AIRouter(transport=httpx.MockTransport(provider_response))

    result = router.connection_status("openai")
    assert result["status"] == "disabled"
    assert result["enabled"] is False
    assert settings.openai_api_key not in str(result)


def resend_settings(**overrides):
    values = {
        "_env_file": None,
        "resend_enabled": True,
        "resend_api_key": "test-resend-key",
        "resend_from_email": "Atlas <noreply@example.test>",
    }
    values.update(overrides)
    return Settings(**values)


def test_resend_sends_escaped_template_and_suppresses_duplicate():
    requests = []

    def handle(request):
        requests.append(request)
        return httpx.Response(200, json={"id": "email-test-id"})

    service = ResendEmailService(
        resend_settings(),
        transport=httpx.MockTransport(handle),
    )

    async def verify():
        first = await service.send(
            "owner@example.test",
            "security_alert",
            {"title": "<unsafe>", "message": "<script>alert(1)</script>"},
        )
        second = await service.send(
            "owner@example.test",
            "security_alert",
            {"title": "<unsafe>", "message": "<script>alert(1)</script>"},
        )
        assert first == {"status": "sent", "message_id": "email-test-id"}
        assert second == {
            "status": "duplicate_suppressed",
            "message_id": "email-test-id",
        }

    asyncio.run(verify())
    assert len(requests) == 1
    payload = requests[0].read().decode("utf-8")
    assert "&lt;script&gt;" in payload
    assert "test-resend-key" not in payload
    assert requests[0].headers["authorization"] == "Bearer test-resend-key"
    assert requests[0].headers["idempotency-key"]


def test_resend_suppresses_simultaneous_duplicate_sends():
    class DelayedTransport(httpx.AsyncBaseTransport):
        def __init__(self):
            self.calls = 0

        async def handle_async_request(self, request):
            self.calls += 1
            await asyncio.sleep(0.01)
            return httpx.Response(200, json={"id": "concurrent-email-id"})

    transport = DelayedTransport()
    service = ResendEmailService(resend_settings(), transport=transport)

    async def verify():
        results = await asyncio.gather(
            *(
                service.send(
                    "owner@example.test",
                    "important_notification",
                    {"message": "One operation."},
                    idempotency_key="operation-123",
                )
                for _ in range(2)
            )
        )
        assert sorted(result["status"] for result in results) == [
            "duplicate_suppressed",
            "sent",
        ]

    asyncio.run(verify())
    assert transport.calls == 1


def test_resend_is_inactive_without_enabled_configuration():
    settings = resend_settings(resend_enabled=False)
    service = ResendEmailService(settings)
    assert service.configured is False

    async def verify():
        with pytest.raises(EmailDeliveryError, match="désactivé"):
            await service.send(
                "owner@example.test",
                "important_notification",
                {"message": "Test."},
            )

    asyncio.run(verify())


def test_resend_rejects_invalid_password_reset_url_and_email_address():
    service = ResendEmailService(resend_settings())

    async def verify():
        with pytest.raises(EmailDeliveryError, match="Lien de réinitialisation"):
            await service.send(
                "owner@example.test",
                "password_reset",
                {"reset_url": "javascript:alert(1)"},
            )
        with pytest.raises(EmailDeliveryError, match="destinataire"):
            await service.send(
                "owner\r\n@example.test",
                "important_notification",
                {"message": "Test."},
            )

    asyncio.run(verify())


def test_resend_surfaces_provider_failure_without_caching_a_success():
    calls = []

    def handle(_request):
        calls.append(True)
        return httpx.Response(429)

    service = ResendEmailService(
        resend_settings(),
        transport=httpx.MockTransport(handle),
    )

    async def verify():
        for _ in range(2):
            with pytest.raises(EmailDeliveryError, match="Quota"):
                await service.send(
                    "owner@example.test",
                    "important_notification",
                    {"message": "Test."},
                )

    asyncio.run(verify())
    assert len(calls) == 2
