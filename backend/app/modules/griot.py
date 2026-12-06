from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models import EvaluationRecord, GriotMemoryAudit, GriotMemoryItem
from ..sentinel import OperationCategory, sentinel


class GriotPermissionError(PermissionError):
    pass


class DuplicateMemoryError(ValueError):
    pass


def _authorize(actor: str, write: bool = False) -> None:
    if actor not in {"user", "core"}:
        raise GriotPermissionError("Cet acteur n’est pas autorisé à accéder à G.R.I.O.T.")
    if write and actor == "core":
        raise GriotPermissionError("Le CORE doit obtenir une validation utilisateur avant d’écrire.")


def _normalize(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip().casefold()


def _fingerprint(category: str, key: str, content: str) -> str:
    normalized = "\0".join(
        (_normalize(category), _normalize(key), _normalize(content))
    )
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def _utc_naive(value: datetime | None) -> datetime | None:
    if value and value.tzinfo:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def _audit(
    db: Session,
    item_id: str,
    actor: str,
    action: str,
    changed_fields: list[str] | None = None,
) -> None:
    db.add(
        GriotMemoryAudit(
            memory_id=item_id,
            actor=actor,
            action=action,
            details=json.dumps({"changed_fields": changed_fields or []}),
        )
    )


def _conflicts(db: Session, item: GriotMemoryItem) -> list[str]:
    candidates = db.execute(
        select(GriotMemoryItem).where(
            GriotMemoryItem.category == item.category,
            GriotMemoryItem.status == "active",
            GriotMemoryItem.id != item.id,
        )
    ).scalars()
    return [
        other.id
        for other in candidates
        if _normalize(other.key) == _normalize(item.key)
        and _normalize(other.content) != _normalize(item.content)
    ]


def serialize_memory(db: Session, item: GriotMemoryItem) -> dict[str, Any]:
    return {
        "id": item.id,
        "category": item.category,
        "key": item.key,
        "content": item.content,
        "classification": item.classification,
        "provenance": json.loads(item.provenance),
        "confidence": item.confidence,
        "sensitivity": item.sensitivity,
        "status": item.status,
        "conflict_ids": _conflicts(db, item),
        "created_by": item.created_by,
        "created_at": item.created_at,
        "updated_at": item.updated_at,
        "expires_at": item.expires_at,
        "is_expired": bool(
            item.expires_at
            and _utc_naive(item.expires_at) <= datetime.now(timezone.utc).replace(tzinfo=None)
        ),
    }


def list_memories(
    db: Session,
    actor: str = "user",
    search: str | None = None,
    category: str | None = None,
) -> list[dict[str, Any]]:
    _authorize(actor)
    statement = select(GriotMemoryItem).where(GriotMemoryItem.status == "active")
    if category:
        statement = statement.where(GriotMemoryItem.category == category)
    rows = db.execute(statement.order_by(GriotMemoryItem.created_at.desc())).scalars().all()
    normalized_search = _normalize(search) if search else ""
    if normalized_search:
        rows = [
            row
            for row in rows
            if normalized_search in _normalize(row.key)
            or normalized_search in _normalize(row.content)
        ]
    return [serialize_memory(db, row) for row in rows]


def create_memory(db: Session, values: dict[str, Any], actor: str = "user") -> dict[str, Any]:
    sentinel.authorize_or_raise(OperationCategory.LOCAL_MUTATION, actor=actor)
    _authorize(actor, write=True)
    category = values["category"]
    key = values["key"].strip()
    content = values["content"].strip()
    fingerprint = _fingerprint(category, key, content)
    duplicate = db.execute(
        select(GriotMemoryItem).where(
            GriotMemoryItem.fingerprint == fingerprint,
            GriotMemoryItem.status == "active",
        )
    ).scalar_one_or_none()
    if duplicate:
        raise DuplicateMemoryError("Une mémoire identique est déjà enregistrée.")
    if values.get("sensitivity", "normal") == "sensitive":
        raise ValueError("Le stockage sensible est désactivé tant qu’un chiffrement au repos n’est pas configuré.")

    provenance = [
        entry.model_dump(mode="json") if hasattr(entry, "model_dump") else entry
        for entry in values.get("provenance", [])
    ]
    item = GriotMemoryItem(
        category=category,
        key=key,
        content=content,
        classification=values.get("classification", "unknown"),
        provenance=json.dumps(
            provenance,
            ensure_ascii=False,
            default=lambda value: value.isoformat() if isinstance(value, datetime) else str(value),
        ),
        confidence=values.get("confidence"),
        sensitivity="normal",
        fingerprint=fingerprint,
        created_by=actor,
        expires_at=_utc_naive(values.get("expires_at")),
    )
    db.add(item)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise DuplicateMemoryError("Une mémoire identique est déjà enregistrée.") from exc
    _audit(db, item.id, actor, "created", ["category", "key", "content", "provenance"])
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise DuplicateMemoryError("Une mémoire identique est déjà enregistrée.") from exc
    db.refresh(item)
    return serialize_memory(db, item)


def update_memory(
    db: Session,
    item_id: str,
    values: dict[str, Any],
    actor: str = "user",
) -> dict[str, Any]:
    sentinel.authorize_or_raise(OperationCategory.LOCAL_MUTATION, actor=actor)
    _authorize(actor, write=True)
    item = db.get(GriotMemoryItem, item_id)
    if not item or item.status != "active":
        raise LookupError("Mémoire introuvable.")
    if values.get("sensitivity") == "sensitive":
        raise ValueError("Le stockage sensible est désactivé tant qu’un chiffrement au repos n’est pas configuré.")

    for field in ("category", "key", "content", "classification", "confidence", "expires_at"):
        if field in values:
            value = values[field]
            if field in {"category", "key", "content", "classification"} and value is None:
                continue
            if field == "expires_at":
                value = _utc_naive(value)
            setattr(item, field, value.strip() if field in {"key", "content"} else value)
    if "provenance" in values:
        item.provenance = json.dumps(
            values["provenance"] or [],
            ensure_ascii=False,
            default=lambda value: value.isoformat() if isinstance(value, datetime) else str(value),
        )
    item.fingerprint = _fingerprint(item.category, item.key, item.content)
    duplicate = db.execute(
        select(GriotMemoryItem).where(
            GriotMemoryItem.fingerprint == item.fingerprint,
            GriotMemoryItem.id != item.id,
            GriotMemoryItem.status == "active",
        )
    ).scalar_one_or_none()
    if duplicate:
        db.rollback()
        raise DuplicateMemoryError("La correction correspond à une mémoire déjà enregistrée.")
    _audit(db, item.id, actor, "updated", list(values))
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise DuplicateMemoryError("La correction correspond à une mémoire déjà enregistrée.") from exc
    db.refresh(item)
    return serialize_memory(db, item)


def delete_memory(db: Session, item_id: str, actor: str = "user") -> None:
    sentinel.authorize_or_raise(OperationCategory.LOCAL_MUTATION, actor=actor)
    _authorize(actor, write=True)
    item = db.get(GriotMemoryItem, item_id)
    if not item or item.status != "active":
        raise LookupError("Mémoire introuvable.")
    _audit(db, item.id, actor, "deleted")
    db.delete(item)
    db.commit()


def record_evaluation(
    db: Session,
    run_id: str,
    result_status: str,
    elapsed_ms: int | None,
    model_calls: int | None = None,
    evidence_count: int | None = None,
    cost_usd: float | None = None,
) -> EvaluationRecord:
    record = EvaluationRecord(
        run_id=run_id,
        result_status=result_status,
        elapsed_ms=elapsed_ms,
        model_calls=model_calls,
        evidence_count=evidence_count,
        cost_usd=cost_usd,
        quality_scores=None,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


def serialize_evaluation(record: EvaluationRecord) -> dict[str, Any]:
    return {
        "id": record.id,
        "run_id": record.run_id,
        "result_status": record.result_status,
        "elapsed_ms": record.elapsed_ms,
        "model_calls": record.model_calls,
        "evidence_count": record.evidence_count,
        "cost_usd": record.cost_usd,
        "quality_scores": json.loads(record.quality_scores) if record.quality_scores else None,
        "created_at": record.created_at,
    }
