import os
import sys
import tempfile
import uuid
from pathlib import Path

import pytest

_TEST_DATABASE_PATH = (
    Path(tempfile.gettempdir()) / f"atlas-pytest-{uuid.uuid4().hex}.db"
)
os.environ["ATLAS_DATABASE_URL"] = (
    "sqlite:///" + _TEST_DATABASE_PATH.as_posix()
)

from app.auth import hash_password


_TEST_PASSWORD = "test-owner-password-strong"
_TEST_PASSWORD_HASH = hash_password(_TEST_PASSWORD)


def pytest_unconfigure(config):
    main = sys.modules.get("app.main")
    if main is not None:
        main.engine.dispose()
    for path in (
        _TEST_DATABASE_PATH,
        Path(f"{_TEST_DATABASE_PATH}-wal"),
        Path(f"{_TEST_DATABASE_PATH}-shm"),
    ):
        if path.exists():
            path.unlink()


@pytest.fixture(autouse=True)
def authenticated_local_test_client(monkeypatch):
    import fastapi.testclient

    import app.main as main
    from app.auth import SessionManager

    assert Path(main.engine.url.database).name == _TEST_DATABASE_PATH.name
    manager = SessionManager(_TEST_PASSWORD_HASH)
    monkeypatch.setattr(main, "auth_manager", manager)
    original_client = fastapi.testclient.TestClient

    class LocalTestClient(original_client):
        def __init__(self, app, *args, authenticated=True, **kwargs):
            kwargs.setdefault("client", ("127.0.0.1", 54321))
            self._atlas_app = app
            self._atlas_authenticated = authenticated and app is main.app
            super().__init__(app, *args, **kwargs)
            if self._atlas_authenticated:
                session_id = manager.login(_TEST_PASSWORD, "127.0.0.1")
                self.cookies.set(main.AUTH_SESSION_COOKIE, session_id)

        def request(self, method, url, *args, **kwargs):
            if self._atlas_app is main.app:
                headers = dict(kwargs.get("headers") or {})
                headers.setdefault("Origin", "http://127.0.0.1:5173")
                kwargs["headers"] = headers
            return super().request(method, url, *args, **kwargs)

    monkeypatch.setattr(fastapi.testclient, "TestClient", LocalTestClient)
