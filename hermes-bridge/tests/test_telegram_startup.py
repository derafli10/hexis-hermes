"""Telegram must come up on its own when the network is late at startup."""

import asyncio
import unittest
from types import SimpleNamespace

import httpx

from app.main import connect_telegram


class FakeRouter:
    def __init__(self, failures: int) -> None:
        self.failures = failures
        self.attempts = 0

    async def start(self) -> None:
        self.attempts += 1
        if self.attempts <= self.failures:
            raise httpx.ConnectError("getaddrinfo failed")


class FakeOrchestrator:
    def __init__(self) -> None:
        self.calls: list[str] = []

    async def flush_unsent_checkins(self) -> int:
        self.calls.append("flush")
        return 0

    def start_recovery_worker(self) -> None:
        self.calls.append("worker")


class TelegramStartupTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.state = SimpleNamespace(telegram_connected=False)
        self.orchestrator = FakeOrchestrator()

    async def test_retries_until_the_network_is_there(self) -> None:
        router = FakeRouter(failures=2)

        await asyncio.wait_for(
            connect_telegram(self.state, router, self.orchestrator, retry_seconds=0), 5
        )

        self.assertEqual(router.attempts, 3)
        self.assertTrue(self.state.telegram_connected)
        self.assertEqual(self.orchestrator.calls, ["worker", "flush"])

    async def test_can_be_stopped_while_offline(self) -> None:
        router = FakeRouter(failures=1_000)
        task = asyncio.create_task(
            connect_telegram(self.state, router, self.orchestrator, retry_seconds=60)
        )
        await asyncio.sleep(0.01)

        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task

        self.assertFalse(self.state.telegram_connected)
        self.assertEqual(self.orchestrator.calls, [])


if __name__ == "__main__":
    unittest.main()
