import uuid

from app.modules import chess_engine, draughts_engine


def _empty_board():
    return [[0] * 10 for _ in range(10)]


def _custom_draughts_game(monkeypatch, board, turn=1):
    monkeypatch.setattr(
        draughts_engine.sentinel,
        "authorize_or_raise",
        lambda *args, **kwargs: None,
    )
    game_id = str(uuid.uuid4())
    draughts_engine.new_game(game_id)
    game = draughts_engine._games[game_id]
    game["board"] = board
    game["turn"] = turn
    game["history"] = []
    game["actions"] = []
    game["active_paths"] = None
    game["pending_captures"] = []
    game["capture_start"] = None
    game["capture_action_index"] = 0
    game["last_move"] = None
    game["position_counts"] = {draughts_engine._position_key(board, turn): 1}
    game["quiet_king_plies"] = 0
    game["result"] = "in_progress"
    return game_id


def test_chess_uses_official_legal_move_rules_and_round_trips_history(monkeypatch):
    monkeypatch.setattr(
        chess_engine.sentinel,
        "authorize_or_raise",
        lambda *args, **kwargs: None,
    )
    game_id = chess_engine.new_game()["game_id"]
    after_player = chess_engine.play_move(game_id, "e2e4")
    assert after_player["turn"] == "black"
    ai_state = chess_engine.ai_move(game_id, difficulty=1, think_time=0.2)
    assert ai_state["turn"] == "white"
    assert ai_state["last_move"]["uci"] in chess_engine.serialize_game(game_id)["moves"]

    saved = chess_engine.serialize_game(game_id)
    restored_id = str(uuid.uuid4())
    restored = chess_engine.restore_game(restored_id, saved)
    assert restored["fen"] == ai_state["fen"]
    assert restored["history"] == ai_state["history"]


def test_chess_supports_castling_en_passant_and_promotion(monkeypatch):
    monkeypatch.setattr(
        chess_engine.sentinel,
        "authorize_or_raise",
        lambda *args, **kwargs: None,
    )
    castling = chess_engine.new_game("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1")
    assert {"e1g1", "e1c1"}.issubset(castling["legal_moves"])
    castled = chess_engine.play_move(castling["game_id"], "e1g1")
    assert castled["last_move"]["rook_move"] == {
        "from": [7, 7],
        "to": [7, 5],
    }

    en_passant = chess_engine.new_game("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1")
    assert "e5d6" in en_passant["legal_moves"]
    en_passant_result = chess_engine.play_move(en_passant["game_id"], "e5d6")
    assert en_passant_result["last_move"]["captured_square"] == [3, 3]

    promotion = chess_engine.new_game("4k3/P7/8/8/8/8/8/4K3 w - - 0 1")
    assert {"a7a8q", "a7a8r", "a7a8b", "a7a8n"}.issubset(promotion["legal_moves"])


def test_international_draughts_requires_a_maximum_capture_sequence(monkeypatch):
    board = _empty_board()
    board[5][0] = 1
    board[4][1] = -1
    board[2][3] = -1
    board[6][5] = 1
    board[5][6] = -1
    game_id = _custom_draughts_game(monkeypatch, board)

    moves = draughts_engine.legal_moves(game_id)
    assert moves
    assert all(move["from"] == [5, 0] for move in moves)
    assert all(move["captured"] is not None for move in moves)


def test_international_draughts_men_capture_backwards_and_kings_fly(monkeypatch):
    board = _empty_board()
    board[5][0] = 1
    board[6][1] = -1
    game_id = _custom_draughts_game(monkeypatch, board)
    assert any(move["to"] == [7, 2] for move in draughts_engine.legal_moves(game_id))

    board = _empty_board()
    board[7][0] = 2
    board[5][2] = -1
    game_id = _custom_draughts_game(monkeypatch, board)
    destinations = {tuple(move["to"]) for move in draughts_engine.legal_moves(game_id)}
    assert {(4, 3), (3, 4), (2, 5), (1, 6), (0, 7)}.issubset(destinations)


def test_draughts_promotes_a_man_on_the_final_square(monkeypatch):
    board = _empty_board()
    board[1][2] = 1
    game_id = _custom_draughts_game(monkeypatch, board)

    state = draughts_engine.play_move(game_id, 1, 2, 0, 1)
    assert state["board"][0][1] == 2
    assert state["last_move"]["promotion"] is True


