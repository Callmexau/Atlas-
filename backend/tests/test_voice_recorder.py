import hashlib
import json
import uuid
from datetime import datetime
from types import SimpleNamespace

from sqlalchemy import inspect
from sqlalchemy import create_engine

import app.main as main
from app.migrations import downgrade, upgrade


def _client():
    import fastapi.testclient

    return fastapi.testclient.TestClient(main.app)


def _audio_upload(data=None, media_type="audio/webm"):
    return {
        "file": (
            "user-supplied-name.webm",
            data or b"\x1a\x45\xdf\xa3" + (b"\x00" * 24),
            media_type,
        )
    }


def _recording_form(**overrides):
    values = {
        "title": "Idée de projet",
        "category": "idea",
        "duration_ms": "1250",
        "tags_json": json.dumps(["Atlas", "idée"]),
        "transcript": "Penser à la suite.",
        "summary": "",
        "participant_consent": "false",
    }
    values.update(overrides)
    return values


def _configure_storage(tmp_path, monkeypatch):
    from app.modules import voice_recorder

    recordings_dir = tmp_path / "recordings"
    settings = SimpleNamespace(
        atlas_voice_recordings_dir=str(recordings_dir),
        atlas_voice_recordings_backup_dir=str(tmp_path / "backups"),
        atlas_voice_encryption_key_path=str(tmp_path / "keys" / "voice.dpapi"),
    )
    monkeypatch.setattr(voice_recorder, "get_settings", lambda: settings)
    monkeypatch.setattr(
        voice_recorder,
        "load_or_create_key",
        lambda _path=None: b"\x42" * 32,
    )
    return recordings_dir


def test_recording_upload_search_playback_update_export_and_confirmed_delete(
    tmp_path, monkeypatch
):
    from app.modules import voice_recorder

    recordings_dir = _configure_storage(tmp_path, monkeypatch)
    client = _client()
    headers = {"X-Atlas-Voice-Request": "1"}
    response = client.post(
        "/api/voice/recordings",
        data=_recording_form(),
        files=_audio_upload(),
        headers=headers,
    )

    assert response.status_code == 200, response.text
    created = response.json()
    assert created["title"] == "Idée de projet"
    assert created["tags"] == ["Atlas", "idée"]
    assert created["byte_size"] == 28
    stored_audio = next(recordings_dir.iterdir()).read_bytes()
    assert stored_audio.startswith(b"ATLASVCA\x01")
    assert "Idée de projet".encode("utf-8") not in stored_audio

    recording_id = created["id"]
    assert client.get("/api/voice/recordings", params={"q": "suite"}).json()["recordings"][0]["id"] == recording_id
    playback = client.get(f"/api/voice/recordings/{recording_id}/audio")
    assert playback.status_code == 200
    assert playback.content.startswith(b"\x1a\x45\xdf\xa3")
    assert playback.headers["content-type"] == "audio/webm"

    updated = client.patch(
        f"/api/voice/recordings/{recording_id}",
        json={"title": "Idée corrigée", "transcript": "Nouvelle transcription.", "tags": ["v2"]},
        headers=headers,
    )
    assert updated.status_code == 200
    assert updated.json()["title"] == "Idée corrigée"
    assert updated.json()["tags"] == ["v2"]

    exported = client.get(f"/api/voice/recordings/{recording_id}/export")
    assert exported.status_code == 200
    assert "attachment" in exported.headers["content-disposition"]
    unconfirmed = client.delete(
        f"/api/voice/recordings/{recording_id}",
        headers=headers,
    )
    assert unconfirmed.status_code == 422

    deleted = client.delete(
        f"/api/voice/recordings/{recording_id}?confirm=true",
        headers=headers,
    )
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True
    assert client.get("/api/voice/recordings").json()["recordings"] == []
    assert not list(recordings_dir.iterdir())


