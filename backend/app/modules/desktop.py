from __future__ import annotations

import ctypes
import hashlib
import ipaddress
import os
import platform
import re
import subprocess
import threading
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Literal
from urllib.parse import urlencode, urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import DesktopActionLog, DesktopPermission
from ..sentinel import OperationCategory, OperationDenied, sentinel


AUDIO_EXTENSIONS = {".aac", ".flac", ".m4a", ".mp3", ".ogg", ".wav"}
MEDIA_EXTENSIONS = AUDIO_EXTENSIONS | {".avi", ".mkv", ".mov", ".mp4", ".webm"}
SAFE_EXTENSIONS = MEDIA_EXTENSIONS | {".doc", ".docx", ".pdf", ".txt"}
_MAX_SEARCHED_FILES = 20_000
_MAX_SEARCH_RESULTS = 50
_MAX_SEARCH_DEPTH = 8
_PENDING_TTL_SECONDS = 120


class DesktopOperationError(ValueError):
    pass


@dataclass(frozen=True)
class DesktopApplication:
    id: str
    name: str
    path: str
    kind: Literal["shortcut", "executable"]


class DesktopActionRequest(BaseModel):
    action: Literal[
        "launch_application",
        "open_url",
        "search_website",
        "search_local_files",
        "open_folder",
        "open_file",
        "play_media",
        "control_application",
    ]
    application_id: str | None = Field(default=None, max_length=64)
    application_query: str | None = Field(default=None, max_length=120)
    browser_id: str | None = Field(default=None, max_length=64)
    url: str | None = Field(default=None, max_length=2048)
    site: Literal["youtube"] | None = None
    query: str | None = Field(default=None, max_length=160)
    extensions: list[str] = Field(default_factory=list, max_length=12)
    folder_id: int | None = Field(default=None, gt=0)
    folder_query: str | None = Field(default=None, max_length=120)
    file_id: str | None = Field(default=None, max_length=64)
    process_id: int | None = Field(default=None, gt=0, le=2_147_483_647)
    control: Literal["close", "minimize", "restore"] | None = None

    @model_validator(mode="after")
    def validate_action_parameters(self) -> "DesktopActionRequest":
        if self.action == "launch_application" and not (
            self.application_id or self.application_query
        ):
            raise ValueError("Choisissez une application.")
        if self.action == "open_url" and not self.url:
            raise ValueError("Une URL est requise.")
        if self.action == "search_website" and (
            self.site != "youtube" or not self.query
        ):
            raise ValueError("Une recherche YouTube est requise.")
        if self.action == "search_local_files" and not (
            (self.query and len(self.query.strip()) >= 2) or self.extensions
        ):
            raise ValueError("Précisez un nom de fichier ou un type de fichier.")
        if self.action == "open_folder" and not (
            self.folder_id or self.folder_query
        ):
            raise ValueError("Choisissez un dossier autorisé.")
        if self.action in {"open_file", "play_media"} and not (
            self.file_id
            or (self.query and len(self.query.strip()) >= 2)
            or self.extensions
        ):
            raise ValueError("Choisissez un résultat de recherche.")
        if self.action == "control_application" and (
            (self.process_id is None and not self.application_query)
            or self.control is None
        ):
            raise ValueError("Choisissez une application suivie et une commande.")
        for extension in self.extensions:
            if extension.lower() not in SAFE_EXTENSIONS:
                raise ValueError("Type de fichier non pris en charge.")
        return self


class DesktopFolderPermissionRequest(BaseModel):
    path: str = Field(min_length=3, max_length=1024)


class DesktopApplicationPermissionRequest(BaseModel):
    application_id: str = Field(min_length=8, max_length=64)


