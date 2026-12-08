import pytest

from app.modules.voice_commands import VOICE_COMMANDS, interpret_voice_command


@pytest.mark.parametrize(
    ("phrase", "command_id"),
    [
        ("Atlas, note cette idée", "recording_start"),
        ("Note cette idée : préparer le lancement", "recording_start"),
        ("Atlas, reprends l'écoute", "microphone_resume_request"),
        ("mode privé", "private_mode"),
        ("arrête de m'écouter", "microphone_mute"),
        ("silence Atlas", "interrupt_speech"),
        ("Off", "standby"),
        ("Endgame", "shutdown_request"),
        ("retrouve mon idée sur le budget", "recording_search"),
        ("pause enregistrement", "recording_pause"),
    ],
)
def test_voice_command_phrases_map_to_the_expected_action(phrase, command_id):
    match = interpret_voice_command(phrase)

    assert match is not None
    assert match["id"] == command_id


def test_every_registered_alias_is_recognized():
    for command in VOICE_COMMANDS:
        for alias in command.aliases:
            match = interpret_voice_command(alias)

            assert match is not None, alias
            assert match["id"] == command.id, alias


def test_priority_prefers_privacy_and_emergency_actions():
    assert interpret_voice_command("Atlas, arrête de m'écouter")["action"] == "microphone_mute"
    assert interpret_voice_command("arrêt d'urgence")["action"] == "emergency_stop"


def test_shutdown_requires_confirmation_and_never_matches_inside_normal_speech():
    shutdown = interpret_voice_command("Endgame")

    assert shutdown is not None
    assert shutdown["requires_confirmation"] is True
    assert interpret_voice_command("off, éteins les lumières") is None
    assert interpret_voice_command("le jeu Endgame est terminé") is None


def test_recording_search_returns_only_the_search_payload():
    match = interpret_voice_command("Atlas, retrouve mon idée sur le plan de lancement")

    assert match is not None
    assert match["action"] == "recording_search"
    assert match["payload"] == "le plan de lancement"


def test_command_interpreter_api_requires_voice_request_header_and_returns_match():
    import fastapi.testclient

    import app.main as main

    client = fastapi.testclient.TestClient(main.app)
    denied = client.post(
        "/api/voice/commands/interpret",
        json={"text": "Endgame"},
    )
    assert denied.status_code == 403

    interpreted = client.post(
        "/api/voice/commands/interpret",
        json={"text": "Endgame"},
        headers={"X-Atlas-Voice-Request": "1"},
    )
    assert interpreted.status_code == 200
    result = interpreted.json()
    assert result["matched"] is True
    assert result["command"]["action"] == "shutdown_request"
    assert result["command"]["requires_confirmation"] is True

    ordinary = client.post(
        "/api/voice/commands/interpret",
        json={"text": "Explique-moi le projet."},
        headers={"X-Atlas-Voice-Request": "1"},
    )
    assert ordinary.status_code == 200
    assert ordinary.json() == {"matched": False, "command": None}
