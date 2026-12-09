from __future__ import annotations

import asyncio
import base64
import binascii
import io
import json
import math
import os
import struct
import tempfile
import wave
from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Protocol
from urllib.parse import quote

import httpx

from ..config import Settings, get_settings
from ..sentinel import OperationCategory, sentinel

VoiceTestStatus = Literal["connected", "configuration_required", "disabled", "error"]


@dataclass(frozen=True)
class VoiceProviderTest:
    provider: str
    status: VoiceTestStatus
    detail: str


class SpeechToTextProvider(Protocol):
    async def test_connection(self) -> VoiceProviderTest: ...

    def recognize_stream(
        self,
        audio_chunks: AsyncIterator[bytes],
        language: Literal["fr-FR", "en-GB"],
        media_type: str = "audio/webm",
    ) -> AsyncIterator[dict[str, str | bool]]: ...


class TextToSpeechProvider(Protocol):
    async def test_connection(self) -> VoiceProviderTest: ...

    async def open_synthesis_stream(
        self,
        text: str,
        language: Literal["fr-FR", "en-GB"],
        speed: float,
    ) -> VoiceAudioStream | tuple[httpx.AsyncClient, httpx.Response]: ...

@dataclass
class VoiceAudioStream:
    MAX_AUDIO_BYTES = 8 * 1024 * 1024

    media_type: str
    data: bytes | None = None
    client: httpx.AsyncClient | None = None
    response: httpx.Response | None = None

    async def iter_bytes(self) -> AsyncIterator[bytes]:
        total_bytes = 0
        if self.data is not None:
            for offset in range(0, len(self.data), 4096):
                chunk = self.data[offset : offset + 4096]
                total_bytes += len(chunk)
                if total_bytes > self.MAX_AUDIO_BYTES:
                    raise RuntimeError("La sortie audio dépasse la limite de 8 Mio.")
                yield chunk
        elif self.response is not None:
            async for chunk in self.response.aiter_bytes(4096):
                total_bytes += len(chunk)
                if total_bytes > self.MAX_AUDIO_BYTES:
                    raise RuntimeError("La sortie audio dépasse la limite de 8 Mio.")
                yield chunk

    async def aclose(self) -> None:
        try:
            if self.response is not None:
                await self.response.aclose()
        finally:
            if self.client is not None:
                await self.client.aclose()


def _google_credentials_available(settings: Settings) -> bool:
    if settings.google_application_credentials:
        return Path(settings.google_application_credentials).is_file()
    return True


