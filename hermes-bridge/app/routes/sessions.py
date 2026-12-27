"""Session, daily check-in history, and lookahead endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, status

from app.database.db import get_connection
from app.models.schemas import SessionCreateIn, SessionStateUpdateIn
from app.routes.auth import verify_hexis_token
from app.services.database import DatabaseRepository, db_repo
from app.services.lookahead import lookahead_contiguous_sessions

router = APIRouter(prefix="/api", tags=["sessions"], dependencies=[Depends(verify_hexis_token)])


def _get_repo(request: Request) -> DatabaseRepository:
    return getattr(request.app.state, "db_repo", db_repo)


@router.get("/sessions/{session_id}")
async def get_session_details(session_id: str, request: Request) -> dict[str, Any]:
    repo = _get_repo(request)
    session = await repo.get_session(session_id)
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Session {session_id} not found",
        )

    async with get_connection(repo.db_path) as conn:
        cur = await conn.execute(
            """
            SELECT * FROM session_checkins
            WHERE session_id = ?
            ORDER BY responded_at_ms ASC, created_at ASC
            """,
            (session_id,),
        )
        checkins = [dict(r) for r in await cur.fetchall()]

        cur_pending = await conn.execute(
            """
            SELECT * FROM pending_checkins
            WHERE session_id = ?
            ORDER BY created_at DESC
            """,
            (session_id,),
        )
        pending_checkins = [dict(r) for r in await cur_pending.fetchall()]

    return {
        "session": session,
        "checkins": checkins,
        "pending_checkins": pending_checkins,
    }


@router.post("/sessions", status_code=status.HTTP_201_CREATED)
async def create_or_upsert_session(
    body: SessionCreateIn,
    request: Request,
) -> dict[str, Any]:
    repo = _get_repo(request)
    session = await repo.upsert_session(
        session_id=body.id,
        block_id=body.block_id,
        task_title=body.task_title,
        block_type=body.block_type,
        logical_day=body.logical_day,
        slot_index=body.slot_index,
        planned_duration_ms=body.planned_duration_ms,
        state=body.state,
        actual_start_ms=body.actual_start_ms,
        actual_end_ms=body.actual_end_ms,
        actual_break_end_ms=body.actual_break_end_ms,
    )
    await repo.recalculate_daily_rollup(body.logical_day)
    return {"session": session}


@router.put("/sessions/{session_id}/state")
async def update_session_state(
    session_id: str,
    body: SessionStateUpdateIn,
    request: Request,
) -> dict[str, Any]:
    repo = _get_repo(request)
    updated = await repo.update_session_state(
        session_id=session_id,
        state=body.state,
        actual_start_ms=body.actual_start_ms,
        actual_end_ms=body.actual_end_ms,
        actual_break_end_ms=body.actual_break_end_ms,
    )
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Session {session_id} not found",
        )
    await repo.recalculate_daily_rollup(updated["logical_day"])
    return {"session": updated}


@router.get("/days/{logical_day}/checkins")
async def get_day_checkins(
    logical_day: str,
    request: Request,
) -> dict[str, Any]:
    repo = _get_repo(request)
    checkins = await repo.get_checkins_by_day(logical_day)
    async with get_connection(repo.db_path) as conn:
        cur = await conn.execute(
            "SELECT * FROM daily_rollups WHERE logical_day = ?",
            (logical_day,),
        )
        rollup_row = await cur.fetchone()
        rollup = dict(rollup_row) if rollup_row else None

    if rollup is None:
        rollup = await repo.recalculate_daily_rollup(logical_day)

    return {
        "logical_day": logical_day,
        "rollup": rollup,
        "checkins": checkins,
    }


@router.get("/lookahead/{logical_day}/{start_slot_index}")
async def get_lookahead(
    logical_day: str,
    start_slot_index: int = Path(..., ge=0, le=47),
    max_sessions: int = Query(default=5, ge=1, le=48),
    request: Request = None,
) -> dict[str, Any]:
    repo = _get_repo(request)
    return await lookahead_contiguous_sessions(
        logical_day=logical_day,
        start_slot_index=start_slot_index,
        max_sessions=max_sessions,
        repo=repo,
    )
