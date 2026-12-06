from sqlalchemy.engine import Connection

from ...models import (
    EvaluationRecord,
    GriotMemoryAudit,
    GriotMemoryItem,
    GriotMemoryLink,
)


TABLES = (
    GriotMemoryItem.__table__,
    GriotMemoryLink.__table__,
    GriotMemoryAudit.__table__,
    EvaluationRecord.__table__,
)


def upgrade(connection: Connection) -> None:
    for table in TABLES:
        table.create(connection, checkfirst=True)


def downgrade(connection: Connection) -> None:
    for table in reversed(TABLES):
        table.drop(connection, checkfirst=True)
