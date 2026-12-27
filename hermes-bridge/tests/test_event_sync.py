"""Batch ingestion rules used by the Android auto-sync."""

import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.config import Settings
from app.database.db import init_database
from app.main import create_app
from app.services.checkin_orchestrator import CheckinOrchestrator
from app.services.database import DatabaseRepository

HOUR_MS = 3_600_000


class FakeTelegramRouter:
    def __init__(self, repo: DatabaseRepository) -> None:
        self.repo = repo
        self.sent: list[str] = []

    async def send_checkin(self, pending_checkin, session, next_block=None) -> bool:
        self.sent.append(session["id"])
        await self.repo.mark_checkin_sent(pending_checkin["id"])
        return True


class EventSyncTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        db_path = str(Path(self.tmp_dir.name) / "sync_test.db")
        await init_database(db_path)
        self.repo = DatabaseRepository(db_path)

        settings = Settings(
            telegram_bot_token="",
            authorized_user_id=0,
            hexis_token="test-token",
            ollama_base_url="http://127.0.0.1:19999/v1",
            ollama_model="test",
            whisper_model="small",
            database_path=db_path,
            tmp_audio_dir=self.tmp_dir.name,
        )
        self.auth_patch = patch("app.routes.auth.settings", settings)
        self.auth_patch.start()

        self.telegram = FakeTelegramRouter(self.repo)
        app = create_app()
        app.state.db_repo = self.repo
        app.state.checkin_orchestrator = CheckinOrchestrator(
            repo=self.repo, telegram_router=self.telegram
        )
        self.client = TestClient(app)
        self.now = int(time.time() * 1000)

    async def asyncTearDown(self) -> None:
        self.auth_patch.stop()
        self.tmp_dir.cleanup()

    def event(self, event_id: str, event_type: str, session_id: str = "s1", **payload):
        return {
            "event_id": event_id,
            "event_type": event_type,
            "timestamp_ms": self.now,
            "payload": {
                "session_id": session_id,
                "block_id": "b1",
                "task_title": "Task",
                "logical_day": "2026-12-27",
                "slot_index": 10,
                "planned_duration_ms": 1_380_000,
                **payload,
            },
        }

    def post(self, *events):
        return self.client.post(
            "/api/events",
            json=list(events),
            headers={"X-Hexis-Token": "test-token"},
        )

    async def test_rejected_event_does_not_block_the_rest(self) -> None:
        resp = self.post(
            self.event("unknown", "NOT_A_TYPE"),
            self.event("bad-slot", "TIMER_STARTED", "s-bad", slot_index=99),
            self.event("bad-type", "TIMER_STARTED", "s-bad2", slot_index="abc"),
            self.event("good", "TIMER_STARTED"),
        )

        self.assertEqual(resp.status_code, 200)
        results = {r["event_id"]: r for r in resp.json()["results"]}
        for event_id in ("unknown", "bad-slot", "bad-type"):
            self.assertTrue(results[event_id]["rejected"], event_id)
            self.assertTrue(results[event_id]["error"], event_id)
        self.assertFalse(results["good"]["rejected"])
        self.assertIsNotNone(await self.repo.get_session("s1"))

    async def test_temporary_failure_fails_the_batch_for_retry(self) -> None:
        client = TestClient(self.client.app, raise_server_exceptions=False)
        with patch.object(self.repo, "upsert_session", side_effect=OSError("disk")):
            resp = client.post(
                "/api/events",
                json=[self.event("e1", "TIMER_STARTED")],
                headers={"X-Hexis-Token": "test-token"},
            )

        self.assertEqual(resp.status_code, 500)
        self.assertFalse(await self.repo.has_processed_event("e1"))

    async def test_recent_focus_end_sends_one_checkin(self) -> None:
        end = self.event(
            "end", "TIMER_FOCUS_END", state="RUNNING_BREAK",
            actual_end_ms=self.now - 60_000,
        )
        self.post(self.event("start", "TIMER_STARTED"), end)
        self.post(end)

        self.assertEqual(self.telegram.sent, ["s1"])

    async def test_old_focus_end_is_stored_without_a_message(self) -> None:
        self.post(
            self.event(
                "end", "TIMER_FOCUS_END", state="RUNNING_BREAK",
                actual_end_ms=self.now - 3 * HOUR_MS,
            )
        )

        self.assertEqual(self.telegram.sent, [])
        self.assertEqual((await self.repo.get_session("s1"))["state"], "RUNNING_BREAK")
        self.assertEqual(await self.repo.get_unsent_pending_checkins(), [])
        self.assertIsNone(await self.repo.get_latest_open_checkin())

    async def test_replayed_focus_end_does_not_create_a_second_checkin(self) -> None:
        """Covers a crash between saving the check-in and logging the event."""
        end = self.event(
            "end", "TIMER_FOCUS_END", state="RUNNING_BREAK", actual_end_ms=self.now
        )
        with patch.object(self.repo, "log_event", side_effect=OSError("crash")):
            TestClient(self.client.app, raise_server_exceptions=False).post(
                "/api/events", json=[end], headers={"X-Hexis-Token": "test-token"}
            )
        self.post(end)

        self.assertEqual(self.telegram.sent, ["s1"])

    async def test_interrupted_after_focus_counts_as_completed(self) -> None:
        self.post(
            self.event("a", "TIMER_STARTED"),
            self.event("b", "TIMER_FOCUS_END", state="RUNNING_BREAK"),
            self.event("c", "TIMER_BREAK_END"),
            self.event("d", "TIMER_INTERRUPTED", state="INTERRUPTED"),
        )
        self.assertEqual((await self.repo.get_session("s1"))["state"], "COMPLETED")

    async def test_interrupted_during_focus_stays_interrupted(self) -> None:
        self.post(
            self.event("a", "TIMER_STARTED"),
            self.event("d", "TIMER_INTERRUPTED", state="INTERRUPTED"),
        )
        self.assertEqual((await self.repo.get_session("s1"))["state"], "INTERRUPTED")


if __name__ == "__main__":
    unittest.main()
