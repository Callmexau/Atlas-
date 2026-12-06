from sqlalchemy import inspect
from sqlalchemy.engine import Connection

from ...models import (
    CalendarAction,
    CalendarConnection,
    CalendarOAuthState,
    PlannerTask,
    UserNotification,
)


_TABLES = (
    PlannerTask.__table__,
    UserNotification.__table__,
    CalendarConnection.__table__,
    CalendarOAuthState.__table__,
    CalendarAction.__table__,
)


def upgrade(connection: Connection) -> None:
    for table in _TABLES:
        table.create(connection, checkfirst=True)


def downgrade(connection: Connection) -> None:
    for table in reversed(_TABLES):
        if table.name in inspect(connection).get_table_names():
            table.drop(connection)
