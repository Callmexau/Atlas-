import asyncio

from app.config import Settings
from app.modules.voice import LocalPiperTTSProvider, VoiceProviderRouter


def _install_fake_piper(local_app_data):
    piper_root = local_app_data / "Atlas" / "Audio"
    executable = piper_root / "piper-1.9.0" / "Scripts" / "piper.exe"
    executable.parent.mkdir(parents=True)
    executable.write_bytes(b"test executable")
    models = (
        piper_root / "models" / "piper" / "fr_FR-upmc-medium.onnx",
        piper_root / "models" / "piper" / "en_GB-northern_english_male-medium.onnx",
    )
    for model in models:
        model.parent.mkdir(parents=True, exist_ok=True)
        model.write_bytes(b"test model")
        model.with_suffix(model.suffix + ".json").write_text("{}", encoding="utf-8")
    return executable, models


class FakePiperProcess:
    returncode = 0

    def __init__(self, output):
        self.output = output
        self.input = None

    async def communicate(self, input=None):
        self.input = input
        return self.output, b""


def _wav():
    header = bytearray(44)
    header[0:4] = b"RIFF"
    header[8:12] = b"WAVE"
    return bytes(header)


def test_local_piper_requires_both_models_and_executable(monkeypatch, tmp_path):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    settings = Settings(_env_file=None)
    assert LocalPiperTTSProvider(settings).configuration_status().status == "configuration_required"

    _install_fake_piper(tmp_path)
    assert LocalPiperTTSProvider(settings).configuration_status().status == "connected"


def test_local_piper_synthesizes_to_wav_stdout_without_writing_output_files(
    monkeypatch,
    tmp_path,
):
    executable, models = _install_fake_piper(tmp_path)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    settings = Settings(_env_file=None)
    process = FakePiperProcess(_wav())
    command = []

    async def create_process(*args, **kwargs):
        command.extend(args)
        return process

    monkeypatch.setattr("app.modules.voice.asyncio.create_subprocess_exec", create_process)
    result = asyncio.run(
        VoiceProviderRouter().open_synthesis_stream(
            "local",
            "Bonjour.",
            "fr-FR",
            1.0,
            settings,
        )
    )

    assert result.media_type == "audio/wav"
    assert result.data == _wav()
    assert command[0] == str(executable)
    assert command[command.index("--model") + 1] == str(models[0])
    assert command[command.index("--output_file") + 1] == "-"
    assert process.input == "Bonjour.\n".encode("utf-8")


def test_local_piper_provider_test_synthesizes_both_languages(monkeypatch, tmp_path):
    _install_fake_piper(tmp_path)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    monkeypatch.setattr(
        "app.modules.voice.get_settings",
        lambda: Settings(_env_file=None),
    )
    process_calls = []

    async def create_process(*args, **kwargs):
        process_calls.append(args)
        return FakePiperProcess(_wav())

    monkeypatch.setattr("app.modules.voice.asyncio.create_subprocess_exec", create_process)
    result = asyncio.run(VoiceProviderRouter().test_provider("local"))

    assert result.status == "connected"
    assert len(process_calls) == 2
    assert process_calls[0][process_calls[0].index("--model") + 1].endswith(
        "fr_FR-upmc-medium.onnx"
    )
    assert process_calls[1][process_calls[1].index("--model") + 1].endswith(
        "en_GB-northern_english_male-medium.onnx"
    )
