import base64
import hashlib
import ipaddress
import json
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, quote, urlencode, urlsplit

import httpx
from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..config import Settings
from ..models import CalendarAction, CalendarConnection, CalendarOAuthState

MAX_RESPONSE_BYTES = 1_000_000
TIMEOUT_SECONDS = 12.0
GOOGLE_AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN = "https://oauth2.googleapis.com/token"
GOOGLE_API = "https://www.googleapis.com/calendar/v3"
MICROSOFT_AUTHORIZE = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize"
MICROSOFT_TOKEN = "https://login.microsoftonline.com/common/oauth2/v2.0/token"
MICROSOFT_API = "https://graph.microsoft.com/v1.0"
ALLOWED_HOSTS = {
    "accounts.google.com",
    "oauth2.googleapis.com",
    "www.googleapis.com",
    "login.microsoftonline.com",
    "graph.microsoft.com",
}


class CalendarConfigurationError(RuntimeError):
    pass


class CalendarServiceError(RuntimeError):
    pass


@dataclass(frozen=True)
class OAuthConfiguration:
    provider: str
    authorize_endpoint: str
    token_endpoint: str
    api_base: str
    client_id: str
    client_secret: str
    redirect_uri: str
    scopes: tuple[str, ...]


def _oauth_config(provider: str, settings: Settings) -> OAuthConfiguration:
    if provider == "google":
        config = OAuthConfiguration(
            provider,
            GOOGLE_AUTHORIZE,
            GOOGLE_TOKEN,
            GOOGLE_API,
            settings.google_calendar_client_id,
            settings.google_calendar_client_secret,
            settings.google_calendar_redirect_uri,
            ("https://www.googleapis.com/auth/calendar.events",),
        )
    elif provider == "microsoft":
        config = OAuthConfiguration(
            provider,
            MICROSOFT_AUTHORIZE,
            MICROSOFT_TOKEN,
            MICROSOFT_API,
            settings.microsoft_calendar_client_id,
            settings.microsoft_calendar_client_secret,
            settings.microsoft_calendar_redirect_uri,
            ("offline_access", "User.Read", "Calendars.ReadWrite"),
        )
    else:
        raise CalendarConfigurationError("Fournisseur de calendrier inconnu.")
    if not config.client_id or not config.client_secret or not config.redirect_uri:
        raise CalendarConfigurationError(
            f"La connexion {provider} nécessite une configuration OAuth côté serveur."
        )
    redirect = urlsplit(config.redirect_uri)
    if redirect.scheme not in {"https", "http"} or not redirect.hostname:
        raise CalendarConfigurationError("URI de retour OAuth invalide.")
    try:
        loopback = redirect.hostname == "localhost" or ipaddress.ip_address(
            redirect.hostname
        ).is_loopback
    except ValueError:
        loopback = False
    if (
        not loopback
        or redirect.username is not None
        or redirect.password is not None
        or redirect.fragment
        or redirect.path != "/api/calendar/oauth/callback"
        or parse_qs(redirect.query).get("provider") != [provider]
    ):
        raise CalendarConfigurationError(
            "L'URI OAuth doit viser le callback local du fournisseur configuré."
        )
    return config


def _fernet(settings: Settings) -> Fernet:
    if not settings.atlas_oauth_encryption_key:
        raise CalendarConfigurationError(
            "La clé de chiffrement des jetons OAuth doit être configurée."
        )
    try:
        return Fernet(settings.atlas_oauth_encryption_key.encode("ascii"))
    except (ValueError, UnicodeEncodeError) as exc:
        raise CalendarConfigurationError("Clé de chiffrement OAuth invalide.") from exc


def _encrypt(value: str, settings: Settings) -> str:
    return _fernet(settings).encrypt(value.encode("utf-8")).decode("ascii")


def _decrypt(value: str, settings: Settings) -> str:
    try:
        return _fernet(settings).decrypt(value.encode("ascii")).decode("utf-8")
    except (InvalidToken, UnicodeDecodeError, UnicodeEncodeError) as exc:
        raise CalendarServiceError("Impossible de déchiffrer un jeton de calendrier.") from exc


