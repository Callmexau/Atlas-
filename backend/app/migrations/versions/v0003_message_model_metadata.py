from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection


def upgrade(connection: Connection) -> None:
    if "messages" not in inspect(connection).get_table_names():
        return
    columns = {
        column["name"] for column in inspect(connection).get_columns("messages")
    }
    if "model" not in columns:
        connection.execute(text("ALTER TABLE messages ADD COLUMN model VARCHAR(200)"))


def downgrade(connection: Connection) -> None:
    if "messages" not in inspect(connection).get_table_names():
        return
    columns = {
        column["name"] for column in inspect(connection).get_columns("messages")
    }
    if "model" in columns:
        connection.execute(text("ALTER TABLE messages DROP COLUMN model"))
