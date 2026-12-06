import pytest


@pytest.fixture
def isolated_auth_database():
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool

    import app.main as main
    from app.database import Base, get_db

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    def override_get_db():
        db = sessions()
        try:
            yield db
        finally:
            db.close()

    main.app.dependency_overrides[get_db] = override_get_db
    try:
        yield
    finally:
        main.app.dependency_overrides.pop(get_db, None)
        engine.dispose()


def test_password_hash_is_not_reversible_and_verifies():
    from app.auth import hash_password, verify_password

    encoded = hash_password("test-owner-password-strong")
    assert encoded.startswith("pbkdf2_sha256$310000$")
    assert verify_password("test-owner-password-strong", encoded)
    assert not verify_password("incorrect-password", encoded)
    with pytest.raises(ValueError):
        hash_password("too-short")


def test_login_rate_limit_session_expiry_and_immediate_revocation(monkeypatch):
    from app.auth import (
        InvalidCredentials,
        LOGIN_LOCK_SECONDS,
        LoginThrottled,
        SessionManager,
        hash_password,
    )

    clock = [100.0]
    monkeypatch.setattr("app.auth.time.monotonic", lambda: clock[0])
    manager = SessionManager(hash_password("test-owner-password-strong"), session_ttl=10)

    for _ in range(4):
        with pytest.raises(InvalidCredentials):
            manager.login("incorrect-password", "127.0.0.1")
    with pytest.raises(LoginThrottled) as throttled:
        manager.login("incorrect-password", "127.0.0.1")
    assert throttled.value.retry_after == LOGIN_LOCK_SECONDS
    with pytest.raises(LoginThrottled):
        manager.login("test-owner-password-strong", "127.0.0.1")

    clock[0] += LOGIN_LOCK_SECONDS + 1
    session_id = manager.login("test-owner-password-strong", "127.0.0.1")
    assert manager.get_session(session_id).role == "owner"
    manager.revoke(session_id)
    assert manager.get_session(session_id) is None

    next_session = manager.login("test-owner-password-strong", "127.0.0.1")
    clock[0] += 11
    assert manager.get_session(next_session) is None


def test_loopback_check_rejects_non_local_or_invalid_clients():
    from app.auth import is_loopback_address

    assert is_loopback_address("127.0.0.1")
    assert is_loopback_address("::1")
    assert not is_loopback_address("192.0.2.1")
    assert not is_loopback_address("not-an-ip")
    assert not is_loopback_address(None)


def test_api_requires_login_and_revokes_session_immediately(isolated_auth_database):
    from fastapi.testclient import TestClient

    import app.main as main

    with TestClient(main.app, authenticated=False) as client:
        denied = client.get("/api/conversations")
        assert denied.status_code == 401

        rejected = client.post("/api/auth/login", json={"password": "incorrect-password"})
        assert rejected.status_code == 401
        assert "password" not in rejected.text.lower()

        accepted = client.post(
            "/api/auth/login",
            json={"password": "test-owner-password-strong"},
        )
        assert accepted.status_code == 200
        cookie = accepted.cookies.get(main.AUTH_SESSION_COOKIE)
        assert cookie
        assert "httponly" in accepted.headers["set-cookie"].lower()
        conversations = client.get("/api/conversations")
        assert conversations.status_code == 200
        assert conversations.headers["cache-control"] == "no-store"

        assert client.post("/api/auth/logout").status_code == 200
        assert client.get("/api/conversations").status_code == 401
        relogin = client.post(
            "/api/auth/login",
            json={"password": "test-owner-password-strong"},
        )
        assert relogin.status_code == 200
        revoked = client.post("/api/auth/revoke-sessions")
        assert revoked.status_code == 200
        assert revoked.json()["revoked_sessions"] >= 1
        assert client.get("/api/conversations").status_code == 401


def test_mutations_require_an_allowed_browser_origin(isolated_auth_database):
    from fastapi.testclient import TestClient

    import app.main as main

    with TestClient(main.app, authenticated=False) as client:
        login = client.post(
            "/api/auth/login",
            json={"password": "test-owner-password-strong"},
        )
        assert login.status_code == 200
        response = client.post(
            "/api/conversations",
            json={},
            headers={"Origin": "https://attacker.example"},
        )
        assert response.status_code == 403


