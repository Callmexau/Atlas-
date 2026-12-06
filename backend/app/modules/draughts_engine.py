from __future__ import annotations

import time
import uuid
from dataclasses import dataclass

from ..sentinel import OperationCategory, sentinel


Coord = tuple[int, int]
Leg = tuple[Coord, Coord | None]
_DIAGONALS: tuple[Coord, ...] = ((-1, -1), (-1, 1), (1, -1), (1, 1))
_MATE_SCORE = 100_000


@dataclass(frozen=True)
class DraughtsMove:
    start: Coord
    legs: tuple[Leg, ...]

    @property
    def captures(self) -> int:
        return sum(captured is not None for _, captured in self.legs)


_games: dict[str, dict] = {}


def new_game(game_id: str | None = None) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    game_id = game_id or str(uuid.uuid4())
    _games[game_id] = initial_state()
    return position(game_id)


def initial_state() -> dict:
    board = [[0] * 10 for _ in range(10)]
    for row in range(4):
        for col in range(10):
            if (row + col) % 2 == 1:
                board[row][col] = -1
    for row in range(6, 10):
        for col in range(10):
            if (row + col) % 2 == 1:
                board[row][col] = 1
    return {
        "board": board,
        "turn": 1,
        "history": [],
        "actions": [],
        "active_paths": None,
        "pending_captures": [],
        "capture_start": None,
        "capture_action_index": 0,
        "last_move": None,
        "position_counts": {_position_key(board, 1): 1},
        "quiet_king_plies": 0,
        "result": "in_progress",
    }


def restore_game(game_id: str, saved_state: object) -> dict:
    actions = saved_state.get("actions", []) if isinstance(saved_state, dict) else []
    if not isinstance(actions, list):
        raise ValueError("Historique de dames enregistré invalide")
    new_game(game_id)
    game = _games[game_id]
    for action in actions:
        if not isinstance(action, dict):
            raise ValueError("Historique de dames enregistré invalide")
        try:
            start = _as_coord(action["from"])
            destination = _as_coord(action["to"])
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError("Historique de dames enregistré invalide") from exc
        if not _apply_step(game, start, destination):
            raise ValueError("Historique de dames enregistré illégal")
    return position(game_id)


def serialize_game(game_id: str) -> dict:
    game = _get_game(game_id)
    return {"version": 1, "actions": list(game["actions"])}


def set_result(game_id: str, result: str) -> None:
    game = _get_game(game_id)
    if result not in {"white_win", "black_win", "draw", "abandoned"}:
        raise ValueError("Résultat de partie invalide")
    game["result"] = result


def legal_moves(game_id: str) -> list[dict]:
    game = _get_game(game_id)
    paths = game["active_paths"]
    if paths is None:
        paths = _legal_paths(game["board"], game["turn"])
    return _first_legs(paths, game["board"])


def play_move(
    game_id: str,
    from_row: int,
    from_col: int,
    to_row: int,
    to_col: int,
) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    game = _get_game(game_id)
    if game["turn"] != 1:
        raise ValueError("Ce n'est pas le tour du joueur")
    if game["result"] != "in_progress":
        raise ValueError("La partie est terminée")
    if not _apply_step(game, (from_row, from_col), (to_row, to_col)):
        raise ValueError("Coup illégal")
    return position(game_id)


def ai_move(game_id: str, difficulty: int = 2) -> dict:
    sentinel.authorize_or_raise(OperationCategory.GAME, actor="core")
    game = _get_game(game_id)
    if game["turn"] != -1:
        raise ValueError("Ce n'est pas le tour d'A.T.L.A.S.")
    if game["result"] != "in_progress":
        return position(game_id)

    paths = _legal_paths(game["board"], game["turn"])
    if not paths:
        game["result"] = "white_win"
        return position(game_id)
    selected = _choose_move(game["board"], game["turn"], paths, min(max(difficulty, 1), 6))
    current = selected.start
    for destination, _ in selected.legs:
        current_paths = game["active_paths"]
        if current_paths is None:
            current_paths = _legal_paths(game["board"], game["turn"])
            game["active_paths"] = current_paths
        if not _apply_step(game, current, destination):
            raise RuntimeError("Le moteur de dames a sélectionné une action illégale")
        current = destination
    return position(game_id)


