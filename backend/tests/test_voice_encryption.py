import os

import pytest

from app.modules.voice_encryption import (
    VoiceEncryptionError,
    decrypt_recording_audio,
    decrypt_recording_metadata,
    encrypt_recording_audio,
    encrypt_recording_metadata,
    load_existing_key,
    load_or_create_key,
)


def test_audio_envelope_round_trip_and_integrity():
    key = b"\x7a" * 32
    source = b"\x1a\x45\xdf\xa3" + (b"audio" * 100)
    encrypted = encrypt_recording_audio(source, key, "recording-a")

    assert encrypted.startswith(b"ATLASVCA\x01")
    assert source not in encrypted
    assert decrypt_recording_audio(encrypted, key, "recording-a") == source

    damaged = encrypted[:-1] + bytes((encrypted[-1] ^ 1,))
    with pytest.raises(VoiceEncryptionError, match="intégrité"):
        decrypt_recording_audio(damaged, key, "recording-a")
    with pytest.raises(VoiceEncryptionError, match="intégrité"):
        decrypt_recording_audio(encrypted, key, "recording-b")


def test_metadata_is_encrypted_and_round_trips():
    key = b"\x5c" * 32
    metadata = {
        "title": "Notes privées",
        "category": "idea",
        "tags": ["personnel"],
        "transcript": "Texte confidentiel",
        "summary": "",
        "participant_consent": False,
    }

    encrypted = encrypt_recording_metadata(metadata, key, "recording-a")

    assert "Texte confidentiel" not in encrypted
    assert decrypt_recording_metadata(encrypted, key, "recording-a") == metadata
    with pytest.raises(VoiceEncryptionError, match="intégrité"):
        decrypt_recording_metadata(encrypted, key, "recording-b")


def test_load_existing_key_does_not_create_key_when_missing(tmp_path):
    key_path = tmp_path / "missing.dpapi"

    with pytest.raises(VoiceEncryptionError, match="absente"):
        load_existing_key(key_path)

    assert not key_path.exists()


@pytest.mark.skipif(os.name != "nt", reason="Windows DPAPI is required.")
def test_dpapi_key_survives_restart_without_plaintext_key_file(tmp_path):
    key_path = tmp_path / "voice.dpapi"

    first_key = load_or_create_key(key_path)
    second_key = load_or_create_key(key_path)

    assert len(first_key) == 32
    assert second_key == first_key
    assert key_path.read_bytes() != first_key