def test_recorder_requires_voice_origin_consent_and_real_audio_signature(
    tmp_path, monkeypatch
):
    from app.modules import voice_recorder

    recordings_dir = _configure_storage(tmp_path, monkeypatch)
    client = _client()

    denied = client.post(
        "/api/voice/recordings",
        data=_recording_form(),
        files=_audio_upload(),
    )
    assert denied.status_code == 403

    no_consent = client.post(
        "/api/voice/recordings",
        data=_recording_form(category="conversation"),
        files=_audio_upload(),
        headers={"X-Atlas-Voice-Request": "1"},
    )
    assert no_consent.status_code == 422, no_consent.text

    invalid_audio = client.post(
        "/api/voice/recordings",
        data=_recording_form(),
        files=_audio_upload(b"not audio" * 4),
        headers={"X-Atlas-Voice-Request": "1"},
    )
    assert invalid_audio.status_code == 415, invalid_audio.text
    assert list(recordings_dir.iterdir()) == []


def test_recorder_rejects_oversized_upload_without_persisting_file(
    tmp_path, monkeypatch
):
    from app.modules import voice_recorder

    recordings_dir = _configure_storage(tmp_path, monkeypatch)
    monkeypatch.setattr(voice_recorder, "MAX_RECORDING_BYTES", 20)
    client = _client()
    response = client.post(
        "/api/voice/recordings",
        data=_recording_form(),
        files=_audio_upload(b"\x1a\x45\xdf\xa3" + (b"\x00" * 24)),
        headers={"X-Atlas-Voice-Request": "1"},
    )

    assert response.status_code == 413, response.text
    assert list(recordings_dir.iterdir()) == []


def test_recorder_migration_rolls_back_without_removing_prior_v2_tables(tmp_path):
    database_path = tmp_path / "voice-migration.db"
    engine = create_engine(f"sqlite:///{database_path.as_posix()}")
    try:
        upgrade(engine)
        assert "voice_recordings" in inspect(engine).get_table_names()
        assert "metadata_ciphertext" in {
            column["name"]
            for column in inspect(engine).get_columns("voice_recordings")
        }

        downgrade(engine)
        assert "voice_recordings" in inspect(engine).get_table_names()
        assert "metadata_ciphertext" not in {
            column["name"]
            for column in inspect(engine).get_columns("voice_recordings")
        }

        downgrade(engine)
        tables = set(inspect(engine).get_table_names())
        assert "voice_recordings" not in tables
        assert "atlas_unified_memories" in tables
        assert "griot_memories" in tables
    finally:
        engine.dispose()


def _create_legacy_recording(tmp_path):
    from sqlalchemy.orm import sessionmaker

    from app.models import Event, VoiceRecording

    recordings_dir = tmp_path / "legacy-recordings"
    recordings_dir.mkdir()
    database_path = tmp_path / "legacy-recordings.db"
    engine = create_engine(f"sqlite:///{database_path.as_posix()}")
    VoiceRecording.__table__.create(engine)
    Event.__table__.create(engine)
    session = sessionmaker(bind=engine, expire_on_commit=False)()
    recording_id = str(uuid.uuid4())
    audio = b"\x1a\x45\xdf\xa3" + (b"\x00" * 24)
    audio_path = recordings_dir / f"{recording_id}.webm"
    audio_path.write_bytes(audio)
    recording = VoiceRecording(
        id=recording_id,
        title="Ancienne note",
        category="idea",
        tags='["historique"]',
        media_type="audio/webm",
        file_extension="webm",
        byte_size=len(audio),
        duration_ms=1250,
        sha256=hashlib.sha256(audio).hexdigest(),
        transcript="Texte historique",
        summary="Résumé",
        participant_consent=False,
        created_at=datetime(2026, 1, 1),
        updated_at=datetime(2026, 1, 1),
    )
    session.add(recording)
    session.commit()
    return engine, session, recording, audio_path, audio, recordings_dir


def _configure_legacy_migration(recordings_dir, monkeypatch):
    from app.modules import voice_migration, voice_recorder

    monkeypatch.setattr(voice_recorder, "_recordings_dir", lambda: recordings_dir)
    monkeypatch.setattr(voice_migration, "_load_key", lambda *, create: b"\x42" * 32)
    return voice_migration


