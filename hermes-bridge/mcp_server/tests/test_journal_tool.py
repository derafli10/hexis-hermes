"""Journal tool rules. See test_checkin_tools.py for how to run."""

import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

os.environ["HEXIS_AGENT_TOKEN"] = "test-token-" + "x" * 32
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import server  # noqa: E402
from mcp.server.mcpserver.exceptions import ToolError  # noqa: E402


class CreateJournalTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.sent: list[dict] = []

        async def fake_api(method, path, *, params=None, json_body=None):
            self.sent.append(json_body)
            return {"status": "created"}

        patcher = patch.object(server, "_api_request", fake_api)
        patcher.start()
        self.addCleanup(patcher.stop)

    async def test_leaves_the_day_to_the_bridge(self) -> None:
        await server.create_journal_entry("Baca", "2026-12-27T01:30:00+07:00")

        self.assertEqual(self.sent[0]["occurred_at_ms"], 1_798_309_800_000)
        self.assertNotIn("logical_day", self.sent[0])

    async def test_requires_a_timezone(self) -> None:
        with self.assertRaises(ToolError):
            await server.create_journal_entry("Baca", "2026-12-27T01:30:00")
        self.assertEqual(self.sent, [])


if __name__ == "__main__":
    unittest.main()
