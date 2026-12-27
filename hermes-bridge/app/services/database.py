"""Async SQLite repository for the Windows Hermes bridge."""

from __future__ import annotations

import json
import time
import uuid
from datetime import date, timedelta
from typing import Any

from app.database.db import get_connection

DEFAULT_DAILY_QUOTA = 8


def _now_ms() -> int:
    return int(time.time() * 1000)


class DatabaseRepository:
    """Repository wrapping all CRUD, telemetry, and rollup queries on hermes.db."""

    def __init__(self, db_path: str | None = None) -> None:
        self.db_path = db_path

    # ------------------------------------------------------------------
    # Block mirror CRUD
    # ------------------------------------------------------------------

    async def upsert_schedule_block(
        self,
        block_id: str,
        task_title: str,
        logical_day: str,
        slot_index: int,
        duration_ms: int,
        block_type: str = "LOCK_IN",
        task_id: str | None = None,
        created_at: int | None = None,
        updated_at: int | None = None,
    ) -> dict[str, Any]:
        now = _now_ms()
        created = created_at if created_at is not None else now
        updated = updated_at if updated_at is not None else now

        async with get_connection(self.db_path) as conn:
            await conn.execute(
                """
                DELETE FROM schedule_blocks
                WHERE id = ? OR (logical_day = ? AND slot_index = ?)
                """,
                (block_id, logical_day, slot_index),
            )
            await conn.execute(
                """
                INSERT INTO schedule_blocks (
                    id, task_id, task_title, block_type, logical_day,
                    slot_index, duration_ms, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    block_id,
                    task_id,
                    task_title,
                    block_type,
                    logical_day,
                    slot_index,
                    duration_ms,
                    created,
                    updated,
                ),
            )
            await conn.commit()
            cur = await conn.execute(
                "SELECT * FROM schedule_blocks WHERE id = ?",
                (block_id,),
            )
            row = await cur.fetchone()
            return dict(row) if row else {}

    async def delete_schedule_block(self, block_id: str) -> bool:
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                "DELETE FROM schedule_blocks WHERE id = ?",
                (block_id,),
            )
            await conn.commit()
            return cur.rowcount > 0

    async def get_blocks_by_day(self, logical_day: str) -> list[dict[str, Any]]:
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                SELECT * FROM schedule_blocks
                WHERE logical_day = ?
                ORDER BY slot_index ASC
                """,
                (logical_day,),
            )
            rows = await cur.fetchall()
            return [dict(r) for r in rows]

    # ------------------------------------------------------------------
    # Session CRUD
    # ------------------------------------------------------------------

    async def upsert_session(
        self,
        session_id: str,
        block_id: str,
        task_title: str,
        logical_day: str,
        slot_index: int,
        planned_duration_ms: int,
        state: str = "PLANNED",
        block_type: str = "LOCK_IN",
        actual_start_ms: int | None = None,
        actual_end_ms: int | None = None,
        actual_break_end_ms: int | None = None,
        created_at: int | None = None,
        updated_at: int | None = None,
    ) -> dict[str, Any]:
        now = _now_ms()
        created = created_at if created_at is not None else now
        updated = updated_at if updated_at is not None else now

        async with get_connection(self.db_path) as conn:
            await conn.execute(
                """
                INSERT INTO sessions (
                    id, block_id, task_title, block_type, logical_day,
                    slot_index, planned_duration_ms, state,
                    actual_start_ms, actual_end_ms, actual_break_end_ms,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    block_id = excluded.block_id,
                    task_title = excluded.task_title,
                    block_type = excluded.block_type,
                    logical_day = excluded.logical_day,
                    slot_index = excluded.slot_index,
                    planned_duration_ms = excluded.planned_duration_ms,
                    state = excluded.state,
                    actual_start_ms = COALESCE(excluded.actual_start_ms, sessions.actual_start_ms),
                    actual_end_ms = COALESCE(excluded.actual_end_ms, sessions.actual_end_ms),
                    actual_break_end_ms = COALESCE(excluded.actual_break_end_ms, sessions.actual_break_end_ms),
                    updated_at = excluded.updated_at
                """,
                (
                    session_id,
                    block_id,
                    task_title,
                    block_type,
                    logical_day,
                    slot_index,
                    planned_duration_ms,
                    state,
                    actual_start_ms,
                    actual_end_ms,
                    actual_break_end_ms,
                    created,
                    updated,
                ),
            )
            await conn.commit()
            cur = await conn.execute(
                "SELECT * FROM sessions WHERE id = ?",
                (session_id,),
            )
            row = await cur.fetchone()
            return dict(row) if row else {}

    async def update_session_state(
        self,
        session_id: str,
        state: str,
        actual_start_ms: int | None = None,
        actual_end_ms: int | None = None,
        actual_break_end_ms: int | None = None,
        updated_at: int | None = None,
    ) -> dict[str, Any] | None:
        now = updated_at if updated_at is not None else _now_ms()
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                UPDATE sessions
                SET state = ?,
                    actual_start_ms = COALESCE(?, actual_start_ms),
                    actual_end_ms = COALESCE(?, actual_end_ms),
                    actual_break_end_ms = COALESCE(?, actual_break_end_ms),
                    updated_at = ?
                WHERE id = ?
                """,
                (
                    state,
                    actual_start_ms,
                    actual_end_ms,
                    actual_break_end_ms,
                    now,
                    session_id,
                ),
            )
            await conn.commit()
            if cur.rowcount == 0:
                return None
            cur = await conn.execute(
                "SELECT * FROM sessions WHERE id = ?",
                (session_id,),
            )
            row = await cur.fetchone()
            return dict(row) if row else None

    async def get_session(self, session_id: str) -> dict[str, Any] | None:
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                "SELECT * FROM sessions WHERE id = ?",
                (session_id,),
            )
            row = await cur.fetchone()
            return dict(row) if row else None

    async def get_sessions_by_day(self, logical_day: str) -> list[dict[str, Any]]:
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                SELECT * FROM sessions
                WHERE logical_day = ?
                ORDER BY slot_index ASC, created_at ASC
                """,
                (logical_day,),
            )
            rows = await cur.fetchall()
            return [dict(r) for r in rows]

    # ------------------------------------------------------------------
    # Check-in CRUD
    # ------------------------------------------------------------------

    async def create_pending_checkin(
        self,
        session_id: str,
        checkin_type: str,
        due_at_ms: int,
        checkin_id: str | None = None,
        status: str = "PENDING",
        created_at: int | None = None,
    ) -> dict[str, Any]:
        cid = checkin_id or str(uuid.uuid4())
        created = created_at if created_at is not None else _now_ms()
        async with get_connection(self.db_path) as conn:
            await conn.execute(
                """
                INSERT INTO pending_checkins (
                    id, session_id, checkin_type, status, due_at_ms, sent_at_ms, created_at
                ) VALUES (?, ?, ?, ?, ?, NULL, ?)
                ON CONFLICT(id) DO NOTHING
                """,
                (cid, session_id, checkin_type, status, due_at_ms, created),
            )
            await conn.commit()
            cur = await conn.execute(
                "SELECT * FROM pending_checkins WHERE id = ?",
                (cid,),
            )
            row = await cur.fetchone()
            return dict(row) if row else {}

    async def mark_checkin_sent(
        self,
        checkin_id: str,
        sent_at_ms: int | None = None,
    ) -> bool:
        sent_at = sent_at_ms if sent_at_ms is not None else _now_ms()
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                UPDATE pending_checkins
                SET status = 'SENT', sent_at_ms = ?
                WHERE id = ?
                """,
                (sent_at, checkin_id),
            )
            await conn.commit()
            return cur.rowcount > 0

    async def mark_checkin_expired(self, checkin_id: str) -> bool:
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                UPDATE pending_checkins
                SET status = 'EXPIRED'
                WHERE id = ? AND status = 'PENDING'
                """,
                (checkin_id,),
            )
            await conn.commit()
            return cur.rowcount > 0

    async def mark_checkin_answered(self, checkin_id: str) -> bool:
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                UPDATE pending_checkins
                SET status = 'ANSWERED'
                WHERE id = ?
                """,
                (checkin_id,),
            )
            await conn.commit()
            return cur.rowcount > 0

    async def get_unsent_pending_checkins(self) -> list[dict[str, Any]]:
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                SELECT * FROM pending_checkins
                WHERE status = 'PENDING'
                ORDER BY due_at_ms ASC, created_at ASC
                """
            )
            rows = await cur.fetchall()
            return [dict(r) for r in rows]

    async def get_latest_open_checkin(self) -> dict[str, Any] | None:
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                SELECT * FROM pending_checkins
                WHERE status IN ('PENDING', 'SENT')
                ORDER BY created_at DESC
                LIMIT 1
                """
            )
            row = await cur.fetchone()
            return dict(row) if row else None

    async def get_open_checkins(self, sent_after_ms: int) -> list[dict[str, Any]]:
        """Check-ins that were sent but not answered yet, newest first."""
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                SELECT
                    pc.id, pc.session_id, pc.due_at_ms, pc.sent_at_ms,
                    s.task_title, s.block_type, s.planned_duration_ms
                FROM pending_checkins pc
                JOIN sessions s ON pc.session_id = s.id
                WHERE pc.status = 'SENT' AND pc.sent_at_ms >= ?
                ORDER BY pc.due_at_ms DESC
                """,
                (sent_after_ms,),
            )
            return [dict(row) for row in await cur.fetchall()]

    async def answer_checkin(
        self, checkin_id: str, answer: str
    ) -> tuple[str, str | None]:
        """Store an answer and close the check-in in one transaction.

        Returns (outcome, session_id). The outcome is "saved", "already_saved",
        "not_found", or "not_answerable" when it was never sent or has expired.
        """
        now = _now_ms()
        async with get_connection(self.db_path) as conn:
            # Take the write lock first, so two identical calls cannot both insert.
            await conn.execute("BEGIN IMMEDIATE")
            cur = await conn.execute(
                "SELECT session_id, checkin_type, status FROM pending_checkins WHERE id = ?",
                (checkin_id,),
            )
            checkin = await cur.fetchone()
            if checkin is None:
                return "not_found", None
            if checkin["status"] not in ("SENT", "ANSWERED"):
                return "not_answerable", checkin["session_id"]

            cur = await conn.execute(
                """
                SELECT 1 FROM session_checkins
                WHERE pending_checkin_id = ? AND user_text = ?
                """,
                (checkin_id, answer),
            )
            if await cur.fetchone() is not None:
                return "already_saved", checkin["session_id"]

            await conn.execute(
                """
                INSERT INTO session_checkins (
                    id, pending_checkin_id, session_id, checkin_type,
                    user_text, responded_at_ms, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(uuid.uuid4()),
                    checkin_id,
                    checkin["session_id"],
                    checkin["checkin_type"],
                    answer,
                    now,
                    now,
                ),
            )
            await conn.execute(
                "UPDATE pending_checkins SET status = 'ANSWERED' WHERE id = ?",
                (checkin_id,),
            )
            await conn.commit()
            return "saved", checkin["session_id"]

    async def create_session_checkin(
        self,
        session_id: str,
        checkin_type: str,
        pending_checkin_id: str | None = None,
        user_text: str | None = None,
        audio_path: str | None = None,
        transcript: str | None = None,
        ai_response: str | None = None,
        responded_at_ms: int | None = None,
        checkin_id: str | None = None,
        created_at: int | None = None,
    ) -> dict[str, Any]:
        now = _now_ms()
        cid = checkin_id or str(uuid.uuid4())
        responded = responded_at_ms if responded_at_ms is not None else now
        created = created_at if created_at is not None else now

        async with get_connection(self.db_path) as conn:
            await conn.execute(
                """
                INSERT INTO session_checkins (
                    id, pending_checkin_id, session_id, checkin_type,
                    user_text, audio_path, transcript, ai_response,
                    responded_at_ms, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    cid,
                    pending_checkin_id,
                    session_id,
                    checkin_type,
                    user_text,
                    audio_path,
                    transcript,
                    ai_response,
                    responded,
                    created,
                ),
            )
            await conn.commit()
            cur = await conn.execute(
                "SELECT * FROM session_checkins WHERE id = ?",
                (cid,),
            )
            row = await cur.fetchone()
            return dict(row) if row else {}

    async def get_checkins_by_day(self, logical_day: str) -> list[dict[str, Any]]:
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                SELECT
                    sc.*,
                    s.task_title,
                    s.block_type,
                    s.slot_index,
                    s.planned_duration_ms
                FROM session_checkins sc
                JOIN sessions s ON sc.session_id = s.id
                WHERE s.logical_day = ?
                ORDER BY sc.responded_at_ms ASC, sc.created_at ASC
                """,
                (logical_day,),
            )
            rows = await cur.fetchall()
            return [dict(r) for r in rows]

    # ------------------------------------------------------------------
    # Telemetry & idempotency
    # ------------------------------------------------------------------

    async def has_processed_event(self, event_id: str) -> bool:
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                "SELECT 1 FROM blocks_telemetry WHERE event_id = ? LIMIT 1",
                (event_id,),
            )
            row = await cur.fetchone()
            return row is not None

    async def log_event(
        self,
        event_id: str,
        event_type: str,
        timestamp_ms: int,
        session_id: str | None = None,
        metadata: dict[str, Any] | str | None = None,
        telemetry_id: str | None = None,
        created_at: int | None = None,
    ) -> bool:
        tid = telemetry_id or str(uuid.uuid4())
        created = created_at if created_at is not None else _now_ms()
        if isinstance(metadata, dict):
            metadata_str = json.dumps(metadata)
        else:
            metadata_str = metadata

        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                INSERT OR IGNORE INTO blocks_telemetry (
                    id, event_id, session_id, event_type,
                    timestamp_ms, metadata, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    tid,
                    event_id,
                    session_id,
                    event_type,
                    timestamp_ms,
                    metadata_str,
                    created,
                ),
            )
            await conn.commit()
            return cur.rowcount > 0

    # ------------------------------------------------------------------
    # Rollup & streak
    # ------------------------------------------------------------------

    async def recalculate_daily_rollup(
        self,
        logical_day: str,
        daily_quota: int = DEFAULT_DAILY_QUOTA,
    ) -> dict[str, Any]:
        now = _now_ms()
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                SELECT
                    COUNT(*) AS total_sessions,
                    SUM(CASE WHEN state IN ('IDLE', 'COMPLETED', 'RUNNING_BREAK') THEN 1 ELSE 0 END) AS completed_sessions,
                    COALESCE(SUM(planned_duration_ms), 0) AS total_planned_ms,
                    COALESCE(SUM(
                        CASE
                            WHEN actual_start_ms IS NOT NULL AND actual_end_ms IS NOT NULL
                            THEN MAX(0, actual_end_ms - actual_start_ms)
                            ELSE 0
                        END
                    ), 0) AS total_actual_ms
                FROM sessions
                WHERE logical_day = ?
                """,
                (logical_day,),
            )
            agg = await cur.fetchone()
            total_sessions = int(agg["total_sessions"] or 0)
            completed_sessions = int(agg["completed_sessions"] or 0)
            total_planned_ms = int(agg["total_planned_ms"] or 0)
            total_actual_ms = int(agg["total_actual_ms"] or 0)
            quota_met = 1 if completed_sessions >= daily_quota else 0

            streak_count = 0
            if quota_met == 1:
                prev_day = (date.fromisoformat(logical_day) - timedelta(days=1)).isoformat()
                prev_cur = await conn.execute(
                    """
                    SELECT quota_met, streak_count
                    FROM daily_rollups
                    WHERE logical_day = ?
                    """,
                    (prev_day,),
                )
                prev_row = await prev_cur.fetchone()
                prev_streak = int(prev_row["streak_count"]) if prev_row and prev_row["quota_met"] == 1 else 0
                streak_count = prev_streak + 1

            rollup_payload = json.dumps(
                {
                    "logical_day": logical_day,
                    "total_sessions": total_sessions,
                    "completed_sessions": completed_sessions,
                    "daily_quota": daily_quota,
                    "quota_met": bool(quota_met),
                    "streak_count": streak_count,
                }
            )

            rollup_id = str(uuid.uuid4())
            await conn.execute(
                """
                INSERT INTO daily_rollups (
                    id, logical_day, total_sessions, completed_sessions,
                    quota_met, streak_count, total_planned_ms, total_actual_ms,
                    rollup_json, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(logical_day) DO UPDATE SET
                    total_sessions = excluded.total_sessions,
                    completed_sessions = excluded.completed_sessions,
                    quota_met = excluded.quota_met,
                    streak_count = excluded.streak_count,
                    total_planned_ms = excluded.total_planned_ms,
                    total_actual_ms = excluded.total_actual_ms,
                    rollup_json = excluded.rollup_json,
                    updated_at = excluded.updated_at
                """,
                (
                    rollup_id,
                    logical_day,
                    total_sessions,
                    completed_sessions,
                    quota_met,
                    streak_count,
                    total_planned_ms,
                    total_actual_ms,
                    rollup_payload,
                    now,
                    now,
                ),
            )
            await conn.commit()

            cur = await conn.execute(
                "SELECT * FROM daily_rollups WHERE logical_day = ?",
                (logical_day,),
            )
            row = await cur.fetchone()
            return dict(row) if row else {}

    async def get_current_streak(self) -> int:
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                SELECT streak_count FROM daily_rollups
                ORDER BY logical_day DESC
                LIMIT 1
                """
            )
            row = await cur.fetchone()
            return int(row["streak_count"]) if row else 0


    # ------------------------------------------------------------------
    # Journal CRUD and search
    # ------------------------------------------------------------------

    async def create_journal_entry(
        self,
        *,
        content: str,
        occurred_at_ms: int,
        logical_day: str,
        summary: str | None = None,
        tags: list[str] | None = None,
        related_session_id: str | None = None,
        source: str = "telegram",
        entry_id: str | None = None,
        recorded_at_ms: int | None = None,
    ) -> dict[str, Any]:
        """Create a journal entry while preserving the original content."""

        clean_content = content.strip()
        if not clean_content:
            raise ValueError("Journal content cannot be empty.")

        if not isinstance(occurred_at_ms, int):
            raise TypeError("occurred_at_ms must be an integer.")

        if not isinstance(source, str) or not source.strip():
            raise ValueError("Journal source cannot be empty.")

        # Validate the YYYY-MM-DD logical date.
        parsed_day = date.fromisoformat(logical_day)
        if parsed_day.isoformat() != logical_day:
            raise ValueError("logical_day must use YYYY-MM-DD format.")

        clean_tags: list[str] = []
        for tag in tags or []:
            if not isinstance(tag, str):
                raise TypeError("Every journal tag must be a string.")

            normalized = tag.strip()
            if normalized and normalized not in clean_tags:
                clean_tags.append(normalized)

        jid = entry_id or str(uuid.uuid4())
        recorded = (
            recorded_at_ms
            if recorded_at_ms is not None
            else _now_ms()
        )

        tags_json = json.dumps(
            clean_tags,
            ensure_ascii=False,
        )

        clean_summary = (
            summary.strip()
            if isinstance(summary, str) and summary.strip()
            else None
        )

        async with get_connection(self.db_path) as conn:
            await conn.execute(
                """
                INSERT INTO journal_entries (
                    id,
                    content,
                    summary,
                    occurred_at_ms,
                    recorded_at_ms,
                    logical_day,
                    tags_json,
                    related_session_id,
                    source
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    jid,
                    clean_content,
                    clean_summary,
                    occurred_at_ms,
                    recorded,
                    logical_day,
                    tags_json,
                    related_session_id,
                    source.strip(),
                ),
            )

            await conn.commit()

            cur = await conn.execute(
                "SELECT * FROM journal_entries WHERE id = ?",
                (jid,),
            )

            row = await cur.fetchone()
            return dict(row) if row else {}

    async def get_journal_entry(
        self,
        entry_id: str,
    ) -> dict[str, Any] | None:
        """Retrieve one journal entry by ID."""

        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                SELECT *
                FROM journal_entries
                WHERE id = ?
                """,
                (entry_id,),
            )

            row = await cur.fetchone()
            return dict(row) if row else None

    async def get_journal_entries_by_day(
        self,
        logical_day: str,
        limit: int = 100,
        offset: int = 0,
    ) -> list[dict[str, Any]]:
        """Retrieve journal entries for a logical day."""

        limit = max(1, min(int(limit), 200))
        offset = max(0, int(offset))

        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(
                """
                SELECT *
                FROM journal_entries
                WHERE logical_day = ?
                ORDER BY occurred_at_ms DESC, recorded_at_ms DESC
                LIMIT ? OFFSET ?
                """,
                (logical_day, limit, offset),
            )

            rows = await cur.fetchall()
            return [dict(row) for row in rows]

    async def search_journal_entries(
        self,
        query: str,
        logical_day: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> list[dict[str, Any]]:
        """Search journal content, summaries, and tags."""

        clean_query = query.strip()
        if not clean_query:
            return []

        limit = max(1, min(int(limit), 200))
        offset = max(0, int(offset))

        # Escape SQL LIKE wildcard characters in user queries.
        escaped = (
            clean_query
            .replace("\\", "\\\\")
            .replace("%", "\\%")
            .replace("_", "\\_")
        )
        pattern = f"%{escaped}%"

        sql = """
            SELECT *
            FROM journal_entries
            WHERE (
                content LIKE ? ESCAPE '\\'
                OR COALESCE(summary, '') LIKE ? ESCAPE '\\'
                OR tags_json LIKE ? ESCAPE '\\'
            )
        """

        params: list[Any] = [pattern, pattern, pattern]

        if logical_day is not None:
            sql += " AND logical_day = ?"
            params.append(logical_day)

        sql += """
            ORDER BY occurred_at_ms DESC, recorded_at_ms DESC
            LIMIT ? OFFSET ?
        """

        params.extend([limit, offset])

        async with get_connection(self.db_path) as conn:
            cur = await conn.execute(sql, tuple(params))
            rows = await cur.fetchall()
            return [dict(row) for row in rows]


db_repo = DatabaseRepository()