def test_draughts_multicapture_is_forced_and_completes_as_one_turn(monkeypatch):
    board = _empty_board()
    board[5][0] = 1
    board[4][1] = -1
    board[2][3] = -1
    game_id = _custom_draughts_game(monkeypatch, board)

    partial = draughts_engine.play_move(game_id, 5, 0, 3, 2)
    assert partial["continuation"] is True
    assert partial["turn"] == "white"
    assert partial["legal_moves"] == [
        {"from": [3, 2], "to": [1, 4], "captured": [2, 3], "king": False}
    ]

    finished = draughts_engine.play_move(game_id, 3, 2, 1, 4)
    assert finished["continuation"] is False
    assert finished["turn"] == "black"
    assert finished["board"][4][1] == finished["board"][2][3] == 0
    assert finished["last_move"]["captured"] == [[4, 1], [2, 3]]
    assert finished["last_move"]["actions"] == [
        {"from": [5, 0], "to": [3, 2]},
        {"from": [3, 2], "to": [1, 4]},
    ]
    assert finished["history"][-1] == "5,0x3,2x1,4"


def test_draughts_ai_reports_every_leg_of_a_multiple_capture(monkeypatch):
    board = _empty_board()
    board[2][1] = -1
    board[3][2] = 1
    board[5][4] = 1
    game_id = _custom_draughts_game(monkeypatch, board)
    draughts_engine._games[game_id]["turn"] = -1

    result = draughts_engine.ai_move(game_id)

    assert result["last_move"]["actions"] == [
        {"from": [2, 1], "to": [4, 3]},
        {"from": [4, 3], "to": [6, 5]},
    ]


def test_draughts_draws_after_twenty_five_quiet_moves_with_kings_only(monkeypatch):
    board = _empty_board()
    board[8][1] = 2
    board[1][6] = -2
    game_id = _custom_draughts_game(monkeypatch, board)
    draughts_engine._games[game_id]["quiet_king_plies"] = 49

    state = draughts_engine.play_move(game_id, 8, 1, 7, 0)
    assert state["game_over"] is True
    assert state["result"] == "draw"


def test_draughts_ai_returns_legal_moves_at_all_four_levels(monkeypatch):
    monkeypatch.setattr(
        draughts_engine.sentinel,
        "authorize_or_raise",
        lambda *args, **kwargs: None,
    )
    for difficulty in range(1, 5):
        state = draughts_engine.new_game()
        game_id = state["game_id"]
        first = state["legal_moves"][0]
        draughts_engine.play_move(
            game_id,
            first["from"][0],
            first["from"][1],
            first["to"][0],
            first["to"][1],
        )
        response = draughts_engine.ai_move(game_id, difficulty=difficulty)
        assert response["turn"] == "white"
        assert response["last_move"] is not None


def test_game_record_restores_chess_and_draughts_after_engine_state_is_lost():
    from fastapi.testclient import TestClient

    import app.main as main

    with TestClient(main.app) as client:
        chess = client.post("/api/games/chess/new?difficulty=1")
        assert chess.status_code == 200
        game_id = chess.json()["game_id"]
        played = client.post(f"/api/games/chess/{game_id}/move?uci=e2e4")
        assert played.status_code == 200, f"chess: {played.text}"
        chess_engine._games.pop(game_id, None)
        restored = client.get(f"/api/games/records/{chess.json()['record_id']}")
        assert restored.status_code == 200
        assert restored.json()["fen"] == played.json()["fen"]
        assert restored.json()["history"] == ["e4"]

        draughts = client.post("/api/games/draughts/new?difficulty=1")
        assert draughts.status_code == 200
        draughts_state = draughts.json()
        move = draughts_state["legal_moves"][0]
        played_draughts = client.post(
            f"/api/games/draughts/{draughts_state['game_id']}/move"
            f"?from_row={move['from'][0]}&from_col={move['from'][1]}"
            f"&to_row={move['to'][0]}&to_col={move['to'][1]}"
        )
        assert played_draughts.status_code == 200
        draughts_engine._games.pop(draughts_state["game_id"], None)
        restored_draughts = client.get(
            f"/api/games/records/{draughts_state['record_id']}"
        )
        assert restored_draughts.status_code == 200
        assert restored_draughts.json()["board"] == played_draughts.json()["board"]
        assert restored_draughts.json()["history"] == played_draughts.json()["history"]