def test_owner_can_hot_reload_provider_config_without_exposing_credentials(
    isolated_auth_database, monkeypatch
):
    from fastapi.testclient import TestClient

    import app.main as main
    from app.config import Settings

    settings = Settings(
        _env_file=None,
        groq_api_key="private-reload-key",
        groq_model="configured-model",
        groq_enabled=True,
        perplexity_api_key="private-perplexity-key",
        perplexity_model="perplexity/sonar-pro",
        perplexity_enabled=True,
        deepgram_api_key="private-deepgram-key",
        deepgram_stt_model="nova-3",
        deepgram_stt_enabled=True,
    )
    cleared = []
    monkeypatch.setattr(main, "reload_settings", lambda: settings)
    monkeypatch.setattr(
        main.knowledge_network,
        "clear_cache",
        lambda: cleared.append(True),
    )
    with TestClient(main.app, authenticated=False) as client:
        login = client.post(
            "/api/auth/login",
            json={"password": "test-owner-password-strong"},
        )
        assert login.status_code == 200
        response = client.post(
            "/api/providers/reload",
            headers={"Origin": "http://127.0.0.1:5173"},
        )
    assert response.status_code == 200
    assert response.json()["reloaded"] is True
    providers = {item["provider"]: item for item in response.json()["providers"]}
    assert providers["groq"] == {
        "provider": "groq",
        "enabled": True,
        "configured": True,
    }
    assert response.json()["perplexity"]["configured"] is True
    assert response.json()["voice"]["deepgram"] is True
    assert "private-reload-key" not in response.text
    assert "private-perplexity-key" not in response.text
    assert "private-deepgram-key" not in response.text
    assert cleared == [True]


def test_missing_auth_configuration_fails_closed():
    from fastapi.testclient import TestClient

    import app.main as main
    from app.auth import SessionManager

    main.auth_manager = SessionManager("")
    with TestClient(main.app, authenticated=False) as client:
        assert client.get("/api/auth/session").json()["configured"] is False
        response = client.get("/api/conversations")
        assert response.status_code == 503


def test_non_loopback_clients_are_rejected():
    from fastapi.testclient import TestClient

    import app.main as main

    with TestClient(
        main.app,
        authenticated=False,
        client=("192.0.2.10", 12345),
    ) as client:
        assert client.get("/api/health").status_code == 403


def test_emergency_stop_blocks_sensitive_http_but_keeps_recovery(isolated_auth_database):
    from fastapi.testclient import TestClient

    import app.main as main
    from app.sentinel import sentinel

    sentinel.set_emergency_stop(False)
    try:
        with TestClient(main.app, authenticated=False) as client:
            login = client.post(
                "/api/auth/login",
                json={"password": "test-owner-password-strong"},
            )
            assert login.status_code == 200
            response = client.post("/api/sentinel/emergency-stop", params={"active": True})
            assert response.status_code == 200, response.text
            assert response.json()["emergency_stop"] is True

            provider = client.get("/api/providers")
            assert provider.status_code == 423
            game = client.post("/api/games/chess/new")
            assert game.status_code == 423
            conversation = client.get("/api/conversations")
            assert conversation.status_code == 200
            recovery_events = client.get("/api/recovery/events")
            assert recovery_events.status_code == 200

            disabled = client.post(
                "/api/sentinel/emergency-stop",
                params={"active": False},
            )
            assert disabled.status_code == 200
            assert disabled.json()["emergency_stop"] is False
    finally:
        sentinel.set_emergency_stop(False)


def test_voice_websocket_rejects_anonymous_sessions():
    from fastapi.testclient import TestClient
    from starlette.websockets import WebSocketDisconnect

    import app.main as main

    with TestClient(main.app, authenticated=False) as client:
        with pytest.raises(WebSocketDisconnect) as disconnected:
            with client.websocket_connect(
                "/api/voice/stt/stream?language=fr-FR",
                headers={"Origin": "http://127.0.0.1:5173"},
            ):
                pass
        assert disconnected.value.code == 1008


def test_audit_logger_redacts_provider_tokens(monkeypatch):
    from sqlalchemy import create_engine, select
    from sqlalchemy.orm import Session

    import app.main as main
    from app.config import Settings
    from app.database import Base
    from app.models import Event

    secrets = {
        "openai_api_key": "test-openai-secret-value",
        "anthropic_api_key": "test-anthropic-secret-value",
        "openalex_api_key": "test-openalex-secret-value",
        "resend_api_key": "test-resend-secret-value",
    }
    settings = Settings(_env_file=None, **secrets)
    monkeypatch.setattr(main, "get_settings", lambda: settings)
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        main.log_event(
            db,
            "error",
            "test",
            "provider returned Bearer abcdef123 and "
            "gsk_abcdefghijklmnopqrstuvwxyz012345 "
            + " ".join(secrets.values()),
        )
        description = db.execute(select(Event.description)).scalar_one()
        assert "abcdef123" not in description
        assert "gsk_abcdefghijklmnopqrstuvwxyz012345" not in description
        assert all(secret not in description for secret in secrets.values())
        assert "[REDACTED]" in description
    engine.dispose()
