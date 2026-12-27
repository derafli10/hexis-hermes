"""Contiguous session lookahead algorithm for Windows schedule_blocks."""

from __future__ import annotations

import math
from typing import Any

from app.services.database import DatabaseRepository, db_repo

SLOT_DURATION_MS = 1_800_000  # 30 minutes
MAX_SLOT_INDEX = 47
FOCUS_BLOCK_TYPES = frozenset({"LOCK_IN", "DEEP_LAB"})


async def lookahead_contiguous_sessions(
    logical_day: str,
    start_slot_index: int,
    max_sessions: int = 5,
    repo: DatabaseRepository | None = None,
) -> dict[str, Any]:
    """Traverse contiguous LOCK_IN/DEEP_LAB blocks from start_slot_index.

    Stops when a gap, a LIFE block, max_sessions, or slot 47 boundary is reached.
    """
    if start_slot_index < 0 or start_slot_index > MAX_SLOT_INDEX or max_sessions <= 0:
        return {
            "logical_day": logical_day,
            "start_slot_index": start_slot_index,
            "sessions": [],
            "session_count": 0,
            "total_focus_ms": 0,
            "total_focus_minutes": 0,
        }

    active_repo = repo or db_repo
    blocks = await active_repo.get_blocks_by_day(logical_day)
    by_slot = {
        int(b["slot_index"]): b
        for b in blocks
        if int(b["slot_index"]) >= start_slot_index
    }

    sessions: list[dict[str, Any]] = []
    cursor = start_slot_index
    total_focus_ms = 0

    while cursor <= MAX_SLOT_INDEX and len(sessions) < max_sessions:
        blk = by_slot.get(cursor)
        if blk is None or blk.get("block_type") not in FOCUS_BLOCK_TYPES:
            break

        duration_ms = int(blk["duration_ms"])
        slots_consumed = max(1, math.ceil(duration_ms / SLOT_DURATION_MS))
        end_slot = min(MAX_SLOT_INDEX, cursor + slots_consumed - 1)

        sessions.append(
            {
                "block_id": blk["id"],
                "task_id": blk.get("task_id"),
                "task_title": blk["task_title"],
                "block_type": blk["block_type"],
                "start_slot": cursor,
                "end_slot": end_slot,
                "slots_consumed": slots_consumed,
                "duration_ms": duration_ms,
            }
        )
        total_focus_ms += duration_ms
        cursor += slots_consumed

    return {
        "logical_day": logical_day,
        "start_slot_index": start_slot_index,
        "sessions": sessions,
        "session_count": len(sessions),
        "total_focus_ms": total_focus_ms,
        "total_focus_minutes": total_focus_ms // 60_000,
    }
