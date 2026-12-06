import pytest


def test_desktop_url_validation_rejects_non_web_and_private_targets():
    from app.modules.desktop import DesktopOperationError, DesktopService

    service = DesktopService()
    assert service.validate_url("https://www.youtube.com/watch?v=abc") == (
        "https://www.youtube.com/watch?v=abc"
    )
    for url in (
        "javascript:alert(1)",
        "file:///C:/Windows/win.ini",
        "http://localhost/admin",
        "http://127.0.0.1:8000/docs",
        "http://192.168.1.1/",
        "https://user:password@example.com/",
    ):
        with pytest.raises(DesktopOperationError):
            service.validate_url(url)


def test_desktop_search_is_limited_to_granted_folder_and_rejects_expired_or_outside_files(
    tmp_path,
):
    from app.database import SessionLocal
    from app.modules.desktop import DesktopOperationError, DesktopService

    service = DesktopService()
    root = tmp_path / "authorized"
    root.mkdir()
    song = root / "evening.mp3"
    song.write_bytes(b"test")
    outside = tmp_path / "outside.mp3"
    outside.write_bytes(b"test")
    with SessionLocal() as db:
        permission = service._upsert_permission(db, "folder", str(root).casefold())
        db.commit()
        results = service.search_files(db, "evening", [".mp3"], permission.id)
        assert [result["name"] for result in results] == ["evening.mp3"]
        service._file_results["forged"] = (outside.resolve(), 1e20)
        with pytest.raises(DesktopOperationError, match="dossier autorisé"):
            service._file_by_id(db, "forged")


def test_desktop_search_requires_an_explicitly_granted_folder(monkeypatch):
    from app.database import SessionLocal
    from app.models import DesktopPermission
    from app.modules.desktop import DesktopOperationError, DesktopService
    from sqlalchemy import select

    service = DesktopService()

    def no_folders(db):
        return list(
            db.scalars(
                select(DesktopPermission).where(
                    DesktopPermission.kind == "test-no-folder-permission"
                )
            )
        )

    monkeypatch.setattr(service, "allowed_folders", no_folders)

    with SessionLocal() as db:
        with pytest.raises(DesktopOperationError, match="Autorisez d’abord"):
            service.search_files(db, "song", [".mp3"], None)


def test_desktop_application_launch_uses_allowlist_and_never_a_shell(monkeypatch):
    from app.database import SessionLocal
    from app.modules.desktop import (
        DesktopApplication,
        DesktopOperationError,
        DesktopService,
    )

    service = DesktopService()
    app = DesktopApplication("test-app-id-1234", "Test App", r"C:\Test\App.exe", "executable")
    captured = {}

    class FakeProcess:
        pid = 12345

        @staticmethod
        def poll():
            return None

    def fake_popen(args, **kwargs):
        captured["args"] = args
        captured.update(kwargs)
        return FakeProcess()

    monkeypatch.setattr(service, "list_applications", lambda: [app])
    monkeypatch.setattr("app.modules.desktop.subprocess.Popen", fake_popen)
    with SessionLocal() as db:
        with pytest.raises(DesktopOperationError, match="n’est pas autorisée"):
            service._launch(db, app)
        service._upsert_permission(db, "application", app.id)
        db.commit()
        result = service._launch(db, app)

    assert result["success"] is True
    assert captured["args"] == [app.path]
    assert captured["shell"] is False
    assert 12345 in {item["process_id"] for item in service.managed_processes()}


def test_desktop_close_requires_server_side_confirmation(monkeypatch):
    from fastapi.testclient import TestClient

    import app.main as main
    from app.modules.desktop import desktop_service

    calls = []

    def execute(db, action):
        _ = db
        calls.append(action)
        return {
            "success": True,
            "detail": "Close request sent.",
            "confirmed_closed": False,
        }

    monkeypatch.setattr(desktop_service, "execute", execute)
    class FakeProcess:
        @staticmethod
        def poll():
            return None

    monkeypatch.setattr(
        desktop_service,
        "_managed_processes",
        {321: (FakeProcess(), "Test App")},
    )
    client = TestClient(main.app)
    response = client.post(
        "/api/desktop/actions",
        json={
            "action": "control_application",
            "process_id": 321,
            "control": "close",
        },
    )
    assert response.status_code == 200
    pending = response.json()
    assert pending["status"] == "confirmation_required"
    assert calls == []

    confirmed = client.post(
        f"/api/desktop/actions/{pending['request_id']}/confirm"
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["status"] == "completed"
    assert len(calls) == 1


def test_desktop_folder_permission_can_be_granted_and_revoked(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient

    import app.main as main
    from app.modules.desktop import DesktopService

    monkeypatch.setattr(DesktopService, "supported", property(lambda service: bool(service)))
    folder = tmp_path / "music"
    folder.mkdir()
    client = TestClient(main.app)
    granted = client.post(
        "/api/desktop/permissions/folders",
        json={"path": str(folder)},
    )
    assert granted.status_code == 200
    permission_id = granted.json()["id"]

    revoked = client.delete(f"/api/desktop/permissions/{permission_id}")
    assert revoked.status_code == 200
    assert revoked.json()["enabled"] is False
    assert all(
        entry["id"] != permission_id
        for entry in client.get("/api/desktop/status").json()["folders"]
    )


def test_desktop_api_searches_and_opens_only_permitted_files(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient

    import app.main as main
    from app.modules.desktop import DesktopService

    monkeypatch.setattr(DesktopService, "supported", property(lambda service: bool(service)))
    folder = tmp_path / "authorized"
    folder.mkdir()
    song = folder / "test-song.mp3"
    song.write_bytes(b"test")
    opened = []
    monkeypatch.setattr(
        "app.modules.desktop.os.startfile",
        lambda path: opened.append(path),
        raising=False,
    )
    client = TestClient(main.app)
    grant = client.post(
        "/api/desktop/permissions/folders",
        json={"path": str(folder)},
    )
    assert grant.status_code == 200
    permission_id = grant.json()["id"]

    search = client.post(
        "/api/desktop/actions",
        json={
            "action": "search_local_files",
            "query": "song",
            "extensions": [".mp3"],
            "folder_id": permission_id,
        },
    )
    assert search.status_code == 200
    file_result = search.json()["files"][0]
    assert file_result["name"] == song.name
    assert str(tmp_path) not in str(file_result)

    opened_result = client.post(
        "/api/desktop/actions",
        json={"action": "open_file", "file_id": file_result["id"]},
    )
    assert opened_result.status_code == 200
    assert opened_result.json()["playback_confirmed"] is False
    assert opened == [str(song.resolve())]

    assert client.delete(
        f"/api/desktop/permissions/{permission_id}"
    ).status_code == 200
    denied = client.post(
        "/api/desktop/actions",
        json={"action": "open_file", "file_id": file_result["id"]},
    )
    assert denied.status_code == 400
    assert len(opened) == 1


def test_desktop_action_routes_are_blocked_by_sentinel_emergency_stop(monkeypatch):
    from fastapi.testclient import TestClient

    import app.main as main
    from app.sentinel import sentinel

    monkeypatch.setattr(sentinel, "_emergency_stop", True)
    response = TestClient(main.app).post(
        "/api/desktop/actions",
        json={"action": "open_url", "url": "https://example.com"},
    )
    assert response.status_code == 423
    assert sentinel.classify_http_operation(
        "DELETE",
        "/api/desktop/permissions/1",
    ).value == "recovery_control"
