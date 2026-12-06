from __future__ import annotations

import logging
import os
import time
import uuid

import chess
import chess.engine

from ..sentinel import OperationCategory, sentinel


logger = logging.getLogger(__name__)
_games: dict[str, chess.Board] = {}
_history: dict[str, list[str]] = {}
_uci_history: dict[str, list[str]] = {}
_initial_fen: dict[str, str] = {}
_last_move: dict[str, dict | None] = {}
_result_override: dict[str, str | None] = {}

_PIECE_VALUES = {
    chess.PAWN: 100,
    chess.KNIGHT: 320,
    chess.BISHOP: 335,
    chess.ROOK: 500,
    chess.QUEEN: 900,
    chess.KING: 0,
}
_MATE_SCORE = 100_000


def new_game(
    fen: str | None = None,
    game_id: str | None = None,
) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    game_id = game_id or str(uuid.uuid4())
    board = chess.Board(fen) if fen else chess.Board()
    _games[game_id] = board
    _history[game_id] = []
    _uci_history[game_id] = []
    _initial_fen[game_id] = board.fen()
    _last_move[game_id] = None
    _result_override[game_id] = None
    return position(game_id)


def restore_game(game_id: str, saved_state: object) -> dict:
    if isinstance(saved_state, dict):
        initial_fen = saved_state.get("initial_fen")
        moves = saved_state.get("moves", [])
    else:
        initial_fen = None
        moves = saved_state if isinstance(saved_state, list) else []
    if not isinstance(moves, list) or not all(isinstance(move, str) for move in moves):
        raise ValueError("Historique d'échecs enregistré invalide")

    state = new_game(initial_fen if isinstance(initial_fen, str) else None, game_id)
    for uci in moves:
        board = _games[game_id]
        try:
            move = chess.Move.from_uci(uci)
        except ValueError as exc:
            raise ValueError("Historique d'échecs enregistré invalide") from exc
        if move not in board.legal_moves:
            raise ValueError("Historique d'échecs enregistré illégal")
        _push_move(game_id, move)
        state = position(game_id)
    return state


def serialize_game(game_id: str) -> dict:
    _get_board(game_id)
    return {
        "version": 1,
        "initial_fen": _initial_fen[game_id],
        "moves": list(_uci_history[game_id]),
    }


def set_result(game_id: str, result: str) -> None:
    _get_board(game_id)
    if result not in {"white_win", "black_win", "draw", "abandoned"}:
        raise ValueError("Résultat de partie invalide")
    _result_override[game_id] = result


def position(game_id: str) -> dict:
    board = _get_board(game_id)
    outcome = board.outcome(claim_draw=True)
    result = _result_override[game_id] or "in_progress"
    if result == "in_progress" and outcome is not None:
        if outcome.winner is None:
            result = "draw"
        else:
            result = "white_win" if outcome.winner == chess.WHITE else "black_win"
    return {
        "game_id": game_id,
        "fen": board.fen(),
        "turn": "white" if board.turn else "black",
        "check": board.is_check(),
        "checkmate": board.is_checkmate(),
        "stalemate": board.is_stalemate(),
        "draw": result == "draw",
        "result": result,
        "game_over": result != "in_progress",
        "legal_moves": [move.uci() for move in board.legal_moves],
        "history": list(_history[game_id]),
        "last_move": _last_move[game_id],
    }


def play_move(game_id: str, uci: str) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    board = _get_board(game_id)
    if _result_override[game_id] is not None:
        raise ValueError("La partie est terminée")
    if board.turn != chess.WHITE:
        raise ValueError("Ce n'est pas le tour du joueur")
    if board.is_game_over(claim_draw=True):
        raise ValueError("La partie est terminée")
    try:
        move = chess.Move.from_uci(uci.lower())
    except ValueError as exc:
        raise ValueError("Format de coup invalide") from exc
    if move not in board.legal_moves:
        raise ValueError("Coup illégal")
    _push_move(game_id, move)
    return position(game_id)