def position(game_id: str) -> dict:
    game = _get_game(game_id)
    result = game["result"]
    if result == "in_progress":
        paths = game["active_paths"]
        if paths is None:
            paths = _legal_paths(game["board"], game["turn"])
        if not paths:
            result = "black_win" if game["turn"] == 1 else "white_win"
            game["result"] = result
        elif (
            game["position_counts"].get(_position_key(game["board"], game["turn"]), 0) >= 3
            or game["quiet_king_plies"] >= 50
        ):
            result = "draw"
            game["result"] = result
    return {
        "game_id": game_id,
        "board": [row[:] for row in game["board"]],
        "turn": "white" if game["turn"] > 0 else "black",
        "legal_moves": legal_moves(game_id),
        "history": list(game["history"]),
        "last_move": game["last_move"],
        "continuation": game["active_paths"] is not None,
        "game_over": result != "in_progress",
        "result": result,
    }


def _get_game(game_id: str) -> dict:
    game = _games.get(game_id)
    if game is None:
        raise KeyError("Partie introuvable")
    return game


def _as_coord(value: object) -> Coord:
    if (
        not isinstance(value, (list, tuple))
        or len(value) != 2
        or not all(isinstance(part, int) for part in value)
    ):
        raise ValueError("Coordonnée invalide")
    row, col = value
    if not (0 <= row < 10 and 0 <= col < 10):
        raise ValueError("Coordonnée hors du damier")
    return row, col


def _apply_step(game: dict, start: Coord, destination: Coord) -> bool:
    board = game["board"]
    paths = game["active_paths"]
    if paths is None:
        paths = _legal_paths(board, game["turn"])
    matching = [
        path for path in paths
        if path.start == start and path.legs and path.legs[0][0] == destination
    ]
    if not matching:
        return False

    source_row, source_col = start
    target_row, target_col = destination
    piece = board[source_row][source_col]
    if not piece or (piece > 0) != (game["turn"] > 0) or board[target_row][target_col] != 0:
        return False
    captured = matching[0].legs[0][1]
    if any(path.legs[0][1] != captured for path in matching):
        raise RuntimeError("Action de capture ambiguë")

    if game["capture_start"] is None:
        game["capture_start"] = start
        game["capture_action_index"] = len(game["actions"])
    board[source_row][source_col] = 0
    board[target_row][target_col] = piece
    game["actions"].append({"from": list(start), "to": list(destination)})
    if captured is not None:
        game["pending_captures"].append(captured)

    remaining = [
        DraughtsMove(destination, path.legs[1:])
        for path in matching
        if len(path.legs) > 1
    ]
    if remaining:
        game["active_paths"] = remaining
        return True

    for row, col in game["pending_captures"]:
        board[row][col] = 0
    if piece == 1 and target_row == 0:
        board[target_row][target_col] = 2
    elif piece == -1 and target_row == 9:
        board[target_row][target_col] = -2
    game["history"].append(_format_move(
        game["capture_start"],
        game["actions"][game["capture_action_index"]:],
        game["pending_captures"],
    ))
    game["last_move"] = {
        "from": list(game["capture_start"]),
        "to": list(destination),
        "actions": [
            {"from": list(action["from"]), "to": list(action["to"])}
            for action in game["actions"][game["capture_action_index"]:]
        ],
        "capture_count": len(game["pending_captures"]),
        "captured": [list(coord) for coord in game["pending_captures"]],
        "promotion": abs(piece) == 1 and (target_row == 0 if piece > 0 else target_row == 9),
    }
    game["pending_captures"] = []
    game["capture_start"] = None
    game["capture_action_index"] = len(game["actions"])
    game["active_paths"] = None
    game["turn"] *= -1
    has_only_kings = all(
        not piece or abs(piece) == 2
        for row in board
        for piece in row
    )
    if game["last_move"]["capture_count"] or game["last_move"]["promotion"]:
        game["quiet_king_plies"] = 0
    elif has_only_kings:
        game["quiet_king_plies"] += 1
    else:
        game["quiet_king_plies"] = 0
    key = _position_key(board, game["turn"])
    game["position_counts"][key] = game["position_counts"].get(key, 0) + 1
    return True


