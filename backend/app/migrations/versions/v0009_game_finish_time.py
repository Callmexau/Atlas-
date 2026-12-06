from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection


def upgrade(connection: Connection) -> None:
    if "game_records" not in inspect(connection).get_table_names():
        return
    columns = {column["name"] for column in inspect(connection).get_columns("game_records")}
    if "finished_at" not in columns:
        connection.execute(
            text("ALTER TABLE game_records ADD COLUMN finished_at DATETIME")
        )


def downgrade(connection: Connection) -> None:
    if "game_records" not in inspect(connection).get_table_names():
        return
    columns = {column["name"] for column in inspect(connection).get_columns("game_records")}
    if "finished_at" in columns:
        connection.execute(text("ALTER TABLE game_records DROP COLUMN finished_at"))
