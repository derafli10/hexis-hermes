
import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def _parse_int(value: str | None, default: int = 0) -> int:
    if not value or not value.strip():
        return default
    return int(value.strip())

def _parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None or not value.strip():
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}

def _first_env(*names: str, default: str = "") -> str:
    for name in names:
        val = os.getenv(name)
        if val is not None and val.strip():
            return val.strip()
    return default


@dataclass(frozen=True)
class Settings:
    telegram_bot_token: str
    authorized_user_id: int
    hexis_token: str
    ollama_base_url: str
    ollama_model: str
    whisper_model: str
    database_path: str
    tmp_audio_dir: str

    # Existing Ollama configuration
    ollama_api_key: str = ""

    # New Hermes configuration
    hermes_api_base_url: str = "http://127.0.0.1:8642/p/hexis/v1"
    hermes_api_key: str = ""
    hermes_model: str = "hexis"
    hexis_agent_token: str = ""
    telegram_polling_enabled: bool = True

    # Check-ins older than this are stored as EXPIRED instead of being sent.
    checkin_max_age_minutes: int = 120

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            telegram_bot_token=os.getenv("TELEGRAM_BOT_TOKEN", ""),
            authorized_user_id=_parse_int(
                os.getenv("AUTHORIZED_USER_ID"),
                default=0,
            ),
            hexis_token=os.getenv("HEXIS_TOKEN", ""),

            ollama_base_url=_first_env(
                "LLM_BASE_URL",
                "OLLAMA_BASE_URL",
                default="http://localhost:11434/v1",
            ).rstrip("/"),

            ollama_model=_first_env(
                "LLM_MODEL",
                "OLLAMA_MODEL",
                default="gemma4-64k:latest",
            ),

            whisper_model=os.getenv("WHISPER_MODEL", "small"),
            database_path=os.getenv(
                "DATABASE_PATH",
                "./data/hermes.db",
            ),
            tmp_audio_dir=os.getenv(
                "TMP_AUDIO_DIR",
                "./tmp_audio",
            ),
            ollama_api_key=_first_env(
                "LLM_API_KEY",
                "OLLAMA_API_KEY",
                default="",
            ),

            # Hermes Profile: hexis
            hermes_api_base_url=_first_env(
                "HERMES_API_BASE_URL",
                default="http://127.0.0.1:8642/p/hexis/v1",
            ).rstrip("/"),

            hermes_api_key=os.getenv(
                "HERMES_API_KEY",
                "",
            ).strip(),

            hermes_model=_first_env(
                "HERMES_MODEL",
                default="hexis",
            ),

            hexis_agent_token=os.getenv(
                "HEXIS_AGENT_TOKEN",
                "",
            ).strip(),

            telegram_polling_enabled=_parse_bool(
                os.getenv("TELEGRAM_POLLING_ENABLED"),
                default=False,
            ),

            checkin_max_age_minutes=_parse_int(
                os.getenv("CHECKIN_MAX_AGE_MINUTES"),
                default=120,
            ),
        )


settings = Settings.from_env()
