from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field, field_validator, model_validator


class ConversationCreate(BaseModel):
    title: str = "Nouvelle conversation"


class ConversationOut(BaseModel):
    id: int
    title: str
    created_at: datetime
    updated_at: datetime


class MessageOut(BaseModel):
    id: int
    role: str
    content: str
    provider: str
    model: str | None = None
    mode: str
    created_at: datetime


class ChatContextMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class ChatRequest(BaseModel):
    content: str = Field(min_length=1, max_length=12000)
    provider: str | None = None
    persist: bool = True
    local_only: bool = False
    ephemeral_context: list[ChatContextMessage] = Field(default_factory=list, max_length=12)
    knowledge_enabled: bool = False
    knowledge_query: str | None = Field(default=None, max_length=12000)
    analysis_query: str | None = Field(default=None, max_length=12000)

    @model_validator(mode="after")
    def validate_local_context(self):
        if self.local_only and self.provider not in (None, "local"):
            raise ValueError("Une requête CORE locale ne peut pas sélectionner un fournisseur distant.")
        if self.local_only and (
            self.knowledge_enabled or self.knowledge_query or self.analysis_query
        ):
            raise ValueError("Une requête CORE locale ne peut pas demander des services externes.")
        if sum(len(message.content) for message in self.ephemeral_context) > 16000:
            raise ValueError("Le contexte vocal temporaire dépasse la limite de 16000 caractères.")
        return self


class TranslationRequest(BaseModel):
    text: str = Field(min_length=1, max_length=12000)
    source_language: str = Field(default="auto", min_length=2, max_length=80)
    target_language: str = Field(min_length=2, max_length=80)
    mode: Literal[
        "natural", "literal", "professional", "formal", "casual", "technical"
    ] = "natural"
    provider: str | None = Field(default=None, max_length=40)
    external_consent: bool = False


class PlannerTaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=4000)
    project: str | None = Field(default=None, max_length=120)
    priority: Literal["low", "normal", "high"] = "normal"
    due_at: datetime | None = None
    reminder_at: datetime | None = None
    timezone: str = "UTC"
    recurrence: Literal["daily", "weekly"] | None = None

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Fuseau horaire inconnu.") from exc
        return value

    @field_validator("due_at", "reminder_at")
    @classmethod
    def aware_datetimes(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.utcoffset() is None:
            raise ValueError("La date doit inclure son fuseau horaire.")
        return value

    @field_validator("recurrence")
    @classmethod
    def recurrence_needs_schedule(
        cls,
        value: str | None,
        info,
    ) -> str | None:
        reminder_at = info.data.get("reminder_at")
        due_at = info.data.get("due_at")
        if value and not (reminder_at or due_at):
            raise ValueError("Une récurrence nécessite une date de rappel ou d'échéance.")
        if value and reminder_at and due_at:
            raise ValueError("Pour une récurrence, choisissez une seule date de rappel ou d'échéance.")
        return value


class PlannerTaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=4000)
    project: str | None = Field(default=None, max_length=120)
    priority: Literal["low", "normal", "high"] | None = None
    due_at: datetime | None = None
    reminder_at: datetime | None = None
    timezone: str | None = None
    recurrence: Literal["daily", "weekly"] | None = None
    completed: bool | None = None

    @field_validator("due_at", "reminder_at")
    @classmethod
    def aware_datetimes(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.utcoffset() is None:
            raise ValueError("La date doit inclure son fuseau horaire.")
        return value

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value: str | None) -> str | None:
        if value is None:
            return value
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Fuseau horaire inconnu.") from exc
        return value

class CalendarEventPayload(BaseModel):
    summary: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=4000)
    start_at: datetime
    end_at: datetime
    timezone: str = "UTC"
    attendees: list[str] = Field(default_factory=list, max_length=50)

    @field_validator("start_at", "end_at")
    @classmethod
    def aware_event_times(cls, value: datetime) -> datetime:
        if value.utcoffset() is None:
            raise ValueError("La date de l'événement doit inclure son fuseau horaire.")
        return value

    @field_validator("timezone")
    @classmethod
    def valid_event_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Fuseau horaire inconnu.") from exc
        return value

    @field_validator("attendees")
    @classmethod
    def valid_attendees(cls, values: list[str]) -> list[str]:
        for value in values:
            if len(value) > 254 or value.count("@") != 1 or any(c.isspace() for c in value):
                raise ValueError("Adresse d'invité invalide.")
        return values

    @model_validator(mode="after")
    def valid_event_range(self):
        if self.end_at <= self.start_at:
            raise ValueError("La fin de l'événement doit suivre son début.")
        return self


