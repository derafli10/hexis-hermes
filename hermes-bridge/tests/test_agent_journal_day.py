"""Journal entries use the same 03:00 WIB day boundary as the timeline."""

import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.config import Settings
from app.database.db import init_database
from app.logical_day import WIB, logical_day_of
from app.main import create_app
from app.services.database import DatabaseRepository
from app.services.telegram_router import get_wib_logical_day_and_slot

HEADERS = {"X-Hexis-Agent-Token": "agent-token"}


def wib(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 12, day, hour, minute, tzinfo=WIB)


class JournalDayTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        db_path = str(Path(self.tmp_dir.name) / "journal_day.db")
        await init_database(db_path)
        settings = Settings(
            telegram_bot_token="",
            authorized_user_id=0,
            hexis_token="android-token",
            ollama_base_url="http://127.0.0.1:19999/v1",
            ollama_model="test",
            whisper_model="small",
            database_path=db_path,
            tmp_audio_dir=self.tmp_dir.name,
            hexis_agent_token="agent-token",
        )
        self.auth_patch = patch("app.routes.agent_auth.settings", settings)
        self.auth_patch.start()
        self.repo = DatabaseRepository(db_path)
        app = create_app()
        app.state.db_repo = self.repo
        self.client = TestClient(app)

    async def asyncTearDown(self) -> None:
        self.auth_patch.stop()
        self.tmp_dir.cleanup()

    def create(self, moment: datetime, **extra):
        return self.client.post(
            "/api/agent/journals",
            json={
                "content": "Baca",
                "occurred_at_ms": int(moment.timestamp() * 1000),
                **extra,
            },
            headers=HEADERS,
        )

    def test_day_starts_at_three(self) -> None:
        self.assertEqual(logical_day_of(wib(27, 0)), "2026-12-26")
        self.assertEqual(logical_day_of(wib(27, 2, 59)), "2026-12-26")
        self.assertEqual(logical_day_of(wib(27, 3)), "2026-12-27")
        self.assertEqual(logical_day_of(wib(27, 23, 59)), "2026-12-27")

    def test_matches_the_timeline_all_day(self) -> None:
        for hour in range(24):
            moment = wib(27, hour, 15)
            self.assertEqual(
                logical_day_of(moment), get_wib_logical_day_and_slot(moment)[0]
            )

    def test_entry_after_midnight_belongs_to_the_previous_day(self) -> None:
        resp = self.create(wib(27, 1, 30))

        self.assertEqual(resp.status_code, 201)
        self.assertEqual(resp.json()["journal"]["logical_day"], "2026-12-26")

    def test_a_different_given_day_is_refused_with_the_right_one(self) -> None:
        resp = self.create(wib(27, 1, 30), logical_day="2026-12-27")

        self.assertEqual(resp.status_code, 422)
        self.assertIn("2026-12-26", resp.json()["detail"])

    async def test_can_link_a_late_night_session(self) -> None:
        await self.repo.upsert_session(
            session_id="s1",
            block_id="b1",
            task_title="Task",
            logical_day="2026-12-26",
            slot_index=45,
            planned_duration_ms=1_380_000,
            state="COMPLETED",
        )
        resp = self.create(wib(27, 1, 45), related_session_id="s1")
        self.assertEqual(resp.status_code, 201)

    def test_default_day_after_midnight_is_the_running_day(self) -> None:
        self.create(wib(27, 1, 30))

        with patch("app.routes.agent.datetime") as clock:
            clock.now.return_value = wib(27, 2)
            clock.fromtimestamp.side_effect = datetime.fromtimestamp
            body = self.client.get("/api/agent/journals", headers=HEADERS).json()

        self.assertEqual(body["logical_day"], "2026-12-26")
        self.assertEqual(body["count"], 1)


if __name__ == "__main__":
    unittest.main()
