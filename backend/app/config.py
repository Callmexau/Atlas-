from functools import lru_cache
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    gemini_api_key: str = ""
    groq_api_key: str = ""
    openrouter_api_key: str = ""
    mistral_api_key: str = ""
    xai_api_key: str = ""
    openai_api_key: str = ""
    anthropic_api_key: str = ""
    gemini_model: str = ""
    groq_model: str = ""
    openrouter_model: str = ""
    mistral_model: str = ""
    xai_model: str = ""
    openai_model: str = ""
    anthropic_model: str = ""
    gemini_enabled: bool = True
    groq_enabled: bool = True
    openrouter_enabled: bool = True
    mistral_enabled: bool = True
    xai_enabled: bool = False
    openai_enabled: bool = False
    anthropic_enabled: bool = False
    atlas_default_provider: str = ""
    atlas_provider_fallbacks: str = ""
    atlas_model_pricing_json: str = ""
    atlas_emergency_stop: bool = False
    atlas_database_url: str = "sqlite:///./atlas.db"
    atlas_auth_password_hash: str = ""
    google_cloud_project: str = ""
    google_application_credentials: str = ""
    google_speech_location: str = "global"
    google_speech_model: str = "chirp_3"
    elevenlabs_api_key: str = ""
    elevenlabs_voice_id_fr: str = ""
    elevenlabs_voice_id_en_gb: str = ""
    elevenlabs_model_id: str = "eleven_v4_turbo"
    elevenlabs_stability: float = Field(default=0.55, ge=0, le=1)
    local_stt_enabled: bool = False
    local_tts_enabled: bool = False
    council_enabled: bool = True
    council_task_timeout_seconds: int = Field(default=50, ge=5, le=55)
    council_max_specialists: int = Field(default=3, ge=1, le=5)
    council_context_max_chars: int = Field(default=18000, ge=2000, le=50000)
    council_core_provider: str = ""
    council_core_model: str = ""
    council_research_provider: str = ""
    council_research_model: str = ""
    council_strategy_provider: str = ""
    council_strategy_model: str = ""
    council_finance_provider: str = ""
    council_finance_model: str = ""
    council_technical_provider: str = ""
    council_technical_model: str = ""
    council_security_provider: str = ""
    council_security_model: str = ""
    council_critical_review_provider: str = ""
    council_critical_review_model: str = ""
    knowledge_network_enabled: bool = True
    knowledge_wikipedia_enabled: bool = True
    knowledge_stack_exchange_enabled: bool = True
    knowledge_github_enabled: bool = True
    knowledge_openalex_enabled: bool = True
    knowledge_crossref_enabled: bool = True
    knowledge_github_token: str = ""
    openalex_api_key: str = ""
    knowledge_contact_email: str = ""
    resend_api_key: str = ""
    resend_from_email: str = ""
    resend_enabled: bool = False
    resend_dedupe_window_seconds: int = Field(default=300, ge=1, le=86400)


@lru_cache
def get_settings() -> Settings:
    return Settings()
