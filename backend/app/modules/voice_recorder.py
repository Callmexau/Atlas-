from __future__ import annotations

import hashlib
import json
import logging
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..models import Event, VoiceRecording
from .voice_encryption import (
    ENVELOPE_MAGIC,
    VoiceEncryptionError,
    begin_recording_encryption,
    decrypt_recording_audio,
    decrypt_recording_metadata,
    encrypt_recording_metadata,
    load_or_create_key,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/voice/recordings", tags=["voice-recorder"])

MAX_RECORDING_BYTES = 50 * 1024 * 1024
MAX_RECORDING_DURATION_MS = 60 * 60 * 1000
ALLOWED_CATEGORIES = {
    "idea",
    "reflection",
    "voice_note",
    "speech",
    "conversation",
}
ALLOWED_AUDIO_TYPES = {
    "audio/webm": ("webm", b"\x1a\x45\xdf\xa3"),
    "audio/ogg": ("ogg", b"OggS"),
    "audio/wav": ("wav", b"RIFF"),
    "audio/mp4": ("m4a", b""),
    "audio/mpeg": ("mp3", b""),
}
VOICE_ALLOWED_ORIGINS = {"http://127.0.0.1:5173"}


class VoiceRecordingUpdate(BaseModel):
    title: str | None = None
    category: str | None = None
    tags: list[str] | None = None
    transcript: str | None = None
    summary: str | None = None


def _require_owner(request: Request) -> None:
    if getattr(request.state, "auth_role", None) != "owner":
        raise HTTPException(403, "Accès propriétaire requis.")


def _require_voice_origin(request: Request) -> None:
    if (
        request.headers.get("origin") not in VOICE_ALLOWED_ORIGINS
        or request.headers.get("x-atlas-voice-request") != "1"
    ):
        raise HTTPException(403, "Origine non autorisée pour l’enregistreur vocal.")


def _recordings_dir() -> Path:
    configured = get_settings().atlas_voice_recordings_dir.strip()
    if configured:
        return Path(configured).expanduser().resolve()
    return Path(__file__).resolve().parents[2] / "data" / "voice-recordings"


def _audio_path(recording: VoiceRecording) -> Path:
    return _recordings_dir() / f"{recording.id}.{recording.file_extension}"


def _backup_audio_path(recording: VoiceRecording) -> Path:
    configured = getattr(get_settings(), "atlas_voice_recordings_backup_dir", "").strip()
    if configured:
        directory = Path(configured).expanduser().resolve()
    else:
        local_app_data = os.environ.get("LOCALAPPDATA")
        if not local_app_data:
            raise VoiceEncryptionError("Le dossier de sauvegarde local est indisponible.")
        directory = Path(local_app_data) / "Atlas" / "backups" / "voice-recordings"
    return directory / f"{recording.id}.{recording.file_extension}.pre-encryption.enc"


def _voice_encryption_key() -> bytes:
    configured = getattr(get_settings(), "atlas_voice_encryption_key_path", "").strip()
    return load_or_create_key(configured or None)


def _tags_from_json(value: str) -> list[str]:
    try:
        tags = json.loads(value)
    except (TypeError, ValueError) as exc:
        raise HTTPException(500, "Métadonnées de tags invalides.") from exc
    if not isinstance(tags, list) or not all(isinstance(tag, str) for tag in tags):
        raise HTTPException(500, "Métadonnées de tags invalides.")
    return tags


def _normalize_tags(tags: list[str]) -> list[str]:
    normalized = []
    for tag in tags:
        value = tag.strip()
        if not value:
            continue
        if len(value) > 80:
            raise HTTPException(422, "Chaque étiquette doit contenir au plus 80 caractères.")
        if value.casefold() not in {existing.casefold() for existing in normalized}:
            normalized.append(value)
        if len(normalized) > 20:
            raise HTTPException(422, "Un enregistrement ne peut pas dépasser 20 étiquettes.")
    return normalized


def _recording_metadata(recording: VoiceRecording) -> dict[str, object]:
    if recording.metadata_ciphertext:
        try:
            metadata = decrypt_recording_metadata(
                recording.metadata_ciphertext,
                _voice_encryption_key(),
                recording.id,
            )
        except VoiceEncryptionError as exc:
            raise HTTPException(
                503,
                "Les métadonnées vocales ne peuvent pas être déchiffrées avec la clé locale.",
            ) from exc
        expected = {
            "title": str,
            "category": str,
            "tags": list,
            "transcript": str,
            "summary": str,
            "participant_consent": bool,
        }
        if any(not isinstance(metadata.get(name), kind) for name, kind in expected.items()):
            raise HTTPException(500, "Métadonnées vocales chiffrées invalides.")
        if not all(isinstance(tag, str) for tag in metadata["tags"]):
            raise HTTPException(500, "Métadonnées vocales chiffrées invalides.")
        return metadata
    return {
        "title": recording.title,
        "category": recording.category,
        "tags": _tags_from_json(recording.tags),
        "transcript": recording.transcript,
        "summary": recording.summary,
        "participant_consent": recording.participant_consent,
    }


def _store_recording_metadata(
    recording: VoiceRecording,
    metadata: dict[str, object],
    key: bytes,
) -> None:
    recording.metadata_ciphertext = encrypt_recording_metadata(
        metadata,
        key,
        recording.id,
    )
    recording.title = "Enregistrement chiffré"
    recording.category = "idea"
    recording.tags = "[]"
    recording.transcript = ""
    recording.summary = ""
    recording.participant_consent = False


def _serialize(
    recording: VoiceRecording,
    metadata: dict[str, object] | None = None,
) -> dict[str, object]:
    safe_metadata = metadata if metadata is not None else _recording_metadata(recording)
    return {
        "id": recording.id,
        "title": safe_metadata["title"],
        "category": safe_metadata["category"],
        "tags": safe_metadata["tags"],
        "media_type": recording.media_type,
        "byte_size": recording.byte_size,
        "duration_ms": recording.duration_ms,
        "transcript": safe_metadata["transcript"],
        "summary": safe_metadata["summary"],
        "participant_consent": safe_metadata["participant_consent"],
        "created_at": recording.created_at.isoformat(),
        "updated_at": recording.updated_at.isoformat(),
        "audio_url": f"/api/voice/recordings/{recording.id}/audio",
        "export_url": f"/api/voice/recordings/{recording.id}/export",
    }


def _record_audit(db: Session, action: str, recording_id: str, size: int = 0) -> None:
    db.add(
        Event(
            level="info",
            category="voice_recorder",
            description=f"Enregistrement {action}; id={recording_id}; octets={size}.",
        )
    )


def _has_supported_signature(prefix: bytes, media_type: str) -> bool:
    expected = ALLOWED_AUDIO_TYPES[media_type][1]
    if media_type == "audio/mp4":
        return len(prefix) >= 12 and prefix[4:8] == b"ftyp"
    if media_type == "audio/mpeg":
        return prefix.startswith(b"ID3") or (
            len(prefix) >= 2 and prefix[0] == 0xFF and prefix[1] & 0xE0 == 0xE0
        )
    if media_type == "audio/wav":
        return len(prefix) >= 12 and prefix.startswith(b"RIFF") and prefix[8:12] == b"WAVE"
    return prefix.startswith(expected)


def _read_recording_audio(recording: VoiceRecording) -> bytes:
    path = _audio_path(recording)
    if not path.is_file():
        raise HTTPException(410, "Le fichier audio local est indisponible.")
    try:
        stored = path.read_bytes()
        if stored.startswith(ENVELOPE_MAGIC):
            plaintext = decrypt_recording_audio(
                stored,
                _voice_encryption_key(),
                recording.id,
            )
        else:
            plaintext = stored
    except (OSError, VoiceEncryptionError) as exc:
        raise HTTPException(503, "Le fichier audio ne peut pas être déchiffré ou vérifié.") from exc
    if (
        len(plaintext) != recording.byte_size
        or hashlib.sha256(plaintext).hexdigest() != recording.sha256
        or not _has_supported_signature(plaintext[:32], recording.media_type)
    ):
        raise HTTPException(500, "L’intégrité du fichier audio ne correspond pas aux métadonnées.")
    return plaintext


def _validate_metadata(
    title: str,
    category: str,
    duration_ms: int,
    transcript: str,
    summary: str,
    participant_consent: bool,
) -> tuple[str, str]:
    normalized_title = title.strip()
    if not normalized_title:
        normalized_title = f"Note vocale {datetime.now().astimezone().strftime('%Y-%m-%d %H:%M')}"
    if len(normalized_title) > 200:
        raise HTTPException(422, "Le titre ne peut pas dépasser 200 caractères.")
    if category not in ALLOWED_CATEGORIES:
        raise HTTPException(422, "Catégorie d’enregistrement inconnue.")
    if duration_ms < 250 or duration_ms > MAX_RECORDING_DURATION_MS:
        raise HTTPException(422, "La durée doit être comprise entre 0,25 seconde et 60 minutes.")
    if len(transcript) > 100_000 or len(summary) > 10_000:
        raise HTTPException(422, "Le texte associé à l’enregistrement est trop long.")
    if category == "conversation" and not participant_consent:
        raise HTTPException(
            422,
            "Confirmez que les participants ont été informés et ont consenti.",
        )
    return normalized_title, category


@router.get("")
def list_recordings(
    request: Request,
    q: str = Query(default="", max_length=100),
    category: str | None = Query(default=None, max_length=30),
    db: Session = Depends(get_db),
):
    _require_owner(request)
    if category:
        if category not in ALLOWED_CATEGORIES:
            raise HTTPException(422, "Catégorie d’enregistrement inconnue.")
    search = q.strip()
    recordings = db.execute(
        select(VoiceRecording).order_by(VoiceRecording.created_at.desc()).limit(500)
    ).scalars().all()
    result = []
    for recording in recordings:
        metadata = _recording_metadata(recording)
        if category and metadata["category"] != category:
            continue
        if search:
            searchable = " ".join(
                [
                    str(metadata["title"]),
                    str(metadata["category"]),
                    " ".join(metadata["tags"]),
                    str(metadata["transcript"]),
                    str(metadata["summary"]),
                ]
            )
            if search.casefold() not in searchable.casefold():
                continue
        result.append(_serialize(recording, metadata))
    return {"recordings": result}


@router.post("")
async def create_recording(
    request: Request,
    file: UploadFile = File(...),
    title: str = Form(default=""),
    category: str = Form(default="idea"),
    duration_ms: int = Form(...),
    tags_json: str = Form(default="[]"),
    transcript: str = Form(default=""),
    summary: str = Form(default=""),
    participant_consent: bool = Form(default=False),
    db: Session = Depends(get_db),
):
    _require_owner(request)
    _require_voice_origin(request)

    media_type = (file.content_type or "").split(";", 1)[0].strip().lower()
    if media_type not in ALLOWED_AUDIO_TYPES:
        raise HTTPException(415, "Format audio non pris en charge.")
    title, category = _validate_metadata(
        title,
        category,
        duration_ms,
        transcript,
        summary,
        participant_consent,
    )
    try:
        raw_tags = json.loads(tags_json)
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, "La liste des étiquettes est invalide.") from exc
    if not isinstance(raw_tags, list) or not all(isinstance(tag, str) for tag in raw_tags):
        raise HTTPException(422, "La liste des étiquettes est invalide.")
    tags = _normalize_tags(raw_tags)

    extension = ALLOWED_AUDIO_TYPES[media_type][0]
    recording_id = str(uuid.uuid4())
    directory = _recordings_dir()
    temporary_path = directory / f"{recording_id}.{extension}.enc.part"
    final_path = directory / f"{recording_id}.{extension}"
    total_bytes = 0
    prefix = b""
    digest = hashlib.sha256()

    try:
        key = _voice_encryption_key()
        envelope_header, encryptor = begin_recording_encryption(key, recording_id)
        directory.mkdir(parents=True, exist_ok=True)
        with temporary_path.open("xb") as destination:
            destination.write(envelope_header)
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_RECORDING_BYTES:
                    raise HTTPException(413, "Un enregistrement ne peut pas dépasser 50 Mo.")
                if len(prefix) < 32:
                    prefix += chunk[: 32 - len(prefix)]
                digest.update(chunk)
                destination.write(encryptor.update(chunk))
            destination.write(encryptor.finalize())
            destination.write(encryptor.tag)
            destination.flush()
            os.fsync(destination.fileno())
        if total_bytes < 12 or not _has_supported_signature(prefix, media_type):
            raise HTTPException(415, "Le contenu du fichier ne correspond pas à un audio pris en charge.")
        os.replace(temporary_path, final_path)
        recording = VoiceRecording(
            id=recording_id,
            title="Enregistrement chiffré",
            category="idea",
            tags="[]",
            media_type=media_type,
            file_extension=extension,
            byte_size=total_bytes,
            duration_ms=duration_ms,
            sha256=digest.hexdigest(),
            transcript="",
            summary="",
            participant_consent=False,
        )
        _store_recording_metadata(
            recording,
            {
                "title": title,
                "category": category,
                "tags": tags,
                "transcript": transcript.strip(),
                "summary": summary.strip(),
                "participant_consent": participant_consent,
            },
            key,
        )
        db.add(recording)
        _record_audit(db, "créé", recording_id, total_bytes)
        db.commit()
        db.refresh(recording)
        logger.info("Local voice recording stored: id=%s size=%s", recording_id, total_bytes)
        return _serialize(recording)
    except HTTPException:
        db.rollback()
        temporary_path.unlink(missing_ok=True)
        final_path.unlink(missing_ok=True)
        raise
    except VoiceEncryptionError as exc:
        db.rollback()
        temporary_path.unlink(missing_ok=True)
        final_path.unlink(missing_ok=True)
        logger.error("Voice recording encryption failed (%s).", type(exc).__name__)
        raise HTTPException(
            503,
            "Le chiffrement local des enregistrements est indisponible.",
        ) from exc
    except OSError as exc:
        db.rollback()
        temporary_path.unlink(missing_ok=True)
        final_path.unlink(missing_ok=True)
        logger.error("Voice recording storage failed (%s).", type(exc).__name__)
        raise HTTPException(500, "L’enregistrement local n’a pas pu être sauvegardé.") from exc
    except Exception:
        db.rollback()
        temporary_path.unlink(missing_ok=True)
        final_path.unlink(missing_ok=True)
        raise
    finally:
        await file.close()


