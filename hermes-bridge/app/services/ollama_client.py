"""Async OpenAI-compatible LLM client for AI accountability check-in responses."""

from __future__ import annotations

import logging
from typing import Any

import httpx

from app.config import settings
from app.prompts.accountability import build_checkin_messages

logger = logging.getLogger(__name__)

FALLBACK_OFFLINE_RESPONSE = "Response recorded ✓ (AI sedang offline)"


class OllamaClient:
    """Async client calling an OpenAI-compatible HTTP API (Ollama / Hermes / Gemini / GLM)."""

    def __init__(
        self,
        base_url: str | None = None,
        model: str | None = None,
        timeout_seconds: float = 30.0,
        transport: httpx.AsyncBaseTransport | None = None,
        api_key: str | None = None,
    ) -> None:
        self.base_url = (base_url or settings.ollama_base_url).rstrip("/")
        self.model = model or settings.ollama_model
        self.timeout_seconds = timeout_seconds
        self._transport = transport
        self.api_key = (
            api_key if api_key is not None else settings.ollama_api_key
        ).strip()

    def _build_headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    def _create_client(self, timeout: float) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            timeout=timeout,
            transport=self._transport,
            headers=self._build_headers(),
        )

    async def health_check(self) -> bool:
        """Verify LLM endpoint is reachable via GET /models."""
        try:
            async with self._create_client(timeout=min(self.timeout_seconds, 5.0)) as client:
                resp = await client.get(f"{self.base_url}/models")
                return resp.status_code == 200
        except Exception:
            return False

    async def generate_ai_response(
        self,
        task_title: str,
        duration_minutes: int,
        user_text: str,
        next_block: dict[str, Any] | None = None,
    ) -> str:
        """Generate a 2-3 sentence accountability reply, or return offline fallback."""
        messages = build_checkin_messages(
            task_title=task_title,
            duration_minutes=duration_minutes,
            user_text=user_text,
            next_block=next_block,
        )
        payload = {
            "model": self.model,
            "messages": messages,
            "temperature": 0.4,
            "max_tokens": 250,
        }
        endpoint = f"{self.base_url}/chat/completions"

        try:
            async with self._create_client(timeout=self.timeout_seconds) as client:
                resp = await client.post(endpoint, json=payload)
                if resp.status_code >= 400:
                    logger.error(
                        "LLM API error status=%s url=%s body=%s",
                        resp.status_code,
                        endpoint,
                        resp.text[:300],
                    )
                resp.raise_for_status()
                data = resp.json()

            choices = data.get("choices") or []
            if not choices:
                return FALLBACK_OFFLINE_RESPONSE

            content = (choices[0].get("message") or {}).get("content", "").strip()
            return content or FALLBACK_OFFLINE_RESPONSE
        except Exception as exc:
            logger.warning("LLM request failed, using offline fallback: %s", exc)
            return FALLBACK_OFFLINE_RESPONSE


ollama_client = OllamaClient()


async def generate_ai_response(
    task_title: str,
    duration_minutes: int,
    user_text: str,
    next_block: dict[str, Any] | None = None,
) -> str:
    return await ollama_client.generate_ai_response(
        task_title=task_title,
        duration_minutes=duration_minutes,
        user_text=user_text,
        next_block=next_block,
    )
