
"""Authentication dependency for the Hexis Agent API."""

from __future__ import annotations

import hmac

from fastapi import Header, HTTPException, status

from app.config import settings


async def verify_hexis_agent_token(
    x_hexis_agent_token: str | None = Header(
        default=None,
        alias="X-Hexis-Agent-Token",
    ),
) -> str:
    """Verify the dedicated Hexis Agent API token."""

    expected = settings.hexis_agent_token

    # Agent API must not be accessible when its credential is unconfigured.
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Hexis Agent API authentication is not configured.",
        )

    if (
        not x_hexis_agent_token
        or not hmac.compare_digest(
            x_hexis_agent_token,
            expected,
        )
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-Hexis-Agent-Token.",
        )

    return x_hexis_agent_token