class DesktopService:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._file_results: dict[str, tuple[Path, float]] = {}
        self._managed_processes: dict[int, tuple[subprocess.Popen, str]] = {}
        self._pending_actions: dict[str, tuple[DesktopActionRequest, float, str]] = {}

    @property
    def supported(self) -> bool:
        return platform.system() == "Windows"

    def list_applications(self) -> list[DesktopApplication]:
        if not self.supported:
            return []

        found: dict[str, DesktopApplication] = {}

        def add(name: str, path: str | Path, kind: Literal["shortcut", "executable"]) -> None:
            candidate = Path(path)
            if not candidate.is_file():
                return
            canonical = os.path.normcase(str(candidate.resolve()))
            app_id = hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:24]
            found.setdefault(
                canonical,
                DesktopApplication(app_id, name.strip()[:120], str(candidate), kind),
            )

        for menu in self._start_menu_paths():
            if not menu.is_dir():
                continue
            for current, dirs, files in os.walk(menu, followlinks=False):
                current_path = Path(current)
                depth = len(current_path.relative_to(menu).parts)
                dirs[:] = [
                    name for name in dirs
                    if depth < 5
                    and not self._is_reparse_point(current_path / name)
                ]
                for filename in files:
                    if filename.lower().endswith(".lnk"):
                        shortcut = current_path / filename
                        add(shortcut.stem, shortcut, "shortcut")

        self._add_registry_applications(add)
        return sorted(found.values(), key=lambda app: (app.name.casefold(), app.id))

    def _start_menu_paths(self) -> list[Path]:
        paths = []
        for variable in ("APPDATA", "PROGRAMDATA"):
            base = os.environ.get(variable)
            if base:
                paths.append(
                    Path(base) / "Microsoft" / "Windows" / "Start Menu" / "Programs"
                )
        return paths

    def _add_registry_applications(self, add) -> None:
        try:
            import winreg
        except ImportError:
            return

        hives = (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE)
        for hive in hives:
            for key_path in (
                r"Software\Microsoft\Windows\CurrentVersion\App Paths",
                r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths",
            ):
                try:
                    with winreg.OpenKey(hive, key_path) as root:
                        names = [
                            winreg.EnumKey(root, index)
                            for index in range(winreg.QueryInfoKey(root)[0])
                        ]
                except OSError:
                    continue
                for name in names:
                    try:
                        with winreg.OpenKey(hive, key_path + "\\" + name) as key:
                            raw_path, _ = winreg.QueryValueEx(key, None)
                    except OSError:
                        continue
                    executable = self._extract_executable(str(raw_path))
                    if executable:
                        add(Path(name).stem, executable, "executable")

            for key_path in (
                r"Software\Microsoft\Windows\CurrentVersion\Uninstall",
                r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
            ):
                try:
                    with winreg.OpenKey(hive, key_path) as root:
                        names = [
                            winreg.EnumKey(root, index)
                            for index in range(winreg.QueryInfoKey(root)[0])
                        ]
                except OSError:
                    continue
                for name in names:
                    try:
                        with winreg.OpenKey(hive, key_path + "\\" + name) as key:
                            display_name, _ = winreg.QueryValueEx(key, "DisplayName")
                            display_icon, _ = winreg.QueryValueEx(key, "DisplayIcon")
                    except OSError:
                        continue
                    executable = self._extract_executable(str(display_icon))
                    if display_name and executable:
                        add(str(display_name), executable, "executable")

    @staticmethod
    def _extract_executable(raw: str) -> str | None:
        match = re.match(r'^\s*"?(.+?\.exe)"?(?:\s*,\s*-?\d+)?\s*$', raw, re.I)
        if not match:
            return None
        path = os.path.expandvars(match.group(1).strip().strip('"'))
        return path if Path(path).is_file() else None

    @staticmethod
    def _is_reparse_point(path: Path) -> bool:
        try:
            attributes = path.stat(follow_symlinks=False).st_file_attributes
        except (AttributeError, OSError):
            return path.is_symlink()
        return bool(attributes & 0x400)

    def resolve_application(
        self, application_id: str | None, application_query: str | None
    ) -> DesktopApplication:
        applications = self.list_applications()
        if application_id:
            matches = [app for app in applications if app.id == application_id]
        else:
            query = (application_query or "").strip().casefold()
            exact = [app for app in applications if app.name.casefold() == query]
            matches = exact or [
                app for app in applications if query and query in app.name.casefold()
            ]
        if not matches:
            raise DesktopOperationError("Application absente du catalogue Windows.")
        if len(matches) != 1:
            raise DesktopOperationError(
                "Plusieurs applications correspondent; choisissez-en une dans DESKTOP."
            )
        return matches[0]

    @staticmethod
    def _permission_enabled(
        db: Session, kind: str, value: str
    ) -> bool:
        return db.scalar(
            select(DesktopPermission.id).where(
                DesktopPermission.kind == kind,
                DesktopPermission.value == value,
                DesktopPermission.enabled.is_(True),
            )
        ) is not None

    def grant_folder(self, db: Session, raw_path: str) -> DesktopPermission:
        if not self.supported:
            raise DesktopOperationError("Le contrôle système Windows n’est pas disponible.")
        try:
            path = Path(raw_path).expanduser().resolve(strict=True)
        except (OSError, RuntimeError) as exc:
            raise DesktopOperationError("Ce dossier n’existe pas ou ne peut pas être résolu.") from exc
        if not path.is_dir() or self._is_reparse_point(path):
            raise DesktopOperationError("Choisissez un dossier réel, pas un lien ni un fichier.")
        if path == Path(path.anchor):
            raise DesktopOperationError("L’accès à une racine de disque est interdit.")
        home = Path.home().resolve()
        try:
            if os.path.commonpath((os.path.normcase(str(path)), os.path.normcase(str(home)))) == os.path.normcase(str(path)):
                raise DesktopOperationError("Un dossier parent du profil utilisateur est trop large.")
        except ValueError:
            pass
        return self._upsert_permission(db, "folder", os.path.normcase(str(path)))

    def grant_application(
        self, db: Session, application_id: str
    ) -> tuple[DesktopPermission, DesktopApplication]:
        app = self.resolve_application(application_id, None)
        permission = self._upsert_permission(db, "application", app.id)
        return permission, app

    def resolve_folder(self, db: Session, folder_query: str) -> Path:
        query = folder_query.strip().casefold()
        matches = [
            permission
            for permission in self.allowed_folders(db)
            if Path(permission.value).name.casefold() == query
        ]
        if not matches:
            raise DesktopOperationError(
                f"Aucun dossier autorisé ne correspond à « {folder_query} »."
            )
        if len(matches) > 1:
            raise DesktopOperationError(
                "Plusieurs dossiers autorisés correspondent; choisissez-en un dans DESKTOP."
            )
        return self._folder_by_id(db, matches[0].id)

    @staticmethod
    def _upsert_permission(
        db: Session, kind: str, value: str
    ) -> DesktopPermission:
        row = db.scalar(
            select(DesktopPermission).where(
                DesktopPermission.kind == kind,
                DesktopPermission.value == value,
            )
        )
        if row is None:
            row = DesktopPermission(kind=kind, value=value, enabled=True)
            db.add(row)
        else:
            row.enabled = True
        db.flush()
        return row

    def allowed_folders(self, db: Session) -> list[DesktopPermission]:
        return list(
            db.scalars(
                select(DesktopPermission)
                .where(
                    DesktopPermission.kind == "folder",
                    DesktopPermission.enabled.is_(True),
                )
                .order_by(DesktopPermission.id)
            )
        )

    @staticmethod
    def _folder_by_id(db: Session, folder_id: int) -> Path:
        row = db.scalar(
            select(DesktopPermission).where(
                DesktopPermission.id == folder_id,
                DesktopPermission.kind == "folder",
                DesktopPermission.enabled.is_(True),
            )
        )
        if row is None:
            raise DesktopOperationError("Ce dossier n’est pas autorisé.")
        path = Path(row.value)
        try:
            if not path.is_dir() or DesktopService._is_reparse_point(path):
                raise DesktopOperationError("Le dossier autorisé n’est plus disponible.")
            return path.resolve(strict=True)
        except (OSError, RuntimeError) as exc:
            raise DesktopOperationError("Le dossier autorisé n’est plus disponible.") from exc

    @staticmethod
    def _contained(path: Path, root: Path) -> bool:
        try:
            return os.path.commonpath(
                (os.path.normcase(str(path)), os.path.normcase(str(root)))
            ) == os.path.normcase(str(root))
        except ValueError:
            return False

    def search_files(
        self, db: Session, query: str, extensions: list[str], folder_id: int | None
    ) -> list[dict[str, object]]:
        roots = (
            [self._folder_by_id(db, folder_id)]
            if folder_id is not None
            else [
                self._folder_by_id(db, permission.id)
                for permission in self.allowed_folders(db)
            ]
        )
        if not roots:
            raise DesktopOperationError("Autorisez d’abord un dossier dans DESKTOP.")
        query = query.strip().casefold()
        normalized_extensions = {item.lower() for item in extensions}
        results: list[dict[str, object]] = []
        scanned = 0
        with self._lock:
            self._expire_file_results()
            for root in roots:
                for current, dirs, files in os.walk(root, topdown=True, followlinks=False):
                    current_path = Path(current)
                    depth = len(current_path.relative_to(root).parts)
                    dirs[:] = [
                        name for name in dirs
                        if depth < _MAX_SEARCH_DEPTH
                        and not self._is_reparse_point(current_path / name)
                    ]
                    for filename in files:
                        scanned += 1
                        if scanned > _MAX_SEARCHED_FILES:
                            break
                        candidate = current_path / filename
                        extension = candidate.suffix.lower()
                        if normalized_extensions and extension not in normalized_extensions:
                            continue
                        if query and query not in filename.casefold():
                            continue
                        try:
                            resolved = candidate.resolve(strict=True)
                            if not resolved.is_file() or not self._contained(resolved, root):
                                continue
                            stat = resolved.stat()
                        except OSError:
                            continue
                        result_id = uuid.uuid4().hex
                        self._file_results[result_id] = (
                            resolved,
                            time.monotonic() + 600,
                        )
                        results.append(
                            {
                                "id": result_id,
                                "name": filename,
                                "relative_path": str(candidate.relative_to(root)),
                                "extension": extension,
                                "size": stat.st_size,
                            }
                        )
                        if len(results) >= _MAX_SEARCH_RESULTS:
                            break
                    if scanned > _MAX_SEARCHED_FILES or len(results) >= _MAX_SEARCH_RESULTS:
                        break
                if scanned > _MAX_SEARCHED_FILES or len(results) >= _MAX_SEARCH_RESULTS:
                    break
        return results

    def _expire_file_results(self) -> None:
        now = time.monotonic()
        self._file_results = {
            key: value for key, value in self._file_results.items()
            if value[1] > now
        }

    def _file_by_id(self, db: Session, file_id: str) -> Path:
        cached = self._file_results.get(file_id)
        if cached is None or cached[1] <= time.monotonic():
            raise DesktopOperationError("Ce résultat a expiré; relancez la recherche.")
        try:
            path = cached[0].resolve(strict=True)
        except (OSError, RuntimeError) as exc:
            raise DesktopOperationError("Le fichier a été déplacé ou supprimé.") from exc
        for permission in self.allowed_folders(db):
            try:
                root = Path(permission.value).resolve(strict=True)
            except (OSError, RuntimeError):
                continue
            if self._contained(path, root) and path.is_file():
                return path
        raise DesktopOperationError("Le fichier ne se trouve plus dans un dossier autorisé.")

    def _launch(
        self,
        db: Session,
        app: DesktopApplication,
        arguments: list[str] | None = None,
    ) -> dict[str, object]:
        if not self._permission_enabled(db, "application", app.id):
            raise DesktopOperationError(
                "Cette application n’est pas autorisée. Accordez son accès dans DESKTOP."
            )
        arguments = arguments or []
        if app.kind == "shortcut":
            startfile = getattr(os, "startfile", None)
            if startfile is None:
                raise DesktopOperationError("Le lancement des raccourcis Windows est indisponible.")
            try:
                if arguments:
                    startfile(
                        app.path,
                        arguments=subprocess.list2cmdline(arguments),
                    )
                else:
                    startfile(app.path)
            except (OSError, TypeError) as exc:
                raise DesktopOperationError(
                    f"Windows n’a pas pu lancer le raccourci {app.name}."
                ) from exc
            return {
                "success": True,
                "detail": f"Demande de lancement transmise à Windows pour {app.name}.",
                "application": app.name,
                "tracking": False,
            }
        try:
            process = subprocess.Popen(
                [app.path, *arguments],
                shell=False,
                close_fds=True,
            )
        except OSError as exc:
            raise DesktopOperationError(
                f"Windows n’a pas pu lancer {app.name}: {exc.strerror or 'erreur système'}."
            ) from exc
        with self._lock:
            self._managed_processes[process.pid] = (process, app.name)
        return {
            "success": True,
            "detail": f"{app.name} a été lancé par Windows.",
            "application": app.name,
            "process_id": process.pid,
            "tracking": True,
        }

    @staticmethod
    def validate_url(raw_url: str) -> str:
        normalized = raw_url.strip()
        if (
            not normalized
            or "\\" in normalized
            or any(ord(character) <= 0x20 for character in normalized)
        ):
            raise DesktopOperationError("URL invalide.")
        try:
            parsed = urlsplit(normalized)
            hostname = parsed.hostname
            port = parsed.port
        except ValueError as exc:
            raise DesktopOperationError("URL invalide.") from exc
        if (
            parsed.scheme.lower() not in {"http", "https"}
            or not hostname
            or parsed.username is not None
            or parsed.password is not None
            or hostname.casefold() == "localhost"
            or hostname.casefold().endswith(".localhost")
            or hostname.casefold().endswith((".local", ".internal", ".lan", ".home"))
            or "." not in hostname.strip(".")
        ):
            raise DesktopOperationError("Seules les URL HTTP(S) publiques sont acceptées.")
        try:
            address = ipaddress.ip_address(hostname)
        except ValueError:
            try:
                ascii_hostname = hostname.encode("idna").decode("ascii")
            except UnicodeError as exc:
                raise DesktopOperationError("Nom d’hôte invalide.") from exc
            labels = ascii_hostname.rstrip(".").split(".")
            if (
                len(ascii_hostname) > 253
                or any(
                    not label
                    or len(label) > 63
                    or label.startswith("-")
                    or label.endswith("-")
                    or not re.fullmatch(r"[a-z0-9-]+", label, re.I)
                    for label in labels
                )
            ):
                raise DesktopOperationError("Nom d’hôte invalide.")
        else:
            if not address.is_global:
                raise DesktopOperationError("Les adresses réseau privées ne sont pas autorisées.")
        if port is not None and not 1 <= port <= 65535:
            raise DesktopOperationError("Port d’URL invalide.")
        return normalized

    @staticmethod
    def _open_default(url: str) -> dict[str, object]:
        startfile = getattr(os, "startfile", None)
        if startfile is None:
            raise DesktopOperationError("L’ouverture du navigateur par défaut est indisponible.")
        try:
            startfile(url)
        except OSError as exc:
            raise DesktopOperationError(
                f"Windows n’a pas pu ouvrir l’URL: {exc.strerror or 'erreur système'}."
            ) from exc
        return {
            "success": True,
            "detail": "URL transmise au navigateur par défaut; le chargement de la page n’est pas confirmé.",
            "url": url,
            "page_loaded": False,
        }

    def execute(self, db: Session, action: DesktopActionRequest) -> dict[str, object]:
        if not self.supported:
            raise DesktopOperationError(
                "Cette version de DESKTOP prend en charge Windows uniquement."
            )
        if action.action == "launch_application":
            app = self.resolve_application(action.application_id, action.application_query)
            return self._launch(db, app)
        if action.action == "open_url":
            url = self.validate_url(action.url or "")
            if action.browser_id:
                app = self.resolve_application(action.browser_id, None)
                if not any(
                    browser in app.name.casefold()
                    for browser in ("chrome", "firefox", "edge", "brave", "opera", "vivaldi")
                ):
                    raise DesktopOperationError("Choisissez un navigateur détecté.")
                return self._launch(db, app, [url])
            return self._open_default(url)
        if action.action == "search_website":
            query = (action.query or "").strip()
            url = "https://www.youtube.com/results?" + urlencode({"search_query": query})
            if action.browser_id:
                app = self.resolve_application(action.browser_id, None)
                if not any(
                    browser in app.name.casefold()
                    for browser in ("chrome", "firefox", "edge", "brave", "opera", "vivaldi")
                ):
                    raise DesktopOperationError("Choisissez un navigateur détecté.")
                result = self._launch(db, app, [url])
            else:
                result = self._open_default(url)
            result["detail"] = (
                "Recherche YouTube transmise au navigateur; les résultats sont visibles "
                "uniquement après chargement du site."
            )
            result["query"] = query
            return result
        if action.action == "search_local_files":
            results = self.search_files(
                db, action.query or "", action.extensions, action.folder_id
            )
            return {
                "success": True,
                "detail": f"{len(results)} résultat(s) trouvé(s) dans les dossiers autorisés.",
                "files": results,
            }
        if action.action == "open_folder":
            folder = (
                self._folder_by_id(db, action.folder_id)
                if action.folder_id is not None
                else self.resolve_folder(db, action.folder_query or "")
            )
            startfile = getattr(os, "startfile", None)
            if startfile is None:
                raise DesktopOperationError("L’ouverture des dossiers Windows est indisponible.")
            try:
                startfile(str(folder))
            except OSError as exc:
                raise DesktopOperationError(
                    f"Windows n’a pas pu ouvrir ce dossier: {exc.strerror or 'erreur système'}."
                ) from exc
            return {"success": True, "detail": "Dossier transmis à l’Explorateur Windows."}
        if action.action in {"open_file", "play_media"}:
            if action.file_id:
                path = self._file_by_id(db, action.file_id)
            else:
                matches = self.search_files(
                    db,
                    action.query or "",
                    action.extensions,
                    action.folder_id,
                )
                if not matches:
                    raise DesktopOperationError("Aucun fichier correspondant n’a été trouvé.")
                if len(matches) > 1:
                    raise DesktopOperationError(
                        f"{len(matches)} fichiers correspondent; sélectionnez-en un dans DESKTOP."
                    )
                path = self._file_by_id(db, str(matches[0]["id"]))
            if action.action == "play_media" and path.suffix.lower() not in MEDIA_EXTENSIONS:
                raise DesktopOperationError("Ce fichier n’est pas un média pris en charge.")
            if action.application_id or action.application_query:
                app = self.resolve_application(
                    action.application_id,
                    action.application_query,
                )
                return self._launch(db, app, [str(path)])
            startfile = getattr(os, "startfile", None)
            if startfile is None:
                raise DesktopOperationError("L’ouverture du fichier Windows est indisponible.")
            try:
                startfile(str(path))
            except OSError as exc:
                raise DesktopOperationError(
                    f"Windows n’a pas pu ouvrir {path.name}: {exc.strerror or 'erreur système'}."
                ) from exc
            return {
                "success": True,
                "detail": f"{path.name} transmis à l’application associée.",
                "file_name": path.name,
                "playback_confirmed": False,
            }
        if action.action == "control_application":
            process_id = self.resolve_managed_process(
                action.process_id,
                action.application_query,
            )
            return self.control_process(process_id, action.control or "close")
        raise DesktopOperationError("Action DESKTOP inconnue.")

    def control_process(
        self, process_id: int, control: Literal["close", "minimize", "restore"]
    ) -> dict[str, object]:
        with self._lock:
            process_entry = self._managed_processes.get(process_id)
        if process_entry is None:
            raise DesktopOperationError("A.T.L.A.S. ne suit pas ce processus.")
        process, name = process_entry
        if process.poll() is not None:
            with self._lock:
                self._managed_processes.pop(process_id, None)
            raise DesktopOperationError(f"{name} n’est plus en cours d’exécution.")

        user32 = getattr(ctypes, "windll", None)
        if user32 is None:
            raise DesktopOperationError("Le contrôle des fenêtres Windows est indisponible.")
        windows: list[int] = []
        callback_type = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

        def collect(hwnd, parameter):
            _ = parameter
            owner_pid = ctypes.c_ulong()
            user32.user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner_pid))
            if owner_pid.value == process_id:
                windows.append(int(hwnd))
            return True

        callback = callback_type(collect)
        user32.user32.EnumWindows(callback, 0)
        if not windows:
            raise DesktopOperationError(
                f"Aucune fenêtre de {name} n’est exposée au contrôle Windows."
            )
        if control == "close":
            for hwnd in windows:
                user32.user32.PostMessageW(hwnd, 0x0010, 0, 0)
            detail = (
                f"Demande de fermeture envoyée à {name}; Windows n’indique pas si "
                "un travail non enregistré empêche la fermeture."
            )
        else:
            command = 6 if control == "minimize" else 9
            for hwnd in windows:
                user32.user32.ShowWindow(hwnd, command)
            detail = f"Commande {control} transmise aux fenêtres suivies de {name}."
        return {
            "success": True,
            "detail": detail,
            "application": name,
            "process_id": process_id,
            "control": control,
            "confirmed_closed": False,
        }

    def resolve_managed_process(
        self, process_id: int | None, application_query: str | None
    ) -> int:
        if process_id is not None:
            with self._lock:
                if process_id in self._managed_processes:
                    return process_id
            raise DesktopOperationError("A.T.L.A.S. ne suit pas ce processus.")
        query = (application_query or "").strip().casefold()
        with self._lock:
            matches = [
                pid for pid, (process, name) in self._managed_processes.items()
                if process.poll() is None and query in name.casefold()
            ]
        if not matches:
            raise DesktopOperationError(
                "A.T.L.A.S. ne suit aucun processus correspondant; seules ses propres fenêtres sont contrôlables."
            )
        if len(matches) > 1:
            raise DesktopOperationError(
                "Plusieurs processus correspondent; choisissez-en un dans DESKTOP."
            )
        return matches[0]

    def managed_processes(self) -> list[dict[str, object]]:
        with self._lock:
            active = []
            for process_id, (process, name) in list(self._managed_processes.items()):
                if process.poll() is None:
                    active.append({"process_id": process_id, "application": name})
                else:
                    self._managed_processes.pop(process_id, None)
            return active

    def create_pending(
        self, action: DesktopActionRequest, actor: str
    ) -> str:
        pending_id = uuid.uuid4().hex
        with self._lock:
            self._expire_pending()
            self._pending_actions[pending_id] = (
                action,
                time.monotonic() + _PENDING_TTL_SECONDS,
                actor,
            )
        return pending_id

    def consume_pending(self, pending_id: str, actor: str) -> DesktopActionRequest:
        with self._lock:
            self._expire_pending()
            pending = self._pending_actions.pop(pending_id, None)
        if pending is None or pending[2] != actor:
            raise DesktopOperationError("Cette confirmation a expiré ou n’existe plus.")
        return pending[0]

    def _expire_pending(self) -> None:
        now = time.monotonic()
        self._pending_actions = {
            key: value for key, value in self._pending_actions.items()
            if value[1] > now
        }