def _format_move(start: Coord, actions: list[dict], captures: list[Coord]) -> str:
    positions = [start]
    for action in actions:
        positions.append(tuple(action["to"]))
    separator = "x" if captures else "-"
    return separator.join(f"{row},{col}" for row, col in positions)


def _first_legs(paths: list[DraughtsMove], board: list[list[int]]) -> list[dict]:
    seen: set[tuple[Coord, Coord, Coord | None]] = set()
    moves = []
    for path in paths:
        if not path.legs:
            continue
        destination, captured = path.legs[0]
        key = (path.start, destination, captured)
        if key in seen:
            continue
        seen.add(key)
        moves.append({
            "from": list(path.start),
            "to": list(destination),
            "captured": list(captured) if captured else None,
            "king": abs(board[path.start[0]][path.start[1]]) == 2,
        })
    return moves


def _legal_paths(board: list[list[int]], turn: int) -> list[DraughtsMove]:
    captures: list[DraughtsMove] = []
    quiet: list[DraughtsMove] = []
    for row in range(10):
        for col in range(10):
            piece = board[row][col]
            if not piece or (piece > 0) != (turn > 0):
                continue
            captures.extend(_capture_paths(board, (row, col), piece))
            if abs(piece) == 2:
                quiet.extend(_king_moves(board, (row, col)))
            else:
                direction = -1 if piece > 0 else 1
                for dc in (-1, 1):
                    target = (row + direction, col + dc)
                    if _inside(target) and board[target[0]][target[1]] == 0:
                        quiet.append(DraughtsMove((row, col), ((target, None),)))
    if captures:
        maximum = max(path.captures for path in captures)
        return [path for path in captures if path.captures == maximum]
    return quiet


def _capture_paths(board: list[list[int]], start: Coord, piece: int) -> list[DraughtsMove]:
    completed: list[DraughtsMove] = []

    def visit(
        position: Coord,
        current_board: list[list[int]],
        captured: frozenset[Coord],
        visited: frozenset[Coord],
        legs: tuple[Leg, ...],
    ) -> None:
        options = _capture_options(current_board, position, piece, captured, visited)
        if not options:
            if legs:
                completed.append(DraughtsMove(start, legs))
            return
        for destination, victim in options:
            next_board = [row[:] for row in current_board]
            next_board[position[0]][position[1]] = 0
            next_board[destination[0]][destination[1]] = piece
            visit(
                destination,
                next_board,
                captured | {victim},
                visited | {destination},
                legs + ((destination, victim),),
            )

    visit(start, board, frozenset(), frozenset({start}), ())
    return completed


def _capture_options(
    board: list[list[int]],
    position: Coord,
    piece: int,
    captured: frozenset[Coord],
    visited: frozenset[Coord],
) -> list[tuple[Coord, Coord]]:
    row, col = position
    options: list[tuple[Coord, Coord]] = []
    for dr, dc in _DIAGONALS:
        if abs(piece) != 2:
            victim = (row + dr, col + dc)
            landing = (row + 2 * dr, col + 2 * dc)
            if (
                _inside(landing)
                and _inside(victim)
                and board[landing[0]][landing[1]] == 0
                and victim not in captured
                and board[victim[0]][victim[1]]
                and (board[victim[0]][victim[1]] > 0) != (piece > 0)
                and landing not in visited
            ):
                options.append((landing, victim))
            continue

        current_row, current_col = row + dr, col + dc
        victim = None
        while _inside((current_row, current_col)):
            occupant = board[current_row][current_col]
            if occupant:
                if (
                    victim is None
                    and (occupant > 0) != (piece > 0)
                    and (current_row, current_col) not in captured
                ):
                    victim = (current_row, current_col)
                else:
                    break
            elif victim is not None:
                landing = (current_row, current_col)
                if landing in visited:
                    break
                options.append((landing, victim))
            current_row += dr
            current_col += dc
    return options


def _king_moves(board: list[list[int]], start: Coord) -> list[DraughtsMove]:
    moves = []
    row, col = start
    for dr, dc in _DIAGONALS:
        current_row, current_col = row + dr, col + dc
        while _inside((current_row, current_col)) and board[current_row][current_col] == 0:
            destination = (current_row, current_col)
            moves.append(DraughtsMove(start, ((destination, None),)))
            current_row += dr
            current_col += dc
    return moves


