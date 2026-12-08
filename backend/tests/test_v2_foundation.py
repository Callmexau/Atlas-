from sqlalchemy import inspect, select
from sqlalchemy.orm import Session


def test_v2_migration_is_additive_idempotent_and_reversible():
    from sqlalchemy import create_engine
    from sqlalchemy.pool import StaticPool

    from app.migrations import downgrade, upgrade
    from app.models import (
        AtlasCapability,
        AtlasDevice,
        AtlasDeviceSession,
        AtlasTask,
        AtlasTaskStep,
        AtlasUnifiedMemory,
        Conversation,
        MemoryItem,
    )

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Conversation.__table__.create(engine)
    MemoryItem.__table__.create(engine)
    with Session(engine) as db:
        db.add(MemoryItem(key="legacy-v1", value="must persist"))
        db.add(Conversation(title="Existing V1 conversation"))
        db.commit()

    upgrade(engine)
    upgrade(engine)
    with engine.connect() as connection:
        tables = set(inspect(connection).get_table_names())
        assert "atlas_devices" in tables
        assert "atlas_device_sessions" in tables
        assert "atlas_capabilities" in tables
        assert "atlas_tasks" in tables
        assert "atlas_task_steps" in tables
        assert "atlas_unified_memories" in tables

    with Session(engine) as db:
        assert db.execute(select(MemoryItem)).scalar_one().value == "must persist"
        assert db.execute(select(Conversation)).scalar_one().title == "Existing V1 conversation"

    downgrade(engine)
    downgrade(engine)
    downgrade(engine)
    with engine.connect() as connection:
        remaining = set(inspect(connection).get_table_names())
        assert "atlas_task_steps" not in remaining
        assert "atlas_tasks" not in remaining
        assert "atlas_device_sessions" not in remaining
    engine.dispose()


def test_v2_capabilities_core_tasks_and_unified_memory():
    from fastapi.testclient import TestClient

    import app.main as main

    with TestClient(main.app) as client:
        status = client.get("/api/v2/core/status")
        assert status.status_code == 200
        assert status.json()["version"] == "2.1-foundation"
        assert status.json()["independent_core"] is False

        capabilities = client.get("/api/v2/capabilities")
        assert capabilities.status_code == 200
        capability_ids = {item["id"] for item in capabilities.json()}
        assert "memory.griot" in capability_ids
        assert "desktop.windows" in capability_ids
        assert "voice.multimodal" in capability_ids

        created = client.post(
            "/api/v2/tasks",
            json={
                "title": "Analyser une situation",
                "request": "Analyse les risques du projet",
                "operation_id": "operation-v2-test",
            },
        )
        assert created.status_code == 201
        assert created.json()["operation_id"] == "operation-v2-test"
        assert created.json()["state"] == "planned"
        assert created.json()["steps"]

        duplicate = client.post(
            "/api/v2/tasks",
            json={
                "title": "Doublon",
                "request": "Autre contenu",
                "operation_id": "operation-v2-test",
            },
        )
        assert duplicate.status_code == 201
        assert duplicate.json()["id"] == created.json()["id"]

        sensitive = client.post(
            "/api/v2/tasks",
            json={
                "title": "Fermer une application",
                "request": "Ferme cette application",
                "operation_id": "operation-v2-sensitive",
            },
        )
        assert sensitive.status_code == 201
        assert sensitive.json()["approval_required"] is True
        assert sensitive.json()["state"] == "awaiting_approval"
        step_id = sensitive.json()["steps"][0]["id"]
        blocked = client.patch(
            f"/api/v2/tasks/{sensitive.json()['id']}/steps/{step_id}",
            json={"state": "running", "result": "", "error": ""},
        )
        assert blocked.status_code == 409
        approved = client.post(f"/api/v2/tasks/{sensitive.json()['id']}/approve")
        assert approved.status_code == 200
        assert approved.json()["state"] == "planned"

        memory = client.post(
            "/api/v2/memories",
            json={
                "domain": "project",
                "category": "implementation",
                "key": "V2 foundation",
                "content": "Les fondations persistantes sont séparées des données G.R.I.O.T.",
                "classification": "fact",
                "provenance": [{"source": "test"}],
            },
        )
        assert memory.status_code == 201
        search = client.get("/api/v2/memories/search", params={"q": "V2 foundation"})
        assert search.status_code == 200
        assert any(item["key"] == "V2 foundation" for item in search.json())


def test_v2_device_registration_and_persistent_session():
    from fastapi.testclient import TestClient

    import app.main as main
    from app.models import AtlasDeviceSession

    with TestClient(main.app, authenticated=False) as client:
        login = client.post(
            "/api/auth/login",
            json={"password": "test-owner-password-strong"},
            headers={"X-Atlas-Device-ID": "device-v2-test", "User-Agent": "Test Device"},
        )
        assert login.status_code == 200
        cookie = login.cookies.get(main.AUTH_SESSION_COOKIE)
        assert cookie
        assert client.get("/api/v2/devices").status_code == 200
        assert any(
            item["id"] == "device-v2-test"
            for item in client.get("/api/v2/devices").json()
        )
        sessions = client.get("/api/v2/sessions")
        assert sessions.status_code == 200
        assert any(
            item["device_id"] == "device-v2-test" and item["revoked"] is False
            for item in sessions.json()
        )

        revoked = client.post("/api/v2/devices/device-v2-test/revoke")
        assert revoked.status_code == 200
        assert revoked.json()["revoked"] is True
