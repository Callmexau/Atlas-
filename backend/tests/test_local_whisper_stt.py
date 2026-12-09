import io
import math
import struct
import wave

import pytest

from app.modules.voice import LocalWhisperSTTProvider


def build_wav(sample_rate=16_000, duration=0.5, amplitude=8000):
    samples = [
        round(amplitude * math.sin(2 * math.pi * 440 * index / sample_rate))
        for index in range(round(sample_rate * duration))
    ]
    output = io.BytesIO()
    with wave.open(output, "wb") as target:
        target.setnchannels(1)
        target.setsampwidth(2)
        target.setframerate(sample_rate)
        target.writeframes(b"".join(struct.pack("<h", sample) for sample in samples))
    return output.getvalue()


def test_local_whisper_accepts_bounded_mono_16khz_pcm():
    assert LocalWhisperSTTProvider._validate_wav(build_wav()) == 0.5


def test_local_whisper_rejects_silence_and_short_audio():
    silence = io.BytesIO()
    with wave.open(silence, "wb") as target:
        target.setnchannels(1)
        target.setsampwidth(2)
        target.setframerate(16_000)
        target.writeframes(b"\x00\x00" * 8000)
    with pytest.raises(ValueError, match="silencieux"):
        LocalWhisperSTTProvider._validate_wav(silence.getvalue())

    with pytest.raises(ValueError, match="0,35 et 30 secondes"):
        LocalWhisperSTTProvider._validate_wav(build_wav(duration=0.2))


def test_local_whisper_rejects_unexpected_sample_rate():
    with pytest.raises(ValueError, match="mono PCM 16 bits à 16 kHz"):
        LocalWhisperSTTProvider._validate_wav(build_wav(sample_rate=48_000))