def _b64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


def start_oauth(provider: str, db: Session, settings: Settings) -> str:
    config = _oauth_config(provider, settings)
    fernet = _fernet(settings)
    state = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(64)
    challenge = _b64url(hashlib.sha256(verifier.encode("ascii")).digest())
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    db.execute(delete(CalendarOAuthState).where(CalendarOAuthState.expires_at <= now))
    db.execute(delete(CalendarOAuthState).where(CalendarOAuthState.provider == provider))
    db.add(
        CalendarOAuthState(
            state_hash=hashlib.sha256(state.encode("ascii")).hexdigest(),
            provider=provider,
            verifier_ciphertext=fernet.encrypt(verifier.encode("ascii")).decode("ascii"),
            expires_at=now + timedelta(minutes=10),
        )
    )
    db.commit()
    query = {
        "client_id": config.client_id,
        "redirect_uri": config.redirect_uri,
        "response_type": "code",
        "scope": " ".join(config.scopes),
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    if provider == "google":
        query.update({"access_type": "offline", "prompt": "consent"})
    return f"{config.authorize_endpoint}?{urlencode(query)}"


def connection_status(db: Session, settings: Settings) -> dict[str, object]:
    providers = []
    for provider in ("google", "microsoft"):
        connection = db.execute(
            select(CalendarConnection).where(CalendarConnection.provider == provider)
        ).scalar_one_or_none()
        try:
            _oauth_config(provider, settings)
            _fernet(settings)
            oauth_ready = True
        except CalendarConfigurationError:
            oauth_ready = False
        key_ready = oauth_ready and bool(settings.atlas_oauth_encryption_key)
        token_readable = False
        if connection is not None and key_ready:
            try:
                _decrypt(connection.access_token_ciphertext, settings)
                if connection.refresh_token_ciphertext:
                    _decrypt(connection.refresh_token_ciphertext, settings)
                token_readable = True
            except CalendarServiceError:
                token_readable = False
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        reconnect_required = (
            connection is not None
            and connection.expires_at <= now
            and connection.refresh_token_ciphertext is None
        )
        connected = bool(connection and key_ready and token_readable and not reconnect_required)
        providers.append(
            {
                "provider": provider,
                "configured": key_ready,
                "connected": connected,
                "state": (
                    "connected"
                    if connected
                    else "reconnect_required"
                    if connection is not None
                    else "configuration_required"
                    if not key_ready
                    else "not_connected"
                ),
                "scopes": connection.scopes.split() if connection else [],
            }
        )
    return {"providers": providers}


def prepare_action(
    provider: str,
    operation: str,
    event_id: str | None,
    event_payload: dict[str, object] | None,
    db: Session,
    settings: Settings,
) -> CalendarAction:
    _oauth_config(provider, settings)
    _fernet(settings)
    if not settings.atlas_oauth_encryption_key:
        raise CalendarConfigurationError("La clé de chiffrement OAuth doit être configurée.")
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    db.execute(delete(CalendarAction).where(CalendarAction.expires_at <= now))
    pending_count = db.execute(
        select(CalendarAction.id).where(CalendarAction.status == "pending")
    ).scalars().all()
    if len(pending_count) >= 10:
        raise CalendarServiceError("La limite de dix actions calendrier en attente est atteinte.")
    if db.execute(
        select(CalendarConnection.id).where(CalendarConnection.provider == provider)
    ).scalar_one_or_none() is None:
        raise CalendarServiceError("Connectez d'abord le calendrier.")
    action = CalendarAction(
        id=str(secrets.token_hex(16)),
        provider=provider,
        operation=operation,
        event_id=event_id,
        payload_ciphertext=(
            _encrypt(json.dumps(event_payload, ensure_ascii=False), settings)
            if event_payload is not None
            else None
        ),
        status="pending",
        expires_at=datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(minutes=10),
    )
    db.add(action)
    db.commit()
    db.refresh(action)
    return action


def load_action_payload(action: CalendarAction, settings: Settings) -> dict[str, object] | None:
    if action.payload_ciphertext is None:
        return None
    try:
        payload = json.loads(_decrypt(action.payload_ciphertext, settings))
    except (ValueError, json.JSONDecodeError) as exc:
        raise CalendarServiceError("Détails de l'action calendrier illisibles.") from exc
    if not isinstance(payload, dict):
        raise CalendarServiceError("Détails de l'action calendrier invalides.")
    return payload


async def complete_oauth(
    provider: str,
    code: str,
    state: str,
    db: Session,
    settings: Settings,
    transport: httpx.AsyncBaseTransport | None = None,
) -> None:
    config = _oauth_config(provider, settings)
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    state_hash = hashlib.sha256(state.encode("utf-8")).hexdigest()
    oauth_state = db.get(CalendarOAuthState, state_hash)
    if oauth_state is None or oauth_state.provider != provider:
        raise CalendarServiceError("État OAuth invalide ou déjà utilisé.")
    expires_at = oauth_state.expires_at
    verifier_ciphertext = oauth_state.verifier_ciphertext
    db.delete(oauth_state)
    db.commit()
    if expires_at <= now:
        raise CalendarServiceError("La demande OAuth a expiré; recommencez la connexion.")
    try:
        verifier = _fernet(settings).decrypt(
            verifier_ciphertext.encode("ascii")
        ).decode("ascii")
    except (InvalidToken, UnicodeDecodeError, UnicodeEncodeError) as exc:
        raise CalendarServiceError("État PKCE OAuth illisible.") from exc
    payload = await _request_json(
        "POST",
        config.token_endpoint,
        data={
            "client_id": config.client_id,
            "client_secret": config.client_secret,
            "code": code,
            "code_verifier": verifier,
            "grant_type": "authorization_code",
            "redirect_uri": config.redirect_uri,
        },
        transport=transport,
    )
    _store_tokens(provider, payload, config.scopes, db, settings)


def _store_tokens(
    provider: str,
    payload: dict[str, object],
    scopes: tuple[str, ...],
    db: Session,
    settings: Settings,
) -> CalendarConnection:
    access_token = payload.get("access_token")
    expires_in = payload.get("expires_in")
    refresh_token = payload.get("refresh_token")
    if not isinstance(access_token, str) or not access_token:
        raise CalendarServiceError("La réponse OAuth ne contient pas de jeton d'accès.")
    try:
        lifetime = int(expires_in)
    except (TypeError, ValueError) as exc:
        raise CalendarServiceError("Durée de jeton OAuth invalide.") from exc
    if lifetime < 1 or lifetime > 86_400:
        raise CalendarServiceError("Durée de jeton OAuth hors limites.")
    connection = db.execute(
        select(CalendarConnection).where(CalendarConnection.provider == provider)
    ).scalar_one_or_none()
    if connection is None:
        connection = CalendarConnection(
            provider=provider,
            access_token_ciphertext="",
            refresh_token_ciphertext=None,
            expires_at=datetime.now(timezone.utc).replace(tzinfo=None),
        )
        db.add(connection)
    connection.access_token_ciphertext = _encrypt(access_token, settings)
    if isinstance(refresh_token, str) and refresh_token:
        connection.refresh_token_ciphertext = _encrypt(refresh_token, settings)
    connection.expires_at = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(seconds=lifetime)
    scope_value = payload.get("scope")
    connection.scopes = str(scope_value) if scope_value else " ".join(scopes)
    db.commit()
    db.refresh(connection)
    return connection


async def _request_json(
    method: str,
    url: str,
    *,
    headers: dict[str, str] | None = None,
    params: dict[str, str | int] | None = None,
    json_body: dict[str, object] | None = None,
    data: dict[str, str] | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> dict[str, object]:
    parsed = urlsplit(url)
    if parsed.scheme != "https" or parsed.hostname not in ALLOWED_HOSTS:
        raise CalendarServiceError("Destination de calendrier non autorisée.")
    try:
        async with httpx.AsyncClient(
            timeout=TIMEOUT_SECONDS,
            follow_redirects=False,
            trust_env=False,
            transport=transport,
        ) as client:
            async with client.stream(
                method,
                url,
                headers=headers,
                params=params,
                json=json_body,
                data=data,
            ) as response:
                status_code = response.status_code
                if status_code == 204:
                    return {}
                declared_size = response.headers.get("Content-Length")
                if declared_size:
                    try:
                        if int(declared_size) > MAX_RESPONSE_BYTES:
                            raise CalendarServiceError("Réponse de calendrier trop volumineuse.")
                    except ValueError as exc:
                        raise CalendarServiceError("Taille de réponse invalide.") from exc
                chunks: list[bytes] = []
                total_size = 0
                async for chunk in response.aiter_bytes():
                    total_size += len(chunk)
                    if total_size > MAX_RESPONSE_BYTES:
                        raise CalendarServiceError("Réponse de calendrier trop volumineuse.")
                    chunks.append(chunk)
                raw = b"".join(chunks)
    except httpx.TimeoutException as exc:
        raise CalendarServiceError("Délai dépassé auprès du fournisseur de calendrier.") from exc
    except httpx.RequestError as exc:
        raise CalendarServiceError("Fournisseur de calendrier inaccessible.") from exc
    if not 200 <= status_code < 300:
        raise CalendarServiceError(f"Le fournisseur de calendrier a répondu HTTP {status_code}.")
    try:
        payload = json.loads(raw) if raw else {}
    except (ValueError, UnicodeDecodeError) as exc:
        raise CalendarServiceError("Réponse JSON de calendrier invalide.") from exc
    if not isinstance(payload, dict):
        raise CalendarServiceError("Format de réponse calendrier invalide.")
    return payload


async def _access_token(
    provider: str,
    db: Session,
    settings: Settings,
    transport: httpx.AsyncBaseTransport | None = None,
) -> tuple[str, OAuthConfiguration]:
    config = _oauth_config(provider, settings)
    connection = db.execute(
        select(CalendarConnection).where(CalendarConnection.provider == provider)
    ).scalar_one_or_none()
    if connection is None:
        raise CalendarServiceError("Aucun calendrier n'est connecté.")
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    if connection.expires_at > now + timedelta(seconds=60):
        return _decrypt(connection.access_token_ciphertext, settings), config
    if not connection.refresh_token_ciphertext:
        raise CalendarServiceError("Jeton expiré; reconnectez le calendrier.")
    refresh_token = _decrypt(connection.refresh_token_ciphertext, settings)
    token_payload = await _request_json(
        "POST",
        config.token_endpoint,
        data={
            "client_id": config.client_id,
            "client_secret": config.client_secret,
            "refresh_token": refresh_token,
            "grant_type": "refresh_token",
        },
        transport=transport,
    )
    refreshed = _store_tokens(provider, token_payload, config.scopes, db, settings)
    return _decrypt(refreshed.access_token_ciphertext, settings), config


async def list_events(
    provider: str,
    start_at: datetime,
    end_at: datetime,
    db: Session,
    settings: Settings,
    transport: httpx.AsyncBaseTransport | None = None,
) -> list[dict[str, object]]:
    if start_at.utcoffset() is None or end_at.utcoffset() is None or end_at <= start_at:
        raise CalendarServiceError("Période de consultation invalide.")
    if end_at - start_at > timedelta(days=45):
        raise CalendarServiceError("La période de consultation ne peut pas dépasser 45 jours.")
    access_token, config = await _access_token(provider, db, settings, transport)
    headers = {"Authorization": f"Bearer {access_token}", "Accept": "application/json"}
    if provider == "google":
        result = await _request_json(
            "GET",
            f"{config.api_base}/calendars/primary/events",
            headers=headers,
            params={
                "timeMin": start_at.isoformat(),
                "timeMax": end_at.isoformat(),
                "maxResults": 100,
                "singleEvents": "true",
                "orderBy": "startTime",
            },
            transport=transport,
        )
        items = result.get("items", [])
    else:
        result = await _request_json(
            "GET",
            f"{config.api_base}/me/calendarView",
            headers=headers,
            params={
                "startDateTime": start_at.isoformat(),
                "endDateTime": end_at.isoformat(),
                "$top": 100,
                "$orderby": "start/dateTime",
            },
            transport=transport,
        )
        items = result.get("value", [])
    if not isinstance(items, list):
        raise CalendarServiceError("Liste d'événements invalide.")
    return [item for item in items if isinstance(item, dict)]


def _provider_event(provider: str, event: dict[str, object], idempotency_key: str) -> dict[str, object]:
    summary = str(event["summary"])
    description = str(event.get("description", ""))
    start_at = event["start_at"]
    end_at = event["end_at"]
    zone = str(event["timezone"])
    attendees = event.get("attendees", [])
    if not isinstance(start_at, str) or not isinstance(end_at, str) or not isinstance(attendees, list):
        raise CalendarServiceError("Détails d'événement invalides.")
    if provider == "google":
        payload: dict[str, object] = {
            "summary": summary,
            "description": description,
            "start": {"dateTime": start_at, "timeZone": zone},
            "end": {"dateTime": end_at, "timeZone": zone},
            "attendees": [{"email": email} for email in attendees],
        }
        if idempotency_key:
            payload["id"] = idempotency_key.replace("-", "")[:32]
        return payload
    return {
        "subject": summary,
        "body": {"contentType": "text", "content": description},
        "start": {"dateTime": start_at, "timeZone": zone},
        "end": {"dateTime": end_at, "timeZone": zone},
        "attendees": [
            {"emailAddress": {"address": email}, "type": "required"}
            for email in attendees
        ],
        "transactionId": idempotency_key,
    }


async def perform_action(
    provider: str,
    operation: str,
    event_id: str | None,
    event: dict[str, object] | None,
    action_id: str,
    db: Session,
    settings: Settings,
    transport: httpx.AsyncBaseTransport | None = None,
) -> dict[str, object]:
    access_token, config = await _access_token(provider, db, settings, transport)
    headers = {"Authorization": f"Bearer {access_token}", "Accept": "application/json"}
    encoded_id = quote(event_id or "", safe="")
    if operation == "create":
        if event is None:
            raise CalendarServiceError("Détails d'événement manquants.")
        return await _request_json(
            "POST",
            f"{config.api_base}/calendars/primary/events" if provider == "google" else f"{config.api_base}/me/events",
            headers=headers,
            json_body=_provider_event(provider, event, action_id),
            transport=transport,
        )
    if not event_id:
        raise CalendarServiceError("Identifiant d'événement manquant.")
    if operation == "delete":
        await _request_json(
            "DELETE",
            (
                f"{config.api_base}/calendars/primary/events/{encoded_id}"
                if provider == "google"
                else f"{config.api_base}/me/events/{encoded_id}"
            ),
            headers=headers,
            transport=transport,
        )
        return {"deleted": True, "event_id": event_id}
    if operation == "update":
        if event is None:
            raise CalendarServiceError("Détails d'événement manquants.")
        provider_payload = _provider_event(provider, event, "")
        provider_payload.pop("id" if provider == "google" else "transactionId", None)
        await _request_json(
            "PUT" if provider == "google" else "PATCH",
            (
                f"{config.api_base}/calendars/primary/events/{encoded_id}"
                if provider == "google"
                else f"{config.api_base}/me/events/{encoded_id}"
            ),
            headers=headers,
            json_body=provider_payload,
            transport=transport,
        )
        return {"updated": True, "event_id": event_id}
    raise CalendarServiceError("Opération calendrier inconnue.")
