import asyncio
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import AsyncMock

from app.database.db import init_database
from app.services.checkin_orchestrator import CheckinOrchestrator, VOICE_ACK_MESSAGE
from app.services.database import DatabaseRepository


class FakeOllama:
    def __init__(self) -> None:
        self.calls: list[dict] = []

    async def generate_ai_response(self, **kwargs) -> str:
        self.calls.append(kwargs)
        return f"AI OK: {kwargs.get('user_text')}"


class FakeTelegramRouter:
    def __init__(self, repo: DatabaseRepository, should_succeed: bool = True) -> None:
        self.repo = repo
        self.should_succeed = should_succeed
        self.sent_checkins: list[dict] = []
        self.orchestrator = None

    async def send_checkin(self, pending_checkin, session, next_block=None) -> bool:
        if not self.should_succeed:
            return False
        self.sent_checkins.append({"pending": pending_checkin, "session": session, "next_block": next_block})
        await self.repo.mark_checkin_sent(pending_checkin["id"])
        return True

    async def send_message(self, text: str) -> bool:
        return True


class CheckinOrchestratorTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = str(Path(self.tmp_dir.name) / "orch_test.db")
        await init_database(self.db_path)
        self.repo = DatabaseRepository(self.db_path)

    async def asyncTearDown(self) -> None:
        self.tmp_dir.cleanup()

    async def test_enqueue_and_recovery_flush(self) -> None:
        session = await self.repo.upsert_session(
            session_id="sess-rec-1",
            block_id="blk-1",
            task_title="Recovery Test",
            logical_day="2026-12-12",
            slot_index=10,
            planned_duration_ms=1_380_000,
            state="IDLE",
        )
        # Simulate offline Telegram during TIMER_FOCUS_END
        tg = FakeTelegramRouter(self.repo, should_succeed=False)
        orch = CheckinOrchestrator(repo=self.repo, telegram_router=tg, ollama=FakeOllama())
        pending = await self.repo.create_pending_checkin(
            session["id"], "FOCUS_END", due_at_ms=int(time.time() * 1000)
        )
        self.assertEqual(await orch.flush_unsent_checkins(), 0)
        self.assertEqual(len(await self.repo.get_unsent_pending_checkins()), 1)

        # Telegram comes back online -> flush_unsent_checkins delivers it
        tg.should_succeed = True
        delivered = await orch.flush_unsent_checkins()
        self.assertEqual(delivered, 1)
        self.assertEqual(len(await self.repo.get_unsent_pending_checkins()), 0)
        self.assertEqual(tg.sent_checkins[0]["pending"]["id"], pending["id"])

    async def test_multi_voice_note_merge_on_timer_and_done(self) -> None:
        session = await self.repo.upsert_session(
            session_id="sess-voice-1",
            block_id="blk-2",
            task_title="Voice Merge",
            logical_day="2026-12-12",
            slot_index=12,
            planned_duration_ms=1_380_000,
            state="IDLE",
        )
        tg = FakeTelegramRouter(self.repo, should_succeed=True)
        ollama = FakeOllama()
        orch = CheckinOrchestrator(
            repo=self.repo,
            telegram_router=tg,
            ollama=ollama,
            merge_window_seconds=0.05,
        )
        await self.repo.create_pending_checkin(
            session["id"], "FOCUS_END", due_at_ms=int(time.time() * 1000)
        )

        reply_mock = AsyncMock()
        await orch.handle_voice_transcript("Bagian pertama selesai.", reply_fn=reply_mock)
        reply_mock.assert_awaited_once_with(VOICE_ACK_MESSAGE)

        await orch.handle_voice_transcript("Bagian kedua juga beres.", reply_fn=reply_mock)
        # Wait for 50ms merge timer and DB writes to complete
        for _ in range(30):
            if len(ollama.calls) >= 1 and (await self.repo.get_latest_open_checkin()) is None:
                break
            await asyncio.sleep(0.05)

        self.assertEqual(len(ollama.calls), 1)
        self.assertEqual(
            ollama.calls[0]["user_text"],
            "Bagian pertama selesai. Bagian kedua juga beres.",
        )
        checkins = await self.repo.get_checkins_by_day("2026-12-12")
        self.assertEqual(len(checkins), 1)
        self.assertEqual(
            checkins[0]["transcript"],
            "Bagian pertama selesai. Bagian kedua juga beres.",
        )
        self.assertIsNone(await self.repo.get_latest_open_checkin())

        # Test explicit /done flush
        session2 = await self.repo.upsert_session(
            session_id="sess-voice-2",
            block_id="blk-3",
            task_title="Voice Done",
            logical_day="2026-12-12",
            slot_index=14,
            planned_duration_ms=1_380_000,
            state="IDLE",
        )
        await self.repo.create_pending_checkin(
            session2["id"], "FOCUS_END", due_at_ms=int(time.time() * 1000)
        )
        orch.merge_window_seconds = 90.0
        reply_mock2 = AsyncMock()
        await orch.handle_voice_transcript("Cepat selesai.", reply_fn=reply_mock2)
        await orch.flush_voice_buffer(reply_fn=reply_mock2)
        self.assertEqual(len(ollama.calls), 2)
        await orch.stop()


if __name__ == "__main__":
    unittest.main()