def test_connect_four_and_tic_tac_toe_restore_saved_games_after_engine_state_loss():
    from fastapi.testclient import TestClient

    import app.main as main
    from app.modules import connect_four_engine, tic_tac_toe_engine

    with TestClient(main.app) as client:
        for game_type, engine, move_url in (
            ("connect4", connect_four_engine, "move?column=3"),
            ("tic_tac_toe", tic_tac_toe_engine, "move?row=1&column=1"),
        ):
            created = client.post(f"/api/games/{game_type}/new?difficulty=1")
            assert created.status_code == 200
            state = created.json()
            game_id = state["game_id"]

            played = client.post(f"/api/games/{game_type}/{game_id}/{move_url}")
            assert played.status_code == 200, f"{game_type}: {played.text}"
            engine._games.pop(game_id, None)

            restored = client.get(f"/api/games/records/{state['record_id']}")
            assert restored.status_code == 200
            assert restored.json()["board"] == played.json()["board"]
            assert restored.json()["history"] == played.json()["history"]


def test_game_progress_is_independent_and_manual_level_is_applied():
    from fastapi.testclient import TestClient

    import app.main as main

    with TestClient(main.app) as client:
        before = client.get("/api/games/progress").json()["games"]
        chess_before = next(game for game in before if game["game_type"] == "chess")
        changed = client.put(
            "/api/games/progress/connect4",
            json={"adaptive": False, "manual_difficulty": 5},
        )
        assert changed.status_code == 200
        assert changed.json()["manual_difficulty"] == 5

        created = client.post("/api/games/connect4/new")
        assert created.status_code == 200
        record = client.get(f"/api/games/records/{created.json()['record_id']}")
        assert record.status_code == 200
        assert record.json()["difficulty"] == 5

        after = client.get("/api/games/progress").json()["games"]
        chess_after = next(game for game in after if game["game_type"] == "chess")
        assert chess_after["adaptive"] == chess_before["adaptive"]
        assert chess_after["manual_difficulty"] == chess_before["manual_difficulty"]


def test_game_conversation_survives_engine_state_loss():
    from fastapi.testclient import TestClient

    import app.main as main
    from app.modules import connect_four_engine

    with TestClient(main.app) as client:
        created = client.post("/api/games/connect4/new?difficulty=1").json()
        game_id = created["game_id"]
        message = {"role": "user", "content": "Pourquoi ce coup est-il stratégique ?"}
        saved = client.post(
            f"/api/games/connect4/{game_id}/conversation",
            json=message,
        )
        assert saved.status_code == 200
        connect_four_engine._games.pop(game_id, None)

        restored = client.get(f"/api/games/connect4/{game_id}/conversation")
        assert restored.status_code == 200
        assert restored.json()["messages"] == [message]


def test_undo_restores_the_last_player_and_ai_turn_for_new_games():
    from fastapi.testclient import TestClient

    import app.main as main

    with TestClient(main.app) as client:
        cases = ("chess", "draughts", "connect4", "tic_tac_toe")
        for game_type in cases:
            created = client.post(f"/api/games/{game_type}/new?difficulty=1").json()
            game_id = created["game_id"]
            if game_type == "chess":
                move = "move?uci=e2e4"
            elif game_type == "draughts":
                first = created["legal_moves"][0]
                move = (
                    f"move?from_row={first['from'][0]}&from_col={first['from'][1]}"
                    f"&to_row={first['to'][0]}&to_col={first['to'][1]}"
                )
            elif game_type == "connect4":
                move = "move?column=3"
            else:
                move = "move?row=1&column=1"
            assert client.post(f"/api/games/{game_type}/{game_id}/{move}").status_code == 200
            assert client.post(f"/api/games/{game_type}/{game_id}/ai").status_code == 200

            undone = client.post(f"/api/games/{game_type}/{game_id}/undo")
            assert undone.status_code == 200
            assert undone.json()["history"] == []
            assert undone.json()["turn"] == "white"
            if "board" in created:
                assert undone.json()["board"] == created["board"]
            if "fen" in created:
                assert undone.json()["fen"] == created["fen"]


