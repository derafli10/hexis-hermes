"""FastAPI application entry point for the Windows Hermes Bridge."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database.db import init_database
from app.routes import agent, events, health, sessions
from app.services.database import db_repo
from app.services.ollama_client import ollama_client

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Manage startup and shutdown of SQLite, Whisper, Telegram, and check-in recovery."""
    await init_database(getattr(app.state, "db_path", None))
    if not hasattr(app.state, "db_repo"):
        app.state.db_repo = db_repo

    app.state.telegram_connected = False
    app.state.whisper_ready = False
    app.state.ollama_client = ollama_client

    # Optional services wired in Tasks 20-23
    whisper_transcriber = None
    try:
        from app.services.whisper_transcriber import WhisperTranscriber

        whisper_transcriber = WhisperTranscriber()
        app.state.whisper_transcriber = whisper_transcriber
        app.state.whisper_ready = True
    except ImportError:
        pass
    except Exception as exc:
        logger.warning("Whisper initialization deferred/failed: %s", exc)

    telegram_router = None
    checkin_orchestrator = None
    try:
        from app.services.checkin_orchestrator import CheckinOrchestrator
        from app.services.telegram_router import TelegramRouter

        if settings.telegram_bot_token:
            telegram_router = TelegramRouter(repo=app.state.db_repo)
            checkin_orchestrator = CheckinOrchestrator(
                repo=app.state.db_repo,
                telegram_router=telegram_router,
            )
            app.state.telegram_router = telegram_router
            app.state.checkin_orchestrator = checkin_orchestrator
            await telegram_router.start()
            app.state.telegram_connected = True
            await checkin_orchestrator.flush_unsent_checkins()
            checkin_orchestrator.start_recovery_worker()
    except ImportError:
        pass
    except Exception as exc:
        logger.warning("Telegram/CheckinOrchestrator startup failed: %s", exc)

    try:
        yield
    finally:
        if checkin_orchestrator is not None and hasattr(checkin_orchestrator, "stop"):
            await checkin_orchestrator.stop()
        if telegram_router is not None and hasattr(telegram_router, "stop"):
            await telegram_router.stop()
            app.state.telegram_connected = False


def create_app() -> FastAPI:
    app = FastAPI(
        title="Hexis Hermes Bridge",
        version="1.0.0",
        lifespan=lifespan,
    )

    # Serializes event batches, so a client retry waits for the first attempt.
    app.state.ingest_lock = asyncio.Lock()

    app.add_middleware(
        CORSMiddleware,
        allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|100\.\d{1,3}\.\d{1,3}\.\d{1,3})(:\d+)?$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health.router)
    app.include_router(events.router)
    app.include_router(sessions.router)
    app.include_router(agent.router)
    return app


app = create_app()
