"""Authentication dependency for X-Hexis-Token header verification."""

import hmac
from fastapi import Header, HTTPException, status

from app.config import settings


async def verify_hexis_token(
    x_hexis_token: str | None = Header(default=None, alias="X-Hexis-Token"),
) -> str:
    """Verify the shared X-Hexis-Token header against settings.hexis_token."""
    expected = settings.hexis_token
    if not expected or not x_hexis_token or not hmac.compare_digest(x_hexis_token, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-Hexis-Token",
        )
    return x_hexis_token
