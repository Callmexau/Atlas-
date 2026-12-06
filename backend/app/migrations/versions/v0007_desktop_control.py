from sqlalchemy import inspect
from sqlalchemy.engine import Connection

from ...models import DesktopActionLog, DesktopPermission


def upgrade(connection: Connection) -> None:
    DesktopPermission.__table__.create(connection, checkfirst=True)
    DesktopActionLog.__table__.create(connection, checkfirst=True)


def downgrade(connection: Connection) -> None:
    tables = inspect(connection).get_table_names()
    if DesktopActionLog.__tablename__ in tables:
        DesktopActionLog.__table__.drop(connection)
    if DesktopPermission.__tablename__ in tables:
        DesktopPermission.__table__.drop(connection)
