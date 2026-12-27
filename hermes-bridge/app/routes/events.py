"""Idempotent event ingestion endpoint (POST /api/events)."""

from __future__ import annotations

import logging
import sqlite3
from typing import Any, Union

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status

from app.models.schemas import EventBatchIn, EventIn
from app.routes.auth import verify_hexis_token
from app.services.database import DatabaseRepository, db_repo

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["events"])

SUPPORTED_EVENT_TYPES = {
    "BLOCK_CREATED",
    "BLOCK_UPDATED",
    "BLOCK_DELETED",
    "TIMER_STARTED",
    "TIMER_FOCUS_END",
    "TIMER_BREAK_END",
    "TIMER_COMPLETED",
    "TIMER_INTERRUPTED",
}


def _get_repo(request: Request) -> DatabaseRepository:
    return getattr(request.app.state, "db_repo", db_repo)


async def _ensure_session_for_timer_event(
    repo: DatabaseRepository,
    event_type: str,
    timestamp_ms: int,
    payload: dict[str, Any],
    target_state: str,
    actual_start_ms: int | None = None,
    actual_end_ms: int | None = None,
    actual_break_end_ms: int | None = None,
) -> dict[str, Any] | None:
    session_id = payload.get("session_id") or payload.get("id")
    if not session_id:
        return None

    existing = await repo.get_session(session_id)
    if existing is not None:
        return await repo.update_session_state(
            session_id=session_id,
            state=target_state,
            actual_start_ms=actual_start_ms,
            actual_end_ms=actual_end_ms,
            actual_break_end_ms=actual_break_end_ms,
        )

    # Upsert full session if Android sent full payload on any timer event
    logical_day = payload.get("logical_day")
    block_id = payload.get("block_id")
    task_title = payload.get("task_title")
    slot_index = payload.get("slot_index")
    planned_duration_ms = payload.get("planned_duration_ms")

    if (
        logical_day is not None
        and block_id is not None
        and task_title is not None
        and slot_index is not None
        and planned_duration_ms is not None
    ):
        return await repo.upsert_session(
            session_id=session_id,
            block_id=block_id,
            task_title=task_title,
            block_type=payload.get("block_type", "LOCK_IN"),
            logical_day=logical_day,
            slot_index=int(slot_index),
            planned_duration_ms=int(planned_duration_ms),
            state=target_state,
            actual_start_ms=actual_start_ms,
            actual_end_ms=actual_end_ms,
            actual_break_end_ms=actual_break_end_ms,
        )

    logger.warning(
        "Timer event %s for unknown session %s missing required fields",
        event_type,
        session_id,
    )
    return None