def test_legacy_recording_migration_is_verified_idempotent_and_dry_run_safe(
    tmp_path, monkeypatch
):
    from app.modules.voice_encryption import ENVELOPE_MAGIC, decrypt_recording_audio

    engine, db, recording, audio_path, original_audio, recordings_dir = (
        _create_legacy_recording(tmp_path)
    )
    voice_migration = _configure_legacy_migration(recordings_dir, monkeypatch)
    try:
        dry_run = voice_migration.migrate_legacy_recordings(db, apply=False)
        assert dry_run.scanned == 1
        assert dry_run.eligible == 1
        assert dry_run.migrated == 0
        assert audio_path.read_bytes() == original_audio
        assert recording.metadata_ciphertext is None

        applied = voice_migration.migrate_legacy_recordings(db, apply=True)
        assert applied.migrated == 1
        encrypted = audio_path.read_bytes()
        assert encrypted.startswith(ENVELOPE_MAGIC)
        assert decrypt_recording_audio(encrypted, b"\x42" * 32, recording.id) == original_audio
        assert recording.metadata_ciphertext
        assert recording.title == "Enregistrement chiffré"

        repeated = voice_migration.migrate_legacy_recordings(db, apply=True)
        assert repeated.migrated == 0
        assert repeated.already_secure == 1
        assert audio_path.read_bytes() == encrypted
        assert list(recordings_dir.iterdir()) == [audio_path]
    finally:
        db.close()
        engine.dispose()


def test_legacy_recording_migration_resumes_after_audio_replacement(
    tmp_path, monkeypatch
):
    from app.modules import voice_recorder
    from app.modules.voice_encryption import (
        ENVELOPE_MAGIC,
        VoiceEncryptionError,
        decrypt_recording_audio,
    )

    engine, db, recording, audio_path, original_audio, recordings_dir = (
        _create_legacy_recording(tmp_path)
    )
    voice_migration = _configure_legacy_migration(recordings_dir, monkeypatch)
    original_store_metadata = voice_recorder._store_recording_metadata

    def fail_metadata_storage(*_args, **_kwargs):
        raise VoiceEncryptionError("simulated interruption")

    monkeypatch.setattr(voice_recorder, "_store_recording_metadata", fail_metadata_storage)
    try:
        interrupted = voice_migration.migrate_legacy_recordings(db, apply=True)
        assert interrupted.migrated == 0
        assert interrupted.issues[0].reason == "encryption_or_key_error"
        encrypted = audio_path.read_bytes()
        assert encrypted.startswith(ENVELOPE_MAGIC)
        assert decrypt_recording_audio(encrypted, b"\x42" * 32, recording.id) == original_audio
        assert recording.metadata_ciphertext is None

        monkeypatch.setattr(
            voice_recorder,
            "_store_recording_metadata",
            original_store_metadata,
        )
        resumed = voice_migration.migrate_legacy_recordings(db, apply=True)
        assert resumed.migrated == 1
        assert resumed.issues == []
        assert recording.metadata_ciphertext
        assert not audio_path.with_name(f"{audio_path.name}.migration.tmp").exists()
    finally:
        db.close()
        engine.dispose()


def test_legacy_recording_migration_leaves_invalid_original_untouched(
    tmp_path, monkeypatch
):
    engine, db, recording, audio_path, original_audio, recordings_dir = (
        _create_legacy_recording(tmp_path)
    )
    voice_migration = _configure_legacy_migration(recordings_dir, monkeypatch)
    recording.sha256 = "0" * 64
    db.commit()
    try:
        result = voice_migration.migrate_legacy_recordings(db, apply=True)
        assert result.migrated == 0
        assert result.issues[0].reason == "audio_integrity_mismatch"
        assert audio_path.read_bytes() == original_audio
        assert recording.metadata_ciphertext is None
    finally:
        db.close()
        engine.dispose()
