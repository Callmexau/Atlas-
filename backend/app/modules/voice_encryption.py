from __future__ import annotations

import base64
import ctypes
import json
import os
import threading
import uuid
from collections.abc import Generator
from contextlib import contextmanager
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.ciphers.base import CipherContext

KEY_SIZE = 32
NONCE_SIZE = 12
TAG_SIZE = 16
ENVELOPE_MAGIC = b"ATLASVCA"
ENVELOPE_VERSION = 1
METADATA_PREFIX = "atlas-aesgcm-v1:"

_key_lock = threading.Lock()


class VoiceEncryptionError(RuntimeError):
    pass


def _default_key_path() -> Path:
    local_app_data = os.environ.get("LOCALAPPDATA")
    if not local_app_data:
        raise VoiceEncryptionError("Le stockage local protégé de Windows est indisponible.")
    return Path(local_app_data) / "Atlas" / "keys" / "voice-recordings.dpapi"


@contextmanager
def _exclusive_key_lock(lock_path: Path) -> Generator[None, None, None]:
    if os.name != "nt":
        raise VoiceEncryptionError("Le chiffrement des enregistrements exige Windows DPAPI.")

    import msvcrt

    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with lock_path.open("a+b") as lock_file:
        if lock_path.stat().st_size == 0:
            lock_file.write(b"\0")
            lock_file.flush()
        lock_file.seek(0)
        msvcrt.locking(lock_file.fileno(), msvcrt.LK_LOCK, 1)
        try:
            yield
        finally:
            lock_file.seek(0)
            msvcrt.locking(lock_file.fileno(), msvcrt.LK_UNLCK, 1)


