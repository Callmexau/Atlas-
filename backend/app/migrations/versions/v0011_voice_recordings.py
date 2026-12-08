from sqlalchemy.engine import Connection

from ...models import VoiceRecording


def upgrade(connection: Connection) -> None:
    VoiceRecording.__table__.create(connection, checkfirst=True)


def downgrade(connection: Connection) -> None:
    VoiceRecording.__table__.drop(connection, checkfirst=True)