@router.patch("/{recording_id}")
def update_recording(
    recording_id: str,
    payload: VoiceRecordingUpdate,
    request: Request,
    db: Session = Depends(get_db),
):
    _require_owner(request)
    _require_voice_origin(request)
    recording = db.get(VoiceRecording, recording_id)
    if recording is None:
        raise HTTPException(404, "Enregistrement introuvable.")
    values = payload.model_dump(exclude_unset=True)
    metadata = _recording_metadata(recording)
    for field in ("title", "category", "tags", "transcript", "summary"):
        if field in values and values[field] is None:
            raise HTTPException(422, f"Le champ {field} ne peut pas être nul.")
    if "title" in values:
        title = values["title"].strip()
        if not title or len(title) > 200:
            raise HTTPException(422, "Le titre doit contenir entre 1 et 200 caractères.")
        metadata["title"] = title
    if "category" in values:
        category = values["category"]
        if category not in ALLOWED_CATEGORIES:
            raise HTTPException(422, "Catégorie d’enregistrement inconnue.")
        if category == "conversation" and not metadata["participant_consent"]:
            raise HTTPException(422, "Le consentement des participants est requis.")
        metadata["category"] = category
    if "tags" in values:
        metadata["tags"] = _normalize_tags(values["tags"])
    if "transcript" in values:
        if len(values["transcript"]) > 100_000:
            raise HTTPException(422, "La transcription est trop longue.")
        metadata["transcript"] = values["transcript"].strip()
    if "summary" in values:
        if len(values["summary"]) > 10_000:
            raise HTTPException(422, "Le résumé est trop long.")
        metadata["summary"] = values["summary"].strip()
    try:
        _store_recording_metadata(recording, metadata, _voice_encryption_key())
    except VoiceEncryptionError as exc:
        raise HTTPException(
            503,
            "La clé locale ne permet pas de protéger les métadonnées.",
        ) from exc
    recording.updated_at = datetime.now(timezone.utc).replace(tzinfo=None)
    _record_audit(db, "modifié", recording_id, recording.byte_size)
    db.commit()
    db.refresh(recording)
    return _serialize(recording)


