import pytest
from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.migrations import downgrade, upgrade
from app.models import (
    Conversation,
    EvaluationRecord,
    Event,
    GriotMemoryAudit,
    GriotMemoryItem,
    MemoryItem,
    Message,
)
from app.modules.griot import (
    DuplicateMemoryError,
    GriotPermissionError,
    create_memory,
    list_memories,
    record_evaluation,
    serialize_evaluation,
)


def _engine():
    return create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )


def test_griot_migration_is_additive_idempotent_and_reversible():
    engine = _engine()
    for table in (
        Conversation.__table__,
        Message.__table__,
        MemoryItem.__table__,
        Event.__table__,
    ):
        table.create(engine)
    with Session(engine) as db:
        db.add(MemoryItem(key="legacy", value="must remain"))
        conversation = Conversation(title="Existing conversation")
        db.add(conversation)
        db.flush()
        db.add(
            Message(
                conversation_id=conversation.id,
                role="user",
                content="Existing message",
            )
        )
        db.add(Event(category="existing", description="Existing event"))
        db.commit()

    upgrade(engine)
    upgrade(engine)
    with Session(engine) as db:
        legacy = db.execute(select(MemoryItem)).scalar_one()
        assert (legacy.key, legacy.value) == ("legacy", "must remain")
        assert db.execute(select(Conversation)).scalar_one().title == "Existing conversation"
        assert db.execute(select(Message)).scalar_one().content == "Existing message"
        assert db.execute(select(Event)).scalar_one().description == "Existing event"
        assert db.execute(select(GriotMemoryItem)).scalars().all() == []

    downgrade(engine)
    with Session(engine) as db:
        legacy = db.execute(select(MemoryItem)).scalar_one()
        assert (legacy.key, legacy.value) == ("legacy", "must remain")
        assert db.execute(text("SELECT content FROM messages")).scalar_one() == "Existing message"
    engine.dispose()


def test_message_model_metadata_migration_preserves_existing_rows():
    engine = _engine()
    with engine.begin() as connection:
        connection.execute(
            text(
                "CREATE TABLE messages ("
                "id INTEGER PRIMARY KEY, conversation_id INTEGER NOT NULL, "
                "role VARCHAR(20) NOT NULL, content TEXT NOT NULL, "
                "provider VARCHAR(50), mode VARCHAR(20), created_at DATETIME)"
            )
        )
        connection.execute(
            text(
                "INSERT INTO messages "
                "(id, conversation_id, role, content, provider, mode) "
                "VALUES (1, 7, 'assistant', 'Persisted answer', 'groq', 'live')"
            )
        )

    upgrade(engine)
    with engine.connect() as connection:
        columns = {column["name"] for column in inspect(connection).get_columns("messages")}
        row = connection.execute(
            text("SELECT content, provider, model FROM messages WHERE id = 1")
        ).one()
        assert "model" in columns
        assert tuple(row) == ("Persisted answer", "groq", None)
    engine.dispose()


def test_griot_memory_deduplicates_and_marks_key_conflicts():
    engine = _engine()
    from app.database import Base

    Base.metadata.create_all(engine)
    with Session(engine) as db:
        first = create_memory(
            db,
            {
                "category": "long_term",
                "key": "Projet Atlas",
                "content": "Conserver la continuité.",
                "provenance": [{"source": "user"}],
                "confidence": 1,
            },
        )
        with pytest.raises(DuplicateMemoryError):
            create_memory(
                db,
                {
                    "category": "long_term",
                    "key": " projet   atlas ",
                    "content": "Conserver la continuité.",
                },
            )
        second = create_memory(
            db,
            {
                "category": "long_term",
                "key": "Projet Atlas",
                "content": "Ne pas interrompre le travail.",
            },
        )
        rows = list_memories(db, search="continuité")
        assert rows[0]["id"] == first["id"]
        conflicts = list_memories(db, category="long_term")
        assert set(conflicts[0]["conflict_ids"] + conflicts[1]["conflict_ids"]) == {
            first["id"],
            second["id"],
        }
        assert db.execute(select(GriotMemoryAudit)).scalars().all()
    engine.dispose()