desktop_service = DesktopService()
router = APIRouter(prefix="/api/desktop", tags=["desktop"])


def _require_owner(request: Request) -> None:
    if getattr(request.state, "auth_role", None) != "owner":
        raise HTTPException(403, "Le contrôle DESKTOP est réservé au propriétaire.")


def _log_action(
    db: Session,
    action: str,
    target: str,
    status: str,
    detail: str,
    actor: str,
) -> None:
    db.add(
        DesktopActionLog(
            action=action,
            target=target[:1000],
            status=status,
            detail=detail[:2000],
            actor=actor[:20],
        )
    )
    db.commit()


def _action_target(action: DesktopActionRequest) -> str:
    if action.action == "search_website":
        return action.site or "website"
    if action.action == "open_url":
        try:
            return urlsplit(action.url or "").hostname or "URL"
        except ValueError:
            return "URL invalide"
    if action.action == "search_local_files":
        return "recherche de fichiers locaux"
    if action.action in {"open_file", "play_media"} and not action.file_id:
        return "fichier autorisé"
    return (
        action.application_id
        or action.application_query
        or action.query
        or action.file_id
        or action.folder_query
        or str(action.folder_id or action.process_id or "")
    )


def _execute_logged(
    db: Session, action: DesktopActionRequest, actor: str
) -> dict[str, object]:
    target = _action_target(action)
    try:
        with desktop_service._lock:
            result = sentinel.authorize_and_run(
                OperationCategory.LOCAL_MUTATION,
                lambda: desktop_service.execute(db, action),
                actor=actor,
            )
    except DesktopOperationError as exc:
        _log_action(db, action.action, target, "failed", str(exc), actor)
        raise HTTPException(400, str(exc)) from exc
    except OperationDenied as exc:
        _log_action(db, action.action, target, "failed", str(exc), actor)
        raise HTTPException(exc.status_code, str(exc)) from exc
    resolved_target = str(
        result.get("application")
        or result.get("file_name")
        or target
    )
    _log_action(
        db,
        action.action,
        resolved_target,
        "success",
        str(result.get("detail", "")),
        actor,
    )
    return {"status": "completed", **result}


