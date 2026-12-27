import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.config import Settings
from app.database.db import init_database
from app.main import create_app
from app.services.database import DatabaseRepository


class ApiEndpointsTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = str(Path(self.tmp_dir.name) / "api_test.db")
        await init_database(self.db_path)

        self.test_settings = Settings(
            telegram_bot_token="",
            authorized_user_id=0,
            hexis_token="test-secret-token",
            ollama_base_url="http://127.0.0.1:19999/v1",
            ollama_model="gemma4-64k:latest",
            whisper_model="small",
            database_path=self.db_path,
            tmp_audio_dir=self.tmp_dir.name,
        )
        self.auth_patch = patch("app.routes.auth.settings", self.test_settings)
        self.health_patch = patch("app.routes.health.settings", self.test_settings)
        self.auth_patch.start()
        self.health_patch.start()

        self.app = create_app()
        self.app.state.db_path = self.db_path
        self.app.state.db_repo = DatabaseRepository(self.db_path)
        self.client = TestClient(self.app)
        self.headers = {"X-Hexis-Token": "test-secret-token"}

    async def asyncTearDown(self) -> None:
        self.auth_patch.stop()
        self.health_patch.stop()
        self.tmp_dir.cleanup()

    def test_health_endpoint(self) -> None:
        resp = self.client.get("/api/health")
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data["status"], "ok")
        self.assertEqual(data["version"], "1.0.0")
        self.assertIn("ollama_connected", data)
        self.assertIn("telegram_connected", data)
        self.assertIn("whisper_ready", data)

    def test_auth_required(self) -> None:
        resp = self.client.post(
            "/api/events",
            json={
                "event_id": "e1",
                "event_type": "BLOCK_DELETED",
                "timestamp_ms": 1000,
                "payload": {"id": "b1"},
            },
        )
        self.assertEqual(resp.status_code, 401)

    def test_event_ingestion_idempotency_and_queries(self) -> None:
        batch = [
            {
                "event_id": "evt-blk-1",
                "event_type": "BLOCK_CREATED",
                "timestamp_ms": 1000,
                "payload": {
                    "id": "blk-1",
                    "task_title": "FastAPI Routes",
                    "block_type": "LOCK_IN",
                    "logical_day": "2026-12-12",
                    "slot_index": 10,
                    "duration_ms": 1_800_000,
                },
            },
            {
                "event_id": "evt-start-1",
                "event_type": "TIMER_STARTED",
                "timestamp_ms": 2000,
                "payload": {
                    "session_id": "sess-1",
                    "block_id": "blk-1",
                    "task_title": "FastAPI Routes",
                    "block_type": "LOCK_IN",
                    "logical_day": "2026-12-12",
                    "slot_index": 10,
                    "planned_duration_ms": 1_380_000,
                },
            },
            {
                "event_id": "evt-end-1",
                "event_type": "TIMER_FOCUS_END",
                "timestamp_ms": 1_382_000,
                "payload": {"session_id": "sess-1"},
            },
        ]
        resp = self.client.post("/api/events", json=batch, headers=self.headers)
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["count"], 3)
        self.assertFalse(body["results"][0]["duplicate"])

        # Duplicate replay
        dup_resp = self.client.post("/api/events", json=batch[0], headers=self.headers)
        self.assertEqual(dup_resp.status_code, 200)
        self.assertTrue(dup_resp.json()["duplicate"])

        # Session details
        sess_resp = self.client.get("/api/sessions/sess-1", headers=self.headers)
        self.assertEqual(sess_resp.status_code, 200)
        sess_data = sess_resp.json()
        self.assertEqual(sess_data["session"]["state"], "IDLE")
        self.assertEqual(len(sess_data["pending_checkins"]), 1)

        # Direct state update
        put_resp = self.client.put(
            "/api/sessions/sess-1/state",
            json={"state": "COMPLETED"},
            headers=self.headers,
        )
        self.assertEqual(put_resp.status_code, 200)
        self.assertEqual(put_resp.json()["session"]["state"], "COMPLETED")

        # Day checkins + rollup
        day_resp = self.client.get("/api/days/2026-12-12/checkins", headers=self.headers)
        self.assertEqual(day_resp.status_code, 200)
        self.assertEqual(day_resp.json()["rollup"]["completed_sessions"], 1)

        # Lookahead
        look_resp = self.client.get("/api/lookahead/2026-12-12/10", headers=self.headers)
        self.assertEqual(look_resp.status_code, 200)
        self.assertEqual(len(look_resp.json()["sessions"]), 1)


if __name__ == "__main__":
    unittest.main()