@router.get("/{recording_id}/audio")
def play_recording(recording_id: str, request: Request, db: Session = Depends(get_db)):
    _require_owner(request)
    recording = db.get(VoiceRecording, recording_id)
    if recording is None:
        raise HTTPException(404, "Enregistrement introuvable.")
    return Response(
        content=_read_recording_audio(recording),
        media_type=recording.media_type,
        headers={"Content-Disposition": "inline"},
    )


@router.get("/{recording_id}/export")
def export_recording(recording_id: str, request: Request, db: Session = Depends(get_db)):
    _require_owner(request)
    recording = db.get(VoiceRecording, recording_id)
    if recording is None:
        raise HTTPException(404, "Enregistrement introuvable.")
    return Response(
        content=_read_recording_audio(recording),
        media_type=recording.media_type,
        headers={
            "Content-Disposition": (
                f'attachment; filename="atlas-recording-{recording.id}.'
                f'{recording.file_extension}"'
            )
        },
    )


@router.delete("/{recording_id}")
def delete_recording(
    recording_id: str,
    request: Request,
    confirm: bool = Query(default=False),
    db: Session = Depends(get_db),
):
    _require_owner(request)
    _require_voice_origin(request)
    if not confirm:
        raise HTTPException(422, "Une confirmation explicite est requise.")
    recording = db.get(VoiceRecording, recording_id)
    if recording is None:
        raise HTTPException(404, "Enregistrement introuvable.")

    path = _audio_path(recording)
    tombstone = path.with_suffix(path.suffix + ".deleting")
    backup_path = _backup_audio_path(recording)
    backup_tombstone = backup_path.with_suffix(backup_path.suffix + ".deleting")
    moved = False
    backup_moved = False
    if path.exists():
        os.replace(path, tombstone)
        moved = True
    if backup_path.exists():
        os.replace(backup_path, backup_tombstone)
        backup_moved = True
    _record_audit(db, "supprimé", recording_id, recording.byte_size)
    db.delete(recording)
    try:
        db.commit()
    except Exception:
        db.rollback()
        if moved and tombstone.exists():
            os.replace(tombstone, path)
        if backup_moved and backup_tombstone.exists():
            os.replace(backup_tombstone, backup_path)
        raise
    for candidate in (tombstone if moved else None, backup_tombstone if backup_moved else None):
        if candidate is None:
            continue
        try:
            candidate.unlink()
        except OSError as exc:
            logger.error(
                "Deleted voice recording left an encrypted orphan file: id=%s error=%s",
                recording_id,
                type(exc).__name__,
            )
            raise HTTPException(
                500,
                "Les métadonnées ont été supprimées, mais un fichier audio chiffré doit être nettoyé.",
            ) from exc
    return {"deleted": True, "id": recording_id}
