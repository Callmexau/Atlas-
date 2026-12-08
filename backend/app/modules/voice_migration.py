from __future__ import annotations

import argparse
import hashlib
import json
import os
import uuid
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import inspect, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from ..database import SessionLocal
from ..models import VoiceRecording
from . import voice_recorder
from .voice_encryption import (
    ENVELOPE_MAGIC,
    VoiceEncryptionError,
    decrypt_recording_audio,
    decrypt_recording_metadata,
    encrypt_recording_audio,
    load_existing_key,
    load_or_create_key,
)

MAX_RECORDING_BYTES = voice_recorder.MAX_RECORDING_BYTES


@dataclass(frozen=True)
class MigrationIssue:
    recording_id: str
    reason: str


@dataclass
class MigrationReport:
    scanned: int = 0
    eligible: int = 0
    migrated: int = 0
    already_secure: int = 0
    issues: list[MigrationIssue] = field(default_factory=list)


class _MigrationFailure(Exception):
    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


def _key_path() -> Path | None:
    configured = voice_recorder.get_settings().atlas_voice_encryption_key_path.strip()
    return Path(configured) if configured else None


def _load_key(*, create: bool) -> bytes:
    path = _key_path()
    return load_or_create_key(path) if create else load_existing_key(path)


def _validate_recording_id(recording_id: str) -> None:
    try:
        uuid.UUID(recording_id)
    except (ValueError, AttributeError) as exc:
        raise _MigrationFailure("invalid_recording_id") from exc


def _validate_recording_format(recording: VoiceRecording) -> None:
    if recording.media_type not in voice_recorder.ALLOWED_AUDIO_TYPES:
        raise _MigrationFailure("unsupported_media_type")
    if recording.file_extension != voice_recorder.ALLOWED_AUDIO_TYPES[recording.media_type][0]:
        raise _MigrationFailure("invalid_file_extension")


def _validate_audio(recording: VoiceRecording, plaintext: bytes) -> None:
    _validate_recording_format(recording)
    if len(plaintext) > MAX_RECORDING_BYTES:
        raise _MigrationFailure("file_too_large")
    if (
        len(plaintext) != recording.byte_size
        or hashlib.sha256(plaintext).hexdigest() != recording.sha256
        or not voice_recorder._has_supported_signature(plaintext[:32], recording.media_type)
    ):
        raise _MigrationFailure("audio_integrity_mismatch")


def _read_metadata(recording: VoiceRecording, key: bytes | None) -> dict[str, object]:
    if recording.metadata_ciphertext:
        if key is None:
            raise VoiceEncryptionError("La clé existante est requise pour vérifier les métadonnées.")
        metadata = decrypt_recording_metadata(
            recording.metadata_ciphertext,
            key,
            recording.id,
        )
    else:
        try:
            tags = json.loads(recording.tags)
        except (TypeError, ValueError) as exc:
            raise _MigrationFailure("invalid_metadata") from exc
        if not isinstance(tags, list) or not all(isinstance(tag, str) for tag in tags):
            raise _MigrationFailure("invalid_metadata")
        metadata = {
            "title": recording.title,
            "category": recording.category,
            "tags": tags,
            "transcript": recording.transcript,
            "summary": recording.summary,
            "participant_consent": recording.participant_consent,
        }

    expected = {
        "title": str,
        "category": str,
        "tags": list,
        "transcript": str,
        "summary": str,
        "participant_consent": bool,
    }
    if any(not isinstance(metadata.get(name), kind) for name, kind in expected.items()):
        raise _MigrationFailure("invalid_metadata")
    if not all(isinstance(tag, str) for tag in metadata["tags"]):
        raise _MigrationFailure("invalid_metadata")
    return metadata


def _verified_encrypted_file(
    path: Path,
    recording: VoiceRecording,
    key: bytes,
) -> bytes:
    try:
        plaintext = decrypt_recording_audio(path.read_bytes(), key, recording.id)
    except OSError:
        raise
    except VoiceEncryptionError as exc:
        raise _MigrationFailure("migration_temporary_file_invalid") from exc
    _validate_audio(recording, plaintext)
    return plaintext


def _write_verified_temporary(
    path: Path,
    recording: VoiceRecording,
    plaintext: bytes,
    key: bytes,
) -> Path:
    temporary_path = path.with_name(f"{path.name}.migration.tmp")
    if temporary_path.exists():
        candidate = _verified_encrypted_file(temporary_path, recording, key)
        if candidate != plaintext:
            raise _MigrationFailure("migration_temporary_file_mismatch")
        return temporary_path

    encrypted = encrypt_recording_audio(plaintext, key, recording.id)
    with temporary_path.open("xb") as destination:
        destination.write(encrypted)
        destination.flush()
        os.fsync(destination.fileno())

    candidate = _verified_encrypted_file(temporary_path, recording, key)
    if candidate != plaintext:
        raise _MigrationFailure("migration_temporary_file_mismatch")
    return temporary_path