class GoogleSpeechProvider:
    def __init__(self, settings: Settings | None = None) -> None:
        self._settings = settings

    @property
    def settings(self) -> Settings:
        return self._settings if self._settings is not None else get_settings()

    async def test_connection(self) -> VoiceProviderTest:
        sentinel.authorize_or_raise(
            OperationCategory.EXTERNAL,
            actor="core",
        )
        settings = self.settings
        if not settings.google_stt_enabled:
            return VoiceProviderTest(
                "google",
                "disabled",
                "Google Speech-to-Text est désactivé dans la configuration.",
            )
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
        media_type: str = "audio/webm",
    ) -> AsyncIterator[dict[str, str | bool]]:
        sentinel.authorize_or_raise(
            OperationCategory.VOICE,
            actor="core",
        )
        from google.cloud.speech_v2 import SpeechAsyncClient
        from google.cloud.speech_v2.types import cloud_speech
        from google.oauth2 import service_account

        settings = self.settings
        if not settings.google_stt_enabled or not settings.google_cloud_project:
            raise RuntimeError("Google Speech-to-Text est désactivé ou non configuré.")
        credentials = None
        if settings.google_application_credentials:
            credentials = service_account.Credentials.from_service_account_file(
                settings.google_application_credentials,
                scopes=["https://www.googleapis.com/auth/cloud-platform"],
            )
        client = SpeechAsyncClient(credentials=credentials)
        recognizer = (
            f"projects/{settings.google_cloud_project}/"
            f"locations/{settings.google_speech_location}/recognizers/_"
        )
        recognition_config = cloud_speech.RecognitionConfig(
            auto_decoding_config=cloud_speech.AutoDetectDecodingConfig(),
            language_codes=[language],
            model=settings.google_speech_model,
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


class DeepgramSpeechProvider:
    endpoint = "https://api.deepgram.com/v1/listen"
    MAX_AUDIO_BYTES = 10 * 1024 * 1024

    def __init__(
        self,
        settings: Settings | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._settings = settings
        self._transport = transport

    @property
    def settings(self) -> Settings:
        return self._settings if self._settings is not None else get_settings()

    async def test_connection(self) -> VoiceProviderTest:
        sentinel.authorize_or_raise(OperationCategory.EXTERNAL, actor="core")
        settings = self.settings
        if not settings.deepgram_stt_enabled:
            return VoiceProviderTest("deepgram", "disabled", "Deepgram est désactivé.")
        if not settings.deepgram_api_key or not settings.deepgram_stt_model:
            return VoiceProviderTest(
                "deepgram",
                "configuration_required",
                "DEEPGRAM_API_KEY ou DEEPGRAM_STT_MODEL n’est pas configuré.",
            )
        try:
            async with httpx.AsyncClient(timeout=10, transport=self._transport) as client:
                response = await client.get(
                    "https://api.deepgram.com/v1/projects",
                    headers={"Authorization": f"Token {settings.deepgram_api_key}"},
                )
        except httpx.TimeoutException:
            return VoiceProviderTest("deepgram", "error", "Délai dépassé lors du test Deepgram.")
        except httpx.RequestError:
            return VoiceProviderTest("deepgram", "error", "Impossible de joindre Deepgram.")
        if response.status_code in {401, 403}:
            return VoiceProviderTest(
                "deepgram", "error", "La clé Deepgram a été rejetée."
            )
        if response.status_code >= 400:
            return VoiceProviderTest(
                "deepgram", "error", f"Le test Deepgram a échoué (HTTP {response.status_code})."
            )
        return VoiceProviderTest(
            "deepgram", "connected", "Connexion Deepgram vérifiée par un appel authentifié."
        )

    async def recognize_stream(
        self,
        audio_chunks: AsyncIterator[bytes],
        language: Literal["fr-FR", "en-GB"],
        media_type: str,
    ) -> AsyncIterator[dict[str, str | bool]]:
        sentinel.authorize_or_raise(OperationCategory.VOICE, actor="core")
        settings = self.settings
        if not settings.deepgram_stt_enabled:
            raise RuntimeError("Deepgram est désactivé.")
        if not settings.deepgram_api_key or not settings.deepgram_stt_model:
            raise RuntimeError("Deepgram n’est pas configuré.")
        audio = bytearray()
        async for chunk in audio_chunks:
            if len(audio) + len(chunk) > self.MAX_AUDIO_BYTES:
                raise RuntimeError("La limite audio de 10 Mio a été atteinte.")
            audio.extend(chunk)
        if not audio:
            return
        language_code = "fr" if language == "fr-FR" else "en-GB"
        request_media_type = media_type.split(";", 1)[0].strip().lower()
        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(50, connect=10), transport=self._transport
            ) as client:
                response = await client.post(
                    self.endpoint,
                    params={
                        "model": settings.deepgram_stt_model,
                        "language": language_code,
                        "smart_format": "true",
                        "punctuate": "true",
                    },
                    headers={
                        "Authorization": f"Token {settings.deepgram_api_key}",
                        "Content-Type": request_media_type,
                    },
                    content=bytes(audio),
                )
        except httpx.TimeoutException as exc:
            raise RuntimeError("Délai dépassé pendant la reconnaissance Deepgram.") from exc
        except httpx.RequestError as exc:
            raise RuntimeError("Impossible de joindre Deepgram pour la reconnaissance.") from exc
        if response.status_code >= 400:
            raise RuntimeError(f"Deepgram a refusé la reconnaissance (HTTP {response.status_code}).")
        try:
            payload = response.json()
            transcript = payload["results"]["channels"][0]["alternatives"][0]["transcript"]
        except (json.JSONDecodeError, KeyError, TypeError, IndexError, ValueError) as exc:
            raise RuntimeError("La réponse Deepgram ne respecte pas le format attendu.") from exc
        if transcript:
            yield {"transcript": str(transcript), "final": True}


class ElevenLabsProvider:
    def __init__(self, settings: Settings | None = None) -> None:
        self._settings = settings

    @property
    def settings(self) -> Settings:
        return self._settings if self._settings is not None else get_settings()

    async def test_connection(self) -> VoiceProviderTest:
        sentinel.authorize_or_raise(
            OperationCategory.EXTERNAL,
            actor="core",
        )
        settings = self.settings
        if not settings.elevenlabs_enabled:
            return VoiceProviderTest(
                "elevenlabs", "disabled", "ElevenLabs est désactivé."
            )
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
        settings = self.settings
        voice_id = (
            settings.elevenlabs_voice_id_fr
            if language == "fr-FR"
            else settings.elevenlabs_voice_id_en_gb
        )
        if (
            not settings.elevenlabs_enabled
            or not settings.elevenlabs_api_key
            or not voice_id
            or not settings.elevenlabs_model_id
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
            "model_id": settings.elevenlabs_model_id,
            "voice_settings": {
                "speed": speed,
                "stability": settings.elevenlabs_stability,
            },
        }
        client = httpx.AsyncClient(timeout=30)
        try:
            request = client.build_request(
                "POST",
                url,
                params={"output_format": "mp3_24000_48"},
                headers={
                    "xi-api-key": settings.elevenlabs_api_key,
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


class GoogleCloudTTSProvider:
    endpoint = "https://texttospeech.googleapis.com/v1/text:synthesize"
    MAX_AUDIO_BYTES = 8 * 1024 * 1024
    MAX_RESPONSE_BYTES = 11 * 1024 * 1024
    AUTH_SCOPE = "https://www.googleapis.com/auth/cloud-platform"

    def __init__(
        self,
        settings: Settings | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._settings = settings
        self._transport = transport

    @property
    def settings(self) -> Settings:
        return self._settings if self._settings is not None else get_settings()

    @staticmethod
    def _access_token(settings: Settings) -> str:
        try:
            import google.auth
            from google.auth.exceptions import GoogleAuthError
            from google.auth.transport.requests import Request
            from google.oauth2 import service_account
        except ModuleNotFoundError as exc:
            raise RuntimeError("La dépendance d’authentification Google est absente.") from exc
        try:
            if settings.google_application_credentials:
                credentials = service_account.Credentials.from_service_account_file(
                    settings.google_application_credentials,
                    scopes=[GoogleCloudTTSProvider.AUTH_SCOPE],
                )
            else:
                credentials, _project = google.auth.default(
                    scopes=[GoogleCloudTTSProvider.AUTH_SCOPE]
                )
            credentials.refresh(Request())
            if not credentials.token:
                raise RuntimeError("Google Cloud n’a pas fourni de jeton d’accès.")
            return credentials.token
        except (GoogleAuthError, OSError, ValueError) as exc:
            raise RuntimeError("L’authentification Google Cloud a échoué.") from exc

    async def test_connection(self) -> VoiceProviderTest:
        sentinel.authorize_or_raise(OperationCategory.EXTERNAL, actor="core")
        settings = self.settings
        if not settings.google_tts_enabled:
            return VoiceProviderTest("google_tts", "disabled", "Google TTS est désactivé.")
        if not settings.google_cloud_project:
            return VoiceProviderTest(
                "google_tts",
                "configuration_required",
                "GOOGLE_CLOUD_PROJECT n’est pas configuré.",
            )
        if not _google_credentials_available(settings):
            return VoiceProviderTest(
                "google_tts",
                "configuration_required",
                "Le fichier GOOGLE_APPLICATION_CREDENTIALS est introuvable.",
            )
        try:
            token = await asyncio.to_thread(self._access_token, settings)
        except (OSError, ValueError, RuntimeError) as exc:
            return VoiceProviderTest(
                "google_tts", "error", f"Authentification Google impossible ({type(exc).__name__})."
            )
        try:
            async with httpx.AsyncClient(timeout=10, transport=self._transport) as client:
                response = await client.get(
                    "https://texttospeech.googleapis.com/v1/voices",
                    params={"languageCode": "fr-FR", "pageSize": 1},
                    headers={"Authorization": f"Bearer {token}"},
                )
        except httpx.TimeoutException:
            return VoiceProviderTest("google_tts", "error", "Délai dépassé lors du test Google TTS.")
        except httpx.RequestError:
            return VoiceProviderTest("google_tts", "error", "Impossible de joindre Google TTS.")
        if response.status_code >= 400:
            return VoiceProviderTest(
                "google_tts", "error", f"Le test Google TTS a échoué (HTTP {response.status_code})."
            )
        return VoiceProviderTest(
            "google_tts", "connected", "Connexion Google TTS vérifiée par un appel authentifié."
        )

    async def open_synthesis_stream(
        self,
        text: str,
        language: Literal["fr-FR", "en-GB"],
        speed: float,
    ) -> VoiceAudioStream:
        sentinel.authorize_or_raise(OperationCategory.VOICE, actor="core")
        settings = self.settings
        voice_name = (
            settings.google_tts_voice_fr_fr
            if language == "fr-FR"
            else settings.google_tts_voice_en_gb
        )
        if (
            not settings.google_tts_enabled
            or not settings.google_cloud_project
            or not voice_name
            or not _google_credentials_available(settings)
        ):
            raise RuntimeError("Google TTS est désactivé ou incompletement configuré.")
        try:
            token = await asyncio.to_thread(self._access_token, settings)
        except (OSError, ValueError, RuntimeError) as exc:
            raise RuntimeError(
                f"Authentification Google TTS impossible ({type(exc).__name__})."
            ) from exc
        body = {
            "input": {"text": text},
            "voice": {"languageCode": language, "name": voice_name},
            "audioConfig": {"audioEncoding": "MP3", "speakingRate": speed},
        }
        try:
            async with httpx.AsyncClient(
                timeout=30, transport=self._transport
            ) as client:
                async with client.stream(
                    "POST",
                    self.endpoint,
                    headers={"Authorization": f"Bearer {token}"},
                    json=body,
                ) as response:
                    if response.status_code >= 400:
                        raise RuntimeError(
                            f"Google TTS a refusé la synthèse (HTTP {response.status_code})."
                        )
                    response_body = bytearray()
                    async for chunk in response.aiter_bytes():
                        if len(response_body) + len(chunk) > self.MAX_RESPONSE_BYTES:
                            raise RuntimeError(
                                "La réponse Google TTS dépasse la limite autorisée."
                            )
                        response_body.extend(chunk)
        except httpx.TimeoutException as exc:
            raise RuntimeError("Délai dépassé pendant la synthèse Google TTS.") from exc
        except httpx.RequestError as exc:
            raise RuntimeError("Impossible de joindre Google TTS pour la synthèse.") from exc
        try:
            response_payload = json.loads(response_body)
            encoded_audio = response_payload.get("audioContent")
            if not isinstance(encoded_audio, str):
                raise ValueError("audioContent absent")
            audio = base64.b64decode(encoded_audio, validate=True)
        except (json.JSONDecodeError, binascii.Error, ValueError) as exc:
            raise RuntimeError("La réponse Google TTS ne contient pas d’audio valide.") from exc
        if not audio or len(audio) > self.MAX_AUDIO_BYTES:
            raise RuntimeError("La réponse audio Google TTS est vide ou trop volumineuse.")
        return VoiceAudioStream(media_type="audio/mpeg", data=audio)


class CartesiaTTSProvider:
    endpoint = "https://api.cartesia.ai/tts/bytes"
    version = "2026-08-14"

    def __init__(
        self,
        settings: Settings | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._settings = settings
        self._transport = transport

    @property
    def settings(self) -> Settings:
        return self._settings if self._settings is not None else get_settings()

    def _headers(self, settings: Settings | None = None) -> dict[str, str]:
        current = settings or self.settings
        return {
            "X-API-Key": current.cartesia_api_key,
            "Cartesia-Version": self.version,
            "Content-Type": "application/json",
        }

    async def test_connection(self) -> VoiceProviderTest:
        sentinel.authorize_or_raise(OperationCategory.EXTERNAL, actor="core")
        settings = self.settings
        if not settings.cartesia_tts_enabled:
            return VoiceProviderTest("cartesia", "disabled", "Cartesia est désactivé.")
        if not settings.cartesia_api_key or not settings.cartesia_tts_model:
            return VoiceProviderTest(
                "cartesia",
                "configuration_required",
                "CARTESIA_API_KEY ou CARTESIA_TTS_MODEL n’est pas configuré.",
            )
        try:
            async with httpx.AsyncClient(timeout=10, transport=self._transport) as client:
                response = await client.get(
                    "https://api.cartesia.ai/voices",
                    params={"limit": 1},
                    headers=self._headers(settings),
                )
        except httpx.TimeoutException:
            return VoiceProviderTest("cartesia", "error", "Délai dépassé lors du test Cartesia.")
        except httpx.RequestError:
            return VoiceProviderTest("cartesia", "error", "Impossible de joindre Cartesia.")
        if response.status_code in {401, 403}:
            return VoiceProviderTest("cartesia", "error", "La clé Cartesia a été rejetée.")
        if response.status_code >= 400:
            return VoiceProviderTest(
                "cartesia", "error", f"Le test Cartesia a échoué (HTTP {response.status_code})."
            )
        return VoiceProviderTest(
            "cartesia", "connected", "Connexion Cartesia vérifiée par un appel authentifié."
        )

    async def open_synthesis_stream(
        self,
        text: str,
        language: Literal["fr-FR", "en-GB"],
        speed: float,
    ) -> VoiceAudioStream:
        sentinel.authorize_or_raise(OperationCategory.VOICE, actor="core")
        settings = self.settings
        voice_id = (
            settings.cartesia_voice_id_fr_fr
            if language == "fr-FR"
            else settings.cartesia_voice_id_en_gb
        )
        if (
            not settings.cartesia_tts_enabled
            or not settings.cartesia_api_key
            or not settings.cartesia_tts_model
            or not voice_id
        ):
            raise RuntimeError("Cartesia est désactivé ou incompletement configuré.")
        client = httpx.AsyncClient(timeout=30, transport=self._transport)
        body = {
            "model_id": settings.cartesia_tts_model,
            "transcript": text,
            "voice": voice_id,
            "language": language,
            "output_format": {
                "container": "mp3",
                "sample_rate": 24000,
                "bit_rate": 64000,
            },
            "generation_config": {"speed": speed},
        }
        try:
            request = client.build_request(
                "POST", self.endpoint, headers=self._headers(settings), json=body
            )
            response = await client.send(request, stream=True)
        except httpx.TimeoutException as exc:
            await client.aclose()
            raise RuntimeError("Délai dépassé pendant la synthèse Cartesia.") from exc
        except httpx.RequestError as exc:
            await client.aclose()
            raise RuntimeError("Impossible de joindre Cartesia pour la synthèse.") from exc
        except asyncio.CancelledError:
            await client.aclose()
            raise
        if response.status_code >= 400:
            status_code = response.status_code
            await response.aclose()
            await client.aclose()
            raise RuntimeError(f"Cartesia a refusé la synthèse (HTTP {status_code}).")
        response_media_type = response.headers.get("content-type", "").split(";", 1)[0].lower()
        if response_media_type not in {"audio/mpeg", "audio/mp3"}:
            await response.aclose()
            await client.aclose()
            raise RuntimeError("Cartesia n’a pas renvoyé un flux MP3 valide.")
        return VoiceAudioStream(
            media_type="audio/mpeg",
            client=client,
            response=response,
        )


class LocalPiperTTSProvider:
    def __init__(self, settings: Settings | None = None) -> None:
        self._settings = settings

    @property
    def settings(self) -> Settings:
        return self._settings if self._settings is not None else get_settings()

    def _paths(self, settings: Settings) -> tuple[Path, dict[str, Path]] | None:
        local_app_data = os.environ.get("LOCALAPPDATA")
        if not local_app_data:
            return None
        audio_root = Path(local_app_data) / "Atlas" / "Audio"
        executable = Path(settings.atlas_piper_executable_path) if settings.atlas_piper_executable_path else (
            audio_root / "piper-1.9.0" / "Scripts" / "piper.exe"
        )
        models = {
            "fr-FR": Path(settings.atlas_piper_model_fr_path)
            if settings.atlas_piper_model_fr_path
            else audio_root / "models" / "piper" / "fr_FR-upmc-medium.onnx",
            "en-GB": Path(settings.atlas_piper_model_en_path)
            if settings.atlas_piper_model_en_path
            else audio_root
            / "models"
            / "piper"
            / "en_GB-northern_english_male-medium.onnx",
        }
        return executable, models

    def configuration_status(self, settings: Settings | None = None) -> VoiceProviderTest:
        active_settings = settings or self.settings
        if not active_settings.local_tts_enabled:
            return VoiceProviderTest("local", "disabled", "Piper local est désactivé.")
        paths = self._paths(active_settings)
        if paths is None:
            return VoiceProviderTest(
                "local",
                "configuration_required",
                "Le dossier AppData local de Piper est introuvable.",
            )
        executable, models = paths
        if not executable.is_file() or any(
            not model.is_file() or not model.with_suffix(model.suffix + ".json").is_file()
            for model in models.values()
        ):
            return VoiceProviderTest(
                "local",
                "configuration_required",
                "L’exécutable Piper ou un modèle fr-FR/en-GB manque sur cet appareil.",
            )
        return VoiceProviderTest(
            "local",
            "connected",
            "Piper et ses modèles locaux sont présents; testez la synthèse pour confirmer le moteur.",
        )

    async def test_connection(self) -> VoiceProviderTest:
        status = self.configuration_status()
        if status.status != "connected":
            return status
        try:
            for language in ("fr-FR", "en-GB"):
                result = await self.open_synthesis_stream(
                    "Test local ATLAS.",
                    language,
                    1.0,
                )
                if result.data is None or not result.data.startswith(b"RIFF"):
                    return VoiceProviderTest(
                        "local",
                        "error",
                        f"La synthèse Piper {language} n’a pas produit un WAV valide.",
                    )
            return VoiceProviderTest(
                "local",
                "connected",
                "Synthèse fr-FR et en-GB testée avec Piper en local; aucune sortie haut-parleur n’a été vérifiée.",
            )
        except (OSError, RuntimeError, asyncio.TimeoutError) as exc:
            return VoiceProviderTest(
                "local",
                "error",
                f"Test Piper local échoué ({type(exc).__name__}).",
            )

    async def open_synthesis_stream(
        self,
        text: str,
        language: Literal["fr-FR", "en-GB"],
        speed: float,
    ) -> VoiceAudioStream:
        settings = self.settings
        if not settings.local_tts_enabled:
            raise RuntimeError("Piper local est désactivé dans la configuration.")
        paths = self._paths(settings)
        if paths is None:
            raise RuntimeError("Le dossier AppData local de Piper est introuvable.")
        executable, models = paths
        model = models[language]
        config = model.with_suffix(model.suffix + ".json")
        if not executable.is_file() or not model.is_file() or not config.is_file():
            raise RuntimeError(f"Piper local ou le modèle {language} n’est pas installé.")
        if not text.strip():
            raise RuntimeError("Le texte à synthétiser est vide.")

        speaker_id = (
            settings.atlas_piper_speaker_fr
            if language == "fr-FR"
            else settings.atlas_piper_speaker_en
        )
        process = await asyncio.create_subprocess_exec(
            str(executable),
            "--model",
            str(model),
            "--speaker",
            str(speaker_id),
            "--output_file",
            "-",
            "--length-scale",
            str(1.0 / speed),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            output, _ = await asyncio.wait_for(
                process.communicate((text.strip() + "\n").encode("utf-8")),
                timeout=60,
            )
        except asyncio.TimeoutError as exc:
            process.kill()
            await process.communicate()
            raise RuntimeError("Le délai de synthèse Piper a été dépassé.") from exc
        if process.returncode:
            raise RuntimeError("Piper local n’a pas pu synthétiser le texte.")
        if len(output) > VoiceAudioStream.MAX_AUDIO_BYTES:
            raise RuntimeError("La sortie Piper dépasse la limite audio de 8 Mio.")
        if len(output) < 44 or output[:4] != b"RIFF" or output[8:12] != b"WAVE":
            raise RuntimeError("Piper local n’a pas renvoyé un fichier WAV valide.")
        return VoiceAudioStream(media_type="audio/wav", data=output)


class LocalWhisperSTTProvider:
    MAX_AUDIO_BYTES = 2 * 1024 * 1024
    MAX_DURATION_SECONDS = 30

    def __init__(self, settings: Settings | None = None) -> None:
        self._settings = settings

    @property
    def settings(self) -> Settings:
        return self._settings if self._settings is not None else get_settings()

    def _paths(self) -> tuple[Path, Path] | None:
        local_app_data = os.environ.get("LOCALAPPDATA")
        if not local_app_data:
            return None
        root = Path(local_app_data) / "Atlas" / "Audio" / "whisper.cpp"
        return (
            root / "bin" / "whisper-cli.exe",
            root / "models" / "ggml-tiny-q5_1.bin",
        )

    def configuration_status(self) -> VoiceProviderTest:
        if not self.settings.local_stt_enabled:
            return VoiceProviderTest("local_stt", "disabled", "Whisper local est désactivé.")
        paths = self._paths()
        if paths is None:
            return VoiceProviderTest(
                "local_stt",
                "configuration_required",
                "Le dossier AppData local de Whisper est introuvable.",
            )
        executable, model = paths
        if not executable.is_file() or not model.is_file():
            return VoiceProviderTest(
                "local_stt",
                "configuration_required",
                "whisper-cli.exe ou le modèle tiny-q5_1 manque dans le dossier audio local.",
            )
        return VoiceProviderTest(
            "local_stt",
            "connected",
            "whisper.cpp et le modèle tiny-q5_1 sont présents; testez une transcription pour confirmer le moteur.",
        )

    async def test_connection(self) -> VoiceProviderTest:
        status = self.configuration_status()
        if status.status != "connected":
            return status
        paths = self._paths()
        if paths is None:
            return VoiceProviderTest(
                "local_stt",
                "configuration_required",
                "Le dossier AppData local de Whisper est introuvable.",
            )
        executable, model = paths
        try:
            with tempfile.TemporaryDirectory(prefix="atlas-stt-test-") as temp_dir:
                wav_path = Path(temp_dir) / "silence.wav"
                output_path = Path(temp_dir) / "transcript"
                with wave.open(str(wav_path), "wb") as target:
                    target.setnchannels(1)
                    target.setsampwidth(2)
                    target.setframerate(16_000)
                    target.writeframes(b"\x00\x00" * 8000)
                process = await asyncio.create_subprocess_exec(
                    str(executable),
                    "-m",
                    str(model),
                    "-f",
                    str(wav_path),
                    "-l",
                    "fr",
                    "-nt",
                    "-np",
                    "-otxt",
                    "-of",
                    str(output_path),
                    "-t",
                    "4",
                    "-ng",
                    stdout=asyncio.subprocess.PIPE,
                    stderr=asyncio.subprocess.PIPE,
                    cwd=str(executable.parent),
                )
                try:
                    stdout, stderr = await asyncio.wait_for(
                        process.communicate(),
                        timeout=90,
                    )
                except asyncio.TimeoutError:
                    process.kill()
                    await process.communicate()
                    raise
                except asyncio.CancelledError:
                    process.kill()
                    await process.communicate()
                    raise
                if process.returncode:
                    raise RuntimeError(
                        f"whisper.cpp a échoué (code {process.returncode}); "
                        f"sortie {len(stdout) + len(stderr)} octets."
                    )
        except (OSError, RuntimeError, asyncio.TimeoutError) as exc:
            return VoiceProviderTest(
                "local_stt",
                "error",
                f"Test Whisper local échoué ({type(exc).__name__}).",
            )
        return VoiceProviderTest(
            "local_stt",
            "connected",
            "Whisper a chargé le modèle et traité un WAV silencieux local; une voix humaine reste à tester.",
        )

    @classmethod
    def _validate_wav(cls, audio: bytes) -> float:
        if not audio or len(audio) > cls.MAX_AUDIO_BYTES:
            raise ValueError("Le fichier WAV est vide ou dépasse la limite de 2 Mio.")
        try:
            with wave.open(io.BytesIO(audio), "rb") as source:
                channels = source.getnchannels()
                sample_width = source.getsampwidth()
                sample_rate = source.getframerate()
                frame_count = source.getnframes()
                compression = source.getcomptype()
                frames = source.readframes(frame_count)
        except (wave.Error, EOFError) as exc:
            raise ValueError("Le fichier audio doit être un WAV PCM valide.") from exc
        duration = frame_count / sample_rate if sample_rate else 0
        if (
            channels != 1
            or sample_width != 2
            or sample_rate != 16_000
            or compression != "NONE"
            or duration < 0.35
            or duration > cls.MAX_DURATION_SECONDS
            or len(frames) != frame_count * sample_width
        ):
            raise ValueError(
                "Le WAV doit être mono PCM 16 bits à 16 kHz et durer entre 0,35 et 30 secondes."
            )
        total_squared = sum(
            sample * sample
            for (sample,) in struct.iter_unpack("<h", frames)
        )
        rms = math.sqrt(total_squared / frame_count) / 32768 if frame_count else 0
        if rms < 0.002:
            raise ValueError("Aucune parole détectée: l’échantillon est silencieux ou trop faible.")
        return duration

    async def transcribe(
        self,
        audio: bytes,
        language: Literal["fr-FR", "en-GB"],
    ) -> dict[str, str | int]:
        if language not in {"fr-FR", "en-GB"}:
            raise ValueError("Langue STT non prise en charge.")
        duration = self._validate_wav(audio)
        status = self.configuration_status()
        if status.status != "connected":
            raise RuntimeError(status.detail)
        paths = self._paths()
        if paths is None:
            raise RuntimeError("Le dossier AppData local de Whisper est introuvable.")
        executable, model = paths
        started = asyncio.get_running_loop().time()
        with tempfile.TemporaryDirectory(prefix="atlas-stt-") as temp_dir:
            wav_path = Path(temp_dir) / "capture.wav"
            output_path = Path(temp_dir) / "transcript"
            wav_path.write_bytes(audio)
            process = await asyncio.create_subprocess_exec(
                str(executable),
                "-m",
                str(model),
                "-f",
                str(wav_path),
                "-l",
                "fr" if language == "fr-FR" else "en",
                "-nt",
                "-np",
                "-otxt",
                "-of",
                str(output_path),
                "-t",
                "4",
                "-ng",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                cwd=str(executable.parent),
            )
            try:
                stdout, stderr = await asyncio.wait_for(
                    process.communicate(),
                    timeout=90,
                )
            except asyncio.TimeoutError as exc:
                process.kill()
                await process.communicate()
                raise RuntimeError("Le délai de transcription locale a été dépassé.") from exc
            except asyncio.CancelledError:
                process.kill()
                await process.communicate()
                raise
            if process.returncode:
                raise RuntimeError(
                    f"whisper.cpp a échoué (code {process.returncode}); "
                    f"sortie {len(stdout) + len(stderr)} octets."
                )
            transcript_path = output_path.with_suffix(".txt")
            if not transcript_path.is_file():
                raise RuntimeError("whisper.cpp n’a pas créé son fichier de transcription.")
            transcript = transcript_path.read_text(encoding="utf-8").strip()
            if not transcript:
                raise ValueError("Whisper n’a reconnu aucune parole dans cet échantillon.")
            if len(transcript) > 4000:
                raise ValueError("La transcription dépasse la limite de 4000 caractères.")
        elapsed_ms = round((asyncio.get_running_loop().time() - started) * 1000)
        return {
            "transcript": transcript,
            "language": language,
            "duration_ms": elapsed_ms,
            "audio_duration_ms": round(duration * 1000),
        }


class VoiceProviderRouter:
    def __init__(
        self,
        stt_providers: dict[str, SpeechToTextProvider] | None = None,
        tts_providers: dict[str, TextToSpeechProvider] | None = None,
        local_stt_provider: LocalWhisperSTTProvider | None = None,
    ) -> None:
        self.stt_providers = stt_providers if stt_providers is not None else {
            "google": GoogleSpeechProvider(),
            "deepgram": DeepgramSpeechProvider(),
        }
        self.tts_providers = tts_providers if tts_providers is not None else {
            "elevenlabs": ElevenLabsProvider(),
            "google": GoogleCloudTTSProvider(),
            "cartesia": CartesiaTTSProvider(),
            "local": LocalPiperTTSProvider(),
        }
        self.local_stt_provider = local_stt_provider or LocalWhisperSTTProvider()

    async def test_provider(self, provider: str) -> VoiceProviderTest:
        if provider == "local_stt":
            return await self.local_stt_provider.test_connection()
        if provider == "google":
            engine = self.stt_providers.get(provider)
        elif provider == "deepgram":
            engine = self.stt_providers.get(provider)
        elif provider == "elevenlabs":
            engine = self.tts_providers.get(provider)
        elif provider == "google_tts":
            engine = self.tts_providers.get("google")
        elif provider == "cartesia":
            engine = self.tts_providers.get(provider)
        elif provider == "local":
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

    async def transcribe_local(
        self,
        audio: bytes,
        language: Literal["fr-FR", "en-GB"],
    ) -> dict[str, str | int]:
        return await self.local_stt_provider.transcribe(audio, language)

    async def open_synthesis_stream(
        self,
        provider: str,
        text: str,
        language: Literal["fr-FR", "en-GB"],
        speed: float,
        settings: Settings | None = None,
    ) -> VoiceAudioStream:
        engine = self.tts_providers.get(provider)
        if engine is None:
            raise RuntimeError("Fournisseur de synthèse vocale non pris en charge.")
        if settings is not None and isinstance(engine, ElevenLabsProvider):
            engine = ElevenLabsProvider(settings)
        elif settings is not None and isinstance(
            engine, (GoogleCloudTTSProvider, CartesiaTTSProvider)
        ):
            engine = type(engine)(
                settings,
                transport=getattr(engine, "_transport", None),
            )
        elif settings is not None and isinstance(engine, LocalPiperTTSProvider):
            engine = LocalPiperTTSProvider(settings)
        result = await engine.open_synthesis_stream(text, language, speed)
        if isinstance(result, VoiceAudioStream):
            if not result.media_type.startswith("audio/"):
                await result.aclose()
                raise RuntimeError("Le fournisseur TTS a renvoyé un type de média invalide.")
            return result
        if (
            isinstance(result, tuple)
            and len(result) == 2
            and isinstance(result[0], httpx.AsyncClient)
            and isinstance(result[1], httpx.Response)
        ):
            return VoiceAudioStream("audio/mpeg", client=result[0], response=result[1])
        raise RuntimeError("Réponse du fournisseur de synthèse vocale invalide.")

    def recognize_stream(
        self,
        provider: str,
        audio_chunks: AsyncIterator[bytes],
        language: Literal["fr-FR", "en-GB"],
        media_type: str,
        settings: Settings | None = None,
    ) -> AsyncIterator[dict[str, str | bool]]:
        engine = self.stt_providers.get(provider)
        if engine is None:
            raise RuntimeError("Fournisseur de reconnaissance vocale non pris en charge.")
        if settings is not None and isinstance(engine, GoogleSpeechProvider):
            engine = GoogleSpeechProvider(settings)
        elif settings is not None and isinstance(engine, DeepgramSpeechProvider):
            engine = DeepgramSpeechProvider(
                settings,
                transport=getattr(engine, "_transport", None),
            )
        return engine.recognize_stream(audio_chunks, language, media_type)


voice_provider_router = VoiceProviderRouter()
