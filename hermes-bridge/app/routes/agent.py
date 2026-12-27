
"""Read-only productivity, journaling, and check-in API for Hexis Agent."""

from __future__ import annotations

import json
import logging

from datetime import date, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.database.db import get_connection
from app.logical_day import WIB, logical_day_of
from app.models.schemas import AgentCheckinAnswerIn, AgentJournalCreateIn
from app.routes.agent_auth import verify_hexis_agent_token
from app.services.database import DatabaseRepository, db_repo

logger = logging.getLogger(__name__)

OPEN_CHECKIN_WINDOW = timedelta(hours=24)

router = APIRouter(
    prefix="/api/agent",
    tags=["Hexis Agent"],
    dependencies=[Depends(verify_hexis_agent_token)],
)


def _get_repo(request: Request) -> DatabaseRepository:
    return getattr(request.app.state, "db_repo", db_repo)


def _validate_logical_day(value: str) -> str:
    """Validate canonical YYYY-MM-DD logical day."""
    try:
        parsed = date.fromisoformat(value)
    except (ValueError, TypeError):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="logical_day must use YYYY-MM-DD format.",
        )

    if parsed.isoformat() != value:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="logical_day must use YYYY-MM-DD format.",
        )

    return value


def _journal_output(entry: dict[str, Any]) -> dict[str, Any]:
    """Convert stored tags JSON into a structured response."""
    result = dict(entry)

    try:
        result["tags"] = json.loads(result.pop("tags_json", "[]"))
    except (ValueError, TypeError):
        result["tags"] = []

    return result


# ------------------------------------------------------------------
# Productivity: Daily timeline and progress
# ------------------------------------------------------------------

@router.get("/days/{logical_day}")
async def get_agent_day(
    logical_day: str,
    request: Request,
) -> dict[str, Any]:
    """Read one day of schedule, sessions, progress, and check-ins."""

    day = _validate_logical_day(logical_day)
    repo = _get_repo(request)

    blocks = await repo.get_blocks_by_day(day)
    sessions = await repo.get_sessions_by_day(day)
    checkins = await repo.get_checkins_by_day(day)

    # Read the existing rollup without recalculating or mutating it.
    async with get_connection(repo.db_path) as conn:
        cur = await conn.execute(
            """
            SELECT *
            FROM daily_rollups
            WHERE logical_day = ?
            """,
            (day,),
        )
        row = await cur.fetchone()
        rollup = dict(row) if row else None

    completed_states = {"IDLE", "COMPLETED", "RUNNING_BREAK"}

    completed_count = sum(
        1 for session in sessions
        if session.get("state") in completed_states
    )

    running_count = sum(
        1 for session in sessions
        if session.get("state") in {"RUNNING_FOCUS", "RUNNING_BREAK"}
    )

    planned_ms = sum(
        int(session.get("planned_duration_ms") or 0)
        for session in sessions
    )

    actual_ms = sum(
        max(
            0,
            int(session["actual_end_ms"]) -
            int(session["actual_start_ms"]),
        )
        for session in sessions
        if session.get("actual_start_ms") is not None
        and session.get("actual_end_ms") is not None
    )

    return {
        "logical_day": day,
        "timezone": "Asia/Jakarta",
        "schedule_blocks": blocks,
        "sessions": sessions,
        "progress": {
            "total_sessions": len(sessions),
            "completed_sessions": completed_count,
            "running_sessions": running_count,
            "total_planned_ms": planned_ms,
            "total_actual_ms": actual_ms,
            "total_actual_minutes": actual_ms // 60_000,
            "completion_ratio": (
                round(completed_count / len(sessions), 4)
                if sessions else 0
            ),
        },
        "daily_rollup": rollup,
        "checkins": checkins,
    }


@router.get("/streak")
async def get_agent_streak(request: Request) -> dict[str, int]:
    """Read the current productivity streak."""
    repo = _get_repo(request)

    return {
        "current_streak": await repo.get_current_streak(),
    }


@router.get("/sessions/{session_id}")
async def get_agent_session(
    session_id: str,
    request: Request,
) -> dict[str, Any]:
    """Read a focus session and its accountability history."""

    repo = _get_repo(request)
    session = await repo.get_session(session_id)

    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found.",
        )

    async with get_connection(repo.db_path) as conn:
        cur = await conn.execute(
            """
            SELECT *
            FROM session_checkins
            WHERE session_id = ?
            ORDER BY responded_at_ms ASC, created_at ASC
            """,
            (session_id,),
        )
        checkins = [dict(row) for row in await cur.fetchall()]

        cur = await conn.execute(
            """
            SELECT *
            FROM pending_checkins
            WHERE session_id = ?
            ORDER BY created_at DESC
            """,
            (session_id,),
        )
        pending = [dict(row) for row in await cur.fetchall()]

    return {
        "session": session,
        "checkins": checkins,
        "pending_checkins": pending,
    }


# ------------------------------------------------------------------
# Accountability check-ins
# ------------------------------------------------------------------

