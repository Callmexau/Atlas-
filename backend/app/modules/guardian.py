from __future__ import annotations

import time
from collections import deque
import hashlib
from threading import RLock
from typing import Any

from ..sentinel import AuthorizationDecision, sentinel


class IdempotencyRegistry:
    """Reject repeated mutation keys while preserving a bounded in-memory record."""

    def __init__(self, ttl_seconds: float = 300.0) -> None:
        self._ttl = ttl_seconds
        self._lock = RLock()
        self._records: dict[str, tuple[float, str]] = {}

    def check(self, key: str, payload: str) -> bool:
        normalized_key = key.strip()
        if not normalized_key:
            return False
        fingerprint = hashlib.sha256(payload.encode("utf-8")).hexdigest()
        now = time.monotonic()
        with self._lock:
            expired = [
                existing
                for existing, (expires_at, _) in self._records.items()
                if expires_at <= now
            ]
            for existing in expired:
                self._records.pop(existing, None)
            existing = self._records.get(normalized_key)
            if existing is not None:
                return False
            self._records[normalized_key] = (now + self._ttl, fingerprint)
            return True

    def clear(self) -> None:
        with self._lock:
            self._records.clear()


class Guardian:
    """Independent anomaly monitor for Sentinel decisions and security-sensitive events."""

    def __init__(self, threshold: int = 5, window_seconds: float = 60.0) -> None:
        self._lock = RLock()
        self._threshold = threshold
        self._window_seconds = window_seconds
        self._denials: deque[tuple[float, str, str]] = deque()
        self._events: deque[dict[str, Any]] = deque(maxlen=200)
        self._critical_suspension = False
        self._qualified_critical = False

    def observe_decision(self, decision: AuthorizationDecision) -> None:
        outcome = "allowed" if decision.allowed else "denied"
        now = time.monotonic()
        with self._lock:
            self._events.append(
                {
                    "timestamp": now,
                    "actor": decision.actor,
                    "category": decision.category.value,
                    "outcome": outcome,
                    "reason": decision.reason,
                }
            )
            if decision.allowed:
                return
            self._denials.append((now, decision.actor, decision.category.value))
            cutoff = now - self._window_seconds
            while self._denials and self._denials[0][0] < cutoff:
                self._denials.popleft()
            if len(self._denials) >= self._threshold:
                self._critical_suspension = True
                self._qualified_critical = True
                sentinel.set_emergency_stop(True)

    def observe_event(self, category: str, actor: str, detail: str, critical: bool = False) -> None:
        now = time.monotonic()
        with self._lock:
            self._events.append(
                {
                    "timestamp": now,
                    "actor": actor,
                    "category": category,
                    "outcome": "anomaly",
                    "reason": detail,
                    "critical": critical,
                }
            )
            if critical:
                self._critical_suspension = True
                self._qualified_critical = True
                sentinel.set_emergency_stop(True)

    def status(self) -> dict[str, Any]:
        now = time.monotonic()
        with self._lock:
            cutoff = now - self._window_seconds
            recent_denials = sum(
                1 for timestamp, _, _ in self._denials if timestamp >= cutoff
            )
            events = [
                {
                    key: value
                    for key, value in event.items()
                    if key != "timestamp"
                }
                for event in list(self._events)[-20:]
            ]
            return {
                "enabled": True,
                "independent_from_core": True,
                "critical_suspension": self._critical_suspension,
                "qualified_critical": self._qualified_critical,
                "recent_denials": recent_denials,
                "threshold": self._threshold,
                "window_seconds": self._window_seconds,
                "events": events,
            }

    def reset_after_owner_validation(self) -> None:
        with self._lock:
            self._critical_suspension = False
            self._qualified_critical = False
            self._denials.clear()
        sentinel.set_emergency_stop(False)


guardian = Guardian()
idempotency_registry = IdempotencyRegistry()
