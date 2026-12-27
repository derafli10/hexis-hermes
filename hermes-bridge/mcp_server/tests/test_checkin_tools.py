"""Check-in tool rules. Run with the .mcp-venv interpreter:

.\\.mcp-venv\\Scripts\\python.exe -m unittest discover mcp_server/tests
"""

import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

os.environ["HEXIS_AGENT_TOKEN"] = "test-token-" + "x" * 32
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import server  # noqa: E402
from mcp.server.mcpserver.exceptions import ToolError  # noqa: E402


def checkin(checkin_id: str, title: str, ended: str) -> dict:
    return {"checkin_id": checkin_id, "task_title": title, "focus_ended_at": ended}


LATEST = checkin("c1", "Baca jurnal", "2026-12-27T09:29:29+07:00")
EARLIER = checkin("c2", "Koding", "2026-12-27T09:26:25+07:00")


class AnswerCheckinTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.open = [LATEST, EARLIER]
        self.saved: list[tuple[str, dict]] = []

        async def fake_api(method, path, *, params=None, json_body=None):
            if method == "GET":
                return {"count": len(self.open), "checkins": self.open}
            self.saved.append((path, json_body))
            return {"status": "saved"}

        patcher = patch.object(server, "_api_request", fake_api)
        patcher.start()
        self.addCleanup(patcher.stop)

    async def test_refuses_to_guess_between_open_checkins(self) -> None:
        with self.assertRaises(ToolError) as caught:
            await server.answer_checkin("c1", "sudah selesai 5 halaman")

        self.assertEqual(self.saved, [])
        message = str(caught.exception)
        self.assertIn("Ask the user", message)
        for expected in ("Baca jurnal", "09:29", "Koding", "09:26"):
            self.assertIn(expected, message)

    async def test_blank_identification_is_refused(self) -> None:
        with self.assertRaises(ToolError):
            await server.answer_checkin("c1", "selesai", session_named_by_user="  ")
        self.assertEqual(self.saved, [])

    async def test_saves_once_the_user_named_the_session(self) -> None:
        await server.answer_checkin(
            "c2", "selesai 5 halaman", session_named_by_user="yang jam 09:26"
        )
        self.assertEqual(
            self.saved,
            [("/api/agent/checkins/c2/answer", {"answer": "selesai 5 halaman"})],
        )

    async def test_saves_directly_when_only_one_is_open(self) -> None:
        self.open = [LATEST]
        await server.answer_checkin("c1", "selesai")
        self.assertEqual(len(self.saved), 1)

    async def test_follow_up_to_an_answered_checkin_is_allowed(self) -> None:
        await server.answer_checkin("already-answered", "tambahan: ada ringkasan")
        self.assertEqual(len(self.saved), 1)


if __name__ == "__main__":
    unittest.main()