@router.get("/checkins/open")
async def get_agent_open_checkins(request: Request) -> dict[str, Any]:
    """List check-ins sent in the last 24 hours that have no answer yet."""

    sent_after = datetime.now(WIB) - OPEN_CHECKIN_WINDOW
    checkins = await _get_repo(request).get_open_checkins(
        sent_after_ms=int(sent_after.timestamp() * 1000)
    )

    return {
        "count": len(checkins),
        "checkins": [
            {
                "checkin_id": c["id"],
                "session_id": c["session_id"],
                "task_title": c["task_title"],
                "block_type": c["block_type"],
                "planned_minutes": int(c["planned_duration_ms"]) // 60_000,
                "focus_ended_at": datetime.fromtimestamp(
                    c["due_at_ms"] / 1000, tz=WIB
                ).isoformat(timespec="seconds"),
            }
            for c in checkins
        ],
    }


@router.post("/checkins/{checkin_id}/answer")
async def answer_agent_checkin(
    checkin_id: str,
    body: AgentCheckinAnswerIn,
    request: Request,
) -> dict[str, Any]:
    """Store the user's answer to a check-in, preserving the original words."""

    answer = body.answer.strip()
    if not answer:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Answer cannot be empty.",
        )

    outcome, session_id = await _get_repo(request).answer_checkin(checkin_id, answer)

    if outcome == "not_found":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Check-in not found.",
        )
    if outcome == "not_answerable":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Check-in was never sent or has expired.",
        )

    logger.info("Check-in answer %s: id=%s", outcome, checkin_id)
    return {"status": outcome, "checkin_id": checkin_id, "session_id": session_id}


# ------------------------------------------------------------------
# Journaling: Read and search
# ------------------------------------------------------------------

@router.get("/journals/search")
async def search_agent_journals(
    request: Request,
    q: str = Query(..., min_length=1, max_length=200),
    logical_day: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    """Search journal content, summaries, and tags."""

    if logical_day is not None:
        logical_day = _validate_logical_day(logical_day)

    repo = _get_repo(request)

    entries = await repo.search_journal_entries(
        query=q,
        logical_day=logical_day,
        limit=limit,
        offset=offset,
    )

    return {
        "query": q,
        "logical_day": logical_day,
        "count": len(entries),
        "entries": [_journal_output(entry) for entry in entries],
    }


@router.get("/journals")
async def get_agent_journals(
    request: Request,
    logical_day: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    """Read journal entries for one day; defaults to the current logical day."""

    repo = _get_repo(request)

    day = (
        _validate_logical_day(logical_day)
        if logical_day
        else logical_day_of(datetime.now(WIB))
    )

    entries = await repo.get_journal_entries_by_day(
        logical_day=day,
        limit=limit,
        offset=offset,
    )

    return {
        "logical_day": day,
        "count": len(entries),
        "entries": [_journal_output(entry) for entry in entries],
    }


@router.get("/journals/{entry_id}")
async def get_agent_journal(
    entry_id: str,
    request: Request,
) -> dict[str, Any]:
    """Read one journal entry."""

    repo = _get_repo(request)
    entry = await repo.get_journal_entry(entry_id)

    if entry is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Journal entry not found.",
        )

    return {
        "journal": _journal_output(entry),
    }


# ------------------------------------------------------------------
# Journaling: Controlled creation only
# ------------------------------------------------------------------

@router.post(
    "/journals",
    status_code=status.HTTP_201_CREATED,
)
async def create_agent_journal(
    body: AgentJournalCreateIn,
    request: Request,
) -> dict[str, Any]:
    """Create a journal entry while preserving original user content."""

    repo = _get_repo(request)

    content = body.content.strip()
    if not content:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Journal content cannot be empty.",
        )

    if len(body.tags) > 20:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Maximum 20 tags are allowed.",
        )

    tags = []
    for tag in body.tags:
        clean_tag = tag.strip()

        if len(clean_tag) > 80:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Journal tags cannot exceed 80 characters.",
            )

        if clean_tag and clean_tag not in tags:
            tags.append(clean_tag)

    try:
        day = logical_day_of(
            datetime.fromtimestamp(body.occurred_at_ms / 1000, tz=WIB)
        )
    except (OverflowError, OSError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid activity timestamp.",
        )

    if body.logical_day is not None and body.logical_day != day:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                f"occurred_at_ms belongs to logical day {day}, not "
                f"{body.logical_day}. A day starts at 03:00 WIB."
            ),
        )

    related_session_id = body.related_session_id

    if related_session_id:
        related_session = await repo.get_session(related_session_id)

        if related_session is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Related focus session not found.",
            )

        if related_session["logical_day"] != day:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Related session belongs to a different logical day.",
            )

    entry = await repo.create_journal_entry(
        content=content,
        summary=body.summary,
        occurred_at_ms=body.occurred_at_ms,
        logical_day=day,
        tags=tags,
        related_session_id=related_session_id,
        source="telegram",
    )

    logger.info("Journal entry created: id=%s day=%s", entry["id"], day)

    return {
        "status": "created",
        "journal": _journal_output(entry),
    }
