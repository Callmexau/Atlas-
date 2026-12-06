from __future__ import annotations

import os
import random
import uuid

import chess
import chess.engine

from ..sentinel import OperationCategory, sentinel


_games: dict[str, chess.Board] = {}
_history: dict[str, list[str]] = {}


def new_game(fen: str | None = None) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    game_id = str(uuid.uuid4())
    board = chess.Board(fen) if fen else chess.Board()
    _games[game_id] = board
    _history[game_id] = []
    return position(game_id)


def position(game_id: str) -> dict:
    board = _games.get(game_id)
    if board is None:
        raise KeyError("Partie introuvable")
    return {
        "game_id": game_id,
        "fen": board.fen(),
        "turn": "white" if board.turn else "black",
        "check": board.is_check(),
        "checkmate": board.is_checkmate(),
        "stalemate": board.is_stalemate(),
        "draw": board.is_insufficient_material() or board.is_seventyfive_moves() or board.is_fivefold_repetition(),
        "legal_moves": [move.uci() for move in board.legal_moves],
        "history": _history[game_id],
    }


def play_move(game_id: str, uci: str) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    board = _games.get(game_id)
    if board is None:
        raise KeyError("Partie introuvable")
    try:
        move = chess.Move.from_uci(uci.lower())
    except ValueError as exc:
        raise ValueError("Format de coup invalide") from exc
    if move not in board.legal_moves:
        raise ValueError("Coup illégal")
    san = board.san(move)
    board.push(move)
    _history[game_id].append(san)
    return position(game_id)


def ai_move(game_id: str, difficulty: int = 2, think_time: float = 0.5) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    board = _games.get(game_id)
    if board is None:
        raise KeyError("Partie introuvable")
    if board.is_game_over():
        return position(game_id)

    stockfish = os.getenv("STOCKFISH_PATH")
    if stockfish and os.path.isfile(stockfish):
        with chess.engine.SimpleEngine.popen_uci(stockfish) as engine:
            limit = chess.engine.Limit(time=min(max(think_time, 0.1), 5.0))
            result = engine.play(board, limit)
            move = result.move
    else:
        move = _fallback_move(board, difficulty)

    if move is None:
        return position(game_id)
    san = board.san(move)
    board.push(move)
    _history[game_id].append(san)
    return position(game_id)


def _fallback_move(board: chess.Board, difficulty: int) -> chess.Move | None:
    legal = list(board.legal_moves)
    if not legal:
        return None
    values = {
        chess.PAWN: 100,
        chess.KNIGHT: 320,
        chess.BISHOP: 330,
        chess.ROOK: 500,
        chess.QUEEN: 900,
        chess.KING: 20000,
    }
    scored: list[tuple[int, chess.Move]] = []
    for move in legal:
        score = random.randint(0, 30)
        captured = board.piece_at(move.to_square)
        if captured:
            score += values.get(captured.piece_type, 0)
        board.push(move)
        if board.is_checkmate():
            score += 100000
        elif board.is_check():
            score += 80
        board.pop()
        scored.append((score, move))

    scored.sort(key=lambda item: item[0], reverse=True)
    top = 1 if difficulty >= 3 else 3 if difficulty == 2 else 7
    return random.choice(scored[: min(top, len(scored))])[1]
