from __future__ import annotations

import json
import math

from sqlalchemy.orm import Session

from ..models import GameProgress


GAME_TYPES = ("chess", "draughts_10x10", "connect4", "tic_tac_toe")
GAME_LEVELS = ("Débutant", "Facile", "Intermédiaire", "Avancé", "Expert", "Maître")


def ensure_progress(db: Session, game_type: str) -> GameProgress:
    if game_type not in GAME_TYPES:
        raise ValueError("Jeu non pris en charge")
    progress = db.get(GameProgress, game_type)
    if progress is None:
        progress = GameProgress(game_type=game_type)
        db.add(progress)
        db.flush()
    return progress


def resolve_difficulty(
    db: Session,
    game_type: str,
    override: int | None = None,
) -> tuple[int, bool]:
    progress = ensure_progress(db, game_type)
    if override is not None:
        return min(max(override, 1), 6), False
    if progress.adaptive:
        return progress.estimated_level, True
    return progress.manual_difficulty, False


def progress_payload(progress: GameProgress) -> dict:
    return {
        "game_type": progress.game_type,
        "adaptive": progress.adaptive,
        "manual_difficulty": progress.manual_difficulty,
        "estimated_level": progress.estimated_level,
        "level_name": GAME_LEVELS[progress.estimated_level - 1],
        "player_side": progress.player_side,
        "animations": progress.animations,
        "sound": progress.sound,
        "commentary": progress.commentary,
        "games_played": progress.games_played,
        "wins": progress.wins,
        "losses": progress.losses,
        "draws": progress.draws,
        "rating": round(progress.rating),
        "games_at_level": progress.games_at_level,
        "avg_decision_quality": round(progress.avg_decision_quality, 3),
        "tactical_errors": progress.tactical_errors,
        "missed_opportunities": progress.missed_opportunities,
    }


def record_completed_game(
    db: Session,
    game_type: str,
    result: str,
    player_side: str,
    decision_quality: float = 0.5,
    tactical_errors: int = 0,
    missed_opportunities: int = 0,
) -> None:
    if result == "abandoned" or result == "in_progress":
        return
    if not math.isfinite(decision_quality) or not 0 <= decision_quality <= 1:
        raise ValueError("La qualité des décisions doit être comprise entre 0 et 1.")
    if tactical_errors < 0 or missed_opportunities < 0:
        raise ValueError("Les statistiques tactiques ne peuvent pas être négatives.")
    progress = ensure_progress(db, game_type)
    if result == f"{player_side}_win":
        outcome = 1
        progress.wins += 1
    elif result in {"white_win", "black_win"}:
        outcome = 0
        progress.losses += 1
    elif result == "draw":
        outcome = 0.5
        progress.draws += 1
    else:
        raise ValueError("Résultat de partie inconnu")

    previous_games = progress.games_played
    progress.games_played += 1
    progress.avg_decision_quality = (
        decision_quality
        if previous_games == 0
        else (progress.avg_decision_quality * previous_games + decision_quality)
        / progress.games_played
    )
    progress.tactical_errors += tactical_errors
    progress.missed_opportunities += missed_opportunities
    opponent_rating = 800 + (progress.estimated_level - 1) * 150
    expected = 1 / (1 + 10 ** ((opponent_rating - progress.rating) / 400))
    progress.rating += 24 * (outcome - expected)

    level_results = json.loads(progress.level_results)
    if not isinstance(level_results, list):
        raise ValueError("Historique de progression de jeu invalide.")
    level_results.append({
        "outcome": outcome,
        "quality": decision_quality,
    })
    progress.games_at_level += 1
    if len(level_results) >= 6:
        sample = level_results[-6:]
        normalized = [_result_sample(item) for item in sample]
        avg_outcome = sum(item[0] for item in normalized) / len(normalized)
        avg_quality = sum(item[1] for item in normalized) / len(normalized)
        avg_performance = sum(
            0.8 * item[0] + 0.2 * item[1]
            for item in normalized
        ) / len(normalized)
        if (
            avg_performance >= 0.8
            and avg_quality >= 0.6
            and progress.estimated_level < len(GAME_LEVELS)
        ):
            progress.estimated_level += 1
            progress.games_at_level = 0
            level_results = []
        elif (
            (avg_performance <= 0.3 or (avg_quality <= 0.3 and avg_outcome < 0.5))
            and progress.estimated_level > 1
        ):
            progress.estimated_level -= 1
            progress.games_at_level = 0
            level_results = []
        else:
            level_results = sample
            progress.games_at_level = len(sample)
    progress.level_results = json.dumps(level_results, separators=(",", ":"))


def _result_sample(value: object) -> tuple[float, float]:
    if isinstance(value, dict):
        outcome = value.get("outcome")
        quality = value.get("quality", 0.5)
        if (
            isinstance(outcome, (int, float))
            and isinstance(quality, (int, float))
            and math.isfinite(outcome)
            and math.isfinite(quality)
        ):
            return min(1.0, max(0.0, float(outcome))), min(1.0, max(0.0, float(quality)))
        raise ValueError("Échantillon de progression de jeu invalide.")
    if isinstance(value, (int, float)) and math.isfinite(value):
        return min(1.0, max(0.0, float(value))), 0.5
    raise ValueError("Échantillon de progression de jeu invalide.")
