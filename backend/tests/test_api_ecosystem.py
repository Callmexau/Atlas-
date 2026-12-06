import asyncio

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
def test_router_adapts_all_seven_providers(provider, monkeypatch):
    settings = configured_settings()
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    requests = []

    def handle(request):
        requests.append(request)
        return provider_response(request)

    router = AIRouter(transport=httpx.MockTransport(handle))

    async def verify():
        result = await router.generate(
            [{"role": "user", "content": "Bonjour."}],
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


@pytest.mark.parametrize("provider", PROVIDERS)
def test_provider_status_checks_all_enabled_adapters_without_returning_keys(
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
        result = await router.connection_status(provider)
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

    def handle(request):
        requested_hosts.append(request.url.host)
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
    usage = router.usage_summary()["openrouter"]
    assert usage["prompt_tokens"] == 10
    assert usage["completion_tokens"] == 5
    assert usage["estimated_cost_usd"] == 0.000035
    assert usage["reported_cost_usd"] == 0.00004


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
    assert billing_error.retryable is False
    assert retired_model_error.retryable is False


def test_provider_status_reports_disabled_without_network(monkeypatch):
    settings = configured_settings(openai_enabled=False)
    monkeypatch.setattr("app.ai_router.get_settings", lambda: settings)
    router = AIRouter(transport=httpx.MockTransport(provider_response))

    async def verify():
        result = await router.connection_status("openai")
        assert result["status"] == "disabled"
        assert result["enabled"] is False
        assert settings.openai_api_key not in str(result)

    asyncio.run(verify())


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
