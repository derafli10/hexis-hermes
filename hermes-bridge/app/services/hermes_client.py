
"""Async HTTP client for the Hermes Agent API."""

from __future__ import annotations

import logging
from typing import Any

import httpx

from app.config import settings

logger = logging.getLogger(__name__)


class HermesClientError(RuntimeError):
    """Raised when the Hermes API cannot produce a valid response."""


class HermesClient:
    """Client for a named Hermes profile using OpenAI-compatible API."""

    def __init__(
        self,
        base_url: str | None = None,
        model: str | None = None,
        api_key: str | None = None,
        timeout_seconds: float = 90.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.base_url = (
            base_url or settings.hermes_api_base_url
        ).rstrip("/")

        self.model = model or settings.hermes_model

        self.api_key = (
            api_key
            if api_key is not None
            else settings.hermes_api_key
        ).strip()

        self.timeout_seconds = timeout_seconds
        self._transport = transport

    @property
    def is_configured(self) -> bool:
        return bool(self.base_url and self.model and self.api_key)

    def _build_headers(self, session_id: str) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {self.api_key}",
            "X-Hermes-Session-Id": session_id,
        }

    def _create_client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            timeout=self.timeout_seconds,
            transport=self._transport,
        )

    async def health_check(self) -> bool:
        """Check profile authentication through GET /models."""
        if not self.is_configured:
            return False

        try:
            async with self._create_client() as client:
                response = await client.get(
                    f"{self.base_url}/models",
                    headers=self._build_headers("hexis-health-check"),
                    timeout=min(self.timeout_seconds, 10.0),
                )
                return response.status_code == 200
        except Exception as exc:
            logger.warning("Hermes health check failed: %s", exc)
            return False

    async def chat(
        self,
        *,
        session_id: str,
        user_message: str,
    ) -> str:
        """Send a user message and continue the specified Hermes session."""

        if not self.is_configured:
            raise HermesClientError(
                "Hermes client is not configured. Check Hermes environment settings."
            )

        session_id = session_id.strip()
        user_message = user_message.strip()

        if not session_id or len(session_id) > 256:
            raise ValueError("Invalid Hermes session ID.")

        if not user_message:
            raise ValueError("User message cannot be empty.")

        payload: dict[str, Any] = {
            "model": self.model,
            "messages": [
                {
                    "role": "user",
                    "content": user_message,
                }
            ],
            "stream": False,
        }

        endpoint = f"{self.base_url}/chat/completions"

        try:
            async with self._create_client() as client:
                response = await client.post(
                    endpoint,
                    headers=self._build_headers(session_id),
                    json=payload,
                )

                if response.status_code >= 400:
                    logger.error(
                        "Hermes API error: status=%s body=%s",
                        response.status_code,
                        response.text[:300],
                    )

                response.raise_for_status()
                data = response.json()

            choices = data.get("choices") or []
            if not choices:
                raise HermesClientError(
                    "Hermes returned no completion choices."
                )

            choice = choices[0]
            finish_reason = choice.get("finish_reason")

            if finish_reason in ("error", "cancelled"):
                raise HermesClientError(
                    f"Hermes execution ended with: {finish_reason}"
                )

            message = choice.get("message") or {}
            content = message.get("content")

            if isinstance(content, str):
                result = content.strip()
            elif isinstance(content, list):
                result = "\n".join(
                    item.get("text", "")
                    for item in content
                    if isinstance(item, dict)
                    and item.get("type") == "text"
                ).strip()
            else:
                result = ""

            if not result:
                raise HermesClientError(
                    "Hermes returned an empty response."
                )

            return result

        except HermesClientError:
            raise
        except httpx.TimeoutException as exc:
            logger.warning("Hermes API request timed out.")
            raise HermesClientError(
                "Hermes API request timed out."
            ) from exc
        except httpx.HTTPStatusError as exc:
            raise HermesClientError(
                f"Hermes API returned HTTP {exc.response.status_code}."
            ) from exc
        except httpx.HTTPError as exc:
            logger.warning("Hermes HTTP request failed: %s", exc)
            raise HermesClientError(
                "Unable to connect to Hermes API."
            ) from exc
        except (ValueError, KeyError, TypeError) as exc:
            logger.exception("Invalid Hermes API response.")
            raise HermesClientError(
                "Hermes returned an invalid API response."
            ) from exc
