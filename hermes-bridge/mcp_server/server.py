from __future__ import annotations

import json
import logging
import os
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlsplit

import httpx
from dotenv import load_dotenv
from mcp.server import MCPServer


# ---------------------------------------------------------
# Configuration
# ---------------------------------------------------------

PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env", override=False)

API_BASE_URL = os.getenv(
    "HEXIS_AGENT_API_BASE_URL",
    "http://127.0.0.1:8765",
).rstrip("/")

AGENT_TOKEN = os.getenv("HEXIS_AGENT_TOKEN", "").strip()

# This server is intentionally restricted to the local API.
parsed_url = urlsplit(API_BASE_URL)

if (
    parsed_url.scheme not in {"http", "https"}
    or parsed_url.hostname not in {"127.0.0.1", "localhost", "::1"}
    or parsed_url.username
    or parsed_url.password
    or parsed_url.query
    or parsed_url.fragment
    or parsed_url.path not in {"", "/"}
):
    raise RuntimeError(
        "HEXIS_AGENT_API_BASE_URL must point to a local HTTP API."
    )

if len(AGENT_TOKEN) < 32:
    raise RuntimeError(
        "HEXIS_AGENT_TOKEN is missing or invalid in the project .env."
    )

API_HEADERS = {
    "X-Hexis-Agent-Token": AGENT_TOKEN,
}

WIB = timezone(timedelta(hours=7))
MAX_LIMIT = 200

mcp = MCPServer("Hexis Productivity")


# ---------------------------------------------------------
# Shared helpers
# ---------------------------------------------------------

def _json_text(data: Any) -> str:
    """Serialize API responses for the MCP client."""
    return json.dumps(data, ensure_ascii=False, indent=2)


def _validate_logical_day(value: str) -> str:
    """Validate a canonical YYYY-MM-DD date."""
    try:
        parsed = date.fromisoformat(value)
    except (TypeError, ValueError):
        raise ValueError("logical_day must use YYYY-MM-DD format.")

    if parsed.isoformat() != value:
        raise ValueError("logical_day must use canonical YYYY-MM-DD format.")

    return value


def _validate_pagination(limit: int, offset: int) -> None:
    if not 1 <= limit <= MAX_LIMIT:
        raise ValueError(f"limit must be between 1 and {MAX_LIMIT}.")

    if offset < 0:
        raise ValueError("offset cannot be negative.")


def _event_timestamp_ms(occurred_at: str, logical_day: str) -> int:
    """
    Convert a timezone-aware ISO 8601 timestamp to Unix milliseconds.
    Confirm its calendar date against the Asia/Jakarta logical day.
    """
    try:
        normalized = occurred_at.strip().replace("Z", "+00:00")
        event_time = datetime.fromisoformat(normalized)
    except (AttributeError, ValueError):
        raise ValueError(
            "occurred_at must be a valid ISO 8601 timestamp, "
            "including a timezone offset, e.g. "
            "2026-12-18T09:30:00+07:00."
        )

    if event_time.tzinfo is None or event_time.utcoffset() is None:
        raise ValueError("occurred_at must include an explicit timezone.")

    actual_logical_day = event_time.astimezone(WIB).date().isoformat()

    if actual_logical_day != logical_day:
        raise ValueError(
            f"The timestamp corresponds to {actual_logical_day} "
            f"in Asia/Jakarta, not {logical_day}."
        )

    utc_time = event_time.astimezone(timezone.utc)
    epoch = datetime(1970, 1, 1, tzinfo=timezone.utc)
    delta = utc_time - epoch

    return (
        delta.days * 86_400_000
        + delta.seconds * 1_000
        + delta.microseconds // 1_000
    )


async def _api_request(
    method: str,
    path: str,
    *,
    params: dict[str, Any] | None = None,
    json_body: dict[str, Any] | None = None,
) -> Any:
    """Call the authenticated local Hexis Agent API."""

    try:
        async with httpx.AsyncClient(
            base_url=API_BASE_URL,
            headers=API_HEADERS,
            timeout=20.0,
            trust_env=False,
        ) as client:
            response = await client.request(
                method=method,
                url=path,
                params=params,
                json=json_body,
            )

            if response.status_code == 401:
                raise RuntimeError(
                    "Agent API rejected authentication. "
                    "Check HEXIS_AGENT_TOKEN in the project .env."
                )

            if response.status_code >= 400:
                try:
                    error_data = response.json()
                    detail = error_data.get("detail", error_data)
                except ValueError:
                    detail = response.text[:1000]

                raise RuntimeError(
                    f"Agent API returned HTTP {response.status_code}: "
                    f"{detail}"
                )

            try:
                return response.json()
            except ValueError:
                raise RuntimeError("Agent API returned invalid JSON.")

    except httpx.TimeoutException:
        raise RuntimeError("Timed out while connecting to the local Agent API.")

    except httpx.RequestError as exc:
        raise RuntimeError(
            "Could not connect to the local Hexis Agent API. "
            "Check whether FastAPI is running on port 8765. "
            f"Details: {type(exc).__name__}"
        )


# ---------------------------------------------------------
# Productivity read tools
# ---------------------------------------------------------

