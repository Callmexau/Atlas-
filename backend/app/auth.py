from __future__ import annotations

import getpass
import hashlib
import hmac
import ipaddress
import secrets
import threading
import time
from dataclasses import dataclass


PASSWORD_HASH_SCHEME = "pbkdf2_sha256"
PASSWORD_HASH_ITERATIONS = 310_000
PASSWORD_MIN_LENGTH = 12
SESSION_TTL_SECONDS = 30 * 60
LOGIN_MAX_FAILURES = 5
LOGIN_LOCK_SECONDS = 15 * 60


class LoginThrottled(RuntimeError):
    def __init__(self, retry_after: int):
        self.retry_after = retry_after
        super().__init__("Trop de tentatives de connexion. Réessayez plus tard.")


class InvalidCredentials(RuntimeError):
    pass


@dataclass(frozen=True)
class AuthSession:
    role: str
    expires_at: float


def hash_password(password: str) -> str:
    if len(password) < PASSWORD_MIN_LENGTH:
        raise ValueError(f"Le mot de passe doit contenir au moins {PASSWORD_MIN_LENGTH} caractères.")
    salt = secrets.token_bytes(16)
    derived = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PASSWORD_HASH_ITERATIONS
    )
    return (
        f"{PASSWORD_HASH_SCHEME}${PASSWORD_HASH_ITERATIONS}"
        f"${salt.hex()}${derived.hex()}"
    )


def _parse_password_hash(encoded: str) -> tuple[int, bytes, bytes] | None:
    try:
        scheme, iterations_text, salt_text, digest_text = encoded.split("$", 3)
        iterations = int(iterations_text)
        salt = bytes.fromhex(salt_text)
        digest = bytes.fromhex(digest_text)
    except (ValueError, TypeError):
        return None
    if (
        scheme != PASSWORD_HASH_SCHEME
        or not 100_000 <= iterations <= 1_000_000
        or len(salt) != 16
        or len(digest) != 32
    ):
        return None
    return iterations, salt, digest


def verify_password(password: str, encoded: str) -> bool:
    parsed = _parse_password_hash(encoded)
    if not parsed:
        return False
    iterations, salt, expected = parsed
    actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return hmac.compare_digest(actual, expected)


def is_valid_password_hash(encoded: str) -> bool:
    return _parse_password_hash(encoded) is not None


def is_loopback_address(address: str | None) -> bool:
    if not address:
        return False
    try:
        return ipaddress.ip_address(address).is_loopback
    except ValueError:
        return False


class SessionManager:
    def __init__(self, password_hash: str, session_ttl: int = SESSION_TTL_SECONDS):
        self.password_hash = password_hash
        self.session_ttl = session_ttl
        self._sessions: dict[str, AuthSession] = {}
        self._failures: dict[str, tuple[int, float]] = {}
        self._lock = threading.Lock()

    @property
    def configured(self) -> bool:
        return is_valid_password_hash(self.password_hash)

    def login(self, password: str, client_address: str) -> str:
        if not self.configured:
            raise RuntimeError("L’authentification doit être configurée côté serveur.")
        now = time.monotonic()
        with self._lock:
            attempts, blocked_until = self._failures.get(client_address, (0, 0))
            if blocked_until > now:
                raise LoginThrottled(max(1, int(blocked_until - now)))
            if not verify_password(password, self.password_hash):
                attempts += 1
                if attempts >= LOGIN_MAX_FAILURES:
                    self._failures[client_address] = (
                        0,
                        now + LOGIN_LOCK_SECONDS,
                    )
                    raise LoginThrottled(LOGIN_LOCK_SECONDS)
                self._failures[client_address] = (attempts, 0)
                raise InvalidCredentials("Identifiants invalides.")
            self._failures.pop(client_address, None)
            session_id = secrets.token_urlsafe(32)
            self._sessions[session_id] = AuthSession(
                role="owner",
                expires_at=now + self.session_ttl,
            )
            return session_id

    def get_session(self, session_id: str | None) -> AuthSession | None:
        if not session_id:
            return None
        now = time.monotonic()
        with self._lock:
            session = self._sessions.get(session_id)
            if session and session.expires_at <= now:
                self._sessions.pop(session_id, None)
                return None
            return session

    def revoke(self, session_id: str | None) -> None:
        if session_id:
            with self._lock:
                self._sessions.pop(session_id, None)

    def revoke_all(self) -> int:
        with self._lock:
            revoked_count = len(self._sessions)
            self._sessions.clear()
            return revoked_count


def main() -> None:
    password = getpass.getpass("Mot de passe propriétaire (12 caractères minimum) : ")
    confirmation = getpass.getpass("Confirmez le mot de passe : ")
    if not hmac.compare_digest(password, confirmation):
        raise SystemExit("Les mots de passe ne correspondent pas.")
    try:
        print(hash_password(password))
    except ValueError as exc:
        raise SystemExit(str(exc)) from exc


if __name__ == "__main__":
    main()
