import json
from typing import Any

import httpx

from ..sentinel import OperationCategory, sentinel


GEOCODING_ENDPOINT = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST_ENDPOINT = "https://api.open-meteo.com/v1/forecast"
MAX_RESPONSE_BYTES = 1_000_000
TIMEOUT_SECONDS = 8.0


class WeatherServiceError(RuntimeError):
    pass


class WeatherService:
    def __init__(self, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._transport = transport

    async def forecast(self, city: str) -> dict[str, Any]:
        name = city.strip()
        if not name or len(name) > 120:
            raise WeatherServiceError("Indiquez une ville valide.")
        sentinel.authorize_or_raise(OperationCategory.EXTERNAL, actor="core")
        location = await self._request_json(
            GEOCODING_ENDPOINT,
            params={"name": name, "count": 1, "language": "fr", "format": "json"},
        )
        results = location.get("results")
        if not isinstance(results, list) or not results:
            raise WeatherServiceError("Ville introuvable dans le service météo.")
        place = results[0]
        if not isinstance(place, dict):
            raise WeatherServiceError("Localisation météo invalide.")
        latitude, longitude = place.get("latitude"), place.get("longitude")
        if not isinstance(latitude, (int, float)) or not isinstance(longitude, (int, float)):
            raise WeatherServiceError("Coordonnées météo invalides.")
        forecast = await self._request_json(
            FORECAST_ENDPOINT,
            params={
                "latitude": latitude,
                "longitude": longitude,
                "current": "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m",
                "hourly": "temperature_2m,precipitation_probability,precipitation",
                "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum",
                "forecast_days": 7,
                "timezone": "auto",
            },
        )
        return {
            "location": {
                "name": place.get("name", name),
                "country": place.get("country"),
                "admin1": place.get("admin1"),
                "timezone": place.get("timezone"),
            },
            "forecast": forecast,
        }

    async def _request_json(
        self,
        endpoint: str,
        *,
        params: dict[str, str | int | float],
    ) -> dict[str, Any]:
        if endpoint not in {GEOCODING_ENDPOINT, FORECAST_ENDPOINT}:
            raise WeatherServiceError("Destination météo non autorisée.")
        try:
            async with httpx.AsyncClient(
                timeout=TIMEOUT_SECONDS,
                follow_redirects=False,
                trust_env=False,
                transport=self._transport,
            ) as client:
                async with client.stream("GET", endpoint, params=params) as response:
                    status_code = response.status_code
                    content_length = response.headers.get("Content-Length")
                    if content_length:
                        try:
                            declared_size = int(content_length)
                        except ValueError as exc:
                            raise WeatherServiceError(
                                "Taille de réponse météo invalide."
                            ) from exc
                        if declared_size > MAX_RESPONSE_BYTES:
                            raise WeatherServiceError(
                                "La réponse météo dépasse la taille autorisée."
                            )
                    chunks: list[bytes] = []
                    total_size = 0
                    async for chunk in response.aiter_bytes():
                        total_size += len(chunk)
                        if total_size > MAX_RESPONSE_BYTES:
                            raise WeatherServiceError(
                                "La réponse météo dépasse la taille autorisée."
                            )
                        chunks.append(chunk)
                    raw = b"".join(chunks)
        except httpx.TimeoutException as exc:
            raise WeatherServiceError("Le service météo ne répond pas à temps.") from exc
        except httpx.RequestError as exc:
            raise WeatherServiceError("Le service météo est inaccessible.") from exc
        if not 200 <= status_code < 300:
            raise WeatherServiceError(f"Le service météo a répondu HTTP {status_code}.")
        try:
            payload = json.loads(raw)
        except (ValueError, UnicodeDecodeError) as exc:
            raise WeatherServiceError("Réponse JSON météo invalide.") from exc
        if not isinstance(payload, dict):
            raise WeatherServiceError("Format météo invalide.")
        return payload


weather_service = WeatherService()
