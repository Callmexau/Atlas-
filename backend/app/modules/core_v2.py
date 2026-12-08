from __future__ import annotations

import json
import unicodedata
import uuid
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    AtlasCapability,
    AtlasDevice,
    AtlasDeviceSession,
    AtlasTask,
    AtlasTaskStep,
    AtlasUnifiedMemory,
)
from ..sentinel import OperationCategory, sentinel


router = APIRouter(prefix="/api/v2", tags=["A.T.L.A.S. V2"])


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    request: str = Field(min_length=1, max_length=10000)
    operation_id: str | None = Field(default=None, max_length=128)
    device_id: str | None = Field(default=None, max_length=36)


class TaskStepUpdate(BaseModel):
    state: Literal["pending", "running", "completed", "failed", "cancelled"]
    result: str = Field(default="", max_length=10000)
    error: str = Field(default="", max_length=5000)


class UnifiedMemoryCreate(BaseModel):
    domain: Literal["conversation", "personal", "project", "knowledge", "preference", "action", "learned"]
    category: str = Field(min_length=1, max_length=40)
    key: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1, max_length=10000)
    classification: Literal["fact", "declaration", "hypothesis", "opinion", "unknown"] = "unknown"
    provenance: list[dict] = Field(default_factory=list, max_length=20)
    sensitivity: Literal["normal", "sensitive"] = "normal"
    expires_at: datetime | None = None


class DeviceRegister(BaseModel):
    device_id: str = Field(min_length=8, max_length=36)
    name: str = Field(min_length=1, max_length=120)
    device_type: Literal["browser", "desktop", "mobile", "agent", "unknown"] = "unknown"


CAPABILITY_SEEDS = (
    {
        "id": "core.chat",
        "description": "Conversation persistante et routage central",
        "owner_module": "CORE",
        "status": "operational",
        "dependencies": ["fastapi", "sqlite", "ai_router"],
        "permissions": ["owner_session"],
        "known_limits": ["20 derniers messages repris au contexte", "dépendance fournisseur"],
        "result": "Présent et couvert par les tests backend",
    },
    {
        "id": "memory.griot",
        "description": "Mémoire sourcée, corrective et persistante",
        "owner_module": "G.R.I.O.T.",
        "status": "operational",
        "dependencies": ["sqlite"],
        "permissions": ["owner_session", "memory_write"],
        "known_limits": ["pas de chiffrement au repos", "pas de synchronisation multiappareil"],
        "result": "Migration, CRUD et profils testés",
    },
    {
        "id": "games.local",
        "description": "Échecs, dames, puissance 4 et morpion",
        "owner_module": "GAMES",
        "status": "operational",
        "dependencies": ["python-chess", "sqlite"],
        "permissions": ["owner_session"],
        "known_limits": ["Stockfish dépendant du chemin configuré"],
        "result": "Suite backend jeux réussie",
    },
    {
        "id": "desktop.windows",
        "description": "Découverte et contrôle limité du bureau Windows",
        "owner_module": "DESKTOP",
        "status": "partial",
        "dependencies": ["windows", "desktop_permissions"],
        "permissions": ["owner_session", "folder_permission", "application_permission"],
        "known_limits": ["aucune commande shell arbitraire", "actions limitées à Windows"],
        "result": "Tests unitaires présents; essai matériel non complet",
    },
    {
        "id": "voice.multimodal",
        "description": "Reconnaissance vocale et synthèse navigateur/cloud",
        "owner_module": "VOICE",
        "status": "partial",
        "dependencies": ["microphone", "browser_speech_api", "configured_cloud_tts"],
        "permissions": ["owner_session", "microphone"],
        "known_limits": ["moteurs locaux absents", "TTS matériel non validé"],
        "result": "Implémenté; essais physiques incomplets",
    },
    {
        "id": "perception.images",
        "description": "Analyse d’images JPEG, PNG et WebP",
        "owner_module": "PERCEPTION",
        "status": "partial",
        "dependencies": ["gemini", "image_limit_6_mib"],
        "permissions": ["owner_session"],
        "known_limits": ["PDF, DOCX et vidéo absents", "Gemini requis"],
        "result": "Tests substituts présents",
    },
    {
        "id": "translation.text",
        "description": "Traduction de texte brut",
        "owner_module": "TRANSLATE",
        "status": "operational",
        "dependencies": ["ai_router"],
        "permissions": ["owner_session"],
        "known_limits": ["PDF/DOCX absents", "pas de voix bilingue"],
        "result": "Tests backend présents",
    },
    {
        "id": "council.analysis",
        "description": "Conseil consultatif multi-rôles",
        "owner_module": "COUNCIL",
        "status": "partial",
        "dependencies": ["configured_ai_provider"],
        "permissions": ["owner_session"],
        "known_limits": ["rôles sans outils", "fournisseur externe requis"],
        "result": "Tests substituts présents",
    },
    {
        "id": "knowledge.public",
        "description": "Recherche publique sourcée avec opt-in",
        "owner_module": "KNOWLEDGE",
        "status": "partial",
        "dependencies": ["internet", "configured_knowledge_sources"],
        "permissions": ["owner_session", "explicit_public_source_permission"],
        "known_limits": ["pas de vérification indépendante garantie", "services tiers nécessaires"],
        "result": "Code et tests présents; aucun appel tiers live dans cet audit",
    },
    {
        "id": "security.sentinel",
        "description": "Contrôle central des opérations et arrêt d’urgence",
        "owner_module": "SENTINEL",
        "status": "operational",
        "dependencies": ["sqlite", "sentinel_state"],
        "permissions": ["owner_session_for_control"],
        "known_limits": ["GUARDIAN reste dans le processus"],
        "result": "Tests persistance et arrêt réussis",
    },
)


