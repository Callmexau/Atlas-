from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass


@dataclass(frozen=True)
class VoiceCommand:
    id: str
    action: str
    priority: int
    aliases: tuple[str, ...]
    requires_confirmation: bool = False
    allow_trailing_text: bool = False


VOICE_COMMANDS = (
    VoiceCommand(
        "emergency_stop",
        "emergency_stop",
        10,
        (
            "arret d urgence",
            "urgence arrete tout",
        ),
        requires_confirmation=True,
    ),
    VoiceCommand(
        "microphone_mute",
        "microphone_mute",
        20,
        (
            "arrete de m ecouter",
            "coupe ton microphone",
        ),
    ),
    VoiceCommand(
        "private_mode",
        "private_mode",
        20,
        (
            "mode prive",
            "confidentialite activee",
        ),
    ),
    VoiceCommand(
        "interrupt_speech",
        "interrupt_speech",
        30,
        (
            "silence atlas",
            "ne dis plus rien",
            "arrete la voix",
            "coupe la voix",
        ),
    ),
    VoiceCommand(
        "shutdown_request",
        "shutdown_request",
        40,
        (
            "je suis ineluctable",
            "endgame",
            "atlas eteins toi",
            "arret systeme",
            "extinction complete",
            "on arrete tout",
        ),
        requires_confirmation=True,
    ),
    VoiceCommand(
        "standby",
        "standby",
        50,
        (
            "off",
            "atlas mets toi en veille",
            "repose toi atlas",
            "tu peux te reposer",
            "on fait une pause",
            "a plus tard atlas",
            "bonne nuit atlas",
            "dors atlas",
        ),
    ),
    VoiceCommand(
        "wake",
        "wake",
        60,
        (
            "atlas",
            "wake up",
            "lumos",
            "wake up daddy shampoo",
            "atlas a moi",
            "reveille toi atlas",
            "tu es la atlas",
            "j ai besoin de toi",
            "reprends du service",
        ),
    ),
    VoiceCommand(
        "microphone_resume_request",
        "microphone_resume_request",
        20,
        (
            "atlas ecoute",
            "tu peux m ecouter",
            "fin du mode prive",
            "reprends l ecoute",
        ),
    ),
    VoiceCommand(
        "recording_start",
        "recording_start",
        70,
        (
            "atlas enregistre",
            "garde une trace de ceci",
            "note cette idee",
            "archive cette reflexion",
            "fais une note",
            "garde ceci",
        ),
        allow_trailing_text=True,
    ),
    VoiceCommand(
        "recording_pause",
        "recording_pause",
        70,
        ("pause enregistrement",),
    ),
    VoiceCommand(
        "recording_resume",
        "recording_resume",
        70,
        ("reprends l enregistrement",),
    ),
    VoiceCommand(
        "recording_stop",
        "recording_stop",
        70,
        ("termine l enregistrement",),
    ),
    VoiceCommand(
        "recording_cancel",
        "recording_cancel",
        70,
        ("annule cet enregistrement",),
    ),
    VoiceCommand(
        "recording_play_last",
        "recording_play_last",
        70,
        ("fais moi ecouter le dernier",),
    ),
    VoiceCommand(
        "recording_search",
        "recording_search",
        70,
        ("retrouve mon idee sur",),
        allow_trailing_text=True,
    ),
)

_COMMANDS_BY_PRIORITY = tuple(
    sorted(VOICE_COMMANDS, key=lambda command: (command.priority, -max(map(len, command.aliases))))
)


def normalize_voice_text(text: str) -> str:
    folded = unicodedata.normalize("NFKD", text.casefold())
    without_marks = "".join(
        character for character in folded if not unicodedata.combining(character)
    )
    return re.sub(r"[^a-z0-9]+", " ", without_marks).strip()


def interpret_voice_command(text: str) -> dict[str, object] | None:
    normalized = normalize_voice_text(text)
    if not normalized:
        return None

    candidates = [normalized]
    if normalized.startswith("atlas "):
        candidates.append(normalized[len("atlas "):])

    for command in _COMMANDS_BY_PRIORITY:
        for alias in command.aliases:
            normalized_alias = normalize_voice_text(alias)
            for candidate in candidates:
                if candidate == normalized_alias:
                    return {
                        "id": command.id,
                        "action": command.action,
                        "priority": command.priority,
                        "requires_confirmation": command.requires_confirmation,
                        "payload": "",
                    }
                if command.allow_trailing_text and candidate.startswith(
                    f"{normalized_alias} "
                ):
                    return {
                        "id": command.id,
                        "action": command.action,
                        "priority": command.priority,
                        "requires_confirmation": command.requires_confirmation,
                        "payload": candidate[len(normalized_alias):].strip(),
                    }
    return None