def ai_move(game_id: str, difficulty: int = 2, think_time: float = 0.5) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    board = _get_board(game_id)
    if _result_override[game_id] is not None:
        return position(game_id)
    if board.turn != chess.BLACK:
        raise ValueError("Ce n'est pas le tour d'A.T.L.A.S.")
    if board.is_game_over(claim_draw=True):
        return position(game_id)

    difficulty = min(max(difficulty, 1), 6)
    stockfish = os.getenv("STOCKFISH_PATH")
    move = None
    if stockfish and os.path.isfile(stockfish):
        try:
            with chess.engine.SimpleEngine.popen_uci(stockfish) as engine:
                depth, seconds = _difficulty_limits(difficulty, think_time)
                if "Skill Level" in engine.options:
                    engine.configure({"Skill Level": (0, 3, 6, 10, 15, 20)[difficulty - 1]})
                result = engine.play(board, chess.engine.Limit(depth=depth, time=seconds))
                move = result.move
        except (chess.engine.EngineError, OSError):
            logger.exception("Stockfish indisponible; utilisation du moteur interne.")
    if move is None:
        move = _search_move(board, difficulty, think_time)
    if move is None:
        return position(game_id)
    _push_move(game_id, move)
    return position(game_id)


def _get_board(game_id: str) -> chess.Board:
    board = _games.get(game_id)
    if board is None:
        raise KeyError("Partie introuvable")
    return board


def _push_move(game_id: str, move: chess.Move) -> None:
    board = _games[game_id]
    san = board.san(move)
    captured = board.is_capture(move)
    captured_square = move.to_square
    if captured and board.is_en_passant(move):
        captured_square += -8 if board.turn == chess.WHITE else 8
    promotion = move.promotion
    rook_move = None
    if board.is_castling(move):
        rank = chess.square_rank(move.from_square)
        kingside = board.is_kingside_castling(move)
        rook_from = chess.square(7 if kingside else 0, rank)
        rook_to = chess.square(5 if kingside else 3, rank)
        rook_move = {
            "from": [7 - rank, chess.square_file(rook_from)],
            "to": [7 - rank, chess.square_file(rook_to)],
        }
    board.push(move)
    _history[game_id].append(san)
    _uci_history[game_id].append(move.uci())
    _last_move[game_id] = {
        "uci": move.uci(),
        "san": san,
        "capture": captured,
        "captured_square": (
            [7 - chess.square_rank(captured_square), chess.square_file(captured_square)]
            if captured
            else None
        ),
        "promotion": chess.piece_name(promotion) if promotion else None,
        "rook_move": rook_move,
        "check": board.is_check(),
        "checkmate": board.is_checkmate(),
    }


def _difficulty_limits(difficulty: int, think_time: float) -> tuple[int, float]:
    depth = {1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 7}[difficulty]
    minimum = {1: 0.1, 2: 0.15, 3: 0.25, 4: 0.4, 5: 0.7, 6: 1.2}[difficulty]
    seconds = min(max(think_time, minimum), 5.0)
    return depth, seconds


class _SearchTimeout(Exception):
    pass


def _search_move(
    board: chess.Board,
    difficulty: int,
    think_time: float,
) -> chess.Move | None:
    legal = list(board.legal_moves)
    if not legal:
        return None

    max_depth, seconds = _difficulty_limits(difficulty, think_time)
    deadline = time.monotonic() + seconds
    node_limit = {1: 2_000, 2: 8_000, 3: 20_000, 4: 60_000, 5: 150_000, 6: 350_000}[difficulty]
    context = {"nodes": 0, "deadline": deadline, "limit": node_limit}
    transposition: dict[tuple[str, int], int] = {}
    completed: list[tuple[int, chess.Move]] = []

    for depth in range(1, max_depth + 1):
        iteration: list[tuple[int, chess.Move]] = []
        alpha = -_MATE_SCORE
        try:
            for move in _ordered_moves(board):
                board.push(move)
                try:
                    score = -_negamax(
                        board,
                        depth - 1,
                        -_MATE_SCORE,
                        -alpha,
                        context,
                        transposition,
                        1,
                    )
                finally:
                    board.pop()
                iteration.append((score, move))
                alpha = max(alpha, score)
        except _SearchTimeout:
            break
        if iteration:
            completed = iteration

    if not completed:
        seed = sum((index + 1) * ord(char) for index, char in enumerate(board.fen()))
        return legal[seed % len(legal)]
    completed.sort(key=lambda item: item[0], reverse=True)
    candidate_count = (4, 3, 2, 2, 1, 1)[difficulty - 1]
    candidates = completed[: min(candidate_count, len(completed))]
    seed = sum((index + 1) * ord(char) for index, char in enumerate(board.fen()))
    return candidates[seed % len(candidates)][1]


