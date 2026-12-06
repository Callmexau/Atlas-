from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection


_COLUMNS = {
    "avg_decision_quality": "FLOAT NOT NULL DEFAULT 0.5",
    "tactical_errors": "INTEGER NOT NULL DEFAULT 0",
    "missed_opportunities": "INTEGER NOT NULL DEFAULT 0",
}


def upgrade(connection: Connection) -> None:
    columns = {column["name"] for column in inspect(connection).get_columns("game_progress")}
    for name, definition in _COLUMNS.items():
        if name not in columns:
            connection.execute(
                text(f"ALTER TABLE game_progress ADD COLUMN {name} {definition}")
            )
    connection.execute(text("UPDATE game_progress SET adaptive = 1"))


def downgrade(connection: Connection) -> None:
    columns = {column["name"] for column in inspect(connection).get_columns("game_progress")}
    for name in reversed(tuple(_COLUMNS)):
        if name in columns:
            connection.execute(text(f"ALTER TABLE game_progress DROP COLUMN {name}"))