router.dependencies.append(Depends(_require_owner))


@router.get("/status")
def desktop_status(db: Session = Depends(get_db)) -> dict[str, object]:
    applications = desktop_service.list_applications()
    permissions = list(
        db.scalars(
            select(DesktopPermission).where(DesktopPermission.enabled.is_(True))
        )
    )
    allowed_apps = {
        row.value for row in permissions if row.kind == "application"
    }
    app_permission_ids = {
        row.value: row.id for row in permissions if row.kind == "application"
    }
    return {
        "supported": desktop_service.supported,
        "platform": platform.system(),
        "message": (
            "Contrôle Windows local disponible."
            if desktop_service.supported
            else "Windows uniquement pour le moment; macOS et Linux ne sont pas implémentés."
        ),
        "applications": [
            {
                "id": app.id,
                "name": app.name,
                "kind": app.kind,
                "allowed": app.id in allowed_apps,
                "permission_id": app_permission_ids.get(app.id),
            }
            for app in applications[:500]
        ],
        "folders": [
            {"id": row.id, "path": row.value}
            for row in permissions
            if row.kind == "folder"
        ],
        "processes": desktop_service.managed_processes(),
        "emergency_stop": sentinel.emergency_stop,
    }


@router.get("/history")
def desktop_history(db: Session = Depends(get_db)) -> list[dict[str, object]]:
    entries = db.scalars(
        select(DesktopActionLog)
        .order_by(DesktopActionLog.created_at.desc())
        .limit(50)
    )
    return [
        {
            "id": row.id,
            "action": row.action,
            "target": row.target,
            "status": row.status,
            "detail": row.detail,
            "created_at": row.created_at.isoformat(),
        }
        for row in entries
    ]


