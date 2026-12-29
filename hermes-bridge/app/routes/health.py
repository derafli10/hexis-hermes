"""Health check endpoints (GET /api/health and GET /api/alive)."""

from __future__ import annotations

import logging

import httpx
from fastapi import APIRouter, Request

from app.config import settings
from app.models.schemas import HealthOut

router = APIRouter(prefix="/api", tags=["health"])


class _HideAlive(logging.Filter):
    """Keep the polling of run-fastapi.ps1 out of the access log."""

    def filter(self, record: logging.LogRecord) -> bool:
        return "/api/alive" not in record.getMessage()


logging.getLogger("uvicorn.access").addFilter(_HideAlive())


@router.get("/alive")
async def alive() -> dict[str, str]:
    """Show that the server itself works, without checking other services."""
    return {"status": "ok"}


async def _check_ollama(request: Request) -> bool:
    ollama_client = getattr(request.app.state, "ollama_client", None)
    if ollama_client is not None and hasattr(ollama_client, "health_check"):
        try:
            return bool(await ollama_client.health_check())
        except Exception:
            return False

    headers: dict[str, str] = {"Content-Type": "application/json"}
    if settings.ollama_api_key:
        headers["Authorization"] = f"Bearer {settings.ollama_api_key}"

    try:
        async with httpx.AsyncClient(timeout=2.0, headers=headers) as client:
            resp = await client.get(f"{settings.ollama_base_url}/models")
            return resp.status_code == 200
    except Exception:
        return False


@router.get("/health", response_model=HealthOut)
async def health_check(request: Request) -> HealthOut:
    ollama_connected = await _check_ollama(request)
    telegram_connected = bool(getattr(request.app.state, "telegram_connected", False))
    whisper_ready = bool(getattr(request.app.state, "whisper_ready", False))

    return HealthOut(
        status="ok",
        version="1.0.0",
        ollama_connected=ollama_connected,
        telegram_connected=telegram_connected,
        whisper_ready=whisper_ready,
    )
