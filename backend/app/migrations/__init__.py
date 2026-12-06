from sqlalchemy import Engine, inspect, text

from .versions.v0001_griot_foundation import downgrade as downgrade_griot_foundation
from .versions.v0001_griot_foundation import upgrade as upgrade_griot_foundation
from .versions.v0002_sentinel_persistence import downgrade as downgrade_sentinel_persistence
from .versions.v0002_sentinel_persistence import upgrade as upgrade_sentinel_persistence


MIGRATIONS = (
    ("0001_griot_foundation", upgrade_griot_foundation, downgrade_griot_foundation),
    ("0002_sentinel_persistence", upgrade_sentinel_persistence, downgrade_sentinel_persistence),
)


def upgrade(engine: Engine) -> None:
    with engine.begin() as connection:
        connection.execute(
            text(
                "CREATE TABLE IF NOT EXISTS schema_migrations "
                "(version VARCHAR(100) PRIMARY KEY, applied_at DATETIME NOT NULL)"
            )
        )
        for version, upgrade_migration, _downgrade_migration in MIGRATIONS:
            applied = connection.execute(
                text("SELECT 1 FROM schema_migrations WHERE version = :version"),
                {"version": version},
            ).scalar_one_or_none()
            if applied:
                continue
            upgrade_migration(connection)
            connection.execute(
                text(
                    "INSERT INTO schema_migrations (version, applied_at) "
                    "VALUES (:version, CURRENT_TIMESTAMP)"
                ),
                {"version": version},
            )


def downgrade(engine: Engine) -> None:
    if "schema_migrations" not in inspect(engine).get_table_names():
        return
    with engine.begin() as connection:
        for version, _upgrade_migration, downgrade_migration in reversed(MIGRATIONS):
            applied = connection.execute(
                text("SELECT 1 FROM schema_migrations WHERE version = :version"),
                {"version": version},
            ).scalar_one_or_none()
            if not applied:
                continue
            downgrade_migration(connection)
            connection.execute(
                text("DELETE FROM schema_migrations WHERE version = :version"),
                {"version": version},
            )
            break
