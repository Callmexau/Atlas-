from __future__ import annotations

import random
import uuid

from ..sentinel import OperationCategory, sentinel

# Board representation: rows 0..9, columns 0..9.
# 1 = light man's? White at bottom; -1 = black at top.
# 2/-2 = kings.
_games: dict[str, dict] = {}


def new_game() -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    board = [[0] * 10 for _ in range(10)]
    for row in range(4):
        for col in range(10):
            if (row + col) % 2 == 1:
                board[row][col] = -1
    for row in range(6, 10):
        for col in range(10):
            if (row + col) % 2 == 1:
                board[row][col] = 1
    game_id = str(uuid.uuid4())
    _games[game_id] = {"board": board, "turn": 1, "history": []}
    return position(game_id)


def _captures(board: list[list[int]], row: int, col: int) -> list[tuple[int, int, int, int]]:
    piece = board[row][col]
    if not piece:
        return []
    dirs = ((-1, -1), (-1, 1), (1, -1), (1, 1)) if abs(piece) == 2 else (
        ((-1, -1), (-1, 1)) if piece == 1 else ((1, -1), (1, 1))
    )
    moves = []
    for dr, dc in dirs:
        mr, mc = row + dr, col + dc
        lr, lc = row + 2 * dr, col + 2 * dc
        if 0 <= lr < 10 and 0 <= lc < 10 and 0 <= mr < 10 and 0 <= mc < 10:
            middle = board[mr][mc]
            if middle and (middle > 0) != (piece > 0) and board[lr][lc] == 0:
                moves.append((lr, lc, mr, mc))
    return moves


def legal_moves(game_id: str) -> list[dict]:
    game = _games.get(game_id)
    if not game:
        raise KeyError("Partie introuvable")
    board, turn = game["board"], game["turn"]
    captures = []
    normal = []
    for row in range(10):
        for col in range(10):
            piece = board[row][col]
            if piece and (piece > 0) == (turn > 0):
                piece_captures = _captures(board, row, col)
                for lr, lc, mr, mc in piece_captures:
                    captures.append({"from": [row, col], "to": [lr, lc], "captured": [mr, mc], "king": abs(piece) == 2})
                if not piece_captures:
                    dirs = ((-1, -1), (-1, 1), (1, -1), (1, 1)) if abs(piece) == 2 else (
                        ((-1, -1), (-1, 1)) if piece == 1 else ((1, -1), (1, 1))
                    )
                    for dr, dc in dirs:
                        nr, nc = row + dr, col + dc
                        if 0 <= nr < 10 and 0 <= nc < 10 and board[nr][nc] == 0:
                            normal.append({"from": [row, col], "to": [nr, nc], "captured": None, "king": abs(piece) == 2})
    return captures if captures else normal


def play_move(game_id: str, from_row: int, from_col: int, to_row: int, to_col: int) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    game = _games.get(game_id)
    if not game:
        raise KeyError("Partie introuvable")
    move = next(
        (item for item in legal_moves(game_id)
         if item["from"] == [from_row, from_col] and item["to"] == [to_row, to_col]),
        None,
    )
    if not move:
        raise ValueError("Coup illégal")
    board = game["board"]
    piece = board[from_row][from_col]
    board[from_row][from_col] = 0
    if move["captured"]:
        cr, cc = move["captured"]
        board[cr][cc] = 0
    board[to_row][to_col] = piece
    if piece == 1 and to_row == 0:
        board[to_row][to_col] = 2
    if piece == -1 and to_row == 9:
        board[to_row][to_col] = -2

    if move["captured"]:
        further = _captures(board, to_row, to_col)
        if further:
            game["turn"] = game["turn"]
            game["history"].append(f"{from_row},{from_col}-{to_row},{to_col}")
            state = position(game_id)
            state["continuation"] = True
            state["legal_moves"] = [
                {"from": [to_row, to_col], "to": [lr, lc], "captured": [mr, mc], "king": abs(piece) == 2}
                for lr, lc, mr, mc in further
            ]
            return state
    game["history"].append(f"{from_row},{from_col}-{to_row},{to_col}")
    game["turn"] *= -1
    return position(game_id)


def ai_move(game_id: str, difficulty: int = 2) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    moves = legal_moves(game_id)
    if not moves:
        return position(game_id)
    captures = [move for move in moves if move["captured"]]
    pool = captures if captures else moves
    pool.sort(key=lambda move: 1 if move["captured"] else 0, reverse=True)
    move = random.choice(pool[: min(max(difficulty, 1), len(pool))])
    fr, fc = move["from"]
    tr, tc = move["to"]
    return play_move(game_id, fr, fc, tr, tc)


def position(game_id: str) -> dict:
    game = _games.get(game_id)
    if not game:
        raise KeyError("Partie introuvable")
    return {
        "game_id": game_id,
        "board": game["board"],
        "turn": "white" if game["turn"] > 0 else "black",
        "legal_moves": legal_moves(game_id),
        "history": game["history"],
    }