def migrate_legacy_recordings(db: Session, *, apply: bool = False) -> MigrationReport:
    report = MigrationReport()
    recording_ids = db.scalars(
        select(VoiceRecording.id).order_by(VoiceRecording.id)
    ).all()
    report.scanned = len(recording_ids)

    for recording_id in recording_ids:
        recording = db.get(VoiceRecording, recording_id)
        if recording is None:
            continue

        try:
            _validate_recording_id(recording.id)
            _validate_recording_format(recording)
            path = voice_recorder._audio_path(recording)
            if not path.is_file():
                raise _MigrationFailure("recording_file_missing")

            stored_audio = path.read_bytes()
            audio_is_encrypted = stored_audio.startswith(ENVELOPE_MAGIC)
            metadata_is_encrypted = bool(recording.metadata_ciphertext)
            temporary_path = path.with_name(f"{path.name}.migration.tmp")
            temporary_exists = temporary_path.exists()
            needs_migration = not audio_is_encrypted or not metadata_is_encrypted

            key = None
            if audio_is_encrypted or metadata_is_encrypted or temporary_exists:
                key = _load_key(create=False)

            if audio_is_encrypted:
                if key is None:
                    raise VoiceEncryptionError("La clé existante est requise pour vérifier l’audio.")
                try:
                    plaintext = decrypt_recording_audio(stored_audio, key, recording.id)
                except VoiceEncryptionError as exc:
                    raise _MigrationFailure("encrypted_audio_invalid") from exc
            else:
                plaintext = stored_audio
            _validate_audio(recording, plaintext)
            metadata = _read_metadata(recording, key)

            if temporary_exists and not audio_is_encrypted:
                if key is None:
                    raise VoiceEncryptionError(
                        "La clé existante est requise pour vérifier le fichier temporaire."
                    )
                candidate = _verified_encrypted_file(temporary_path, recording, key)
                if candidate != plaintext:
                    raise _MigrationFailure("migration_temporary_file_mismatch")

            if not needs_migration:
                report.already_secure += 1
                continue

            report.eligible += 1
            if not apply:
                continue
            if key is None:
                key = _load_key(create=True)

            if not audio_is_encrypted:
                if key is None:
                    raise VoiceEncryptionError("La clé de chiffrement n’est pas disponible.")
                temporary_path = _write_verified_temporary(path, recording, plaintext, key)
                os.replace(temporary_path, path)
                _verified_encrypted_file(path, recording, key)

            if not metadata_is_encrypted:
                if key is None:
                    raise VoiceEncryptionError("La clé de chiffrement n’est pas disponible.")
                voice_recorder._store_recording_metadata(recording, metadata, key)

            recording.updated_at = datetime.now(timezone.utc).replace(tzinfo=None)
            voice_recorder._record_audit(db, "migré vers AES-GCM", recording.id, recording.byte_size)
            db.commit()
            report.migrated += 1
        except _MigrationFailure as exc:
            db.rollback()
            report.issues.append(MigrationIssue(recording.id, exc.reason))
        except VoiceEncryptionError:
            db.rollback()
            report.issues.append(MigrationIssue(recording.id, "encryption_or_key_error"))
        except FileNotFoundError:
            db.rollback()
            report.issues.append(MigrationIssue(recording.id, "recording_file_missing"))
        except OSError:
            db.rollback()
            report.issues.append(MigrationIssue(recording.id, "filesystem_error"))
        except SQLAlchemyError:
            db.rollback()
            report.issues.append(MigrationIssue(recording.id, "database_error"))

    return report


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Vérifie ou migre les enregistrements vocaux legacy vers AES-GCM."
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Applique la migration; sans option, exécute uniquement un audit à blanc.",
    )
    args = parser.parse_args()

    db = SessionLocal()
    try:
        if not inspect(db.get_bind()).has_table("voice_recordings"):
            print(json.dumps({"state": "no_recordings_table"}, ensure_ascii=False))
            return 0
        report = migrate_legacy_recordings(db, apply=args.apply)
    finally:
        db.close()

    print(json.dumps(asdict(report), ensure_ascii=False))
    return 1 if report.issues else 0


if __name__ == "__main__":
    raise SystemExit(main())
