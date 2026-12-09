from threading import RLock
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
    nvidia_nim_api_key: str = ""
    cerebras_api_key: str = ""
    together_api_key: str = ""
    deepseek_api_key: str = ""
    gemini_model: str = ""
    groq_model: str = ""
    openrouter_model: str = ""
    mistral_model: str = ""
    xai_model: str = ""
    openai_model: str = ""
    anthropic_model: str = ""
    nvidia_nim_model: str = ""
    cerebras_model: str = ""
    together_model: str = ""
    deepseek_model: str = ""
    gemini_enabled: bool = True
    groq_enabled: bool = True
    openrouter_enabled: bool = True
    mistral_enabled: bool = True
    xai_enabled: bool = False
    openai_enabled: bool = False
    anthropic_enabled: bool = False
    nvidia_nim_enabled: bool = False
    cerebras_enabled: bool = False
    together_enabled: bool = False
    deepseek_enabled: bool = False
    atlas_default_provider: str = ""
    atlas_provider_fallbacks: str = ""
    atlas_task_providers_json: str = ""
    atlas_routing_strategy: str = "priority"
    atlas_model_pricing_json: str = ""
    atlas_emergency_stop: bool = False
    atlas_database_url: str = "sqlite:///./atlas.db"
    atlas_voice_recordings_dir: str = ""
    atlas_voice_recordings_backup_dir: str = ""
    atlas_voice_encryption_key_path: str = ""
    atlas_auth_password_hash: str = ""
    google_cloud_project: str = ""
    google_application_credentials: str = ""
    google_stt_enabled: bool = False
    google_speech_location: str = "global"
    google_speech_model: str = "chirp_3"
    elevenlabs_api_key: str = ""
    elevenlabs_voice_id_fr: str = ""
    elevenlabs_voice_id_en_gb: str = ""
    elevenlabs_model_id: str = "eleven_v4_turbo"
    elevenlabs_enabled: bool = False
    elevenlabs_stability: float = Field(default=0.55, ge=0, le=1)
    deepgram_api_key: str = ""
    deepgram_stt_model: str = ""
    deepgram_stt_enabled: bool = False
    google_tts_enabled: bool = False
    google_tts_voice_fr_fr: str = ""
    google_tts_voice_en_gb: str = ""
    cartesia_api_key: str = ""
    cartesia_tts_model: str = ""
    cartesia_voice_id_fr_fr: str = ""
    cartesia_voice_id_en_gb: str = ""
    cartesia_tts_enabled: bool = False
    local_stt_enabled: bool = True
    atlas_local_core_enabled: bool = True
    atlas_local_core_model: str = "qwen2.5:0.5b-instruct-q4_K_M"
    local_tts_enabled: bool = True
    atlas_piper_executable_path: str = ""
    atlas_piper_model_fr_path: str = ""
    atlas_piper_model_en_path: str = ""
    atlas_piper_speaker_fr: int = 1
    atlas_piper_speaker_en: int = 0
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
    perplexity_api_key: str = ""
    perplexity_model: str = ""
    perplexity_enabled: bool = False
    weather_default_city: str = ""
    planner_scheduler_interval_seconds: int = Field(default=30, ge=10, le=3600)
    atlas_oauth_encryption_key: str = ""
    google_calendar_client_id: str = ""
    google_calendar_client_secret: str = ""
    google_calendar_redirect_uri: str = ""
    microsoft_calendar_client_id: str = ""
    microsoft_calendar_client_secret: str = ""
    microsoft_calendar_redirect_uri: str = ""


def is_qualified_model_id(value: str) -> bool:
    parts = value.strip().split("/", 1)
    return len(parts) == 2 and bool(parts[0].strip() and parts[1].strip())


_settings_reload_lock = RLock()
_cached_settings: Settings | None = None
_RUNTIME_SETTINGS_FIELDS = {
    "atlas_default_provider",
    "atlas_provider_fallbacks",
    "atlas_task_providers_json",
    "atlas_routing_strategy",
    "atlas_model_pricing_json",
    "google_cloud_project",
    "google_application_credentials",
    "google_stt_enabled",
    "local_stt_enabled",
    "atlas_local_core_enabled",
    "atlas_local_core_model",
    "local_tts_enabled",
    "atlas_piper_executable_path",
    "atlas_piper_model_fr_path",
    "atlas_piper_model_en_path",
    "atlas_piper_speaker_fr",
    "atlas_piper_speaker_en",
    "google_speech_location",
    "google_speech_model",
    "elevenlabs_api_key",
    "elevenlabs_voice_id_fr",
    "elevenlabs_voice_id_en_gb",
    "elevenlabs_model_id",
    "elevenlabs_enabled",
    "elevenlabs_stability",
    "deepgram_api_key",
    "deepgram_stt_model",
    "deepgram_stt_enabled",
    "google_tts_enabled",
    "google_tts_voice_fr_fr",
    "google_tts_voice_en_gb",
    "cartesia_api_key",
    "cartesia_tts_model",
    "cartesia_voice_id_fr_fr",
    "cartesia_voice_id_en_gb",
    "cartesia_tts_enabled",
    "knowledge_network_enabled",
    "knowledge_wikipedia_enabled",
    "knowledge_stack_exchange_enabled",
    "knowledge_github_enabled",
    "knowledge_openalex_enabled",
    "knowledge_crossref_enabled",
    "knowledge_github_token",
    "openalex_api_key",
    "knowledge_contact_email",
    "resend_api_key",
    "resend_from_email",
    "resend_enabled",
    "resend_dedupe_window_seconds",
    "perplexity_api_key",
    "perplexity_model",
    "perplexity_enabled",
    "weather_default_city",
    "planner_scheduler_interval_seconds",
    "atlas_oauth_encryption_key",
    "google_calendar_client_id",
    "google_calendar_client_secret",
    "google_calendar_redirect_uri",
    "microsoft_calendar_client_id",
    "microsoft_calendar_client_secret",
    "microsoft_calendar_redirect_uri",
}
for _provider in (
    "groq",
    "gemini",
    "openrouter",
    "mistral",
    "xai",
    "openai",
    "anthropic",
    "nvidia_nim",
    "cerebras",
    "together",
    "deepseek",
):
    _RUNTIME_SETTINGS_FIELDS.update(
        {
            f"{_provider}_api_key",
            f"{_provider}_model",
            f"{_provider}_enabled",
        }
    )
for _role in (
    "core",
    "research",
    "strategy",
    "finance",
    "technical",
    "security",
    "critical_review",
):
    _RUNTIME_SETTINGS_FIELDS.update(
        {f"council_{_role}_provider", f"council_{_role}_model"}
    )


def get_settings() -> Settings:
    global _cached_settings
    with _settings_reload_lock:
        if _cached_settings is None:
            _cached_settings = Settings()
        return _cached_settings


def reload_settings() -> Settings:
    global _cached_settings
    with _settings_reload_lock:
        candidate = Settings()
        if _cached_settings is None:
            updated = candidate
        else:
            values = _cached_settings.model_dump()
            candidate_values = candidate.model_dump()
            values.update(
                {
                    name: candidate_values[name]
                    for name in _RUNTIME_SETTINGS_FIELDS
                }
            )
            updated = Settings.model_validate(values)
        _cached_settings = updated
        return updated