def _dpapi(data: bytes, *, protect: bool) -> bytes:
    if os.name != "nt":
        raise VoiceEncryptionError("Le chiffrement des enregistrements exige Windows DPAPI.")

    from ctypes import wintypes

    class DataBlob(ctypes.Structure):
        _fields_ = [
            ("cbData", wintypes.DWORD),
            ("pbData", ctypes.POINTER(ctypes.c_ubyte)),
        ]

    crypt32 = ctypes.WinDLL("crypt32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    input_buffer = (ctypes.c_ubyte * len(data)).from_buffer_copy(data)
    input_blob = DataBlob(
        len(data),
        ctypes.cast(input_buffer, ctypes.POINTER(ctypes.c_ubyte)),
    )
    output_blob = DataBlob()
    reserved = ctypes.c_void_p()
    prompt = ctypes.c_void_p()
    flags = 0x1
    description = wintypes.LPWSTR()

    if protect:
        function = crypt32.CryptProtectData
        function.argtypes = [
            ctypes.POINTER(DataBlob),
            wintypes.LPCWSTR,
            ctypes.POINTER(DataBlob),
            ctypes.c_void_p,
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.POINTER(DataBlob),
        ]
        succeeded = function(
            ctypes.byref(input_blob),
            "ATLAS voice recording key",
            None,
            reserved,
            prompt,
            flags,
            ctypes.byref(output_blob),
        )
    else:
        function = crypt32.CryptUnprotectData
        function.argtypes = [
            ctypes.POINTER(DataBlob),
            ctypes.POINTER(wintypes.LPWSTR),
            ctypes.POINTER(DataBlob),
            ctypes.c_void_p,
            ctypes.c_void_p,
            wintypes.DWORD,
            ctypes.POINTER(DataBlob),
        ]
        succeeded = function(
            ctypes.byref(input_blob),
            ctypes.byref(description),
            None,
            reserved,
            prompt,
            flags,
            ctypes.byref(output_blob),
        )

    try:
        if not succeeded:
            raise VoiceEncryptionError(
                f"Windows DPAPI a refusé la clé (erreur {ctypes.get_last_error()})."
            )
        return ctypes.string_at(output_blob.pbData, output_blob.cbData)
    finally:
        if output_blob.pbData:
            kernel32.LocalFree.argtypes = [ctypes.c_void_p]
            kernel32.LocalFree.restype = ctypes.c_void_p
            kernel32.LocalFree(ctypes.cast(output_blob.pbData, ctypes.c_void_p))
        if description:
            kernel32.LocalFree.argtypes = [ctypes.c_void_p]
            kernel32.LocalFree.restype = ctypes.c_void_p
            kernel32.LocalFree(ctypes.cast(description, ctypes.c_void_p))


def load_or_create_key(path: str | Path | None = None) -> bytes:
    key_path = Path(path) if path else _default_key_path()
    key_path.parent.mkdir(parents=True, exist_ok=True)
    with _key_lock, _exclusive_key_lock(key_path.with_suffix(key_path.suffix + ".lock")):
        if key_path.exists():
            try:
                key = _dpapi(key_path.read_bytes(), protect=False)
            except OSError as exc:
                raise VoiceEncryptionError("La clé DPAPI des enregistrements est illisible.") from exc
            if len(key) != KEY_SIZE:
                raise VoiceEncryptionError("La clé DPAPI des enregistrements est invalide.")
            return key

        key = os.urandom(KEY_SIZE)
        protected = _dpapi(key, protect=True)
        temporary_path = key_path.with_name(f"{key_path.name}.{uuid.uuid4().hex}.tmp")
        try:
            with temporary_path.open("xb") as destination:
                destination.write(protected)
                destination.flush()
                os.fsync(destination.fileno())
            os.replace(temporary_path, key_path)
        finally:
            temporary_path.unlink(missing_ok=True)
        return key


def load_existing_key(path: str | Path | None = None) -> bytes:
    key_path = Path(path) if path else _default_key_path()
    try:
        protected = key_path.read_bytes()
    except FileNotFoundError as exc:
        raise VoiceEncryptionError("La clé DPAPI des enregistrements est absente.") from exc
    except OSError as exc:
        raise VoiceEncryptionError("La clé DPAPI des enregistrements est illisible.") from exc

    key = _dpapi(protected, protect=False)
    if len(key) != KEY_SIZE:
        raise VoiceEncryptionError("La clé DPAPI des enregistrements est invalide.")
    return key


def encrypt_bytes(plaintext: bytes, key: bytes, associated_data: bytes) -> bytes:
    if len(key) != KEY_SIZE:
        raise VoiceEncryptionError("La clé AES-GCM doit contenir 256 bits.")
    nonce = os.urandom(NONCE_SIZE)
    encryptor = Cipher(algorithms.AES(key), modes.GCM(nonce)).encryptor()
    encryptor.authenticate_additional_data(associated_data)
    ciphertext = encryptor.update(plaintext) + encryptor.finalize()
    return audio_envelope_header(nonce) + ciphertext + encryptor.tag


def audio_envelope_header(nonce: bytes) -> bytes:
    if len(nonce) != NONCE_SIZE:
        raise VoiceEncryptionError("Le nonce AES-GCM est invalide.")
    return ENVELOPE_MAGIC + bytes((ENVELOPE_VERSION,)) + nonce


def begin_recording_encryption(key: bytes, recording_id: str) -> tuple[bytes, CipherContext]:
    if len(key) != KEY_SIZE:
        raise VoiceEncryptionError("La clé AES-GCM doit contenir 256 bits.")
    nonce = os.urandom(NONCE_SIZE)
    encryptor = Cipher(algorithms.AES(key), modes.GCM(nonce)).encryptor()
    encryptor.authenticate_additional_data(f"audio:{recording_id}".encode("ascii"))
    return audio_envelope_header(nonce), encryptor


def decrypt_bytes(envelope: bytes, key: bytes, associated_data: bytes) -> bytes:
    header_size = len(ENVELOPE_MAGIC) + 1 + NONCE_SIZE
    if (
        len(key) != KEY_SIZE
        or len(envelope) < header_size + TAG_SIZE
        or not envelope.startswith(ENVELOPE_MAGIC)
        or envelope[len(ENVELOPE_MAGIC)] != ENVELOPE_VERSION
    ):
        raise VoiceEncryptionError("Enveloppe audio chiffrée invalide ou non prise en charge.")

    nonce_start = len(ENVELOPE_MAGIC) + 1
    nonce = envelope[nonce_start : nonce_start + NONCE_SIZE]
    ciphertext = envelope[header_size:-TAG_SIZE]
    tag = envelope[-TAG_SIZE:]
    decryptor = Cipher(algorithms.AES(key), modes.GCM(nonce, tag)).decryptor()
    decryptor.authenticate_additional_data(associated_data)
    try:
        return decryptor.update(ciphertext) + decryptor.finalize()
    except InvalidTag as exc:
        raise VoiceEncryptionError("L’intégrité de l’enregistrement chiffré est invalide.") from exc


def encrypt_recording_audio(data: bytes, key: bytes, recording_id: str) -> bytes:
    return encrypt_bytes(data, key, f"audio:{recording_id}".encode("ascii"))


def decrypt_recording_audio(envelope: bytes, key: bytes, recording_id: str) -> bytes:
    return decrypt_bytes(envelope, key, f"audio:{recording_id}".encode("ascii"))


def encrypt_recording_metadata(
    metadata: dict[str, object],
    key: bytes,
    recording_id: str,
) -> str:
    serialized = json.dumps(
        metadata,
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf-8")
    encrypted = encrypt_bytes(serialized, key, f"metadata:{recording_id}".encode("ascii"))
    return METADATA_PREFIX + base64.b64encode(encrypted).decode("ascii")


def decrypt_recording_metadata(
    encrypted_value: str,
    key: bytes,
    recording_id: str,
) -> dict[str, object]:
    if not encrypted_value.startswith(METADATA_PREFIX):
        raise VoiceEncryptionError("Les métadonnées chiffrées ont un format invalide.")
    try:
        envelope = base64.b64decode(encrypted_value[len(METADATA_PREFIX) :], validate=True)
        metadata = json.loads(
            decrypt_bytes(
                envelope,
                key,
                f"metadata:{recording_id}".encode("ascii"),
            )
        )
    except (ValueError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise VoiceEncryptionError("Les métadonnées chiffrées sont illisibles.") from exc
    if not isinstance(metadata, dict):
        raise VoiceEncryptionError("Les métadonnées chiffrées ont une structure invalide.")
    return metadata
