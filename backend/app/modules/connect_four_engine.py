from __future__ import annotations

import uuid

from ..sentinel import OperationCategory, sentinel


ROWS = 6
COLS = 7
_MATE_SCORE = 100_000
_games: dict[str, dict] = {}
_CENTER_ORDER = (3, 2, 4, 1, 5, 0, 6)


def new_game(game_id: str | None = None) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    game_id = game_id or str(uuid.uuid4())
    _games[game_id] = {
        "board": [[0] * COLS for _ in range(ROWS)],
        "turn": 1,
        "history": [],
        "last_move": None,
        "result": "in_progress",
    }
    return position(game_id)


def restore_game(game_id: str, saved_state: object) -> dict:
    moves = saved_state.get("moves", []) if isinstance(saved_state, dict) else []
    if not isinstance(moves, list) or not all(isinstance(column, int) for column in moves):
        raise ValueError("Historique Puissance 4 enregistré invalide")
    new_game(game_id)
    for column in moves:
        if not play_move(game_id, column, actor="restore"):
            raise ValueError("Historique Puissance 4 enregistré illégal")
    return position(game_id)


def serialize_game(game_id: str) -> dict:
    game = _get_game(game_id)
    return {"version": 1, "moves": [int(move) for move in game["history"]]}


def set_result(game_id: str, result: str) -> None:
    if result not in {"white_win", "black_win", "draw", "abandoned"}:
        raise ValueError("Résultat de partie invalide")
    _get_game(game_id)["result"] = result


def position(game_id: str) -> dict:
    game = _get_game(game_id)
    result = game["result"]
    winner = _winner(game["board"])
    if result == "in_progress" and winner:
        result = "white_win" if winner == 1 else "black_win"
        game["result"] = result
    elif result == "in_progress" and not _legal_columns(game["board"]):
        result = "draw"
        game["result"] = result
    return {
        "game_id": game_id,
        "board": [row[:] for row in game["board"]],
        "turn": "white" if game["turn"] == 1 else "black",
        "legal_moves": _legal_columns(game["board"]),
        "history": list(game["history"]),
        "last_move": game["last_move"],
        "game_over": result != "in_progress",
        "result": result,
    }


def play_move(game_id: str, column: int, actor: str = "player") -> bool:
    if actor == "player":
        sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    game = _get_game(game_id)
    if game["result"] != "in_progress":
        raise ValueError("La partie est terminée")
    if actor == "player" and game["turn"] != 1:
        raise ValueError("Ce n'est pas le tour du joueur")
    if not isinstance(column, int) or column not in _legal_columns(game["board"]):
        raise ValueError("Colonne de Puissance 4 invalide ou pleine")
    row = next(row for row in range(ROWS - 1, -1, -1) if game["board"][row][column] == 0)
    piece = game["turn"]
    game["board"][row][column] = piece
    game["history"].append(column)
    game["last_move"] = {"row": row, "column": column, "player": "white" if piece == 1 else "black"}
    winner = _winner(game["board"])
    if winner:
        game["result"] = "white_win" if winner == 1 else "black_win"
    elif not _legal_columns(game["board"]):
        game["result"] = "draw"
    else:
        game["turn"] *= -1
    return True


def ai_move(game_id: str, difficulty: int = 1) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    game = _get_game(game_id)
    if game["turn"] != -1 and game["result"] == "in_progress":
        raise ValueError("Ce n'est pas le tour d'A.T.L.A.S.")
    if game["result"] != "in_progress":
        return position(game_id)
    legal = _legal_columns(game["board"])
    if not legal:
        return position(game_id)
    difficulty = min(max(difficulty, 1), 6)
    depth = (1, 2, 3, 4, 5, 6)[difficulty - 1]
    scored: list[tuple[int, int]] = []
    for column in _ordered(legal):
        board = [row[:] for row in game["board"]]
        _drop(board, column, -1)
        score = _search(board, 1, depth - 1, -_MATE_SCORE, _MATE_SCORE)
        scored.append((score, column))
    scored.sort(key=lambda item: (-item[0], abs(3 - item[1]), item[1]))
    candidate_count = (4, 2, 2, 1, 1, 1)[difficulty - 1]
    candidates = scored[:min(candidate_count, len(scored))]
    tie_seed = sum(
        (row_index + 1) * (column + 1) * value
        for row_index, row in enumerate(game["board"])
        for column, value in enumerate(row)
    )
    chosen = candidates[tie_seed % len(candidates)][1]
    play_move(game_id, chosen, actor="engine")
    return position(game_id)


def _search(board: list[list[int]], turn: int, depth: int, alpha: int, beta: int) -> int:
    winner = _winner(board)
    if winner == -1:
        return _MATE_SCORE + depth
    if winner == 1:
        return -_MATE_SCORE - depth
    legal = _legal_columns(board)
    if not legal:
        return 0
    if depth <= 0:
        return _evaluate(board)
    best = -_MATE_SCORE if turn == -1 else _MATE_SCORE
    for column in _ordered(legal):
        next_board = [row[:] for row in board]
        _drop(next_board, column, turn)
        score = _search(next_board, -turn, depth - 1, alpha, beta)
        if turn == -1:
            best = max(best, score)
            alpha = max(alpha, best)
        else:
            best = min(best, score)
            beta = min(beta, best)
        if alpha >= beta:
            break
    return best


def _evaluate(board: list[list[int]]) -> int:
    score = 0
    for row in range(ROWS):
        for column in range(COLS):
            if board[row][column] == -1:
                score += 4 - abs(3 - column)
    for row in range(ROWS):
        for column in range(COLS):
            for dr, dc in ((0, 1), (1, 0), (1, 1), (1, -1)):
                end_row, end_col = row + 3 * dr, column + 3 * dc
                if not (0 <= end_row < ROWS and 0 <= end_col < COLS):
                    continue
                window = [board[row + step * dr][column + step * dc] for step in range(4)]
                ai_count, player_count = window.count(-1), window.count(1)
                if ai_count and player_count:
                    continue
                if ai_count:
                    score += (0, 1, 8, 70, 0)[ai_count]
                elif player_count:
                    score -= (0, 1, 10, 90, 0)[player_count]
    return score


def _drop(board: list[list[int]], column: int, piece: int) -> int:
    for row in range(ROWS - 1, -1, -1):
        if board[row][column] == 0:
            board[row][column] = piece
            return row
    raise ValueError("Colonne de Puissance 4 pleine")


def _winner(board: list[list[int]]) -> int:
    for row in range(ROWS):
        for column in range(COLS):
            piece = board[row][column]
            if not piece:
                continue
            for dr, dc in ((0, 1), (1, 0), (1, 1), (1, -1)):
                end_row, end_col = row + 3 * dr, column + 3 * dc
                if (
                    0 <= end_row < ROWS
                    and 0 <= end_col < COLS
                    and all(board[row + step * dr][column + step * dc] == piece for step in range(4))
                ):
                    return piece
    return 0


def _legal_columns(board: list[list[int]]) -> list[int]:
    return [column for column in range(COLS) if board[0][column] == 0]


def _ordered(columns: list[int]) -> list[int]:
    return sorted(columns, key=lambda column: _CENTER_ORDER.index(column))


def _get_game(game_id: str) -> dict:
    game = _games.get(game_id)
    if game is None:
        raise KeyError("Partie introuvable")
    return game
