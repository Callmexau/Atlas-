from sqlalchemy import inspect
from sqlalchemy.engine import Connection

from ...models import GameProgress


def upgrade(connection: Connection) -> None:
    GameProgress.__table__.create(connection, checkfirst=True)


def downgrade(connection: Connection) -> None:
    if GameProgress.__tablename__ in inspect(connection).get_table_names():
        GameProgress.__table__.drop(connection)
