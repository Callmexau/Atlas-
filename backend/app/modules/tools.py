from dataclasses import asdict, dataclass
from enum import Enum

from ..sentinel import OperationCategory, sentinel


class PermissionLevel(str, Enum):
    READ_ONLY = "read_only"
    LOCAL_MUTATION = "local_mutation"
    EXTERNAL_READ = "external_read"
    CONFIRMED_EXTERNAL_ACTION = "confirmed_external_action"


@dataclass(frozen=True)
class ToolDefinition:
    id: str
    description: str
    permission: PermissionLevel
    data_access: tuple[str, ...]
    requires_confirmation: bool = False


class ToolAuthorizationError(PermissionError):
    pass


class ToolRegistry:
    def __init__(self) -> None:
        self._definitions: dict[str, ToolDefinition] = {}

    def register(self, definition: ToolDefinition) -> None:
        if definition.id in self._definitions:
            raise ValueError(f"Tool already registered: {definition.id}")
        self._definitions[definition.id] = definition

    def get(self, tool_id: str) -> ToolDefinition:
        try:
            return self._definitions[tool_id]
        except KeyError as exc:
            raise ToolAuthorizationError("Outil inconnu.") from exc

    def list(self) -> list[dict[str, object]]:
        return [
            {
                **asdict(definition),
                "permission": definition.permission.value,
            }
            for definition in self._definitions.values()
        ]

    def authorize(
        self,
        tool_id: str,
        *,
        actor: str,
        confirmed: bool = False,
    ) -> ToolDefinition:
        definition = self.get(tool_id)
        if definition.requires_confirmation and not confirmed:
            raise ToolAuthorizationError("Confirmation explicite requise.")
        if definition.permission in {
            PermissionLevel.EXTERNAL_READ,
            PermissionLevel.CONFIRMED_EXTERNAL_ACTION,
        }:
            sentinel.authorize_or_raise(OperationCategory.EXTERNAL, actor=actor)
        elif definition.permission == PermissionLevel.LOCAL_MUTATION:
            sentinel.authorize_or_raise(OperationCategory.LOCAL_MUTATION, actor=actor)
        else:
            sentinel.authorize_or_raise(OperationCategory.READ_ONLY, actor=actor)
        return definition


tool_registry = ToolRegistry()
for _definition in (
    ToolDefinition(
        "web.search",
        "Searches selected public sources for a user-requested query.",
        PermissionLevel.EXTERNAL_READ,
        ("public_query", "public_source_results"),
    ),
    ToolDefinition(
        "weather.forecast",
        "Retrieves a forecast for an explicitly named or configured city.",
        PermissionLevel.EXTERNAL_READ,
        ("city", "forecast"),
    ),
    ToolDefinition(
        "weather.alerts.manage",
        "Creates and maintains owner-configured severe-rain notifications.",
        PermissionLevel.LOCAL_MUTATION,
        ("alert_city", "precipitation_thresholds", "owner_notifications"),
    ),
    ToolDefinition(
        "tasks.manage",
        "Creates, updates, and completes the owner's local tasks and reminders.",
        PermissionLevel.LOCAL_MUTATION,
        ("owner_tasks", "owner_reminders"),
    ),
    ToolDefinition(
        "tasks.read",
        "Reads the owner's local tasks, reminders, and notifications.",
        PermissionLevel.READ_ONLY,
        ("owner_tasks", "owner_reminders", "owner_notifications"),
    ),
    ToolDefinition(
        "calendar.read",
        "Reads events from an owner-authorized calendar connection.",
        PermissionLevel.EXTERNAL_READ,
        ("calendar_events",),
    ),
    ToolDefinition(
        "calendar.prepare",
        "Prepares a pending calendar change without contacting the provider.",
        PermissionLevel.LOCAL_MUTATION,
        ("pending_calendar_action",),
    ),
    ToolDefinition(
        "calendar.connect",
        "Starts an owner-authorized calendar OAuth connection.",
        PermissionLevel.CONFIRMED_EXTERNAL_ACTION,
        ("calendar_account", "calendar_permissions"),
        requires_confirmation=True,
    ),
    ToolDefinition(
        "calendar.disconnect",
        "Removes the owner's local calendar tokens and pending operations.",
        PermissionLevel.LOCAL_MUTATION,
        ("calendar_account", "pending_calendar_actions"),
    ),
    ToolDefinition(
        "calendar.write",
        "Creates or modifies events on an owner-authorized calendar.",
        PermissionLevel.CONFIRMED_EXTERNAL_ACTION,
        ("calendar_events", "invitee_addresses"),
        requires_confirmation=True,
    ),
):
    tool_registry.register(_definition)
