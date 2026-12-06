from typing import Any

import httpx

from .config import get_settings
from .modules.perception import ImagePart, TextPart
from .sentinel import OperationCategory, sentinel


class AIProviderError(RuntimeError):
    pass


class AIRouter:
    async def connection_status(self, provider: str) -> dict:
        sentinel.authorize_or_raise(
            OperationCategory.EXTERNAL,
            actor="core",
        )
        settings = get_settings()
        provider = provider.lower()
        key_by_provider = {
            "gemini": settings.gemini_api_key,
            "groq": settings.groq_api_key,
            "openrouter": settings.openrouter_api_key,
            "mistral": settings.mistral_api_key,
            "xai": settings.xai_api_key,
        }
        if provider not in key_by_provider:
            return {"provider": provider, "status": "configuration_required", "detail": "Fournisseur inconnu."}
        key = key_by_provider[provider]
        if not key:
            return {"provider": provider, "status": "configuration_required", "detail": "Clé API absente."}

        if provider == "gemini":
            url = "https://generativelanguage.googleapis.com/v1beta/models"
            headers = {"x-goog-api-key": key}
        elif provider == "groq":
            url = "https://api.groq.com/openai/v1/models"
            headers = {"Authorization": f"Bearer {key}"}
        elif provider == "openrouter":
            url = "https://openrouter.ai/api/v1/models"
            headers = {"Authorization": f"Bearer {key}"}
        elif provider == "mistral":
            url = "https://api.mistral.ai/v1/models"
            headers = {"Authorization": f"Bearer {key}"}
        else:
            url = "https://api.x.ai/v1/models"
            headers = {"Authorization": f"Bearer {key}"}

        try:
            async with httpx.AsyncClient(timeout=20) as client:
                response = await client.get(url, headers=headers)
        except httpx.TimeoutException:
            return {"provider": provider, "status": "error", "detail": "Délai dépassé lors de la vérification."}
        except httpx.RequestError as exc:
            return {"provider": provider, "status": "error", "detail": f"Impossible de joindre le fournisseur: {exc}"}

        if response.status_code == 401 or response.status_code == 403:
            return {"provider": provider, "status": "error", "detail": "Clé API rejetée ou autorisations insuffisantes."}
        if response.status_code >= 400:
            return {"provider": provider, "status": "error", "detail": f"HTTP {response.status_code}."}
        return {"provider": provider, "status": "connected", "detail": "Connexion vérifiée."}

    async def generate(
        self,
        messages: list[dict[str, Any]],
        requested_provider: str | None = None,
        requested_model: str | None = None,
        max_output_tokens: int | None = None,
    ) -> tuple[str, str, str]:
        sentinel.authorize_or_raise(
            OperationCategory.MODEL,
            actor="core",
        )
        settings = get_settings()
        provider = (requested_provider or settings.atlas_default_provider).lower()
        provider = provider.lower()

        key_by_provider = {
            "gemini": (settings.gemini_api_key, settings.gemini_model),
            "groq": (settings.groq_api_key, settings.groq_model),
            "openrouter": (settings.openrouter_api_key, settings.openrouter_model),
            "mistral": (settings.mistral_api_key, settings.mistral_model),
            "xai": (settings.xai_api_key, settings.xai_model),
        }
        if not provider:
            raise AIProviderError("Configuration requise: aucun fournisseur IA n'a été sélectionné.")
        if provider not in key_by_provider:
            raise AIProviderError(f"Fournisseur inconnu: {provider}.")
        key, configured_model = key_by_provider[provider]
        model = requested_model or configured_model
        if not key:
            raise AIProviderError("Configuration requise: clé API absente.")
        if not model:
            raise AIProviderError("Configuration requise: nom de modèle absent.")

        if provider == "gemini":
            return await self._gemini(
                key, model, messages, max_output_tokens
            ), provider, "live"
        urls = {
            "groq": "https://api.groq.com/openai/v1/chat/completions",
            "openrouter": "https://openrouter.ai/api/v1/chat/completions",
            "mistral": "https://api.mistral.ai/v1/chat/completions",
            "xai": "https://api.x.ai/v1/chat/completions",
        }
        return await self._openai_compatible(
            urls[provider],
            key,
            model,
            messages,
            max_output_tokens if max_output_tokens is not None else 2048,
        ), provider, "live"

    async def _openai_compatible(
        self,
        url: str,
        key: str,
        model: str,
        messages: list[dict[str, Any]],
        max_output_tokens: int | None = None,
    ) -> str:
        try:
            async with httpx.AsyncClient(timeout=60) as client:
                response = await client.post(
                    url,
                    headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                    json={
                        "model": model,
                        "messages": [self._openai_message(message) for message in messages],
                        "temperature": 0.7,
                        "max_tokens": max_output_tokens,
                    },
                )
        except httpx.TimeoutException as exc:
            raise AIProviderError("Délai dépassé lors de la génération.") from exc
        except httpx.RequestError as exc:
            raise AIProviderError(f"Impossible de joindre le fournisseur: {exc}") from exc
        if response.status_code >= 400:
            detail = ""
            try:
                payload = response.json()
                detail = str(payload.get("error", {}).get("message", "")).strip()
            except Exception:
                pass
            suffix = f" — {detail}" if detail else ""
            raise AIProviderError(f"Erreur du fournisseur IA ({response.status_code}){suffix}.")
        data = response.json()
        try:
            content = data["choices"][0]["message"]["content"]
            if isinstance(content, str):
                return content
            if isinstance(content, list):
                return "\n".join(
                    part["text"]
                    for part in content
                    if isinstance(part, dict) and isinstance(part.get("text"), str)
                )
            raise TypeError("Unsupported response content.")
        except (KeyError, IndexError, TypeError) as exc:
            raise AIProviderError("Réponse IA invalide du fournisseur.") from exc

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
        max_output_tokens: int = 2048,
    ) -> str:
        base_system = (
            "Tu es ATLAS, un assistant personnel intelligent, élégant et professionnel. "
            "Réponds principalement en français, argumente, signale les erreurs et reste concis."
        )
        system_messages = [
            message["content"] for message in messages if message["role"] == "system"
        ]
        system = "\n\n".join([base_system, *system_messages])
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
        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model}:generateContent"
        )
        try:
            async with httpx.AsyncClient(timeout=60) as client:
                payload = {
                    "system_instruction": {"parts": [{"text": system}]},
                    "contents": contents,
                }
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
            raise AIProviderError("Délai dépassé lors de la génération Gemini.") from exc
        except httpx.RequestError as exc:
            raise AIProviderError(
                f"Impossible de joindre Gemini ({type(exc).__name__})."
            ) from exc
        if response.status_code >= 400:
            raise AIProviderError(f"Erreur Gemini ({response.status_code}).")
        data = response.json()
        try:
            parts = data["candidates"][0]["content"]["parts"]
            return "\n".join(
                part["text"]
                for part in parts
                if isinstance(part, dict) and isinstance(part.get("text"), str)
            )
        except (KeyError, IndexError, TypeError) as exc:
            raise AIProviderError("Réponse Gemini invalide.") from exc


ai_router = AIRouter()
