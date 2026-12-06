import hashlib
import html
import re
import threading
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

import httpx

from ..config import Settings, get_settings


class EmailDeliveryError(RuntimeError):
    pass


@dataclass(frozen=True)
class RenderedEmail:
    subject: str
    text: str
    html: str


class ResendEmailService:
    API_URL = "https://api.resend.com/emails"
    TEMPLATES = {
        "security_alert",
        "password_reset",
        "important_notification",
        "periodic_report",
        "world_scout_alert",
    }
    EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

    def __init__(
        self,
        settings: Settings | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self._transport = transport
        self._lock = threading.Lock()
        self._recent: dict[str, tuple[float, str | None]] = {}

    @property
    def configured(self) -> bool:
        return (
            self.settings.resend_enabled
            and bool(self.settings.resend_api_key)
            and bool(self._sender_address())
        )

    def _sender_address(self) -> str:
        sender = self.settings.resend_from_email.strip()
        if "\r" in sender or "\n" in sender:
            return ""
        address = sender.rsplit("<", 1)[-1].rstrip(">").strip()
        return address if self.EMAIL_PATTERN.fullmatch(address) else ""

    @classmethod
    def _validate_address(cls, address: str, name: str) -> str:
        address = address.strip()
        if (
            "\r" in address
            or "\n" in address
            or not cls.EMAIL_PATTERN.fullmatch(address)
        ):
            raise EmailDeliveryError(f"Adresse {name} invalide.")
        return address

    @staticmethod
    def _bounded_text(value: Any, label: str, maximum: int) -> str:
        if not isinstance(value, str) or not value.strip() or len(value) > maximum:
            raise EmailDeliveryError(f"Contenu {label} invalide.")
        return value.strip()

    @classmethod
    def render(cls, template: str, context: dict[str, Any]) -> RenderedEmail:
        if template not in cls.TEMPLATES:
            raise EmailDeliveryError("Modèle d’e-mail inconnu.")
        title = cls._bounded_text(
            context.get("title", "Notification A.T.L.A.S."),
            "titre",
            200,
        )
        if template == "password_reset":
            reset_url = cls._bounded_text(context.get("reset_url"), "lien", 2048)
            parsed_url = urlparse(reset_url)
            if parsed_url.scheme not in ("https", "http") or not parsed_url.netloc:
                raise EmailDeliveryError("Lien de réinitialisation invalide.")
            expiry = cls._bounded_text(
                context.get("expires_in", "durée limitée"),
                "expiration",
                100,
            )
            text = (
                "Utilisez ce lien pour réinitialiser votre mot de passe: "
                f"{reset_url}\nIl expire dans {expiry}."
            )
            safe_url = html.escape(reset_url, quote=True)
            body_html = (
                f'<p><a href="{safe_url}">Réinitialiser le mot de passe</a></p>'
                f"<p>Ce lien expire dans {html.escape(expiry)}.</p>"
            )
            subject = "Réinitialisation du mot de passe A.T.L.A.S."
        else:
            message = cls._bounded_text(
                context.get("message"),
                "message",
                10000,
            )
            text = message
            body_html = "<p>" + html.escape(message).replace("\n", "<br>") + "</p>"
            subjects = {
                "security_alert": "Alerte de sécurité A.T.L.A.S.",
                "important_notification": title,
                "periodic_report": title,
                "world_scout_alert": "Alerte World Scout",
            }
            subject = subjects[template]
        rendered_html = (
            "<!doctype html><html><body>"
            f"<h1>{html.escape(title)}</h1>{body_html}"
            "</body></html>"
        )
        return RenderedEmail(subject=subject, text=text, html=rendered_html)

    def _reserve(self, dedupe_key: str) -> tuple[bool, str]:
        now = time.monotonic()
        lifetime = self.settings.resend_dedupe_window_seconds
        with self._lock:
            self._recent = {
                key: value
                for key, value in self._recent.items()
                if now - value[0] < lifetime
            }
            if dedupe_key in self._recent:
                return False, self._recent[dedupe_key][1] or ""
            self._recent[dedupe_key] = (now, None)
            return True, ""

    def _release(self, dedupe_key: str) -> None:
        with self._lock:
            self._recent.pop(dedupe_key, None)

    async def send(
        self,
        recipient: str,
        template: str,
        context: dict[str, Any],
        idempotency_key: str | None = None,
    ) -> dict[str, Any]:
        if not self.settings.resend_enabled:
            raise EmailDeliveryError("Envoi d’e-mails désactivé par configuration.")
        if not self.configured:
            raise EmailDeliveryError(
                "Configuration Resend requise: clé API ou adresse expéditrice absente."
            )
        recipient = self._validate_address(recipient, "destinataire")
        rendered = self.render(template, context)
        identity = idempotency_key.strip() if idempotency_key else ""
        if identity and len(identity) > 200:
            raise EmailDeliveryError("Clé d’idempotence trop longue.")
        dedupe_material = identity or "\0".join(
            (recipient.lower(), template, rendered.subject, rendered.text)
        )
        digest = hashlib.sha256(dedupe_material.encode("utf-8")).hexdigest()
        reserved, previous_id = self._reserve(digest)
        if not reserved:
            return {
                "status": "duplicate_suppressed",
                "message_id": previous_id or None,
            }
        try:
            async with httpx.AsyncClient(
                timeout=20,
                transport=self._transport,
            ) as client:
                response = await client.post(
                    self.API_URL,
                    headers={
                        "Authorization": f"Bearer {self.settings.resend_api_key}",
                        "Idempotency-Key": digest,
                    },
                    json={
                        "from": self.settings.resend_from_email,
                        "to": [recipient],
                        "subject": rendered.subject,
                        "text": rendered.text,
                        "html": rendered.html,
                    },
                )
        except httpx.TimeoutException as exc:
            self._release(digest)
            raise EmailDeliveryError("Délai dépassé lors de l’envoi Resend.") from exc
        except httpx.RequestError as exc:
            self._release(digest)
            raise EmailDeliveryError(
                f"Impossible de joindre Resend ({type(exc).__name__})."
            ) from exc
        if response.status_code >= 400:
            self._release(digest)
            if response.status_code in (401, 403):
                detail = "Clé API Resend rejetée."
            elif response.status_code == 429:
                detail = "Quota ou limite de débit Resend atteint."
            else:
                detail = f"Envoi Resend refusé (HTTP {response.status_code})."
            raise EmailDeliveryError(detail)
        try:
            payload = response.json()
            message_id = payload["id"]
            if not isinstance(message_id, str) or not message_id:
                raise ValueError("Missing id")
        except (ValueError, KeyError, TypeError) as exc:
            self._release(digest)
            raise EmailDeliveryError("Réponse Resend invalide.") from exc
        with self._lock:
            self._recent[digest] = (time.monotonic(), message_id)
        return {"status": "sent", "message_id": message_id}


resend_email_service = ResendEmailService()