def test_agents_cannot_read_or_write_griot_memory_and_sensitive_storage_is_blocked():
    engine = _engine()
    from app.database import Base

    Base.metadata.create_all(engine)
    with Session(engine) as db:
        with pytest.raises(GriotPermissionError):
            list_memories(db, actor="agent")
        with pytest.raises(GriotPermissionError):
            create_memory(
                db,
                {"category": "knowledge", "key": "x", "content": "y"},
                actor="agent",
            )
        with pytest.raises(ValueError, match="chiffrement"):
            create_memory(
                db,
                {
                    "category": "long_term",
                    "key": "secret",
                    "content": "sensitive",
                    "sensitivity": "sensitive",
                },
            )
    engine.dispose()


def test_evaluation_persists_only_observed_metrics_and_leaves_quality_unscored():
    engine = _engine()
    from app.database import Base

    Base.metadata.create_all(engine)
    with Session(engine) as db:
        record = record_evaluation(
            db,
            run_id="run-1",
            result_status="completed",
            elapsed_ms=1200,
            model_calls=4,
            evidence_count=2,
            cost_usd=None,
        )
        serialized = serialize_evaluation(record)
        assert serialized["elapsed_ms"] == 1200
        assert serialized["model_calls"] == 4
        assert serialized["evidence_count"] == 2
        assert serialized["cost_usd"] is None
        assert serialized["quality_scores"] is None
        assert db.execute(select(EvaluationRecord)).scalars().one().run_id == "run-1"
    engine.dispose()


def test_griot_data_survives_database_reopen(tmp_path):
    from app.database import Base

    database_path = tmp_path / "griot.sqlite"
    first_engine = create_engine(f"sqlite:///{database_path}")
    Base.metadata.create_all(first_engine)
    with Session(first_engine) as db:
        created = create_memory(
            db,
            {
                "category": "procedural",
                "key": "Vérification",
                "content": "Contrôler le résultat après exécution.",
            },
        )
    first_engine.dispose()

    reopened_engine = create_engine(f"sqlite:///{database_path}")
    with Session(reopened_engine) as db:
        rows = list_memories(db)
        assert len(rows) == 1
        assert rows[0]["id"] == created["id"]
        assert rows[0]["content"] == "Contrôler le résultat après exécution."
    reopened_engine.dispose()


def test_griot_api_supports_create_search_correction_and_delete():
    from fastapi.testclient import TestClient

    import app.main as main
    from app.database import Base, get_db

    engine = _engine()
    Base.metadata.create_all(engine)
    sessions = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
    )

    def override_get_db():
        db = sessions()
        try:
            yield db
        finally:
            db.close()

    main.app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(main.app) as client:
            response = client.post(
                "/api/griot/memories",
                json={
                    "category": "knowledge",
                    "key": "Source",
                    "content": "Donnée initiale",
                    "classification": "fact",
                    "provenance": [{"source": "Utilisateur"}],
                    "confidence": 0.8,
                },
            )
            assert response.status_code == 201
            item_id = response.json()["id"]
            assert client.get("/api/griot/memories?search=initiale").json()[0]["id"] == item_id

            correction = client.put(
                f"/api/griot/memories/{item_id}",
                json={"content": "Donnée corrigée"},
            )
            assert correction.status_code == 200
            assert correction.json()["content"] == "Donnée corrigée"

            deleted = client.delete(f"/api/griot/memories/{item_id}")
            assert deleted.status_code == 200
            assert client.get("/api/griot/memories").json() == []
            assert client.get("/api/griot/audit").json()
    finally:
        main.app.dependency_overrides.pop(get_db, None)
        engine.dispose()
