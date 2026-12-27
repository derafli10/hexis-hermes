import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.database.db import init_database
from app.services.database import DatabaseRepository
from app.services.telegram_router import TelegramRouter, get_wib_logical_day_and_slot
from app.services.whisper_transcriber import TranscriptionResult


class FakeOllama:
    async def generate_ai_response(self, **kwargs) -> str:
        return f"Mantap! Tercatat untuk {kwargs.get('task_title')}."

class FakeHermes:
    def __init__(self) -> None:
        self.calls: list[dict] = []

    async def chat(
        self,
        *,
        session_id: str,
        user_message: str,
    ) -> str:
        self.calls.append({
            "session_id": session_id,
            "user_message": user_message,
        })

        return f"Hexis OK: {user_message}"

class FakeTranscriber:
    async def transcribe(self, audio_path: str, cleanup: bool = True) -> TranscriptionResult:
        if cleanup and Path(audio_path).exists():
            Path(audio_path).unlink()
        return TranscriptionResult(text="Voice output: selesai endpoint.", language="id", duration=3.2)


class TelegramRouterTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = str(Path(self.tmp_dir.name) / "tg_test.db")
        await init_database(self.db_path)
        self.repo = DatabaseRepository(self.db_path)
        self.router = TelegramRouter(
            repo=self.repo,
            transcriber=FakeTranscriber(),
            ollama=FakeOllama(),
            hermes=FakeHermes(),
            token="",
            authorized_user_id=123456,
            tmp_audio_dir=self.tmp_dir.name,
        )

    async def asyncTearDown(self) -> None:
        self.tmp_dir.cleanup()

    async def test_authorization_guard_and_wib_cutoff(self) -> None:
        self.assertTrue(self.router.is_authorized(123456))
        self.assertFalse(self.router.is_authorized(999999))
        self.assertFalse(self.router.is_authorized(None))

        # 2026-12-12 02:30 WIB == 2026-12-11 19:30 UTC -> still 2026-12-11 logical day, slot 47
        day, slot = get_wib_logical_day_and_slot(datetime(2026, 12, 11, 19, 30, tzinfo=timezone.utc))
        self.assertEqual(day, "2026-12-11")
        self.assertEqual(slot, 47)

    async def test_general_text_uses_hermes(self) -> None:
        reply_mock = AsyncMock()

        update = SimpleNamespace(
            effective_user=SimpleNamespace(id=123456),
            effective_chat=SimpleNamespace(id=123456),
            message=SimpleNamespace(
                text="Jelaskan apa itu Edge AI.",
                reply_text=reply_mock,
            ),
        )

        await self.router._handle_text(update, None)

        reply_mock.assert_awaited_once_with(
            "Hexis OK: Jelaskan apa itu Edge AI."
        )

        self.assertEqual(
            self.router.hermes.calls,
            [{
                "session_id": "hexis-telegram-123456",
                "user_message": "Jelaskan apa itu Edge AI.",
            }],
        )

    async def test_active_checkin_uses_orchestrator_not_hermes(self) -> None:
        await self.repo.upsert_session(
            session_id="sess-hermes-route",
            block_id="blk-hermes-route",
            task_title="Hermes Integration Test",
            logical_day="2026-12-17",
            slot_index=10,
            planned_duration_ms=1_500_000,
            state="IDLE",
        )

        await self.repo.create_pending_checkin(
            session_id="sess-hermes-route",
            checkin_type="FOCUS_END",
            due_at_ms=10_000,
            status="SENT",
        )

        orchestrator = SimpleNamespace(
            handle_text_response=AsyncMock()
        )
        self.router.orchestrator = orchestrator

        reply_mock = AsyncMock()

        update = SimpleNamespace(
            effective_user=SimpleNamespace(id=123456),
            effective_chat=SimpleNamespace(id=123456),
            message=SimpleNamespace(
                text="Saya sudah menyelesaikan tugas.",
                reply_text=reply_mock,
            ),
        )

        await self.router._handle_text(update, None)

        orchestrator.handle_text_response.assert_awaited_once_with(
            user_text="Saya sudah menyelesaikan tugas.",
            reply_fn=reply_mock,
        )

        self.assertEqual(len(self.router.hermes.calls), 0)

    async def test_send_checkin_and_text_reply_flow(self) -> None:
        session = await self.repo.upsert_session(
            session_id="sess-tg-1",
            block_id="blk-1",
            task_title="Telegram Bot",
            logical_day="2026-12-12",
            slot_index=10,
            planned_duration_ms=1_380_000,
            state="IDLE",
        )
        pending = await self.repo.create_pending_checkin(
            session_id="sess-tg-1",
            checkin_type="FOCUS_END",
            due_at_ms=10_000,
        )

        self.router.send_message = AsyncMock(return_value=True)
        sent = await self.router.send_checkin(pending, session)
        self.assertTrue(sent)
        self.router.send_message.assert_awaited_once()
        self.assertEqual(len(await self.repo.get_unsent_pending_checkins()), 0)

        reply_mock = AsyncMock()
        update = SimpleNamespace(
            effective_user=SimpleNamespace(id=123456),
            message=SimpleNamespace(text="Sudah selesai routing /status", reply_text=reply_mock),
        )
        await self.router._handle_text(update, None)

        reply_mock.assert_awaited_once()
        self.assertIsNone(await self.repo.get_latest_open_checkin())
        checkins = await self.repo.get_checkins_by_day("2026-12-12")
        self.assertEqual(len(checkins), 1)
        self.assertEqual(checkins[0]["user_text"], "Sudah selesai routing /status")

    async def test_voice_handler_transcribes_and_cleans_up(self) -> None:
        await self.repo.upsert_session(
            session_id="sess-tg-2",
            block_id="blk-2",
            task_title="Voice Test",
            logical_day="2026-12-12",
            slot_index=12,
            planned_duration_ms=1_380_000,
            state="IDLE",
        )
        await self.repo.create_pending_checkin(
            session_id="sess-tg-2",
            checkin_type="FOCUS_END",
            due_at_ms=20_000,
            status="SENT",
        )

        async def fake_download(custom_path: str) -> None:
            Path(custom_path).write_bytes(b"OggS-test")

        reply_mock = AsyncMock()
        update = SimpleNamespace(
            effective_user=SimpleNamespace(id=123456),
            message=SimpleNamespace(
                voice=SimpleNamespace(get_file=AsyncMock(return_value=SimpleNamespace(download_to_drive=fake_download))),
                audio=None,
                reply_text=reply_mock,
            ),
        )
        await self.router._handle_voice(update, None)

        reply_mock.assert_awaited_once()
        checkins = await self.repo.get_checkins_by_day("2026-12-12")
        self.assertEqual(len(checkins), 1)
        self.assertEqual(checkins[0]["transcript"], "Voice output: selesai endpoint.")

    async def test_status_report_includes_quota_and_lookahead(self) -> None:
        await self.repo.upsert_schedule_block(
            block_id="blk-next",
            task_title="Check-in Orchestrator",
            block_type="DEEP_LAB",
            logical_day="2026-12-12",
            slot_index=20,
            duration_ms=3_600_000,
        )
        # 2026-12-12 13:00 WIB == 06:00 UTC -> slot 20
        report = await self.router.build_status_report(
            now_utc=datetime(2026, 12, 12, 6, 0, tzinfo=timezone.utc)
        )
        self.assertIn("0/8", report)
        self.assertIn("Check-in Orchestrator", report)

    async def test_start_command_and_send_typing(self) -> None:
        reply_mock = AsyncMock()
        update = SimpleNamespace(
            effective_user=SimpleNamespace(id=123456),
            message=SimpleNamespace(reply_text=reply_mock),
        )
        await self.router._handle_start(update, None)
        reply_mock.assert_awaited_once()
        welcome_text = reply_mock.call_args.args[0]
        self.assertIn("/status", welcome_text)
        self.assertIn("/done", welcome_text)

        send_action_mock = AsyncMock()
        self.router.application = SimpleNamespace(
            bot=SimpleNamespace(send_chat_action=send_action_mock)
        )
        await self.router.send_typing()
        send_action_mock.assert_awaited_once()


if __name__ == "__main__":
    unittest.main()