def utc_naive() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _json(value: object) -> str:
    return json.dumps(value, ensure_ascii=False)


def ensure_capabilities(db: Session) -> list[AtlasCapability]:
    rows = {row.id: row for row in db.execute(select(AtlasCapability)).scalars().all()}
    now = utc_naive()
    for seed in CAPABILITY_SEEDS:
        row = rows.get(seed["id"])
        if row is None:
            row = AtlasCapability(
                id=seed["id"],
                description=seed["description"],
                owner_module=seed["owner_module"],
                status=seed["status"],
                dependencies=_json(seed["dependencies"]),
                permissions=_json(seed["permissions"]),
                known_limits=_json(seed["known_limits"]),
                last_verification_result=seed["result"],
                last_verified_at=now,
            )
            db.add(row)
        else:
            row.description = seed["description"]
            row.owner_module = seed["owner_module"]
            row.dependencies = _json(seed["dependencies"])
            row.permissions = _json(seed["permissions"])
            row.known_limits = _json(seed["known_limits"])
            row.last_verification_result = seed["result"]
            row.last_verified_at = now
    db.commit()
    return db.execute(select(AtlasCapability).order_by(AtlasCapability.id)).scalars().all()


def serialize_capability(row: AtlasCapability) -> dict:
    return {
        "id": row.id,
        "description": row.description,
        "module_owner": row.owner_module,
        "status": row.status,
        "dependencies": json.loads(row.dependencies),
        "permissions": json.loads(row.permissions),
        "known_limits": json.loads(row.known_limits),
        "last_verified_at": row.last_verified_at,
        "last_verification_result": row.last_verification_result,
    }


def normalize(value: str) -> str:
    folded = unicodedata.normalize("NFKD", value.casefold())
    return "".join(character for character in folded if not unicodedata.combining(character))


def decompose_request(request: str) -> list[dict[str, str]]:
    text = normalize(request)
    steps: list[dict[str, str]] = []
    if any(term in text for term in ("bureau", "fichier", "application", "fermer", "ouvrir")):
        steps.append({"module": "DESKTOP", "capability_id": "desktop.windows"})
    if any(term in text for term in ("jeu", "echecs", "dames", "morpion", "puissance")):
        steps.append({"module": "GAMES", "capability_id": "games.local"})
    if any(term in text for term in ("memoire", "souviens", "projet", "preference")):
        steps.append({"module": "G.R.I.O.T.", "capability_id": "memory.griot"})
    if any(term in text for term in ("recherche", "source", "internet", "actualité")):
        steps.append({"module": "KNOWLEDGE", "capability_id": "knowledge.public"})
    if any(term in text for term in ("traduire", "traduction", "translate")):
        steps.append({"module": "TRANSLATE", "capability_id": "translation.text"})
    if any(term in text for term in ("voix", "microphone", "synthese")):
        steps.append({"module": "VOICE", "capability_id": "voice.multimodal"})
    if not steps:
        steps.append({"module": "CORE", "capability_id": "core.chat"})
    return steps


def serialize_task(task: AtlasTask, steps: list[AtlasTaskStep]) -> dict:
    return {
        "id": task.id,
        "operation_id": task.operation_id,
        "title": task.title,
        "request": task.request,
        "state": task.state,
        "plan": json.loads(task.plan),
        "result": task.result,
        "error": task.error,
        "approval_required": task.approval_required,
        "approved_at": task.approved_at,
        "approved_by": task.approved_by,
        "device_id": task.device_id,
        "created_at": task.created_at,
        "updated_at": task.updated_at,
        "steps": [
            {
                "id": step.id,
                "order": step.step_order,
                "module": step.module,
                "capability_id": step.capability_id,
                "state": step.state,
                "result": step.result,
                "error": step.error,
                "started_at": step.started_at,
                "completed_at": step.completed_at,
            }
            for step in sorted(steps, key=lambda item: item.step_order)
        ],
    }