def _negamax(
    board: chess.Board,
    depth: int,
    alpha: int,
    beta: int,
    context: dict[str, float | int],
    table: dict[tuple[str, int], int],
    ply: int,
) -> int:
    context["nodes"] = int(context["nodes"]) + 1
    if int(context["nodes"]) > int(context["limit"]) or (
        int(context["nodes"]) & 127 == 0
        and time.monotonic() >= float(context["deadline"])
    ):
        raise _SearchTimeout

    outcome = board.outcome(claim_draw=True)
    if outcome is not None:
        if outcome.winner is None:
            return 0
        return _MATE_SCORE - ply if outcome.winner == board.turn else -_MATE_SCORE + ply
    if depth <= 0:
        return _quiescence(board, alpha, beta, context, ply, 3)

    key = (board.fen(), depth)
    cached = table.get(key)
    if cached is not None:
        return cached

    original_alpha = alpha
    best = -_MATE_SCORE
    cutoff = False
    for move in _ordered_moves(board):
        board.push(move)
        try:
            score = -_negamax(board, depth - 1, -beta, -alpha, context, table, ply + 1)
        finally:
            board.pop()
        best = max(best, score)
        alpha = max(alpha, score)
        if alpha >= beta:
            cutoff = True
            break
    if not cutoff and original_alpha < best < beta:
        table[key] = best
    return best


def _quiescence(
    board: chess.Board,
    alpha: int,
    beta: int,
    context: dict[str, float | int],
    ply: int,
    remaining: int,
) -> int:
    context["nodes"] = int(context["nodes"]) + 1
    if int(context["nodes"]) > int(context["limit"]) or (
        int(context["nodes"]) & 127 == 0
        and time.monotonic() >= float(context["deadline"])
    ):
        raise _SearchTimeout
    outcome = board.outcome(claim_draw=True)
    if outcome is not None:
        if outcome.winner is None:
            return 0
        return _MATE_SCORE - ply if outcome.winner == board.turn else -_MATE_SCORE + ply

    checked = board.is_check()
    stand_pat = _evaluate(board)
    if remaining <= 0:
        return stand_pat
    if not checked:
        if stand_pat >= beta:
            return beta
        alpha = max(alpha, stand_pat)

    moves = list(board.legal_moves)
    if not checked:
        moves = [move for move in moves if board.is_capture(move) or move.promotion]
    for move in _ordered_moves(board, moves):
        board.push(move)
        try:
            score = -_quiescence(board, -beta, -alpha, context, ply + 1, remaining - 1)
        finally:
            board.pop()
        if score >= beta:
            return beta
        alpha = max(alpha, score)
    return alpha


def _ordered_moves(
    board: chess.Board,
    moves: list[chess.Move] | None = None,
) -> list[chess.Move]:
    candidates = list(board.legal_moves) if moves is None else list(moves)

    def priority(move: chess.Move) -> int:
        score = 0
        if board.is_capture(move):
            captured = board.piece_at(move.to_square)
            if captured is None and board.is_en_passant(move):
                captured_value = _PIECE_VALUES[chess.PAWN]
            else:
                captured_value = _PIECE_VALUES.get(captured.piece_type, 0) if captured else 0
            attacker = board.piece_at(move.from_square)
            attacker_value = _PIECE_VALUES.get(attacker.piece_type, 0) if attacker else 0
            score += captured_value * 10 - attacker_value
        if move.promotion:
            score += _PIECE_VALUES[move.promotion]
        if board.gives_check(move):
            score += 40
        return score

    candidates.sort(key=priority, reverse=True)
    return candidates


def _evaluate(board: chess.Board) -> int:
    score = 0
    for square, piece in board.piece_map().items():
        value = _PIECE_VALUES[piece.piece_type]
        file_index = chess.square_file(square)
        rank_index = chess.square_rank(square)
        center = 7 - (abs(3.5 - file_index) + abs(3.5 - rank_index))
        if piece.piece_type in (chess.KNIGHT, chess.BISHOP):
            value += int(center * 7)
        elif piece.piece_type == chess.PAWN:
            advance = rank_index if piece.color == chess.WHITE else 7 - rank_index
            value += advance * 7 + int(center * 2)
        elif piece.piece_type == chess.ROOK:
            value += int(center * 2)
        score += value if piece.color == chess.WHITE else -value
    return score if board.turn == chess.WHITE else -score
