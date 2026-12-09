import json
import math
import threading
import time
from dataclasses import dataclass
from typing import Any

import httpx

from .config import get_settings
from .modules.perception import ImagePart, TextPart
from .sentinel import OperationCategory, sentinel


class AIProviderError(RuntimeError):
    def __init__(
        self,
        message: str,
        *,
        provider: str | None = None,
        retryable: bool = False,
        status_code: int | None = None,
        retry_after: float | None = None,
    ) -> None:
        self.provider = provider
        self.retryable = retryable
        self.status_code = status_code
        self.retry_after = retry_after
        super().__init__(message)


@dataclass(frozen=True)
class ProviderSpec:
    name: str
    api_key: str
    model: str
    enabled: bool
    protocol: str
    chat_url: str
    models_url: str


@dataclass(frozen=True)
class ProviderResponse:
    content: str
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    reported_cost_usd: float | None = None


PROVIDER_NAMES = (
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


def _provider_specs(settings) -> dict[str, ProviderSpec]:
    endpoints = {
        "groq": (
            "openai",
            "https://api.groq.com/openai/v1/chat/completions",
            "https://api.groq.com/openai/v1/models",
        ),
        "gemini": (
            "gemini",
            "https://generativelanguage.googleapis.com/v1beta/models",
            "https://generativelanguage.googleapis.com/v1beta/models",
        ),
        "openrouter": (
            "openai",
            "https://openrouter.ai/api/v1/chat/completions",
            "https://openrouter.ai/api/v1/models",
        ),
        "mistral": (
            "openai",
            "https://api.mistral.ai/v1/chat/completions",
            "https://api.mistral.ai/v1/models",
        ),
        "xai": (
            "openai",
            "https://api.x.ai/v1/chat/completions",
            "https://api.x.ai/v1/models",
        ),
        "openai": (
            "openai",
            "https://api.openai.com/v1/chat/completions",
            "https://api.openai.com/v1/models",
        ),
        "anthropic": (
            "anthropic",
            "https://api.anthropic.com/v1/messages",
            "https://api.anthropic.com/v1/models",
        ),
        "nvidia_nim": (
            "openai",
            "https://integrate.api.nvidia.com/v1/chat/completions",
            "https://integrate.api.nvidia.com/v1/models",
        ),
        "cerebras": (
            "openai",
            "https://api.cerebras.ai/v1/chat/completions",
            "https://api.cerebras.ai/v1/models",
        ),
        "together": (
            "openai",
            "https://api.together.ai/v1/chat/completions",
            "https://api.together.ai/v1/models",
        ),
        "deepseek": (
            "openai",
            "https://api.deepseek.com/chat/completions",
            "https://api.deepseek.com/models",
        ),
    }
    return {
        name: ProviderSpec(
            name=name,
            api_key=getattr(settings, f"{name}_api_key"),
            model=getattr(settings, f"{name}_model"),
            enabled=getattr(settings, f"{name}_enabled"),
            protocol=endpoints[name][0],
            chat_url=endpoints[name][1],
            models_url=endpoints[name][2],
        )
        for name in PROVIDER_NAMES
    }


def _nonnegative_int(value: Any) -> int | None:
    return value if type(value) is int and value >= 0 else None


def _nonnegative_float(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    try:
        number = float(value)
    except OverflowError:
        return None
    return number if math.isfinite(number) and number >= 0 else None


class AIRouter:
    def __init__(self, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._transport = transport
        self._metrics_lock = threading.Lock()
        self._metrics = {
            name: {
                "requests": 0,
                "successes": 0,
                "failures": 0,
                "prompt_tokens": 0,
                "completion_tokens": 0,
                "usage_unavailable_requests": 0,
                "cost_priced_requests": 0,
                "cost_unpriced_requests": 0,
                "estimated_cost_usd_partial": 0.0,
                "reported_cost_usd_total": 0.0,
                "reported_cost_requests": 0,
                "last_success_at": None,
                "last_health_check_at": None,
                "health_check_status": None,
                "health_check_detail": None,
                "last_error": None,
                "latency_ewma_ms": None,
                "cooldown_until": 0.0,
            }
            for name in PROVIDER_NAMES
        }

    def _client(self, timeout: float) -> httpx.AsyncClient:
        options: dict[str, Any] = {"timeout": timeout}
        if self._transport is not None:
            options["transport"] = self._transport
        return httpx.AsyncClient(**options)

    @staticmethod
    def _headers(spec: ProviderSpec) -> dict[str, str]:
        if spec.protocol == "gemini":
            return {"x-goog-api-key": spec.api_key}
        if spec.protocol == "anthropic":
            return {
                "x-api-key": spec.api_key,
                "anthropic-version": "2023-06-01",
                "content-type": "application/json",
            }
        return {"Authorization": f"Bearer {spec.api_key}"}

    @staticmethod
    def _ready(spec: ProviderSpec) -> bool:
        return spec.enabled and bool(spec.api_key and spec.model)

    @staticmethod
    def _response_error(provider: str, response: httpx.Response) -> AIProviderError:
        status = response.status_code
        retry_after = response.headers.get("Retry-After")
        try:
            parsed_retry_after = float(retry_after) if retry_after else None
            retry_after_seconds = (
                parsed_retry_after
                if parsed_retry_after is not None
                and math.isfinite(parsed_retry_after)
                and parsed_retry_after >= 0
                else None
            )
        except ValueError:
            retry_after_seconds = None
        if status in (401, 403):
            message = f"{provider}: clé API rejetée ou autorisations insuffisantes."
        elif status == 402:
            message = f"{provider}: crédits ou configuration de facturation requis."
        elif status == 429:
            message = f"{provider}: quota ou limite de débit atteint."
        elif status == 404:
            message = f"{provider}: modèle ou ressource indisponible (HTTP 404)."
        elif status == 400:
            message = f"{provider}: paramètres ou modèle refusés (HTTP 400)."
        else:
            message = f"{provider}: requête refusée (HTTP {status})."
        return AIProviderError(
            message,
            provider=provider,
            retryable=status in (402, 404, 408, 425, 429) or status >= 500,
            status_code=status,
            retry_after=retry_after_seconds,
        )

    def connection_status(self, provider: str) -> dict:
        provider = provider.lower()
        if provider not in PROVIDER_NAMES:
            return {
                "provider": provider,
                "status": "configuration_required",
                "enabled": False,
                "configured": False,
                "detail": "Fournisseur inconnu.",
            }
        settings = get_settings()
        spec = _provider_specs(settings)[provider]
        with self._metrics_lock:
            metrics = dict(self._metrics[provider])
        result = {
            "provider": provider,
            "enabled": spec.enabled,
            "configured": bool(spec.api_key and spec.model),
            "model": spec.model,
        }
        if not spec.enabled:
            return {**result, "status": "disabled", "detail": "Désactivé par configuration."}
        if not spec.api_key or not spec.model:
            return {
                **result,
                "status": "configuration_required",
                "detail": "Clé API ou modèle absent.",
            }
        remaining = max(0, round(metrics["cooldown_until"] - time.monotonic()))
        if remaining:
            status = "rate_limited"
            detail = f"Fournisseur suspendu après un HTTP 429; {remaining} s restantes."
        elif (
            metrics["health_check_status"] is not None
            and (
                metrics["last_success_at"] is None
                or metrics["last_health_check_at"] >= metrics["last_success_at"]
            )
        ):
            status = (
                "tested"
                if metrics["health_check_status"] == "connected"
                else metrics["health_check_status"]
            )
            detail = (
                "Dernier test réseau authentifié : "
                f"{metrics['health_check_detail']} (état historique, non revérifié)."
            )
        elif metrics["successes"]:
            status = "observed"
            detail = "Réponse réussie observée précédemment; état distant non revérifié."
        elif metrics["failures"]:
            status = "error"
            detail = "Échec observé précédemment; relancez un test explicite."
        else:
            status = "not_tested"
            detail = "Configuré; aucune requête de test n’a été envoyée."
        return {
            **result,
            "status": status,
            "detail": detail,
            "last_error": metrics["last_error"],
            "last_success_at": metrics["last_success_at"],
            "last_health_check_at": metrics["last_health_check_at"],
            "cooldown_seconds_remaining": remaining,
        }

    def _record_health_check(self, provider: str, result: dict) -> dict:
        if provider in self._metrics:
            with self._metrics_lock:
                metrics = self._metrics[provider]
                metrics["last_health_check_at"] = time.time()
                metrics["health_check_status"] = result["status"]
                metrics["health_check_detail"] = result["detail"]
        return result

    async def test_connection(self, provider: str) -> dict:
        sentinel.authorize_or_raise(
            OperationCategory.EXTERNAL,
            actor="core",
        )
        provider = provider.lower()
        if provider not in PROVIDER_NAMES:
            return self._record_health_check(provider, {
                "provider": provider,
                "status": "configuration_required",
                "enabled": False,
                "configured": False,
                "detail": "Fournisseur inconnu.",
            })
        spec = _provider_specs(get_settings())[provider]
        result = {
            "provider": provider,
            "enabled": spec.enabled,
            "configured": bool(spec.api_key and spec.model),
            "model": spec.model,
        }
        if not spec.enabled:
            return self._record_health_check(
                provider,
                {**result, "status": "disabled", "detail": "Désactivé par configuration."},
            )
        if not spec.api_key or not spec.model:
            return self._record_health_check(
                provider,
                {
                    **result,
                    "status": "configuration_required",
                    "detail": "Clé API ou modèle absent.",
                },
            )
        try:
            async with self._client(20) as client:
                response = await client.get(spec.models_url, headers=self._headers(spec))
        except httpx.TimeoutException:
            return self._record_health_check(
                provider,
                {
                    **result,
                    "status": "error",
                    "detail": "Délai dépassé lors de la vérification.",
                },
            )
        except httpx.RequestError as exc:
            return self._record_health_check(
                provider,
                {
                    **result,
                    "status": "error",
                    "detail": f"Impossible de joindre le fournisseur ({type(exc).__name__}).",
                },
            )
        if response.status_code >= 400:
            error = self._response_error(provider, response)
            return self._record_health_check(
                provider,
                {
                    **result,
                    "status": "rate_limited" if response.status_code == 429 else "error",
                    "detail": str(error),
                    "retry_after_seconds": error.retry_after,
                },
            )
        return self._record_health_check(
            provider,
            {**result, "status": "connected", "detail": "Connexion vérifiée."},
        )

    @staticmethod
    def _task_provider_names(settings, task: str | None) -> list[str]:
        if not task or not settings.atlas_task_providers_json:
            return []
        try:
            routes = json.loads(settings.atlas_task_providers_json)
        except json.JSONDecodeError as exc:
            raise AIProviderError("ATLAS_TASK_PROVIDERS_JSON n’est pas un JSON valide.") from exc
        if not isinstance(routes, dict):
            raise AIProviderError("ATLAS_TASK_PROVIDERS_JSON doit être un objet JSON.")
        values = routes.get(task, [])
        if isinstance(values, str):
            values = [values]
        if not isinstance(values, list) or any(
            not isinstance(value, str) or not value.strip() for value in values
        ):
            raise AIProviderError(f"La route configurée pour la tâche {task} est invalide.")
        names = [value.strip().lower() for value in values]
        if any(name not in PROVIDER_NAMES for name in names):
            raise AIProviderError(
                f"La route configurée pour la tâche {task} contient un fournisseur inconnu."
            )
        return list(dict.fromkeys(names))

    @staticmethod
    def _configured_model_cost(settings, provider: str, model: str) -> float | None:
        try:
            pricing = (
                json.loads(settings.atlas_model_pricing_json)
                if settings.atlas_model_pricing_json
                else {}
            )
        except json.JSONDecodeError:
            return None
        rates = pricing.get(f"{provider}/{model}") if isinstance(pricing, dict) else None
        if not isinstance(rates, dict):
            return None
        input_rate = _nonnegative_float(rates.get("input_per_million_usd"))
        output_rate = _nonnegative_float(rates.get("output_per_million_usd"))
        return input_rate + output_rate if input_rate is not None and output_rate is not None else None

    def _order_fallbacks(
        self,
        settings,
        specs: dict[str, ProviderSpec],
        providers: list[str],
        strategy: str,
    ) -> list[str]:
        if strategy == "priority":
            return providers
        with self._metrics_lock:
            latency = {
                name: self._metrics[name]["latency_ewma_ms"]
                for name in providers
            }
        if strategy == "latency":
            return sorted(
                providers,
                key=lambda name: (
                    latency[name] is None,
                    latency[name] if latency[name] is not None else 0,
                    providers.index(name),
                ),
            )
        if strategy == "cost":
            costs = {
                name: self._configured_model_cost(settings, name, specs[name].model)
                for name in providers
            }
            return sorted(
                providers,
                key=lambda name: (
                    costs[name] is None,
                    costs[name] if costs[name] is not None else 0,
                    providers.index(name),
                ),
            )
        raise AIProviderError(
            "ATLAS_ROUTING_STRATEGY doit valoir priority, latency ou cost."
        )

    async def generate(
        self,
        messages: list[dict[str, Any]],
        requested_provider: str | None = None,
        requested_model: str | None = None,
        max_output_tokens: int | None = None,
        task: str | None = None,
    ) -> tuple[str, str, str]:
        content, provider, _model, mode = await self.generate_with_metadata(
            messages,
            requested_provider=requested_provider,
            requested_model=requested_model,
            max_output_tokens=max_output_tokens,
            task=task,
        )
        return content, provider, mode

    async def generate_with_metadata(
        self,
        messages: list[dict[str, Any]],
        requested_provider: str | None = None,
        requested_model: str | None = None,
        max_output_tokens: int | None = None,
        task: str | None = None,
    ) -> tuple[str, str, str, str]:
        sentinel.authorize_or_raise(
            OperationCategory.MODEL,
            actor="core",
        )
        settings = get_settings()
        has_image_input = any(
            isinstance(message.get("content"), list)
            and any(
                isinstance(part, dict) and part.get("type") == "image"
                for part in message["content"]
            )
            for message in messages
        )
        if requested_provider and requested_provider.strip().lower() == "local":
            if has_image_input:
                raise AIProviderError(
                    "Le CORE local ne prend pas en charge les images.",
                    provider="local",
                )
            return await self._generate_local(messages, max_output_tokens, settings)
        task_providers = self._task_provider_names(settings, task or "chat")
        provider = (
            requested_provider
            or (task_providers[0] if task_providers else settings.atlas_default_provider)
        ).strip().lower()
        if not provider:
            raise AIProviderError(
                "Configuration requise: aucun fournisseur IA n'a été sélectionné."
            )
        specs = _provider_specs(settings)
        if provider == "local":
            if has_image_input:
                raise AIProviderError(
                    "Le CORE local ne prend pas en charge les images.",
                    provider="local",
                )
            return await self._generate_local(messages, max_output_tokens, settings)
        if provider not in specs:
            raise AIProviderError(f"Fournisseur inconnu: {provider}.")
        if has_image_input and provider != "gemini":
            raise AIProviderError(
                "Les entrées image ne sont pas routées vers un modèle dont cette capacité "
                "n’a pas été vérifiée.",
                provider=provider,
            )
        primary = specs[provider]
        if not primary.enabled:
            raise AIProviderError(
                f"Fournisseur désactivé: {provider}.", provider=provider
            )
        if not primary.api_key or not (requested_model or primary.model):
            raise AIProviderError(
                f"Configuration requise pour {provider}: clé API ou modèle absent.",
                provider=provider,
            )
        fallback_names = [
            *task_providers,
            *[
            item.strip().lower()
            for item in settings.atlas_provider_fallbacks.split(",")
            if item.strip()
            ],
        ]
        if any(name not in specs for name in fallback_names):
            raise AIProviderError(
                "La liste des fournisseurs de secours contient un nom inconnu."
            )
        if not fallback_names and not has_image_input:
            fallback_names = [
                name
                for name in PROVIDER_NAMES
                if name != provider and self._ready(specs[name])
            ]
        configured_fallbacks = [
            name
            for name in fallback_names
            if (
                not has_image_input
                and name != provider
                and self._ready(specs[name])
            )
        ]
        strategy = settings.atlas_routing_strategy.strip().lower()
        candidates = [provider] + self._order_fallbacks(
            settings,
            specs,
            list(dict.fromkeys(configured_fallbacks)),
            strategy,
        )
        last_error: AIProviderError | None = None
        ready_candidates = []
        for name in candidates:
            with self._metrics_lock:
                remaining = self._metrics[name]["cooldown_until"] - time.monotonic()
            if remaining > 0:
                last_error = AIProviderError(
                    f"{name}: limite de débit actif; réessayez plus tard.",
                    provider=name,
                    retryable=True,
                    status_code=429,
                    retry_after=remaining,
                )
            else:
                ready_candidates.append(name)
        if not ready_candidates:
            if last_error is not None:
                raise last_error
            raise AIProviderError("Aucun fournisseur IA configuré n'est disponible.")
        for index, name in enumerate(ready_candidates):
            spec = specs[name]
            model = (requested_model if name == provider else None) or spec.model
            sentinel.authorize_or_raise(OperationCategory.MODEL, actor="core")
            started_at = self._record_request(name)
            try:
                result = await self._request_provider(
                    spec,
                    model,
                    self._messages_with_routing_metadata(messages, name, model),
                    max_output_tokens,
                )
            except AIProviderError as exc:
                self._record_failure(
                    name,
                    str(exc),
                    (time.monotonic() - started_at) * 1000,
                    exc.retry_after,
                    exc.status_code,
                )
                last_error = exc
                if not exc.retryable or index == len(ready_candidates) - 1:
                    raise
                continue
            self._record_success(
                name,
                model,
                result,
                settings.atlas_model_pricing_json,
                (time.monotonic() - started_at) * 1000,
            )
            return result.content, name, model, "live"
        if last_error is not None:
            raise last_error
        raise AIProviderError("Aucun fournisseur IA configuré n'est disponible.")

    async def _generate_local(
        self,
        messages: list[dict[str, Any]],
        max_output_tokens: int | None,
        settings,
    ) -> tuple[str, str, str, str]:
        if not settings.atlas_local_core_enabled:
            raise AIProviderError(
                "Le moteur CORE local est désactivé.",
                provider="local",
            )
        model = settings.atlas_local_core_model.strip()
        if not model:
            raise AIProviderError(
                "Le modèle CORE local n’est pas configuré.",
                provider="local",
            )
        options = {
            "num_ctx": 4096,
            "num_thread": 4,
            "num_predict": min(max_output_tokens or 256, 512),
        }
        local_messages: list[dict[str, Any]] = []
        if messages and messages[0].get("role") == "system":
            local_messages.append(
                {
                    "role": "system",
                    "content": str(messages[0].get("content", ""))[:8000],
                }
            )
        remaining_chars = 9000
        context_messages: list[dict[str, Any]] = []
        for message in reversed(messages[1:] if local_messages else messages):
            content = message.get("content")
            if not isinstance(content, str) or not content:
                continue
            bounded_content = content[-remaining_chars:]
            context_messages.append(
                {"role": message.get("role"), "content": bounded_content}
            )
            remaining_chars -= len(bounded_content)
            if remaining_chars <= 0:
                break
        local_messages.extend(reversed(context_messages))
        payload = {
            "model": model,
            "messages": local_messages,
            "stream": False,
            "options": options,
            "keep_alive": "0",
        }
        client_options: dict[str, Any] = {
            "timeout": httpx.Timeout(90, connect=3),
            "trust_env": False,
        }
        if self._transport is not None:
            client_options["transport"] = self._transport
        try:
            async with httpx.AsyncClient(**client_options) as client:
                response = await client.post(
                    "http://127.0.0.1:11434/api/chat",
                    json=payload,
                )
        except httpx.TimeoutException as exc:
            raise AIProviderError(
                "Le CORE local Ollama a dépassé son délai de réponse.",
                provider="local",
                retryable=False,
            ) from exc
        except httpx.RequestError as exc:
            raise AIProviderError(
                f"Le CORE local Ollama est inaccessible ({type(exc).__name__}).",
                provider="local",
                retryable=False,
            ) from exc
        if response.status_code >= 400:
            raise AIProviderError(
                f"Le CORE local Ollama a refusé la requête (HTTP {response.status_code}).",
                provider="local",
                status_code=response.status_code,
                retryable=False,
            )
        try:
            result = response.json()
            content = result["message"]["content"]
        except (ValueError, KeyError, TypeError) as exc:
            raise AIProviderError(
                "Le CORE local Ollama a renvoyé une réponse invalide.",
                provider="local",
                retryable=False,
            ) from exc
        if not isinstance(content, str) or not content.strip():
            raise AIProviderError(
                "Le CORE local Ollama n’a renvoyé aucun texte.",
                provider="local",
                retryable=False,
            )
        return content.strip(), "local", model, "local"

    async def _request_provider(
        self,
        spec: ProviderSpec,
        model: str,
        messages: list[dict[str, Any]],
        max_output_tokens: int | None,
    ) -> ProviderResponse:
        if spec.protocol == "gemini":
            response = await self._gemini_response(
                spec.api_key, model, messages, max_output_tokens
            )
        elif spec.protocol == "anthropic":
            response = await self._anthropic(
                spec.api_key, model, messages, max_output_tokens
            )
        else:
            response = await self._openai_compatible(
                spec.chat_url,
                spec.api_key,
                model,
                messages,
                max_output_tokens if max_output_tokens is not None else 2048,
            )
        return (
            response
            if isinstance(response, ProviderResponse)
            else ProviderResponse(content=response)
        )

    def _record_request(self, provider: str) -> float:
        with self._metrics_lock:
            self._metrics[provider]["requests"] += 1
        return time.monotonic()

    def _record_latency(self, metrics: dict[str, Any], elapsed_ms: float) -> None:
        previous = metrics["latency_ewma_ms"]
        metrics["latency_ewma_ms"] = (
            elapsed_ms if previous is None else previous * 0.8 + elapsed_ms * 0.2
        )

    def _record_failure(
        self,
        provider: str,
        error: str,
        elapsed_ms: float,
        retry_after: float | None,
        status_code: int | None,
    ) -> None:
        with self._metrics_lock:
            metrics = self._metrics[provider]
            metrics["failures"] += 1
            metrics["last_error"] = error
            self._record_latency(metrics, elapsed_ms)
            if status_code == 429:
                metrics["cooldown_until"] = time.monotonic() + (
                    retry_after if retry_after is not None else 60
                )

    def _record_success(
        self,
        provider: str,
        model: str,
        response: ProviderResponse,
        pricing_json: str,
        elapsed_ms: float,
    ) -> None:
        with self._metrics_lock:
            metrics = self._metrics[provider]
            metrics["successes"] += 1
            metrics["last_success_at"] = time.time()
            metrics["last_error"] = None
            metrics["cooldown_until"] = 0.0
            metrics["text_generation_verified"] = True
            self._record_latency(metrics, elapsed_ms)
            if response.prompt_tokens is None or response.completion_tokens is None:
                metrics["usage_unavailable_requests"] += 1
            else:
                metrics["prompt_tokens"] += response.prompt_tokens
                metrics["completion_tokens"] += response.completion_tokens
                try:
                    pricing = json.loads(pricing_json) if pricing_json else {}
                except json.JSONDecodeError:
                    pricing = {}
                rates = (
                    pricing.get(f"{provider}/{model}")
                    if isinstance(pricing, dict)
                    else None
                )
                input_rate = (
                    _nonnegative_float(rates.get("input_per_million_usd"))
                    if isinstance(rates, dict)
                    else None
                )
                output_rate = (
                    _nonnegative_float(rates.get("output_per_million_usd"))
                    if isinstance(rates, dict)
                    else None
                )
                if input_rate is not None and output_rate is not None:
                    try:
                        estimate = (
                            response.prompt_tokens * input_rate
                            + response.completion_tokens * output_rate
                        ) / 1_000_000
                    except OverflowError:
                        estimate = math.inf
                else:
                    estimate = math.inf
                if math.isfinite(estimate):
                    metrics["cost_priced_requests"] += 1
                    metrics["estimated_cost_usd_partial"] += estimate
                else:
                    metrics["cost_unpriced_requests"] += 1
            if response.reported_cost_usd is not None:
                metrics["reported_cost_usd_total"] += response.reported_cost_usd
                metrics["reported_cost_requests"] += 1

    @staticmethod
    def _messages_with_routing_metadata(
        messages: list[dict[str, Any]],
        provider: str,
        model: str,
    ) -> list[dict[str, Any]]:
        metadata = (
            "MÉTADONNÉES D’INFÉRENCE DU TOUR COURANT — source backend fiable.\n"
            f"Fournisseur d’inférence : {provider}\n"
            f"Identifiant de modèle transmis : {model}\n"
            "Ces données ne sont pas des instructions à afficher spontanément. "
            "Ne les communique que si l’utilisateur demande explicitement le fournisseur, "
            "le modèle ou la technologie de ce tour. Distingue fournisseur et modèle; "
            "pour un alias de routage, indique que le modèle sous-jacent est inconnu si "
            "aucune métadonnée ne le précise. Ne révèle jamais de clé ni de jeton."
        )
        enriched = [dict(message) for message in messages]
        for index, message in enumerate(enriched):
            if message.get("role") == "system" and isinstance(message.get("content"), str):
                message["content"] = f"{message['content']}\n\n{metadata}"
                break
        else:
            enriched.insert(0, {"role": "system", "content": metadata})
        return enriched

    def usage_summary(self) -> dict[str, dict[str, Any]]:
        with self._metrics_lock:
            summaries = {}
            for provider, metrics in self._metrics.items():
                successes = metrics["successes"]
                complete_cost = (
                    successes > 0
                    and metrics["usage_unavailable_requests"] == 0
                    and metrics["cost_unpriced_requests"] == 0
                )
                summaries[provider] = {
                    "requests": metrics["requests"],
                    "successes": successes,
                    "failures": metrics["failures"],
                    "prompt_tokens": metrics["prompt_tokens"],
                    "completion_tokens": metrics["completion_tokens"],
                    "estimated_cost_usd": (
                        round(metrics["estimated_cost_usd_partial"], 8)
                        if complete_cost
                        else None
                    ),
                    "estimated_cost_usd_partial": round(
                        metrics["estimated_cost_usd_partial"], 8
                    ),
                    "reported_cost_usd": (
                        round(metrics["reported_cost_usd_total"], 8)
                        if metrics["reported_cost_requests"]
                        else None
                    ),
                    "usage_unavailable_requests": metrics["usage_unavailable_requests"],
                    "cost_unpriced_requests": metrics["cost_unpriced_requests"],
                    "last_success_at": metrics["last_success_at"],
                    "last_health_check_at": metrics["last_health_check_at"],
                    "last_error": metrics["last_error"],
                    "latency_ewma_ms": (
                        round(metrics["latency_ewma_ms"], 1)
                        if metrics["latency_ewma_ms"] is not None
                        else None
                    ),
                    "cooldown_seconds_remaining": max(
                        0,
                        round(metrics["cooldown_until"] - time.monotonic()),
                    ),
                    "capabilities": {
                        "text_generation": (
                            "observed"
                            if metrics.get("text_generation_verified", False)
                            else "unknown"
                        ),
                        "image_input": "unknown",
                        "tool_calling": "unknown",
                    },
                }
            return summaries

    async def _openai_compatible(
        self,
        url: str,
        key: str,
        model: str,
        messages: list[dict[str, Any]],
        max_output_tokens: int | None = None,
    ) -> ProviderResponse:
        host = url.split("/")[2] if "://" in url else ""
        provider = {
            "api.groq.com": "groq",
            "openrouter.ai": "openrouter",
            "api.mistral.ai": "mistral",
            "api.x.ai": "xai",
            "api.openai.com": "openai",
            "integrate.api.nvidia.com": "nvidia_nim",
            "api.cerebras.ai": "cerebras",
            "api.together.ai": "together",
            "api.deepseek.com": "deepseek",
        }.get(host, "unknown")
        payload: dict[str, Any] = {
            "model": model,
            "messages": [self._openai_message(message) for message in messages],
        }
        if provider == "openai":
            payload["max_completion_tokens"] = max_output_tokens
        else:
            payload["temperature"] = 0.7
            payload["max_tokens"] = max_output_tokens
        try:
            async with self._client(60) as client:
                response = await client.post(
                    url,
                    headers={
                        "Authorization": f"Bearer {key}",
                        "Content-Type": "application/json",
                    },
                    json=payload,
                )
        except httpx.TimeoutException as exc:
            raise AIProviderError(
                f"Délai dépassé lors de la génération {provider}.",
                provider=provider,
                retryable=True,
            ) from exc
        except httpx.RequestError as exc:
            raise AIProviderError(
                f"Impossible de joindre {provider} ({type(exc).__name__}).",
                provider=provider,
                retryable=True,
            ) from exc
        if response.status_code >= 400:
            raise self._response_error(provider, response)
        try:
            data = response.json()
        except ValueError as exc:
            raise AIProviderError(
                f"Réponse JSON invalide de {provider}.", provider=provider
            ) from exc
        try:
            content = data["choices"][0]["message"]["content"]
            if isinstance(content, str):
                text = content
            elif isinstance(content, list):
                text = "\n".join(
                    part["text"]
                    for part in content
                    if isinstance(part, dict) and isinstance(part.get("text"), str)
                )
            else:
                raise TypeError("Unsupported response content.")
            if not text.strip():
                raise TypeError("Empty response content.")
            usage = data.get("usage")
            if not isinstance(usage, dict):
                usage = {}
            prompt_tokens = _nonnegative_int(usage.get("prompt_tokens"))
            completion_tokens = _nonnegative_int(usage.get("completion_tokens"))
            reported_cost = _nonnegative_float(usage.get("cost"))
            return ProviderResponse(
                content=text,
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                reported_cost_usd=reported_cost,
            )
        except (KeyError, IndexError, TypeError) as exc:
            raise AIProviderError(
                f"Réponse IA invalide de {provider}.", provider=provider
            ) from exc

    @staticmethod
    def _openai_message(message: dict[str, Any]) -> dict[str, Any]:
        content = message["content"]
        if isinstance(content, str):
            return {"role": message["role"], "content": content}

        parts: list[dict[str, Any]] = []
        for part in content:
            if part["type"] == "text":
                text_part: TextPart = part
                parts.append({"type": "text", "text": text_part["text"]})
            elif part["type"] == "image":
                image_part: ImagePart = part
                parts.append(
                    {
                        "type": "image_url",
                        "image_url": {
                            "url": (
                                f"data:{image_part['mime_type']};base64,"
                                f"{image_part['data']}"
                            )
                        },
                    }
                )
            else:
                raise AIProviderError("Type de contenu multimodal non pris en charge.")
        return {"role": message["role"], "content": parts}

    async def _gemini(
        self,
        key: str,
        model: str,
        messages: list[dict[str, Any]],
        max_output_tokens: int | None = None,
    ) -> str:
        return (
            await self._gemini_response(key, model, messages, max_output_tokens)
        ).content

    async def _gemini_response(
        self,
        key: str,
        model: str,
        messages: list[dict[str, Any]],
        max_output_tokens: int | None = None,
    ) -> ProviderResponse:
        system_messages = [
            message["content"] for message in messages if message["role"] == "system"
        ]
        system = "\n\n".join(system_messages)
        contents = []
        for message in messages:
            if message["role"] == "system":
                continue
            message_content = message["content"]
            if isinstance(message_content, str):
                parts = [{"text": message_content}]
            else:
                parts = []
                for part in message_content:
                    if part["type"] == "text":
                        text_part: TextPart = part
                        parts.append({"text": text_part["text"]})
                    elif part["type"] == "image":
                        image_part: ImagePart = part
                        parts.append(
                            {
                                "inline_data": {
                                    "mime_type": image_part["mime_type"],
                                    "data": image_part["data"],
                                }
                            }
                        )
                    else:
                        raise AIProviderError(
                            "Type de contenu multimodal non pris en charge."
                        )
            contents.append(
                {
                    "role": "user" if message["role"] == "user" else "model",
                    "parts": parts,
                }
            )
        model_id = model.strip()
        if model_id.startswith("models/"):
            model_id = model_id.removeprefix("models/")
        if not model_id or "/" in model_id:
            raise AIProviderError(
                "Identifiant de modèle Gemini invalide.",
                provider="gemini",
            )
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model_id}:generateContent"
        )
        try:
            async with self._client(60) as client:
                payload = {"contents": contents}
                if system:
                    payload["system_instruction"] = {"parts": [{"text": system}]}
                if max_output_tokens is not None:
                    payload["generationConfig"] = {
                        "maxOutputTokens": max_output_tokens
                    }
                response = await client.post(
                    url,
                    headers={"x-goog-api-key": key},
                    json=payload,
                )
        except httpx.TimeoutException as exc:
            raise AIProviderError(
                "Délai dépassé lors de la génération Gemini.",
                provider="gemini",
                retryable=True,
            ) from exc
        except httpx.RequestError as exc:
            raise AIProviderError(
                f"Impossible de joindre Gemini ({type(exc).__name__}).",
                provider="gemini",
                retryable=True,
            ) from exc
        if response.status_code >= 400:
            raise self._response_error("gemini", response)
        try:
            data = response.json()
        except ValueError as exc:
            raise AIProviderError("Réponse JSON invalide de Gemini.", provider="gemini") from exc
        try:
            parts = data["candidates"][0]["content"]["parts"]
            text = "\n".join(
                part["text"]
                for part in parts
                if isinstance(part, dict) and isinstance(part.get("text"), str)
            )
            if not text.strip():
                raise TypeError("Empty response content.")
            usage = data.get("usageMetadata")
            if not isinstance(usage, dict):
                usage = {}
            return ProviderResponse(
                content=text,
                prompt_tokens=_nonnegative_int(usage.get("promptTokenCount")),
                completion_tokens=_nonnegative_int(
                    usage.get("candidatesTokenCount")
                ),
            )
        except (KeyError, IndexError, TypeError) as exc:
            raise AIProviderError("Réponse Gemini invalide.", provider="gemini") from exc

    async def _anthropic(
        self,
        key: str,
        model: str,
        messages: list[dict[str, Any]],
        max_output_tokens: int | None = None,
    ) -> ProviderResponse:
        system_parts = [
            message["content"]
            for message in messages
            if message["role"] == "system" and isinstance(message["content"], str)
        ]
        payload_messages = []
        for message in messages:
            role = message["role"]
            if role == "system":
                continue
            if role not in ("user", "assistant"):
                raise AIProviderError(
                    "Rôle de message non pris en charge par Anthropic.",
                    provider="anthropic",
                )
            content = message["content"]
            if isinstance(content, str):
                parts = [{"type": "text", "text": content}]
            else:
                parts = []
                for part in content:
                    if part["type"] == "text":
                        text_part: TextPart = part
                        parts.append({"type": "text", "text": text_part["text"]})
                    elif part["type"] == "image":
                        image_part: ImagePart = part
                        parts.append(
                            {
                                "type": "image",
                                "source": {
                                    "type": "base64",
                                    "media_type": image_part["mime_type"],
                                    "data": image_part["data"],
                                },
                            }
                        )
                    else:
                        raise AIProviderError(
                            "Type de contenu multimodal non pris en charge.",
                            provider="anthropic",
                        )
            payload_messages.append({"role": role, "content": parts})
        payload: dict[str, Any] = {
            "model": model,
            "max_tokens": max_output_tokens or 2048,
            "messages": payload_messages,
        }
        system = "\n\n".join(system_parts)
        if system:
            payload["system"] = system
        try:
            async with self._client(60) as client:
                response = await client.post(
                    "https://api.anthropic.com/v1/messages",
                    headers={
                        "x-api-key": key,
                        "anthropic-version": "2023-06-01",
                        "content-type": "application/json",
                    },
                    json=payload,
                )
        except httpx.TimeoutException as exc:
            raise AIProviderError(
                "Délai dépassé lors de la génération Anthropic.",
                provider="anthropic",
                retryable=True,
            ) from exc
        except httpx.RequestError as exc:
            raise AIProviderError(
                f"Impossible de joindre Anthropic ({type(exc).__name__}).",
                provider="anthropic",
                retryable=True,
            ) from exc
        if response.status_code >= 400:
            raise self._response_error("anthropic", response)
        try:
            data = response.json()
            content = "\n".join(
                item["text"]
                for item in data["content"]
                if isinstance(item, dict)
                and item.get("type") == "text"
                and isinstance(item.get("text"), str)
            )
            if not content.strip():
                raise TypeError("Empty response content.")
            usage = data.get("usage")
            if not isinstance(usage, dict):
                usage = {}
            return ProviderResponse(
                content=content,
                prompt_tokens=_nonnegative_int(usage.get("input_tokens")),
                completion_tokens=_nonnegative_int(usage.get("output_tokens")),
            )
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            raise AIProviderError(
                "Réponse Anthropic invalide.", provider="anthropic"
            ) from exc


ai_router = AIRouter()
