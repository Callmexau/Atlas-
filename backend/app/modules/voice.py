from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Protocol
from urllib.parse import quote

import httpx

from ..config import Settings, get_settings
from ..sentinel import OperationCategory, sentinel

VoiceTestStatus = Literal["connected", "configuration_required", "error"]


@dataclass(frozen=True)
class VoiceProviderTest:
    provider: str
    status: VoiceTestStatus
    detail: str


class SpeechToTextProvider(Protocol):
    async def test_connection(self) -> VoiceProviderTest: ...


class TextToSpeechProvider(Protocol):
    async def test_connection(self) -> VoiceProviderTest: ...


def _google_credentials_available(settings: Settings) -> bool:
    if settings.google_application_credentials:
        return Path(settings.google_application_credentials).is_file()
    return True


class GoogleSpeechProvider:
    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()

    async def test_connection(self) -> VoiceProviderTest:
        sentinel.authorize_or_raise(
            OperationCategory.EXTERNAL,
            actor="core",
        )
        settings = self.settings
        if not settings.google_cloud_project:
            return VoiceProviderTest(
                "google",
                "configuration_required",
                "GOOGLE_CLOUD_PROJECT n’est pas configuré.",
            )
        if not _google_credentials_available(settings):
            return VoiceProviderTest(
                "google",
                "configuration_required",
                "Le fichier GOOGLE_APPLICATION_CREDENTIALS est introuvable.",
            )
        try:
            return await asyncio.to_thread(self._test_connection_sync)
        except Exception as exc:
            return VoiceProviderTest(
                "google",
                "error",
                f"Test Google Speech-to-Text échoué ({type(exc).__name__}).",
            )

    def _test_connection_sync(self) -> VoiceProviderTest:
        client = self._speech_client()
        from google.cloud.speech_v2.types import cloud_speech

        settings = self.settings
        parent = (
            f"projects/{settings.google_cloud_project}/"
            f"locations/{settings.google_speech_location}"
        )
        request = cloud_speech.ListRecognizersRequest(parent=parent, page_size=1)
        next(iter(client.list_recognizers(request=request, timeout=10)), None)
        return VoiceProviderTest(
            "google",
            "connected",
            "Connexion Google Speech-to-Text vérifiée par un appel authentifié.",
        )

    def _speech_client(self):
        from google.cloud.speech_v2 import SpeechClient
        from google.oauth2 import service_account

        credentials = None
        if self.settings.google_application_credentials:
            credentials = service_account.Credentials.from_service_account_file(
                self.settings.google_application_credentials,
                scopes=["https://www.googleapis.com/auth/cloud-platform"],
            )
        return SpeechClient(credentials=credentials)

    async def recognize_stream(
        self,
        audio_chunks: AsyncIterator[bytes],
        language: Literal["fr-FR", "en-GB"],
    ) -> AsyncIterator[dict[str, str | bool]]:
        sentinel.authorize_or_raise(
            OperationCategory.VOICE,
            actor="core",
        )
        from google.cloud.speech_v2 import SpeechAsyncClient
        from google.cloud.speech_v2.types import cloud_speech
        from google.oauth2 import service_account

        credentials = None
        if self.settings.google_application_credentials:
            credentials = service_account.Credentials.from_service_account_file(
                self.settings.google_application_credentials,
                scopes=["https://www.googleapis.com/auth/cloud-platform"],
            )
        client = SpeechAsyncClient(credentials=credentials)
        recognizer = (
            f"projects/{self.settings.google_cloud_project}/"
            f"locations/{self.settings.google_speech_location}/recognizers/_"
        )
        recognition_config = cloud_speech.RecognitionConfig(
            auto_decoding_config=cloud_speech.AutoDetectDecodingConfig(),
            language_codes=[language],
            model=self.settings.google_speech_model,
        )
        streaming_config = cloud_speech.StreamingRecognitionConfig(
            config=recognition_config,
            streaming_features=cloud_speech.StreamingRecognitionFeatures(
                interim_results=True,
            ),
        )

        async def requests():
            yield cloud_speech.StreamingRecognizeRequest(
                recognizer=recognizer,
                streaming_config=streaming_config,
            )
            async for chunk in audio_chunks:
                yield cloud_speech.StreamingRecognizeRequest(audio=chunk)

        responses = await client.streaming_recognize(requests=requests(), timeout=65)
        async for response in responses:
            for result in response.results:
                if not result.alternatives:
                    continue
                yield {
                    "transcript": result.alternatives[0].transcript,
                    "final": result.is_final,
                }