class CalendarActionPrepare(BaseModel):
    provider: Literal["google", "microsoft"]
    operation: Literal["create", "update", "delete"]
    event_id: str | None = Field(default=None, max_length=200)
    event: CalendarEventPayload | None = None

    @model_validator(mode="after")
    def valid_action_shape(self):
        if self.operation == "create" and (self.event is None or self.event_id is not None):
            raise ValueError("Une création nécessite les détails de l'événement uniquement.")
        if self.operation == "update" and (self.event is None or not self.event_id):
            raise ValueError("Une modification nécessite un identifiant et les nouveaux détails.")
        if self.operation == "delete" and (not self.event_id or self.event is not None):
            raise ValueError("Une suppression nécessite uniquement l'identifiant de l'événement.")
        return self


class WeatherAlertCreate(BaseModel):
    city: str = Field(min_length=1, max_length=120)
    min_probability: int = Field(default=70, ge=50, le=100)
    min_precipitation_mm: float = Field(default=5, ge=1, le=100)


class GameCommentaryRequest(BaseModel):
    message: str | None = Field(default=None, max_length=2000)
    event: str | None = Field(default=None, max_length=100)


class GameProgressUpdate(BaseModel):
    adaptive: bool | None = None
    manual_difficulty: int | None = Field(default=None, ge=1, le=6)
    player_side: Literal["white", "black"] | None = None
    animations: bool | None = None
    sound: bool | None = None
    commentary: bool | None = None


class GameConversationMessage(BaseModel):
    role: Literal["user", "atlas"]
    content: str = Field(min_length=1, max_length=4000)


class AuthLogin(BaseModel):
    password: str = Field(min_length=1, max_length=1024)


class VoiceSynthesisRequest(BaseModel):
    text: str = Field(min_length=1, max_length=5000)
    language: Literal["fr-FR", "en-GB"]
    speed: float = Field(default=1, ge=0.7, le=1.2)
    provider: Literal["elevenlabs", "google", "cartesia", "local"] = "local"


class MemoryCreate(BaseModel):
    key: str = Field(min_length=1, max_length=200)
    value: str = Field(min_length=1, max_length=5000)


class RecoveryEventCreate(BaseModel):
    action: Literal[
        "voice_reset",
        "interaction_reset",
        "module_restart",
        "new_conversation",
        "emergency_stop",
        "incident",
    ]
    component: str = Field(min_length=1, max_length=50)
    status: Literal["success", "unavailable", "failed", "no_active_operation"]
    detail: str = Field(min_length=1, max_length=500)


class MemoryOut(BaseModel):
    id: int
    key: str
    value: str
    created_at: datetime


MemoryCategory = Literal[
    "working",
    "long_term",
    "procedural",
    "episodic",
    "knowledge",
    "creator_profile",
]
MemoryClassification = Literal[
    "fact", "declaration", "hypothesis", "opinion", "unknown"
]


class MemoryProvenance(BaseModel):
    source: str = Field(min_length=1, max_length=200)
    reference: str | None = Field(default=None, max_length=2000)
    consulted_at: datetime | None = None
    note: str | None = Field(default=None, max_length=500)


class GriotMemoryCreate(BaseModel):
    category: MemoryCategory
    key: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1, max_length=10000)
    classification: MemoryClassification = "unknown"
    provenance: list[MemoryProvenance] = Field(default_factory=list, max_length=20)
    confidence: float | None = Field(default=None, ge=0, le=1)
    sensitivity: Literal["normal", "sensitive"] = "normal"
    expires_at: datetime | None = None


class GriotMemoryUpdate(BaseModel):
    category: MemoryCategory | None = None
    key: str | None = Field(default=None, min_length=1, max_length=200)
    content: str | None = Field(default=None, min_length=1, max_length=10000)
    classification: MemoryClassification | None = None
    provenance: list[MemoryProvenance] | None = Field(default=None, max_length=20)
    confidence: float | None = Field(default=None, ge=0, le=1)
    sensitivity: Literal["normal", "sensitive"] | None = None
    expires_at: datetime | None = None


class StatusOut(BaseModel):
    core: str
    memory: str
    sentinel: str
    emergency_stop: bool
    active_provider: str
