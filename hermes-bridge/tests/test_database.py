import tempfile
import unittest
from pathlib import Path

from app.database.db import get_connection, init_database
from app.services.database import DatabaseRepository


class DatabaseRepositoryTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = str(Path(self.tmp_dir.name) / "test_hermes.db")
        await init_database(self.db_path)
        self.repo = DatabaseRepository(self.db_path)

    async def asyncTearDown(self) -> None:
        self.tmp_dir.cleanup()

    async def test_wal_foreign_keys_and_indices(self) -> None:
        async with get_connection(self.db_path) as conn:
            cur = await conn.execute("PRAGMA journal_mode;")
            journal = (await cur.fetchone())[0]
            self.assertEqual(journal.lower(), "wal")

            cur = await conn.execute("PRAGMA foreign_keys;")
            fk = (await cur.fetchone())[0]
            self.assertEqual(fk, 1)

            cur = await conn.execute(
                "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%';"
            )
            indices = {row[0] for row in await cur.fetchall()}
            self.assertIn("idx_schedule_blocks_logical_day", indices)
            self.assertIn("idx_sessions_logical_day", indices)
            self.assertIn("idx_pending_checkins_status", indices)
            self.assertIn("idx_blocks_telemetry_event_id", indices)

    async def test_schedule_blocks_crud(self) -> None:
        await self.repo.upsert_schedule_block(
            block_id="blk-1",
            task_id="task-1",
            task_title="Deep Work",
            block_type="DEEP_LAB",
            logical_day="2026-12-12",
            slot_index=10,
            duration_ms=3_600_000,
        )
        blocks = await self.repo.get_blocks_by_day("2026-12-12")
        self.assertEqual(len(blocks), 1)
        self.assertEqual(blocks[0]["task_title"], "Deep Work")

        deleted = await self.repo.delete_schedule_block("blk-1")
        self.assertTrue(deleted)
        self.assertEqual(await self.repo.get_blocks_by_day("2026-12-12"), [])

    async def test_session_checkin_and_idempotency_flow(self) -> None:
        await self.repo.upsert_session(
            session_id="sess-1",
            block_id="blk-1",
            task_title="Write Schema",
            logical_day="2026-12-12",
            slot_index=12,
            planned_duration_ms=1_380_000,
            state="RUNNING_FOCUS",
            actual_start_ms=1_000,
        )
        updated = await self.repo.update_session_state(
            session_id="sess-1",
            state="IDLE",
            actual_end_ms=1_381_000,
        )
        self.assertIsNotNone(updated)
        self.assertEqual(updated["state"], "IDLE")

        pending = await self.repo.create_pending_checkin(
            session_id="sess-1",
            checkin_type="FOCUS_END",
            due_at_ms=1_381_000,
        )
        self.assertEqual(len(await self.repo.get_unsent_pending_checkins()), 1)

        await self.repo.mark_checkin_sent(pending["id"], sent_at_ms=1_382_000)
        self.assertEqual(len(await self.repo.get_unsent_pending_checkins()), 0)
        latest_open = await self.repo.get_latest_open_checkin()
        self.assertIsNotNone(latest_open)
        self.assertEqual(latest_open["id"], pending["id"])

        await self.repo.create_session_checkin(
            session_id="sess-1",
            checkin_type="FOCUS_END",
            pending_checkin_id=pending["id"],
            user_text="Finished schema and repo",
            ai_response="Mantap, lanjutkan ke endpoint!",
            responded_at_ms=1_400_000,
        )
        await self.repo.mark_checkin_answered(pending["id"])
        self.assertIsNone(await self.repo.get_latest_open_checkin())

        day_checkins = await self.repo.get_checkins_by_day("2026-12-12")
        self.assertEqual(len(day_checkins), 1)
        self.assertEqual(day_checkins[0]["task_title"], "Write Schema")

        # Telemetry idempotency
        self.assertFalse(await self.repo.has_processed_event("evt-1"))
        self.assertTrue(
            await self.repo.log_event(
                event_id="evt-1",
                event_type="TIMER_FOCUS_END",
                timestamp_ms=1_381_000,
                session_id="sess-1",
                metadata={"slot": 12},
            )
        )
        self.assertTrue(await self.repo.has_processed_event("evt-1"))
        self.assertFalse(
            await self.repo.log_event(
                event_id="evt-1",
                event_type="TIMER_FOCUS_END",
                timestamp_ms=1_381_000,
                session_id="sess-1",
            )
        )

    async def test_rollup_and_streak(self) -> None:
        for day, count in (("2026-12-11", 8), ("2026-12-12", 8)):
            for i in range(count):
                await self.repo.upsert_session(
                    session_id=f"{day}-s{i}",
                    block_id=f"b{i}",
                    task_title=f"Task {i}",
                    logical_day=day,
                    slot_index=i,
                    planned_duration_ms=1_380_000,
                    state="IDLE",
                    actual_start_ms=1_000,
                    actual_end_ms=1_381_000,
                )
            rollup = await self.repo.recalculate_daily_rollup(day)
            self.assertEqual(rollup["quota_met"], 1)

        self.assertEqual(await self.repo.get_current_streak(), 2)


    async def test_journal_entry_create_read_and_search(self) -> None:
        entry = await self.repo.create_journal_entry(
            content=(
                "Hari ini saya menyelesaikan konfigurasi "
                "Hermes untuk project Hexis."
            ),
            summary="Menyelesaikan konfigurasi Hermes.",
            occurred_at_ms=1_750_000_000_000,
            recorded_at_ms=1_750_000_100_000,
            logical_day="2026-12-18",
            tags=["embedded", "project", "embedded"],
            source="telegram",
        )

        self.assertTrue(entry["id"])
        self.assertEqual(
            entry["content"],
            "Hari ini saya menyelesaikan konfigurasi Hermes untuk project Hexis.",
        )
        self.assertEqual(
            entry["tags_json"],
            '["embedded", "project"]',
        )

        # Retrieve by ID.
        retrieved = await self.repo.get_journal_entry(entry["id"])
        self.assertIsNotNone(retrieved)
        self.assertEqual(retrieved["id"], entry["id"])

        # Retrieve by logical day.
        day_entries = await self.repo.get_journal_entries_by_day(
            "2026-12-18"
        )
        self.assertEqual(len(day_entries), 1)

        # Search original content.
        search_results = await self.repo.search_journal_entries("Hermes")
        self.assertEqual(len(search_results), 1)

        # Search tags.
        tag_results = await self.repo.search_journal_entries("embedded")
        self.assertEqual(len(tag_results), 1)

    async def test_journal_entry_rejects_empty_content(self) -> None:
        with self.assertRaises(ValueError):
            await self.repo.create_journal_entry(
                content="   ",
                occurred_at_ms=1_750_000_000_000,
                logical_day="2026-12-18",
            )

    async def test_journal_session_relation_survives_session_deletion(self) -> None:
        await self.repo.upsert_session(
            session_id="sess-journal-1",
            block_id="blk-journal-1",
            task_title="Journal Related Focus",
            logical_day="2026-12-18",
            slot_index=10,
            planned_duration_ms=1_800_000,
            state="COMPLETED",
        )

        entry = await self.repo.create_journal_entry(
            content="Saya menyelesaikan sesi belajar.",
            occurred_at_ms=1_750_000_000_000,
            logical_day="2026-12-18",
            related_session_id="sess-journal-1",
        )

        # Simulate removal of the related session.
        async with get_connection(self.db_path) as conn:
            await conn.execute(
                "DELETE FROM sessions WHERE id = ?",
                ("sess-journal-1",),
            )
            await conn.commit()

        preserved = await self.repo.get_journal_entry(entry["id"])

        self.assertIsNotNone(preserved)
        self.assertEqual(
            preserved["content"],
            "Saya menyelesaikan sesi belajar.",
        )
        self.assertIsNone(preserved["related_session_id"])

if __name__ == "__main__":
    unittest.main()