@router.get("/core/status")
def core_status(db: Session = Depends(get_db)):
    capabilities = ensure_capabilities(db)
    active_tasks = db.execute(select(AtlasTask).where(AtlasTask.state.in_(("planned", "running", "awaiting_approval")))).scalars().all()
    devices = db.execute(select(AtlasDevice).where(AtlasDevice.status == "active")).scalars().all()
    sessions = db.execute(select(AtlasDeviceSession).where(AtlasDeviceSession.revoked.is_(False))).scalars().all()
    return {
        "version": "2.1-foundation",
        "identity": "A.T.L.A.S.",
        "independent_core": False,
        "capability_count": len(capabilities),
        "active_task_count": len(active_tasks),
        "active_device_count": len(devices),
        "active_session_count": len(sessions),
        "emergency_stop": sentinel.emergency_stop,
    }


@router.get("/capabilities")
def list_capabilities(db: Session = Depends(get_db)):
    return [serialize_capability(row) for row in ensure_capabilities(db)]


@router.post("/tasks", status_code=201)
def create_task(payload: TaskCreate, db: Session = Depends(get_db)):
    operation_id = payload.operation_id or str(uuid.uuid4())
    existing = db.execute(select(AtlasTask).where(AtlasTask.operation_id == operation_id)).scalar_one_or_none()
    if existing:
        steps = db.execute(select(AtlasTaskStep).where(AtlasTaskStep.task_id == existing.id)).scalars().all()
        return serialize_task(existing, list(steps))
    plan = decompose_request(payload.request)
    sensitive = any(
        term in normalize(payload.request)
        for term in ("ouvrir", "ouvre", "fermer", "ferme", "supprimer", "supprime", "envoyer", "envoie", "payer", "paie", "publier", "publie", "installer", "installe")
    )
    task = AtlasTask(
        operation_id=operation_id,
        title=payload.title,
        request=payload.request,
        state="awaiting_approval" if sensitive else "planned",
        plan=_json(plan),
        approval_required=sensitive,
        device_id=payload.device_id,
    )
    db.add(task)
    db.flush()
    for index, item in enumerate(plan):
        db.add(
            AtlasTaskStep(
                task_id=task.id,
                step_order=index,
                module=item["module"],
                capability_id=item["capability_id"],
                state="pending",
                idempotency_key=f"{operation_id}:{index}",
            )
        )
    db.commit()
    db.refresh(task)
    steps = db.execute(select(AtlasTaskStep).where(AtlasTaskStep.task_id == task.id)).scalars().all()
    return serialize_task(task, list(steps))


@router.get("/tasks")
def list_tasks(db: Session = Depends(get_db)):
    tasks = db.execute(select(AtlasTask).order_by(AtlasTask.created_at.desc())).scalars().all()
    result = []
    for task in tasks:
        steps = db.execute(select(AtlasTaskStep).where(AtlasTaskStep.task_id == task.id)).scalars().all()
        result.append(serialize_task(task, list(steps)))
    return result


@router.post("/tasks/{task_id}/approve")
def approve_task(task_id: str, request: Request, db: Session = Depends(get_db)):
    task = db.get(AtlasTask, task_id)
    if task is None:
        raise HTTPException(404, "Tâche introuvable.")
    if not task.approval_required:
        return serialize_task(task, db.execute(select(AtlasTaskStep).where(AtlasTaskStep.task_id == task.id)).scalars().all())
    task.state = "planned"
    task.approved_at = utc_naive()
    task.approved_by = getattr(request.state, "auth_role", "owner")
    db.commit()
    db.refresh(task)
    return serialize_task(task, db.execute(select(AtlasTaskStep).where(AtlasTaskStep.task_id == task.id)).scalars().all())


@router.post("/tasks/{task_id}/resume")
def resume_task(task_id: str, db: Session = Depends(get_db)):
    task = db.get(AtlasTask, task_id)
    if task is None:
        raise HTTPException(404, "Tâche introuvable.")
    if task.approval_required and task.approved_at is None:
        raise HTTPException(409, "Cette tâche attend une approbation humaine.")
    task.state = "planned"
    db.commit()
    db.refresh(task)
    steps = db.execute(select(AtlasTaskStep).where(AtlasTaskStep.task_id == task.id)).scalars().all()
    return serialize_task(task, list(steps))


