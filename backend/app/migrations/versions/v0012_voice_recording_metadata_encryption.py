from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection


def upgrade(connection: Connection) -> None:
    columns = {
        column["name"]
        for column in inspect(connection).get_columns("voice_recordings")
    }
    if "metadata_ciphertext" not in columns:
        connection.execute(
            text("ALTER TABLE voice_recordings ADD COLUMN metadata_ciphertext TEXT")
        )


def downgrade(connection: Connection) -> None:
    columns = {
        column["name"]
        for column in inspect(connection).get_columns("voice_recordings")
    }
    if "metadata_ciphertext" not in columns:
        return
    encrypted_count = connection.execute(
        text(
            "SELECT COUNT(*) FROM voice_recordings "
            "WHERE metadata_ciphertext IS NOT NULL"
        )
    ).scalar_one()
    if encrypted_count:
        raise RuntimeError(
            "Déchiffrez les métadonnées vocales avant de supprimer leur colonne."
        )
    connection.execute(
        text("ALTER TABLE voice_recordings DROP COLUMN metadata_ciphertext")
    )
