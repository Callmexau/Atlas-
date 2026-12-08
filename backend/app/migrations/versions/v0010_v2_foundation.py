from sqlalchemy import inspect
from sqlalchemy.engine import Connection

from ...models import (
    AtlasCapability,
    AtlasDevice,
    AtlasDeviceSession,
    AtlasTask,
    AtlasTaskStep,
    AtlasUnifiedMemory,
)


def upgrade(connection: Connection) -> None:
    for table in (
        AtlasDevice.__table__,
        AtlasCapability.__table__,
        AtlasTask.__table__,
        AtlasUnifiedMemory.__table__,
        AtlasDeviceSession.__table__,
        AtlasTaskStep.__table__,
    ):
        table.create(connection, checkfirst=True)


def downgrade(connection: Connection) -> None:
    tables = set(inspect(connection).get_table_names())
    for table in (
        AtlasTaskStep,
        AtlasDeviceSession,
        AtlasUnifiedMemory,
        AtlasTask,
        AtlasCapability,
        AtlasDevice,
    ):
        if table.__tablename__ in tables:
            table.__table__.drop(connection)