def _inside(position: Coord) -> bool:
    return 0 <= position[0] < 10 and 0 <= position[1] < 10


def _position_key(board: list[list[int]], turn: int) -> tuple:
    return tuple(value for row in board for value in row), turn


class _SearchTimeout(Exception):
    pass


def _choose_move(
    board: list[list[int]],
    turn: int,
    paths: list[DraughtsMove],
    difficulty: int,
) -> DraughtsMove:
    max_depth = {1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6}[difficulty]
    seconds = {1: 0.1, 2: 0.2, 3: 0.35, 4: 0.6, 5: 0.9, 6: 1.4}[difficulty]
    node_limit = {1: 1_000, 2: 4_000, 3: 8_000, 4: 18_000, 5: 32_000, 6: 55_000}[difficulty]
    deadline = time.monotonic() + seconds
    context = {"nodes": 0, "deadline": deadline, "limit": node_limit}
    completed: list[tuple[int, DraughtsMove]] = []

    for depth in range(1, max_depth + 1):
        iteration: list[tuple[int, DraughtsMove]] = []
        alpha = -_MATE_SCORE
        try:
            for path in paths:
                next_board = _apply_path(board, path)
                score = -_search(
                    next_board,
                    -turn,
                    depth - 1,
                    -_MATE_SCORE,
                    -alpha,
                    context,
                    1,
                )
                iteration.append((score, path))
                alpha = max(alpha, score)
        except _SearchTimeout:
            break
        if iteration:
            completed = iteration

    if not completed:
        seed = sum(
            (row_index * 10 + col_index + 1) * piece
            for row_index, row in enumerate(board)
            for col_index, piece in enumerate(row)
        )
        return paths[seed % len(paths)]
    completed.sort(key=lambda item: item[0], reverse=True)
    candidate_count = (4, 3, 2, 2, 1, 1)[difficulty - 1]
    candidates = completed[:min(candidate_count, len(completed))]
    seed = sum(
        (row_index * 10 + col_index + 1) * piece
        for row_index, row in enumerate(board)
        for col_index, piece in enumerate(row)
    )
    return candidates[seed % len(candidates)][1]


def _search(
    board: list[list[int]],
    turn: int,
    depth: int,
    alpha: int,
    beta: int,
    context: dict[str, float | int],
    ply: int,
) -> int:
    context["nodes"] = int(context["nodes"]) + 1
    if int(context["nodes"]) > int(context["limit"]) or (
        int(context["nodes"]) & 127 == 0
        and time.monotonic() >= float(context["deadline"])
    ):
        raise _SearchTimeout
    paths = _legal_paths(board, turn)
    if not paths:
        return -_MATE_SCORE + ply
    if depth <= 0:
        return _evaluate(board, turn)

    best = -_MATE_SCORE
    for path in paths:
        score = -_search(
            _apply_path(board, path),
            -turn,
            depth - 1,
            -beta,
            -alpha,
            context,
            ply + 1,
        )
        best = max(best, score)
        alpha = max(alpha, score)
        if alpha >= beta:
            break
    return best


def _apply_path(board: list[list[int]], path: DraughtsMove) -> list[list[int]]:
    result = [row[:] for row in board]
    current = path.start
    piece = result[current[0]][current[1]]
    captured = []
    for destination, victim in path.legs:
        result[current[0]][current[1]] = 0
        result[destination[0]][destination[1]] = piece
        if victim is not None:
            captured.append(victim)
        current = destination
    for row, col in captured:
        result[row][col] = 0
    if piece == 1 and current[0] == 0:
        result[current[0]][current[1]] = 2
    elif piece == -1 and current[0] == 9:
        result[current[0]][current[1]] = -2
    return result


def _evaluate(board: list[list[int]], turn: int) -> int:
    score = 0
    for row in range(10):
        for col in range(10):
            piece = board[row][col]
            if not piece:
                continue
            if abs(piece) == 2:
                value = 320 + (10 - abs(4.5 - row) - abs(4.5 - col)) * 4
            else:
                advancement = 9 - row if piece > 0 else row
                value = 100 + advancement * 8
                if 2 <= col <= 7:
                    value += 4
            score += value if piece > 0 else -value
    return score if turn > 0 else -score
