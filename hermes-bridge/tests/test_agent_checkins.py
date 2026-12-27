"""Check-in answers stored through the Hexis Agent API."""

import sqlite3
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.config import Settings
from app.database.db import init_database
from app.main import create_app
from app.services.database import DatabaseRepository

HOUR_MS = 3_600_000
HEADERS = {"X-Hexis-Agent-Token": "agent-token"}


class AgentCheckinTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = str(Path(self.tmp_dir.name) / "agent_checkins.db")
        await init_database(self.db_path)
        self.repo = DatabaseRepository(self.db_path)

        settings = Settings(
            telegram_bot_token="",
            authorized_user_id=0,
            hexis_token="android-token",
            ollama_base_url="http://127.0.0.1:19999/v1",
            ollama_model="test",
            whisper_model="small",
            database_path=self.db_path,
            tmp_audio_dir=self.tmp_dir.name,
            hexis_agent_token="agent-token",
        )
        self.auth_patch = patch("app.routes.agent_auth.settings", settings)
        self.auth_patch.start()

        app = create_app()
        app.state.db_repo = self.repo
        self.client = TestClient(app)
        self.now = int(time.time() * 1000)

    async def asyncTearDown(self) -> None:
        self.auth_patch.stop()
        self.tmp_dir.cleanup()

    async def add_checkin(
        self, checkin_id: str, sent_ago_ms: int = 60_000, title: str = "Tugas"
    ) -> None:
        await self.repo.upsert_session(
            session_id=f"session-{checkin_id}",
            block_id="b1",
            task_title=title,
            logical_day="2026-12-27",
            slot_index=10,
            planned_duration_ms=1_380_000,
            state="IDLE",
        )
        await self.repo.create_pending_checkin(
            session_id=f"session-{checkin_id}",
            checkin_type="FOCUS_END",
            due_at_ms=self.now - sent_ago_ms,
            checkin_id=checkin_id,
        )
        await self.repo.mark_checkin_sent(checkin_id, self.now - sent_ago_ms)

    def execute(self, sql: str) -> None:
        conn = sqlite3.connect(self.db_path)
        try:
            conn.execute(sql)
            conn.commit()
        finally:
            conn.close()

    def open_ids(self) -> list[str]:
        resp = self.client.get("/api/agent/checkins/open", headers=HEADERS)
        self.assertEqual(resp.status_code, 200)
        return [c["checkin_id"] for c in resp.json()["checkins"]]

    def answer(self, checkin_id: str, text: str = "Bab 2 selesai"):
        return self.client.post(
            f"/api/agent/checkins/{checkin_id}/answer",
            json={"answer": text},
            headers=HEADERS,
        )

    async def test_requires_the_agent_token(self) -> None:
        self.assertEqual(self.client.get("/api/agent/checkins/open").status_code, 401)
        self.assertEqual(
            self.client.post(
                "/api/agent/checkins/c1/answer", json={"answer": "x"}
            ).status_code,
            401,
        )

    async def test_lists_recent_sent_checkins_newest_first(self) -> None:
        await self.add_checkin("older", sent_ago_ms=2 * HOUR_MS)
        await self.add_checkin("newer", title="Baca jurnal")
        await self.add_checkin("yesterday", sent_ago_ms=25 * HOUR_MS)
        await self.add_checkin("unsent")
        self.execute(
            "UPDATE pending_checkins SET status='PENDING', sent_at_ms=NULL "
            "WHERE id='unsent'"
        )

        self.assertEqual(self.open_ids(), ["newer", "older"])

        first = self.client.get("/api/agent/checkins/open", headers=HEADERS).json()[
            "checkins"
        ][0]
        self.assertEqual(first["task_title"], "Baca jurnal")
        self.assertEqual(first["planned_minutes"], 23)
        self.assertTrue(first["focus_ended_at"].endswith("+07:00"))

    async def test_answer_is_stored_verbatim_and_closes_the_checkin(self) -> None:
        await self.add_checkin("c1")

        resp = self.answer("c1", "Bab 2 selesai, 5 halaman")

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["status"], "saved")
        self.assertEqual(self.open_ids(), [])
        stored = await self.repo.get_checkins_by_day("2026-12-27")
        self.assertEqual(len(stored), 1)
        self.assertEqual(stored[0]["user_text"], "Bab 2 selesai, 5 halaman")
        self.assertEqual(stored[0]["pending_checkin_id"], "c1")
        self.assertEqual(stored[0]["session_id"], "session-c1")

    async def test_repeated_call_does_not_store_the_answer_twice(self) -> None:
        await self.add_checkin("c1")
        self.answer("c1")

        self.assertEqual(self.answer("c1").json()["status"], "already_saved")
        self.assertEqual(len(await self.repo.get_checkins_by_day("2026-12-27")), 1)

    async def test_follow_up_answer_is_added(self) -> None:
        await self.add_checkin("c1")
        self.answer("c1", "Selesai")

        self.assertEqual(self.answer("c1", "Hasilnya 5 halaman").json()["status"], "saved")
        texts = [c["user_text"] for c in await self.repo.get_checkins_by_day("2026-12-27")]
        self.assertEqual(texts, ["Selesai", "Hasilnya 5 halaman"])

    async def test_rejects_unknown_expired_and_empty(self) -> None:
        await self.add_checkin("c1")
        self.execute("UPDATE pending_checkins SET status='EXPIRED' WHERE id='c1'")

        self.assertEqual(self.answer("missing").status_code, 404)
        self.assertEqual(self.answer("c1").status_code, 409)
        self.assertEqual(self.answer("c1", "   ").status_code, 422)
        self.assertEqual(await self.repo.get_checkins_by_day("2026-12-27"), [])

    async def test_failed_save_leaves_the_checkin_open(self) -> None:
        await self.add_checkin("c1")
        self.execute(
            "CREATE TRIGGER fail BEFORE UPDATE ON pending_checkins "
            "BEGIN SELECT RAISE(ABORT, 'disk'); END"
        )

        client = TestClient(self.client.app, raise_server_exceptions=False)
        resp = client.post(
            "/api/agent/checkins/c1/answer", json={"answer": "x"}, headers=HEADERS
        )

        self.assertEqual(resp.status_code, 500)
        self.assertEqual(self.open_ids(), ["c1"])
        self.assertEqual(await self.repo.get_checkins_by_day("2026-12-27"), [])


if __name__ == "__main__":
    unittest.main()