class ElevenLabsProvider:
    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()

    async def test_connection(self) -> VoiceProviderTest:
        sentinel.authorize_or_raise(
            OperationCategory.EXTERNAL,
            actor="core",
        )
        settings = self.settings
        if not settings.elevenlabs_api_key:
            return VoiceProviderTest(
                "elevenlabs",
                "configuration_required",
                "ELEVENLABS_API_KEY n’est pas configuré.",
            )
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                response = await client.get(
                    "https://api.elevenlabs.io/v1/user",
                    headers={"xi-api-key": settings.elevenlabs_api_key},
                )
        except httpx.TimeoutException:
            return VoiceProviderTest(
                "elevenlabs", "error", "Délai dépassé lors du test ElevenLabs."
            )
        except httpx.RequestError:
            return VoiceProviderTest(
                "elevenlabs", "error", "Impossible de joindre ElevenLabs."
            )

        if response.status_code in (401, 403):
            return VoiceProviderTest(
                "elevenlabs",
                "error",
                "La clé ElevenLabs a été rejetée ou n’a pas les autorisations requises.",
            )
        if response.status_code >= 400:
            return VoiceProviderTest(
                "elevenlabs",
                "error",
                f"Le test ElevenLabs a échoué (HTTP {response.status_code}).",
            )
        return VoiceProviderTest(
            "elevenlabs",
            "connected",
            "Connexion ElevenLabs vérifiée par un appel authentifié.",
        )

    async def open_synthesis_stream(
        self,
        text: str,
        language: Literal["fr-FR", "en-GB"],
        speed: float,
    ) -> tuple[httpx.AsyncClient, httpx.Response]:
        sentinel.authorize_or_raise(
            OperationCategory.VOICE,
            actor="core",
        )
        voice_id = (
            self.settings.elevenlabs_voice_id_fr
            if language == "fr-FR"
            else self.settings.elevenlabs_voice_id_en_gb
        )
        if (
            not self.settings.elevenlabs_api_key
            or not voice_id
            or not self.settings.elevenlabs_model_id
        ):
            raise RuntimeError(
                "Service vocal non configuré: clé API ou profil de voix manquant."
            )

        url = (
            "https://api.elevenlabs.io/v1/text-to-speech/"
            f"{quote(voice_id, safe='')}/stream"
        )
        payload = {
            "text": text,
            "model_id": self.settings.elevenlabs_model_id,
            "voice_settings": {
                "speed": speed,
                "stability": self.settings.elevenlabs_stability,
            },
        }
        client = httpx.AsyncClient(timeout=30)
        try:
            request = client.build_request(
                "POST",
                url,
                params={"output_format": "mp3_24000_48"},
                headers={
                    "xi-api-key": self.settings.elevenlabs_api_key,
                    "Content-Type": "application/json",
                },
                json=payload,
            )
            response = await client.send(request, stream=True)
        except httpx.TimeoutException as exc:
            await client.aclose()
            raise RuntimeError("Délai dépassé pendant la synthèse ElevenLabs.") from exc
        except httpx.RequestError as exc:
            await client.aclose()
            raise RuntimeError("Impossible de joindre ElevenLabs pour la synthèse.") from exc
        except asyncio.CancelledError:
            await client.aclose()
            raise

        if response.status_code >= 400:
            status_code = response.status_code
            await response.aclose()
            await client.aclose()
            raise RuntimeError(
                f"ElevenLabs a refusé la synthèse (HTTP {status_code})."
            )
        return client, response


class VoiceProviderRouter:
    def __init__(
        self,
        stt_providers: dict[str, SpeechToTextProvider] | None = None,
        tts_providers: dict[str, TextToSpeechProvider] | None = None,
    ) -> None:
        self.stt_providers = stt_providers or {"google": GoogleSpeechProvider()}
        self.tts_providers = tts_providers or {"elevenlabs": ElevenLabsProvider()}

    async def test_provider(self, provider: str) -> VoiceProviderTest:
        if provider == "google":
            engine = self.stt_providers.get(provider)
        elif provider == "elevenlabs":
            engine = self.tts_providers.get(provider)
        else:
            engine = None
        if engine is None:
            return VoiceProviderTest(
                provider,
                "configuration_required",
                "Ce moteur vocal n’est pas implémenté ou activé.",
            )
        return await engine.test_connection()


voice_provider_router = VoiceProviderRouter()
