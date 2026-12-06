from __future__ import annotations

from dataclasses import dataclass

import chess

from . import connect_four_engine, draughts_engine, tic_tac_toe_engine


@dataclass(frozen=True)
class GameQuality:
    score: float
    tactical_errors: int
    missed_opportunities: int


def assess_game_quality(game_type: str, saved_state: dict) -> GameQuality:
    if game_type == "chess":
        player_moves, errors, missed = _assess_chess(saved_state)
    elif game_type in {"draughts", "draughts_10x10"}:
        player_moves, errors, missed = _assess_draughts(saved_state)
    elif game_type == "connect4":
        player_moves, errors, missed = _assess_connect_four(saved_state)
    elif game_type == "tic_tac_toe":
        player_moves, errors, missed = _assess_tic_tac_toe(saved_state)
    else:
        raise ValueError("Jeu non pris en charge pour l’évaluation.")

    opportunities_weight = 0.75
    penalty = (errors + missed * opportunities_weight) / max(player_moves, 1)
    return GameQuality(max(0.0, 1.0 - penalty), errors, missed)


def _assess_chess(saved_state: dict) -> tuple[int, int, int]:
    initial_fen = saved_state.get("initial_fen")
    board = chess.Board(initial_fen) if isinstance(initial_fen, str) else chess.Board()
    moves = saved_state.get("moves", [])
    if not isinstance(moves, list) or not all(isinstance(item, str) for item in moves):
        raise ValueError("Historique d’échecs invalide pour l’évaluation.")

    player_moves = 0
    errors = 0
    missed = 0
    pending_tactical_error = False
    white_material_before_reply = 0
    for token in moves:
        try:
            move = chess.Move.from_uci(token)
        except ValueError as exc:
            raise ValueError("Coup d’échecs invalide pour l’évaluation.") from exc
        if move not in board.legal_moves:
            raise ValueError("Historique d’échecs illégal pour l’évaluation.")
        if board.turn == chess.WHITE:
            winning_moves = _immediate_mates(board)
            if winning_moves and move not in winning_moves:
                missed += 1
            board.push(move)
            player_moves += 1
            pending_tactical_error = bool(_immediate_mates(board))
            if pending_tactical_error:
                errors += 1
            white_material_before_reply = _chess_material(board, chess.WHITE)
        else:
            board.push(move)
            material_lost = white_material_before_reply - _chess_material(board, chess.WHITE)
            if material_lost >= 300 and not pending_tactical_error:
                errors += 1
            pending_tactical_error = False
    return player_moves, errors, missed


def _immediate_mates(board: chess.Board) -> set[chess.Move]:
    if board.is_game_over(claim_draw=True):
        return set()
    mates: set[chess.Move] = set()
    for move in list(board.legal_moves):
        board.push(move)
        if board.is_checkmate():
            mates.add(move)
        board.pop()
    return mates


def _chess_material(board: chess.Board, color: chess.Color) -> int:
    values = {
        chess.PAWN: 100,
        chess.KNIGHT: 320,
        chess.BISHOP: 330,
        chess.ROOK: 500,
        chess.QUEEN: 900,
    }
    return sum(
        values.get(piece.piece_type, 0)
        for piece in board.piece_map().values()
        if piece.color == color
    )


def _assess_draughts(saved_state: dict) -> tuple[int, int, int]:
    actions = saved_state.get("actions", [])
    if not isinstance(actions, list):
        raise ValueError("Historique de dames invalide pour l’évaluation.")
    game = draughts_engine.initial_state()
    player_moves = 0
    errors = 0
    missed = 0
    promotion_available = False
    player_advantage_after_move: int | None = None

    for action in actions:
        if not isinstance(action, dict):
            raise ValueError("Action de dames invalide pour l’évaluation.")
        try:
            start = draughts_engine._as_coord(action["from"])
            destination = draughts_engine._as_coord(action["to"])
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError("Coordonnée de dames invalide pour l’évaluation.") from exc

        actor = game["turn"]
        if actor == 1 and game["active_paths"] is None:
            paths = draughts_engine._legal_paths(game["board"], 1)
            promotion_available = any(
                _draughts_path_promotes(path, game["board"])
                for path in paths
            )
        if not draughts_engine._apply_step(game, start, destination):
            raise ValueError("Historique de dames illégal pour l’évaluation.")

        if actor == 1 and game["turn"] == -1:
            player_moves += 1
            if promotion_available and not game["last_move"]["promotion"]:
                missed += 1
            player_advantage_after_move = _draughts_advantage(game["board"])
        elif actor == -1 and game["turn"] == 1 and player_advantage_after_move is not None:
            if player_advantage_after_move - _draughts_advantage(game["board"]) >= 100:
                errors += 1
            player_advantage_after_move = None

    return player_moves, errors, missed


