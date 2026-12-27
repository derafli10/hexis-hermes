from __future__ import annotations

import json
import logging
import os
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlsplit

import httpx
from dotenv import load_dotenv
from mcp.server import MCPServer
# Only ToolError messages reach the model; other exceptions are hidden from it.
from mcp.server.mcpserver.exceptions import ToolError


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
        raise ToolError("logical_day must use YYYY-MM-DD format.")

    if parsed.isoformat() != value:
        raise ToolError("logical_day must use canonical YYYY-MM-DD format.")

    return value


def _validate_pagination(limit: int, offset: int) -> None:
    if not 1 <= limit <= MAX_LIMIT:
        raise ToolError(f"limit must be between 1 and {MAX_LIMIT}.")

    if offset < 0:
        raise ToolError("offset cannot be negative.")


def _event_timestamp_ms(occurred_at: str, logical_day: str) -> int:
    """
    Convert a timezone-aware ISO 8601 timestamp to Unix milliseconds.
    Confirm its calendar date against the Asia/Jakarta logical day.
    """
    try:
        normalized = occurred_at.strip().replace("Z", "+00:00")
        event_time = datetime.fromisoformat(normalized)
    except (AttributeError, ValueError):
        raise ToolError(
            "occurred_at must be a valid ISO 8601 timestamp, "
            "including a timezone offset, e.g. "
            "2026-12-18T09:30:00+07:00."
        )

    if event_time.tzinfo is None or event_time.utcoffset() is None:
        raise ToolError("occurred_at must include an explicit timezone.")

    actual_logical_day = event_time.astimezone(WIB).date().isoformat()

    if actual_logical_day != logical_day:
        raise ToolError(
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
                raise ToolError(
                    "Agent API rejected authentication. "
                    "Check HEXIS_AGENT_TOKEN in the project .env."
                )

            if response.status_code >= 400:
                try:
                    error_data = response.json()
                    detail = error_data.get("detail", error_data)
                except ValueError:
                    detail = response.text[:1000]

                raise ToolError(
                    f"Agent API returned HTTP {response.status_code}: "
                    f"{detail}"
                )

            try:
                return response.json()
            except ValueError:
                raise ToolError("Agent API returned invalid JSON.")

    except httpx.TimeoutException:
        raise ToolError("Timed out while connecting to the local Agent API.")

    except httpx.RequestError as exc:
        raise ToolError(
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
        raise ToolError("session_id cannot be empty.")

    data = await _api_request(
        "GET",
        f"/api/agent/sessions/{quote(session_id, safe='')}",
    )
    return _json_text(data)


# ---------------------------------------------------------
# Accountability check-in tools
# ---------------------------------------------------------

@mcp.tool()
async def get_open_checkins() -> str:
    """
    List check-in questions the user has not answered yet (last 24 hours).

    After each focus session a separate service asks the user in this same
    Telegram chat: "Sesi selesai: <task>! Apa output konkret yang berhasil
    kamu selesaikan?" The question itself is not part of this conversation.

    Call this tool whenever the user reports what they did, finished, or
    failed to finish, by text or voice, even if they do not mention a
    check-in. An empty list means nothing is waiting for an answer.
    This is a read-only operation.
    """
    data = await _api_request("GET", "/api/agent/checkins/open")
    return _json_text(data)


def _checkin_label(checkin: dict[str, Any]) -> str:
    ended = checkin["focus_ended_at"][:16].replace("T", " ")
    return f'"{checkin["task_title"]}", focus ended {ended}'


def _is_named(checkin: dict[str, Any], words: str) -> tuple[bool, bool]:
    """Return whether the words contain this check-in's title and its time."""
    hour, minute = checkin["focus_ended_at"][11:16].split(":")
    title = re.escape(checkin["task_title"].strip())
    return (
        re.search(rf"(?<!\w){title}(?!\w)", words, re.IGNORECASE) is not None,
        re.search(rf"(?<!\d)0?{int(hour)}[:.]{minute}(?!\d)", words) is not None,
    )


def _check_named_session(
    checkin_id: str,
    named: str,
    open_checkins: list[dict[str, Any]],
) -> None:
    """Raise unless the chosen check-in is the one the user named.

    Models guess, or send the ID of a different session than the user chose.
    Wording without a title or time, such as "the last one", is accepted.
    """
    # An ID that is not open belongs to a follow-up on an answered check-in.
    if len(open_checkins) < 2 or all(
        c["checkin_id"] != checkin_id for c in open_checkins
    ):
        return

    if named.strip():
        found = [(c, *_is_named(c, named)) for c in open_checkins]
        # Title plus time is the most specific match, then either one alone.
        matches = [c for c, title, time in found if title and time] or [
            c for c, title, time in found if title or time
        ]
        if not matches or [c["checkin_id"] for c in matches] == [checkin_id]:
            return
        if len(matches) == 1:
            raise ToolError(
                f"Not saved. The user named {_checkin_label(matches[0])}, but "
                "checkin_id belongs to another session. Call again with "
                f'checkin_id "{matches[0]["checkin_id"]}".'
            )

    options = "; ".join(_checkin_label(c) for c in open_checkins)
    raise ToolError(
        f"Not saved. {len(open_checkins)} check-ins are open: {options}. "
        "Ask the user which session this answer is for, and show the times. "
        "After the user replies, call again with session_named_by_user set to "
        "the user's own words."
    )


@mcp.tool()
async def answer_checkin(
    checkin_id: str,
    answer: str,
    session_named_by_user: str | None = None,
) -> str:
    """
    Save the user's answer to a check-in question.

    IMPORTANT:
    - Get checkin_id from get_open_checkins first. Never invent it.
    - If exactly one check-in is open and the message clearly answers it,
      save it right away without asking for permission.
    - If several are open, the user must say which session is meant. Put the
      user's own words that identify it, such as the task title or time, in
      session_named_by_user. If the user has not said it, ask. Never assume
      the latest session. Saving is refused without it.
    - If it is unclear whether the message is an answer at all, ask first.
    - Never save questions, commands, or unrelated conversation.
    - answer must contain the user's own words. Do not summarize, translate,
      or improve them.
    - A later addition about the same session may be saved with the same
      checkin_id.

    After saving, respond to the content briefly: acknowledge concrete
    results, or ask one specific question if the answer is vague.
    """
    checkin_id = checkin_id.strip()

    if not checkin_id:
        raise ToolError("checkin_id cannot be empty.")

    if not answer.strip():
        raise ToolError("answer cannot be empty.")

    if len(answer) > 20_000:
        raise ToolError("answer cannot exceed 20,000 characters.")

    open_data = await _api_request("GET", "/api/agent/checkins/open")
    open_checkins = open_data["checkins"]
    _check_named_session(checkin_id, session_named_by_user or "", open_checkins)

    data = await _api_request(
        "POST",
        f"/api/agent/checkins/{quote(checkin_id, safe='')}/answer",
        json_body={"answer": answer},
    )

    # Name the session, so the reply cannot claim a different one.
    for c in open_checkins:
        if c["checkin_id"] == checkin_id:
            data["saved_to"] = _checkin_label(c)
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
        raise ToolError("query cannot be empty.")

    if len(query) > 200:
        raise ToolError("query cannot exceed 200 characters.")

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
        raise ToolError("entry_id cannot be empty.")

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
        raise ToolError("content cannot be empty.")

    if len(content) > 20_000:
        raise ToolError("content cannot exceed 20,000 characters.")

    _validate_logical_day(logical_day)

    occurred_at_ms = _event_timestamp_ms(
        occurred_at=occurred_at,
        logical_day=logical_day,
    )

    if summary is not None:
        summary = summary.strip() or None

        if summary is not None and len(summary) > 2_000:
            raise ToolError("summary cannot exceed 2,000 characters.")

    if tags is None:
        tags = []

    if len(tags) > 20:
        raise ToolError("A maximum of 20 tags is allowed.")

    for tag in tags:
        if not isinstance(tag, str) or len(tag) > 80:
            raise ToolError("Each tag must be a string of at most 80 characters.")

    if related_session_id is not None:
        related_session_id = related_session_id.strip() or None

        if (
            related_session_id is not None
            and len(related_session_id) > 128
        ):
            raise ToolError("related_session_id is too long.")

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
