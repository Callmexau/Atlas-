from sqlalchemy import inspect
from sqlalchemy.engine import Connection

from ...models import WeatherAlert


def upgrade(connection: Connection) -> None:
    WeatherAlert.__table__.create(connection, checkfirst=True)


def downgrade(connection: Connection) -> None:
    if WeatherAlert.__tablename__ in inspect(connection).get_table_names():
        WeatherAlert.__table__.drop(connection)