@router.patch("/tasks/{task_id}/steps/{step_id}")
def update_task_step(task_id: str, step_id: str, payload: TaskStepUpdate, db: Session = Depends(get_db)):
    task = db.get(AtlasTask, task_id)
    if task is None:
        raise HTTPException(404, "Tâche introuvable.")
    if task.approval_required and task.approved_at is None:
        raise HTTPException(409, "Validation humaine requise avant toute étape.")
    step = db.get(AtlasTaskStep, step_id)
    if step is None or step.task_id != task.id:
        raise HTTPException(404, "Étape introuvable.")
    now = utc_naive()
    step.state = payload.state
    step.result = payload.result
    step.error = payload.error
    if payload.state == "running" and step.started_at is None:
        step.started_at = now
    if payload.state in {"completed", "failed", "cancelled"}:
        step.completed_at = now
    steps = db.execute(select(AtlasTaskStep).where(AtlasTaskStep.task_id == task.id).order_by(AtlasTaskStep.step_order)).scalars().all()
    if payload.state == "failed":
        task.state = "failed"
        task.error = payload.error
    elif payload.state == "cancelled":
        task.state = "cancelled"
    elif all(item.state == "completed" for item in steps):
        task.state = "completed"
        task.result = "\n".join(item.result for item in steps if item.result)
    elif any(item.state == "running" for item in steps):
        task.state = "running"
    db.commit()
    db.refresh(task)
    return serialize_task(task, list(steps))


@router.post("/devices/register")
def register_device(payload: DeviceRegister, db: Session = Depends(get_db)):
    row = db.get(AtlasDevice, payload.device_id)
    if row is None:
        row = AtlasDevice(
            id=payload.device_id,
            name=payload.name,
            device_type=payload.device_type,
        )
        db.add(row)
    else:
        row.name = payload.name
        row.device_type = payload.device_type
        row.status = "active"
        row.last_seen_at = utc_naive()
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "name": row.name,
        "device_type": row.device_type,
        "status": row.status,
        "last_seen_at": row.last_seen_at,
        "created_at": row.created_at,
    }


@router.get("/devices")
def list_devices(db: Session = Depends(get_db)):
    rows = db.execute(select(AtlasDevice).order_by(AtlasDevice.last_seen_at.desc())).scalars().all()
    return [
        {
            "id": row.id,
            "name": row.name,
            "device_type": row.device_type,
            "status": row.status,
            "last_seen_at": row.last_seen_at,
            "created_at": row.created_at,
        }
        for row in rows
    ]


@router.post("/devices/{device_id}/revoke")
def revoke_device(device_id: str, db: Session = Depends(get_db)):
    device = db.get(AtlasDevice, device_id)
    if device is None:
        raise HTTPException(404, "Appareil introuvable.")
    device.status = "revoked"
    sessions = db.execute(
        select(AtlasDeviceSession).where(AtlasDeviceSession.device_id == device_id)
    ).scalars().all()
    for session in sessions:
        session.revoked = True
    db.commit()
    return {"revoked": True, "sessions_revoked": len(sessions)}


@router.get("/sessions")
def list_device_sessions(db: Session = Depends(get_db)):
    rows = db.execute(
        select(AtlasDeviceSession).order_by(AtlasDeviceSession.last_seen_at.desc())
    ).scalars().all()
    return [
        {
            "id": row.id,
            "device_id": row.device_id,
            "actor": row.actor,
            "expires_at": row.expires_at,
            "revoked": row.revoked,
            "created_at": row.created_at,
            "last_seen_at": row.last_seen_at,
        }
        for row in rows
    ]


@router.post("/memories", status_code=201)
def create_unified_memory(payload: UnifiedMemoryCreate, db: Session = Depends(get_db)):
    if payload.sensitivity == "sensitive":
        raise HTTPException(409, "Le stockage sensible unifié n’est pas encore activé.")
    row = AtlasUnifiedMemory(
        domain=payload.domain,
        category=payload.category,
        key=payload.key,
        content=payload.content,
        classification=payload.classification,
        provenance=_json(payload.provenance),
        sensitivity=payload.sensitivity,
        expires_at=payload.expires_at,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "domain": row.domain,
        "category": row.category,
        "key": row.key,
        "content": row.content,
        "classification": row.classification,
        "provenance": json.loads(row.provenance),
        "sensitivity": row.sensitivity,
        "status": row.status,
        "expires_at": row.expires_at,
    }


@router.get("/memories/search")
def search_unified_memories(q: str = "", db: Session = Depends(get_db)):
    query = normalize(q)
    rows = db.execute(select(AtlasUnifiedMemory).where(AtlasUnifiedMemory.status == "active").order_by(AtlasUnifiedMemory.updated_at.desc())).scalars().all()
    matches = [
        row for row in rows
        if not query or query in normalize(f"{row.key} {row.content} {row.category}")
    ]
    return [
        {
            "id": row.id,
            "domain": row.domain,
            "category": row.category,
            "key": row.key,
            "content": row.content,
            "classification": row.classification,
            "provenance": json.loads(row.provenance),
            "source_table": row.source_table,
            "source_id": row.source_id,
        }
        for row in matches
    ]