def _draughts_path_promotes(path: draughts_engine.DraughtsMove, board: list[list[int]]) -> bool:
    piece = board[path.start[0]][path.start[1]]
    final_row = path.legs[-1][0][0]
    return (piece > 0 and final_row == 0) or (piece < 0 and final_row == 9)


def _draughts_advantage(board: list[list[int]]) -> int:
    material = sum(
        (300 if abs(piece) == 2 else 100) * (1 if piece > 0 else -1)
        for row in board
        for piece in row
        if piece
    )
    return material


def _assess_connect_four(saved_state: dict) -> tuple[int, int, int]:
    moves = saved_state.get("moves", [])
    if not isinstance(moves, list) or not all(isinstance(column, int) for column in moves):
        raise ValueError("Historique Puissance 4 invalide pour l’évaluation.")
    board = [[0] * connect_four_engine.COLS for _ in range(connect_four_engine.ROWS)]
    turn = 1
    player_moves = 0
    errors = 0
    missed = 0
    for column in moves:
        legal = connect_four_engine._legal_columns(board)
        if column not in legal:
            raise ValueError("Historique Puissance 4 illégal pour l’évaluation.")
        if turn == 1:
            own_wins = _connect_four_winning_columns(board, 1)
            opponent_wins = _connect_four_winning_columns(board, -1)
            if own_wins and column not in own_wins:
                missed += 1
            if opponent_wins and column not in opponent_wins:
                errors += 1
            connect_four_engine._drop(board, column, 1)
            player_moves += 1
            if not opponent_wins and _connect_four_winning_columns(board, -1):
                errors += 1
        else:
            connect_four_engine._drop(board, column, -1)
        if connect_four_engine._winner(board):
            break
        turn *= -1
    return player_moves, errors, missed


def _connect_four_winning_columns(board: list[list[int]], piece: int) -> set[int]:
    wins: set[int] = set()
    for column in connect_four_engine._legal_columns(board):
        candidate = [row[:] for row in board]
        connect_four_engine._drop(candidate, column, piece)
        if connect_four_engine._winner(candidate) == piece:
            wins.add(column)
    return wins


def _assess_tic_tac_toe(saved_state: dict) -> tuple[int, int, int]:
    moves = saved_state.get("moves", [])
    if not isinstance(moves, list) or not all(isinstance(index, int) for index in moves):
        raise ValueError("Historique Morpion invalide pour l’évaluation.")
    board = [0] * 9
    turn = 1
    player_moves = 0
    errors = 0
    missed = 0
    for index in moves:
        if index not in tic_tac_toe_engine._legal_moves(board):
            raise ValueError("Historique Morpion illégal pour l’évaluation.")
        if turn == 1:
            own_wins = _tic_tac_toe_winning_moves(board, 1)
            opponent_wins = _tic_tac_toe_winning_moves(board, -1)
            if own_wins and index not in own_wins:
                missed += 1
            if opponent_wins and index not in opponent_wins:
                errors += 1
            board[index] = 1
            player_moves += 1
            if not opponent_wins and _tic_tac_toe_winning_moves(board, -1):
                errors += 1
        else:
            board[index] = -1
        if tic_tac_toe_engine._winner(board):
            break
        turn *= -1
    return player_moves, errors, missed


def _tic_tac_toe_winning_moves(board: list[int], piece: int) -> set[int]:
    wins = set()
    for index in tic_tac_toe_engine._legal_moves(board):
        candidate = board[:]
        candidate[index] = piece
        if tic_tac_toe_engine._winner(candidate) == piece:
            wins.add(index)
    return wins