async def _process_single_event(
    event: EventIn,
    repo: DatabaseRepository,
) -> dict[str, Any]:
    if event.event_type not in SUPPORTED_EVENT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported event_type: {event.event_type}",
        )

    if await repo.has_processed_event(event.event_id):
        return {
            "event_id": event.event_id,
            "event_type": event.event_type,
            "duplicate": True,
            "processed": False,
        }

    payload = event.payload
    session_id: str | None = None
    logical_day: str | None = payload.get("logical_day")

    if event.event_type in ("BLOCK_CREATED", "BLOCK_UPDATED"):
        block_id = payload.get("id") or payload.get("block_id")
        if not block_id or not logical_day or payload.get("slot_index") is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"{event.event_type} requires block id, logical_day, and slot_index",
            )
        await repo.upsert_schedule_block(
            block_id=block_id,
            task_id=payload.get("task_id"),
            task_title=payload.get("task_title", "Untitled"),
            block_type=payload.get("block_type", "LOCK_IN"),
            logical_day=logical_day,
            slot_index=int(payload["slot_index"]),
            duration_ms=int(payload.get("duration_ms", 1_800_000)),
            created_at=payload.get("created_at"),
            updated_at=payload.get("updated_at"),
        )

    elif event.event_type == "BLOCK_DELETED":
        block_id = payload.get("id") or payload.get("block_id")
        if not block_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="BLOCK_DELETED requires block id",
            )
        await repo.delete_schedule_block(block_id)

    elif event.event_type == "TIMER_STARTED":
        session = await _ensure_session_for_timer_event(
            repo=repo,
            event_type=event.event_type,
            timestamp_ms=event.timestamp_ms,
            payload=payload,
            target_state="RUNNING_FOCUS",
            actual_start_ms=payload.get("actual_start_ms", event.timestamp_ms),
        )
        if session:
            session_id = session["id"]
            logical_day = session["logical_day"]
            await repo.recalculate_daily_rollup(logical_day)

    elif event.event_type == "TIMER_FOCUS_END":
        target_state = payload.get("state", "IDLE")
        session = await _ensure_session_for_timer_event(
            repo=repo,
            event_type=event.event_type,
            timestamp_ms=event.timestamp_ms,
            payload=payload,
            target_state=target_state,
            actual_start_ms=payload.get("actual_start_ms"),
            actual_end_ms=payload.get("actual_end_ms", event.timestamp_ms),
        )
        if session:
            session_id = session["id"]
            logical_day = session["logical_day"]
            await repo.recalculate_daily_rollup(logical_day)

            # The ID comes from the event, so a replay cannot ask twice.
            await repo.create_pending_checkin(
                checkin_id=f"focus-end-{event.event_id}",
                session_id=session["id"],
                checkin_type="FOCUS_END",
                due_at_ms=int(payload.get("actual_end_ms") or event.timestamp_ms),
            )

    elif event.event_type == "TIMER_BREAK_END":
        session = await _ensure_session_for_timer_event(
            repo=repo,
            event_type=event.event_type,
            timestamp_ms=event.timestamp_ms,
            payload=payload,
            target_state="IDLE",
            actual_break_end_ms=payload.get("actual_break_end_ms", event.timestamp_ms),
        )
        if session:
            session_id = session["id"]
            logical_day = session["logical_day"]
            await repo.recalculate_daily_rollup(logical_day)

    elif event.event_type == "TIMER_COMPLETED":
        session = await _ensure_session_for_timer_event(
            repo=repo,
            event_type=event.event_type,
            timestamp_ms=event.timestamp_ms,
            payload=payload,
            target_state="COMPLETED",
            actual_end_ms=payload.get("actual_end_ms", event.timestamp_ms),
        )
        if session:
            session_id = session["id"]
            logical_day = session["logical_day"]
            await repo.recalculate_daily_rollup(logical_day)

    elif event.event_type == "TIMER_INTERRUPTED":
        # A session counts as completed once Focus has ended. Older app versions
        # still sent TIMER_INTERRUPTED when the grace window expired.
        existing = await repo.get_session(payload.get("session_id") or "")
        focus_ended = existing is not None and existing["state"] in (
            "RUNNING_BREAK",
            "IDLE",
            "COMPLETED",
        )
        session = await _ensure_session_for_timer_event(
            repo=repo,
            event_type=event.event_type,
            timestamp_ms=event.timestamp_ms,
            payload=payload,
            target_state="COMPLETED" if focus_ended else "INTERRUPTED",
            actual_end_ms=payload.get("actual_end_ms", event.timestamp_ms),
        )
        if session:
            session_id = session["id"]
            logical_day = session["logical_day"]
            await repo.recalculate_daily_rollup(logical_day)

    await repo.log_event(
        event_id=event.event_id,
        event_type=event.event_type,
        timestamp_ms=event.timestamp_ms,
        session_id=session_id,
        metadata=payload,
    )

    return {
        "event_id": event.event_id,
        "event_type": event.event_type,
        "duplicate": False,
        "processed": True,
    }


async def _process_batch_event(
    event: EventIn,
    repo: DatabaseRepository,
) -> dict[str, Any]:
    """Process one event of a batch, reporting invalid data instead of raising.

    Only errors that would repeat on every retry are reported as rejected.
    Anything else propagates, so the client keeps the batch and tries again.
    """
    try:
        return {**await _process_single_event(event, repo), "rejected": False}
    except HTTPException as exc:
        error = str(exc.detail)
    except (ValueError, TypeError, sqlite3.IntegrityError) as exc:
        error = f"{type(exc).__name__}: {exc}"

    logger.warning("Rejected event %s (%s): %s", event.event_id, event.event_type, error)
    return {
        "event_id": event.event_id,
        "event_type": event.event_type,
        "duplicate": False,
        "processed": False,
        "rejected": True,
        "error": error,
    }


@router.post("/events")
async def ingest_events(
    body: Union[EventIn, list[EventIn], EventBatchIn],
    request: Request,
    background_tasks: BackgroundTasks,
    _: str = Depends(verify_hexis_token),
) -> dict[str, Any]:
    """Ingest single or batched outbox events idempotently."""
    repo = _get_repo(request)

    # Telegram is contacted after the response, so it cannot delay the client.
    orchestrator = getattr(request.app.state, "checkin_orchestrator", None)
    if orchestrator is not None:
        background_tasks.add_task(orchestrator.flush_unsent_checkins)

    async with request.app.state.ingest_lock:
        if isinstance(body, EventIn):
            result = await _process_single_event(body, repo)
            return {"status": "ok", **result}

        events = body.events if isinstance(body, EventBatchIn) else body
        results = [await _process_batch_event(ev, repo) for ev in events]

    return {
        "status": "ok",
        "count": len(results),
        "results": results,
    }