@mcp.tool()
async def get_day_overview(logical_day: str) -> str:
    """
    Read one day's schedule, focus sessions, progress, daily rollup,
    and accountability check-ins.

    Use YYYY-MM-DD for logical_day. The date follows Asia/Jakarta.
    This tool does not modify productivity data.
    """
    _validate_logical_day(logical_day)

    data = await _api_request(
        "GET",
        f"/api/agent/days/{quote(logical_day, safe='')}",
    )
    return _json_text(data)


@mcp.tool()
async def get_streak() -> str:
    """
    Read the current productivity streak.

    This is a read-only operation.
    """
    data = await _api_request("GET", "/api/agent/streak")
    return _json_text(data)


@mcp.tool()
async def get_session(session_id: str) -> str:
    """
    Read a focus session and its accountability history.

    Requires the exact session ID.
    This is a read-only operation.
    """
    if not session_id.strip():
        raise ValueError("session_id cannot be empty.")

    data = await _api_request(
        "GET",
        f"/api/agent/sessions/{quote(session_id, safe='')}",
    )
    return _json_text(data)


# ---------------------------------------------------------
# Journal read tools
# ---------------------------------------------------------

@mcp.tool()
async def get_journals(
    logical_day: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> str:
    """
    Read journal entries for a day.

    If logical_day is omitted, the API uses the current Asia/Jakarta day.
    Supports pagination through limit and offset.
    This is a read-only operation.
    """
    _validate_pagination(limit, offset)

    params: dict[str, Any] = {
        "limit": limit,
        "offset": offset,
    }

    if logical_day is not None:
        params["logical_day"] = _validate_logical_day(logical_day)

    data = await _api_request(
        "GET",
        "/api/agent/journals",
        params=params,
    )
    return _json_text(data)


@mcp.tool()
async def search_journals(
    query: str,
    logical_day: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> str:
    """
    Search journal content, summaries, and tags.

    Optionally restrict the search to one Asia/Jakarta logical day.
    Supports pagination. This is a read-only operation.
    """
    query = query.strip()

    if not query:
        raise ValueError("query cannot be empty.")

    if len(query) > 200:
        raise ValueError("query cannot exceed 200 characters.")

    _validate_pagination(limit, offset)

    params: dict[str, Any] = {
        "q": query,
        "limit": limit,
        "offset": offset,
    }

    if logical_day is not None:
        params["logical_day"] = _validate_logical_day(logical_day)

    data = await _api_request(
        "GET",
        "/api/agent/journals/search",
        params=params,
    )
    return _json_text(data)


@mcp.tool()
async def get_journal(entry_id: str) -> str:
    """
    Read one journal entry by its exact entry ID.

    This is a read-only operation.
    """
    if not entry_id.strip():
        raise ValueError("entry_id cannot be empty.")

    data = await _api_request(
        "GET",
        f"/api/agent/journals/{quote(entry_id, safe='')}",
    )
    return _json_text(data)


# ---------------------------------------------------------
# Journal creation tool
# ---------------------------------------------------------

@mcp.tool()
async def create_journal_entry(
    content: str,
    occurred_at: str,
    logical_day: str,
    summary: str | None = None,
    tags: list[str] | None = None,
    related_session_id: str | None = None,
) -> str:
    """
    Save a journal entry while preserving the original user content.

    IMPORTANT:
    - Call this tool only when the user explicitly asks to save or record
      an activity as a journal entry.
    - Do not save ordinary conversation automatically.
    - Keep content faithful to the user's original words.
    - occurred_at must be an ISO 8601 timestamp with timezone, such as
      2026-12-18T09:30:00+07:00.
    - logical_day must be the corresponding YYYY-MM-DD date in
      Asia/Jakarta.
    - Do not invent an event time. Ask the user when it is materially
      uncertain.
    - summary and tags are optional.
    - related_session_id is optional and must identify an existing
      focus session from the same logical day.

    This tool can create entries only. It cannot update or delete them.
    """

    if not content.strip():
        raise ValueError("content cannot be empty.")

    if len(content) > 20_000:
        raise ValueError("content cannot exceed 20,000 characters.")

    _validate_logical_day(logical_day)

    occurred_at_ms = _event_timestamp_ms(
        occurred_at=occurred_at,
        logical_day=logical_day,
    )

    if summary is not None:
        summary = summary.strip() or None

        if summary is not None and len(summary) > 2_000:
            raise ValueError("summary cannot exceed 2,000 characters.")

    if tags is None:
        tags = []

    if len(tags) > 20:
        raise ValueError("A maximum of 20 tags is allowed.")

    for tag in tags:
        if not isinstance(tag, str) or len(tag) > 80:
            raise ValueError("Each tag must be a string of at most 80 characters.")

    if related_session_id is not None:
        related_session_id = related_session_id.strip() or None

        if (
            related_session_id is not None
            and len(related_session_id) > 128
        ):
            raise ValueError("related_session_id is too long.")

    payload = {
        "content": content,
        "occurred_at_ms": occurred_at_ms,
        "logical_day": logical_day,
        "summary": summary,
        "tags": tags,
        "related_session_id": related_session_id,
    }

    data = await _api_request(
        "POST",
        "/api/agent/journals",
        json_body=payload,
    )

    return _json_text(data)


# ---------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------

if __name__ == "__main__":
    # MCP stdio protocol uses stdout. Keep application logs on stderr.
    logging.basicConfig(
        level=logging.INFO,
        stream=sys.stderr,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )

    mcp.run(transport="stdio")
