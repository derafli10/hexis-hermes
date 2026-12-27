import tempfile
import unittest
from pathlib import Path

from app.database.db import init_database
from app.services.database import DatabaseRepository
from app.services.lookahead import lookahead_contiguous_sessions


class LookaheadTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = str(Path(self.tmp_dir.name) / "lookahead_test.db")
        await init_database(self.db_path)
        self.repo = DatabaseRepository(self.db_path)

    async def asyncTearDown(self) -> None:
        self.tmp_dir.cleanup()

    async def test_contiguous_blocks_stop_at_life_and_gap(self) -> None:
        day = "2026-12-12"
        # Slot 10: 30m LOCK_IN (1 slot: 10)
        await self.repo.upsert_schedule_block(
            block_id="b1",
            task_title="Lock-In 1",
            block_type="LOCK_IN",
            logical_day=day,
            slot_index=10,
            duration_ms=1_800_000,
        )
        # Slot 11: 60m DEEP_LAB (2 slots: 11-12)
        await self.repo.upsert_schedule_block(
            block_id="b2",
            task_title="Deep Lab 2",
            block_type="DEEP_LAB",
            logical_day=day,
            slot_index=11,
            duration_ms=3_600_000,
        )
        # Slot 13: LIFE block (should stop here)
        await self.repo.upsert_schedule_block(
            block_id="b3",
            task_title="Lunch",
            block_type="LIFE",
            logical_day=day,
            slot_index=13,
            duration_ms=1_800_000,
        )
        # Slot 14: LOCK_IN after LIFE (should not be included)
        await self.repo.upsert_schedule_block(
            block_id="b4",
            task_title="After Lunch",
            block_type="LOCK_IN",
            logical_day=day,
            slot_index=14,
            duration_ms=1_800_000,
        )

        res = await lookahead_contiguous_sessions(day, 10, max_sessions=5, repo=self.repo)
        self.assertEqual(res["session_count"], 2)
        self.assertEqual(res["total_focus_ms"], 5_400_000)
        self.assertEqual(res["total_focus_minutes"], 90)
        self.assertEqual(res["sessions"][0]["start_slot"], 10)
        self.assertEqual(res["sessions"][0]["end_slot"], 10)
        self.assertEqual(res["sessions"][1]["start_slot"], 11)
        self.assertEqual(res["sessions"][1]["end_slot"], 12)

    async def test_stops_at_slot_47_boundary_and_max_sessions(self) -> None:
        day = "2026-12-12"
        await self.repo.upsert_schedule_block(
            block_id="b46",
            task_title="Late 1",
            block_type="LOCK_IN",
            logical_day=day,
            slot_index=46,
            duration_ms=1_800_000,
        )
        await self.repo.upsert_schedule_block(
            block_id="b47",
            task_title="Late 2",
            block_type="DEEP_LAB",
            logical_day=day,
            slot_index=47,
            duration_ms=3_600_000,
        )

        res = await lookahead_contiguous_sessions(day, 46, max_sessions=5, repo=self.repo)
        self.assertEqual(res["session_count"], 2)
        self.assertEqual(res["sessions"][1]["end_slot"], 47)

        limited = await lookahead_contiguous_sessions(day, 46, max_sessions=1, repo=self.repo)
        self.assertEqual(limited["session_count"], 1)


if __name__ == "__main__":
    unittest.main()
