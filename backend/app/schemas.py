from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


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
    mode: str
    created_at: datetime


class ChatRequest(BaseModel):
    content: str = Field(min_length=1, max_length=12000)
    provider: str | None = None
    persist: bool = True
    knowledge_enabled: bool = False


class AuthLogin(BaseModel):
    password: str = Field(min_length=1, max_length=1024)


class VoiceSynthesisRequest(BaseModel):
    text: str = Field(min_length=1, max_length=5000)
    language: Literal["fr-FR", "en-GB"]
    speed: float = Field(default=1, ge=0.7, le=1.2)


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


MemoryCategory = Literal["working", "long_term", "procedural", "episodic", "knowledge"]
MemoryClassification = Literal["fact", "hypothesis", "opinion", "unknown"]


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
