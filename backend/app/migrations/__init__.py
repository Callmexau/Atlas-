from sqlalchemy import Engine, inspect, text

from .versions.v0001_griot_foundation import downgrade as downgrade_griot_foundation
from .versions.v0001_griot_foundation import upgrade as upgrade_griot_foundation
from .versions.v0002_sentinel_persistence import downgrade as downgrade_sentinel_persistence
from .versions.v0002_sentinel_persistence import upgrade as upgrade_sentinel_persistence
from .versions.v0003_message_model_metadata import downgrade as downgrade_message_model_metadata
from .versions.v0003_message_model_metadata import upgrade as upgrade_message_model_metadata
from .versions.v0004_productivity import downgrade as downgrade_productivity
from .versions.v0004_productivity import upgrade as upgrade_productivity
from .versions.v0005_weather_alerts import downgrade as downgrade_weather_alerts
from .versions.v0005_weather_alerts import upgrade as upgrade_weather_alerts
from .versions.v0006_game_progress import downgrade as downgrade_game_progress
from .versions.v0006_game_progress import upgrade as upgrade_game_progress
from .versions.v0007_desktop_control import downgrade as downgrade_desktop_control
from .versions.v0007_desktop_control import upgrade as upgrade_desktop_control
from .versions.v0008_adaptive_game_quality import downgrade as downgrade_adaptive_game_quality
from .versions.v0008_adaptive_game_quality import upgrade as upgrade_adaptive_game_quality
from .versions.v0009_game_finish_time import downgrade as downgrade_game_finish_time
from .versions.v0009_game_finish_time import upgrade as upgrade_game_finish_time
from .versions.v0010_v2_foundation import downgrade as downgrade_v2_foundation
from .versions.v0010_v2_foundation import upgrade as upgrade_v2_foundation
from .versions.v0011_voice_recordings import downgrade as downgrade_voice_recordings
from .versions.v0011_voice_recordings import upgrade as upgrade_voice_recordings
from .versions.v0012_voice_recording_metadata_encryption import (
    downgrade as downgrade_voice_recording_metadata_encryption,
)
from .versions.v0012_voice_recording_metadata_encryption import (
    upgrade as upgrade_voice_recording_metadata_encryption,
)


MIGRATIONS = (
    ("0001_griot_foundation", upgrade_griot_foundation, downgrade_griot_foundation),
    ("0002_sentinel_persistence", upgrade_sentinel_persistence, downgrade_sentinel_persistence),
    ("0003_message_model_metadata", upgrade_message_model_metadata, downgrade_message_model_metadata),
    ("0004_productivity", upgrade_productivity, downgrade_productivity),
    ("0005_weather_alerts", upgrade_weather_alerts, downgrade_weather_alerts),
    ("0006_game_progress", upgrade_game_progress, downgrade_game_progress),
    ("0007_desktop_control", upgrade_desktop_control, downgrade_desktop_control),
    ("0008_adaptive_game_quality", upgrade_adaptive_game_quality, downgrade_adaptive_game_quality),
    ("0009_game_finish_time", upgrade_game_finish_time, downgrade_game_finish_time),
    ("0010_v2_foundation", upgrade_v2_foundation, downgrade_v2_foundation),
    ("0011_voice_recordings", upgrade_voice_recordings, downgrade_voice_recordings),
    (
        "0012_voice_recording_metadata_encryption",
        upgrade_voice_recording_metadata_encryption,
        downgrade_voice_recording_metadata_encryption,
    ),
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
