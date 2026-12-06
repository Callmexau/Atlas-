from sqlalchemy.engine import Connection

from ...models import SentinelState


TABLE = SentinelState.__table__


def upgrade(connection: Connection) -> None:
    TABLE.create(connection, checkfirst=True)


def downgrade(connection: Connection) -> None:
    TABLE.drop(connection, checkfirst=True)