def test_connect_four_detects_a_win_and_ai_plays_legal_moves(monkeypatch):
    from app.modules import connect_four_engine

    monkeypatch.setattr(
        connect_four_engine.sentinel,
        "authorize_or_raise",
        lambda *args, **kwargs: None,
    )
    game_id = connect_four_engine.new_game()["game_id"]
    for column in (0, 6, 1, 6, 2):
        connect_four_engine.play_move(game_id, column, actor="player" if len(connect_four_engine._games[game_id]["history"]) % 2 == 0 else "engine")
    assert connect_four_engine.ai_move(game_id, difficulty=6)["last_move"]["column"] in range(7)
    assert connect_four_engine.position(game_id)["turn"] == "white"

    winning_id = connect_four_engine.new_game()["game_id"]
    for column in (0, 6, 1, 6, 2, 5, 3):
        history_length = len(connect_four_engine._games[winning_id]["history"])
        connect_four_engine.play_move(
            winning_id,
            column,
            actor="player" if history_length % 2 == 0 else "engine",
        )
    result = connect_four_engine.position(winning_id)
    assert result["game_over"] is True
    assert result["result"] == "white_win"


def test_game_quality_detects_tactical_errors_for_grid_games():
    from app.modules.game_quality import assess_game_quality

    connect_quality = assess_game_quality("connect4", {"moves": [0, 6, 4, 6, 5, 6, 1]})
    assert connect_quality.tactical_errors == 1
    assert connect_quality.score < 1

    tic_tac_toe_quality = assess_game_quality("tic_tac_toe", {"moves": [0, 3, 1, 4, 8]})
    assert tic_tac_toe_quality.tactical_errors >= 1
    assert tic_tac_toe_quality.missed_opportunities >= 1


def test_game_quality_accepts_valid_histories_for_all_four_engines():
    from app.modules import draughts_engine
    from app.modules.game_quality import assess_game_quality

    first_path = draughts_engine._legal_paths(draughts_engine.initial_state()["board"], 1)[0]
    draught_action = {
        "from": list(first_path.start),
        "to": list(first_path.legs[0][0]),
    }
    game_states = (
        ("chess", {"moves": ["e2e4", "e7e5"]}),
        ("draughts_10x10", {"actions": [draught_action]}),
        ("connect4", {"moves": [3, 4]}),
        ("tic_tac_toe", {"moves": [0, 4]}),
    )
    for game_type, state in game_states:
        quality = assess_game_quality(game_type, state)
        assert 0 <= quality.score <= 1
        assert quality.tactical_errors >= 0
        assert quality.missed_opportunities >= 0


def test_game_progress_adapts_independently_after_sustained_performance():
    from fastapi.testclient import TestClient

    import app.main as main
    from app.database import SessionLocal
    from app.modules.game_progress import ensure_progress, record_completed_game

    with TestClient(main.app):
        db = SessionLocal()
        try:
            chess = ensure_progress(db, "chess")
            connect4 = ensure_progress(db, "connect4")
            assert chess.estimated_level == 1
            for _ in range(6):
                record_completed_game(
                    db,
                    "chess",
                    "white_win",
                    "white",
                    decision_quality=0.9,
                )
            db.commit()
            db.refresh(chess)
            db.refresh(connect4)
            assert chess.estimated_level == 2
            assert chess.games_played == 6
            assert connect4.estimated_level == 1
            assert chess.avg_decision_quality == 0.9
        finally:
            db.close()


def test_new_game_starts_adaptive_and_persists_finish_timestamp():
    from fastapi.testclient import TestClient

    import app.main as main

    with TestClient(main.app) as client:
        created = client.post("/api/games/tic_tac_toe/new")
        assert created.status_code == 200
        record_id = created.json()["record_id"]
        record = client.get(f"/api/games/records/{record_id}")
        assert record.status_code == 200
        assert record.json()["difficulty"] == 1
        assert record.json()["adaptive"] is True
        assert record.json()["finished_at"] is None

        finished = client.post(
            f"/api/games/tic_tac_toe/{created.json()['game_id']}/abandon"
        )
        assert finished.status_code == 200
        assert finished.json()["finished_at"]
        restored = client.get(f"/api/games/records/{record_id}")
        assert restored.json()["finished_at"] == finished.json()["finished_at"]
