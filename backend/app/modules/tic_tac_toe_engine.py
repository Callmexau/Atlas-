from __future__ import annotations

import uuid

from ..sentinel import OperationCategory, sentinel


_MATE_SCORE = 100
_games: dict[str, dict] = {}
_CENTER_FIRST = (4, 0, 2, 6, 8, 1, 3, 5, 7)
_LINES = (
    (0, 1, 2), (3, 4, 5), (6, 7, 8),
    (0, 3, 6), (1, 4, 7), (2, 5, 8),
    (0, 4, 8), (2, 4, 6),
)


def new_game(game_id: str | None = None) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    game_id = game_id or str(uuid.uuid4())
    _games[game_id] = {
        "board": [0] * 9,
        "turn": 1,
        "history": [],
        "last_move": None,
        "result": "in_progress",
    }
    return position(game_id)


def restore_game(game_id: str, saved_state: object) -> dict:
    moves = saved_state.get("moves", []) if isinstance(saved_state, dict) else []
    if not isinstance(moves, list) or not all(isinstance(index, int) for index in moves):
        raise ValueError("Historique Morpion enregistré invalide")
    new_game(game_id)
    for index in moves:
        play_move(game_id, index // 3, index % 3, actor="restore")
    return position(game_id)


def serialize_game(game_id: str) -> dict:
    return {"version": 1, "moves": list(_get_game(game_id)["history"])}


def set_result(game_id: str, result: str) -> None:
    if result not in {"white_win", "black_win", "draw", "abandoned"}:
        raise ValueError("Résultat de partie invalide")
    _get_game(game_id)["result"] = result


def position(game_id: str) -> dict:
    game = _get_game(game_id)
    if game["result"] == "in_progress":
        winner = _winner(game["board"])
        if winner:
            game["result"] = "white_win" if winner == 1 else "black_win"
        elif not _legal_moves(game["board"]):
            game["result"] = "draw"
    return {
        "game_id": game_id,
        "board": [game["board"][index:index + 3] for index in range(0, 9, 3)],
        "turn": "white" if game["turn"] == 1 else "black",
        "legal_moves": [
            {"row": index // 3, "column": index % 3}
            for index in _legal_moves(game["board"])
        ],
        "history": list(game["history"]),
        "last_move": game["last_move"],
        "game_over": game["result"] != "in_progress",
        "result": game["result"],
    }


def play_move(game_id: str, row: int, column: int, actor: str = "player") -> dict:
    if actor == "player":
        sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    game = _get_game(game_id)
    if game["result"] != "in_progress":
        raise ValueError("La partie est terminée")
    if actor == "player" and game["turn"] != 1:
        raise ValueError("Ce n'est pas le tour du joueur")
    if not isinstance(row, int) or not isinstance(column, int) or not (0 <= row < 3 and 0 <= column < 3):
        raise ValueError("Case de Morpion invalide")
    index = row * 3 + column
    if game["board"][index] != 0:
        raise ValueError("Cette case est déjà occupée")
    piece = game["turn"]
    game["board"][index] = piece
    game["history"].append(index)
    game["last_move"] = {
        "row": row,
        "column": column,
        "player": "white" if piece == 1 else "black",
    }
    winner = _winner(game["board"])
    if winner:
        game["result"] = "white_win" if winner == 1 else "black_win"
    elif not _legal_moves(game["board"]):
        game["result"] = "draw"
    else:
        game["turn"] *= -1
    return position(game_id)


def ai_move(game_id: str, difficulty: int = 1) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    game = _get_game(game_id)
    if game["turn"] != -1 and game["result"] == "in_progress":
        raise ValueError("Ce n'est pas le tour d'A.T.L.A.S.")
    if game["result"] != "in_progress":
        return position(game_id)
    difficulty = min(max(difficulty, 1), 6)
    depth = (1, 2, 3, 4, 9, 9)[difficulty - 1]
    choices: list[tuple[int, int]] = []
    for index in _ordered(_legal_moves(game["board"])):
        board = game["board"][:]
        board[index] = -1
        score = _search(board, 1, depth - 1, 1)
        choices.append((score, index))
    choices.sort(key=lambda item: (-item[0], _CENTER_FIRST.index(item[1])))
    candidate_count = (5, 4, 3, 2, 2, 1)[difficulty - 1]
    seed = sum((index + 1) * piece for index, piece in enumerate(game["board"]))
    index = choices[seed % min(candidate_count, len(choices))][1]
    return play_move(game_id, index // 3, index % 3, actor="engine")


def _search(board: list[int], turn: int, depth: int, ply: int) -> int:
    winner = _winner(board)
    if winner == -1:
        return _MATE_SCORE - ply
    if winner == 1:
        return -_MATE_SCORE + ply
    legal = _legal_moves(board)
    if not legal:
        return 0
    if depth <= 0:
        return 0
    scores = []
    for index in _ordered(legal):
        next_board = board[:]
        next_board[index] = turn
        scores.append(_search(next_board, -turn, depth - 1, ply + 1))
    return max(scores) if turn == -1 else min(scores)


def _winner(board: list[int]) -> int:
    for line in _LINES:
        first = board[line[0]]
        if first and all(board[index] == first for index in line[1:]):
            return first
    return 0


def _legal_moves(board: list[int]) -> list[int]:
    return [index for index, piece in enumerate(board) if piece == 0]


def _ordered(moves: list[int]) -> list[int]:
    return sorted(moves, key=_CENTER_FIRST.index)


def _get_game(game_id: str) -> dict:
    game = _games.get(game_id)
    if game is None:
        raise KeyError("Partie introuvable")
    return game