@router.post("/permissions/folders")
def allow_folder(
    payload: DesktopFolderPermissionRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    try:
        with desktop_service._lock:
            row = desktop_service.grant_folder(db, payload.path)
            db.commit()
    except DesktopOperationError as exc:
        db.rollback()
        raise HTTPException(400, str(exc)) from exc
    _log_action(
        db,
        "grant_folder",
        Path(row.value).name,
        "success",
        "Accès local à un dossier accordé par le propriétaire.",
        getattr(request.state, "auth_role", "owner"),
    )
    return {"id": row.id, "path": row.value, "enabled": row.enabled}


@router.post("/permissions/applications")
def allow_application(
    payload: DesktopApplicationPermissionRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    try:
        with desktop_service._lock:
            row, app = desktop_service.grant_application(db, payload.application_id)
            db.commit()
    except DesktopOperationError as exc:
        db.rollback()
        raise HTTPException(400, str(exc)) from exc
    _log_action(
        db,
        "grant_application",
        app.name,
        "success",
        "Permission de lancement accordée par le propriétaire.",
        getattr(request.state, "auth_role", "owner"),
    )
    return {"id": row.id, "value": row.value, "enabled": row.enabled}


@router.delete("/permissions/{permission_id}")
def revoke_permission(
    permission_id: int,
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    with desktop_service._lock:
        row = db.get(DesktopPermission, permission_id)
        if row is None or not row.enabled:
            raise HTTPException(404, "Permission DESKTOP introuvable.")
        row.enabled = False
        db.commit()
    _log_action(
        db,
        "revoke_permission",
        Path(row.value).name if row.kind == "folder" else row.value,
        "success",
        f"Permission {row.kind} révoquée par le propriétaire.",
        getattr(request.state, "auth_role", "owner"),
    )
    return {"id": row.id, "enabled": False}


@router.post("/actions")
def run_desktop_action(
    payload: DesktopActionRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    actor = getattr(request.state, "auth_role", "owner")
    if payload.action == "control_application" and payload.control == "close":
        try:
            process_id = desktop_service.resolve_managed_process(
                payload.process_id,
                payload.application_query,
            )
        except DesktopOperationError as exc:
            _log_action(
                db,
                payload.action,
                payload.application_query or str(payload.process_id or ""),
                "failed",
                str(exc),
                actor,
            )
            raise HTTPException(400, str(exc)) from exc
        payload = payload.model_copy(update={"process_id": process_id})
        pending_id = desktop_service.create_pending(payload, actor)
        _log_action(
            db,
            payload.action,
            str(payload.process_id),
            "confirmation_required",
            "Fermeture d’application en attente de confirmation explicite.",
            actor,
        )
        return {
            "status": "confirmation_required",
            "request_id": pending_id,
            "detail": "Confirmez la demande de fermeture avant son exécution.",
        }
    return _execute_logged(db, payload, actor)


@router.post("/actions/{request_id}/confirm")
def confirm_desktop_action(
    request_id: str,
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    actor = getattr(request.state, "auth_role", "owner")
    try:
        action = desktop_service.consume_pending(request_id, actor)
    except DesktopOperationError as exc:
        raise HTTPException(400, str(exc)) from exc
    if action.action != "control_application" or action.control != "close":
        raise HTTPException(400, "Confirmation non applicable à cette action.")
    return _execute_logged(db, action, actor)


@router.post("/actions/{request_id}/cancel")
def cancel_desktop_action(
    request_id: str,
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    actor = getattr(request.state, "auth_role", "owner")
    try:
        desktop_service.consume_pending(request_id, actor)
    except DesktopOperationError as exc:
        raise HTTPException(400, str(exc)) from exc
    _log_action(
        db,
        "control_application",
        "processus suivi",
        "cancelled",
        "Action annulée avant exécution.",
        actor,
    )
    return {"status": "cancelled", "detail": "Action annulée avant exécution."}
