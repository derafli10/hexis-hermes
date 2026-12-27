"""Telegram bot setup, authorization guard, and command/message routing."""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Awaitable, Callable

from telegram import Update
from telegram.constants import ChatAction
from telegram.ext import (
    Application,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    filters,
)

from app.config import BASE_DIR, settings
from app.services.database import DEFAULT_DAILY_QUOTA, DatabaseRepository, db_repo
from app.services.lookahead import lookahead_contiguous_sessions
from app.services.ollama_client import OllamaClient, ollama_client
from app.services.hermes_client import HermesClient, HermesClientError
from app.services.whisper_transcriber import WhisperTranscriber

logger = logging.getLogger(__name__)

WIB = timezone(timedelta(hours=7))


def get_wib_logical_day_and_slot(now_utc: datetime | None = None) -> tuple[str, int]:
    """Return (logical_day YYYY-MM-DD, slot_index 0-47) using 03:00 WIB cutoff."""
    utc_dt = now_utc or datetime.now(timezone.utc)
    wib_dt = utc_dt.astimezone(WIB)
    shifted = wib_dt - timedelta(hours=3)
    logical_day = shifted.date().isoformat()
    slot_index = shifted.hour * 2 + (1 if shifted.minute >= 30 else 0)
    return logical_day, slot_index


def format_slot_time_wib(slot_index: int) -> str:
    hour = (slot_index // 2 + 3) % 24
    minute = "30" if slot_index % 2 == 1 else "00"
    return f"{hour:02d}:{minute}"


class TelegramRouter:
    """Manages python-telegram-bot Application, auth guard, and check-in routing."""

    def __init__(
        self,
        repo: DatabaseRepository | None = None,
        transcriber: WhisperTranscriber | None = None,
        ollama: OllamaClient | None = None,
        hermes: HermesClient | None = None,
        orchestrator: Any | None = None,
        token: str | None = None,
        authorized_user_id: int | None = None,
        tmp_audio_dir: str | None = None,
    ) -> None:
        self.repo = repo or db_repo
        self.transcriber = transcriber or WhisperTranscriber()
        self.ollama = ollama or ollama_client
        self.hermes = hermes if hermes is not None else HermesClient()
        self.orchestrator = orchestrator
        self.token = token if token is not None else settings.telegram_bot_token
        self.authorized_user_id = (
            authorized_user_id
            if authorized_user_id is not None
            else settings.authorized_user_id
        )

        raw_tmp = Path(tmp_audio_dir or settings.tmp_audio_dir)
        self.tmp_audio_dir = raw_tmp if raw_tmp.is_absolute() else BASE_DIR / raw_tmp
        self.tmp_audio_dir.mkdir(parents=True, exist_ok=True)

        self.application: Application | None = None
        if self.token:
            self.application = self._build_application()

    def _build_application(self) -> Application:
        app = Application.builder().token(self.token).build()
        app.add_handler(CommandHandler("start", self._handle_start))
        app.add_handler(CommandHandler("status", self._handle_status))
        app.add_handler(CommandHandler("done", self._handle_done))
        app.add_handler(
            MessageHandler(filters.VOICE | filters.AUDIO, self._handle_voice)
        )
        app.add_handler(
            MessageHandler(filters.TEXT & ~filters.COMMAND, self._handle_text)
        )
        return app

    def is_authorized(self, user_id: int | None) -> bool:
        if self.authorized_user_id <= 0 or user_id != self.authorized_user_id:
            logger.warning("Rejected unauthorized Telegram access from user_id=%s", user_id)
            return False
        return True

    async def start(self) -> None:
        if self.application is None:
            logger.warning(
                "TelegramRouter.start() skipped: TELEGRAM_BOT_TOKEN not set"
            )
            return

        await self.application.initialize()
        await self.application.start()

        if (
            self.application.updater is not None
            and settings.telegram_polling_enabled
        ):
            await self.application.updater.start_polling(
                drop_pending_updates=True
            )
            logger.info("Telegram polling enabled for FastAPI Bridge.")
        else:
            logger.info(
                "Telegram polling disabled. "
                "Hermes owns inbound Telegram updates; "
                "FastAPI retains outbound messaging."
            )

    async def stop(self) -> None:
        if self.application is None:
            return
        if self.application.updater is not None and self.application.updater.running:
            await self.application.updater.stop()
        if self.application.running:
            await self.application.stop()
        await self.application.shutdown()

    async def send_typing(self) -> None:
        if self.application is None or self.authorized_user_id <= 0:
            return
        try:
            await self.application.bot.send_chat_action(
                chat_id=self.authorized_user_id,
                action=ChatAction.TYPING,
            )
        except Exception as exc:
            logger.debug("Failed to send typing indicator: %s", exc)

    async def send_message(self, text: str) -> bool:
        if self.application is None or self.authorized_user_id <= 0:
            return False
        await self.application.bot.send_message(
            chat_id=self.authorized_user_id,
            text=text,
        )
        return True

    async def send_checkin(
        self,
        pending_checkin: dict[str, Any],
        session: dict[str, Any],
        next_block: dict[str, Any] | None = None,
    ) -> bool:
        task_title = session.get("task_title", "Focus Session")
        duration_min = max(1, int(session.get("planned_duration_ms", 0)) // 60_000)
        message = (
            f"🔔 Sesi selesai: {task_title} ({duration_min}m)! "
            "Apa output konkret yang berhasil kamu selesaikan? (Balas teks atau voice note)"
        )
        if next_block:
            next_title = next_block.get("task_title", "Next")
            next_slot = format_slot_time_wib(int(next_block.get("start_slot", 0)))
            message += f"\n⏭️ Berikutnya ({next_slot} WIB): {next_title}"

        try:
            sent = await self.send_message(message)
            if sent:
                await self.repo.mark_checkin_sent(pending_checkin["id"])
            return sent
        except Exception as exc:
            logger.warning("Failed to send Telegram check-in %s: %s", pending_checkin.get("id"), exc)
            return False

    async def build_status_report(self, now_utc: datetime | None = None) -> str:
        logical_day, current_slot = get_wib_logical_day_and_slot(now_utc)
        blocks = await self.repo.get_blocks_by_day(logical_day)
        sessions = await self.repo.get_sessions_by_day(logical_day)
        completed = sum(
            1 for s in sessions if s.get("state") in ("IDLE", "COMPLETED", "RUNNING_BREAK")
        )
        streak = await self.repo.get_current_streak()
        lookahead = await lookahead_contiguous_sessions(
            logical_day=logical_day,
            start_slot_index=current_slot,
            max_sessions=3,
            repo=self.repo,
        )

        lines = [
            f"📊 *Status Hari Ini* ({logical_day})",
            f"✅ Sesi selesai: {completed}/{DEFAULT_DAILY_QUOTA}",
            f"🔥 Streak: {streak} hari",
            f"📅 Blok terjadwal: {len(blocks)}",
        ]
        upcoming = lookahead.get("sessions") or []
        if upcoming:
            first = upcoming[0]
            slot_time = format_slot_time_wib(first["start_slot"])
            lines.append(
                f"⏭️ Berikutnya: {first['task_title']} ({first['block_type']}, {slot_time} WIB)"
            )
            if len(upcoming) > 1:
                lines.append(
                    f"⚡ Rangkaian fokus: {len(upcoming)} sesi ({lookahead['total_focus_minutes']}m total)"
                )
        else:
            lines.append("⏭️ Berikutnya: Belum ada blok fokus berurutan.")

        return "\n".join(lines)

    async def _handle_start(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE
    ) -> None:
        user_id = update.effective_user.id if update.effective_user else None
        if not self.is_authorized(user_id) or update.message is None:
            return
        welcome = (
            "👋 Halo! Hermes Accountability Bridge aktif.\n\n"
            "• Ketik `/status` untuk melihat progres blok hari ini & streak.\n"
            "• Balas prompt check-in dengan teks atau voice note.\n"
            "• Kirim `/done` jika ingin langsung memproses voice note tanpa menunggu 90 detik."
        )
        await update.message.reply_text(welcome, parse_mode="Markdown")

    async def _handle_status(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE
    ) -> None:
        user_id = update.effective_user.id if update.effective_user else None
        if not self.is_authorized(user_id) or update.message is None:
            return
        report = await self.build_status_report()
        await update.message.reply_text(report, parse_mode="Markdown")

    async def _handle_done(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE
    ) -> None:
        user_id = update.effective_user.id if update.effective_user else None
        if not self.is_authorized(user_id) or update.message is None:
            return
        if self.orchestrator is not None and hasattr(self.orchestrator, "flush_voice_buffer"):
            await self.send_typing()
            await self.orchestrator.flush_voice_buffer(reply_fn=update.message.reply_text)

    async def _handle_voice(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE
    ) -> None:
        user_id = update.effective_user.id if update.effective_user else None
        if not self.is_authorized(user_id) or update.message is None:
            return

        media = update.message.voice or update.message.audio
        if media is None:
            return

        audio_path = self.tmp_audio_dir / f"{uuid.uuid4()}.ogg"
        tg_file = await media.get_file()
        await tg_file.download_to_drive(custom_path=str(audio_path))

        result = await self.transcriber.transcribe(str(audio_path), cleanup=True)
        if result.error or not result.text:
            await update.message.reply_text(
                "⚠️ Maaf, audio tidak dapat ditranskripsi. Silakan kirim ulang atau balas dengan teks."
            )
            return

        await self.send_typing()

        if self.orchestrator is not None and hasattr(self.orchestrator, "handle_voice_transcript"):
            await self.orchestrator.handle_voice_transcript(
                transcript=result.text,
                reply_fn=update.message.reply_text,
            )
            return

        await self._process_checkin_reply(
            user_text=None,
            transcript=result.text,
            reply_fn=update.message.reply_text,
        )

    async def _handle_text(
        self, update: Update, context: ContextTypes.DEFAULT_TYPE
    ) -> None:
        user_id = update.effective_user.id if update.effective_user else None

        if (
            not self.is_authorized(user_id)
            or update.message is None
            or not update.message.text
        ):
            return

        text = update.message.text.strip()
        if not text:
            return

        await self.send_typing()

        # Check whether this message belongs to an active check-in.
        open_checkin = await self.repo.get_latest_open_checkin()

        if open_checkin is not None:
            if (
                self.orchestrator is not None
                and hasattr(self.orchestrator, "handle_text_response")
            ):
                await self.orchestrator.handle_text_response(
                    user_text=text,
                    reply_fn=update.message.reply_text,
                )
            else:
                await self._process_checkin_reply(
                    user_text=text,
                    transcript=None,
                    reply_fn=update.message.reply_text,
                )
            return

        # No active check-in: send general conversation to Hermes.
        effective_chat = getattr(update, "effective_chat", None)
        chat_id = getattr(effective_chat, "id", None) or user_id

        session_id = f"hexis-telegram-{chat_id}"

        try:
            ai_reply = await self.hermes.chat(
                session_id=session_id,
                user_message=text,
            )

        except HermesClientError:
            logger.exception(
                "Hermes general chat failed for Telegram chat_id=%s",
                chat_id,
            )
            await update.message.reply_text(
                "Maaf, Hexis sedang mengalami gangguan saat memproses pesan. "
                "Silakan coba lagi."
            )
            return

        await update.message.reply_text(ai_reply)

    async def _process_checkin_reply(
        self,
        user_text: str | None,
        transcript: str | None,
        reply_fn: Callable[[str], Awaitable[Any]],
    ) -> None:
        content = (transcript or user_text or "").strip()
        open_checkin = await self.repo.get_latest_open_checkin()
        await self.send_typing()
        if open_checkin is None:
            ai_reply = await self.ollama.generate_ai_response(
                task_title="Ad-hoc Check-in",
                duration_minutes=25,
                user_text=content,
            )
            await reply_fn(ai_reply)
            return

        session = await self.repo.get_session(open_checkin["session_id"])
        task_title = session["task_title"] if session else "Focus Session"
        duration_min = max(
            1, int(session.get("planned_duration_ms", 1_500_000)) // 60_000
        ) if session else 25

        ai_reply = await self.ollama.generate_ai_response(
            task_title=task_title,
            duration_minutes=duration_min,
            user_text=content,
        )
        await self.repo.create_session_checkin(
            session_id=open_checkin["session_id"],
            checkin_type=open_checkin["checkin_type"],
            pending_checkin_id=open_checkin["id"],
            user_text=user_text,
            transcript=transcript,
            ai_response=ai_reply,
        )
        await self.repo.mark_checkin_answered(open_checkin["id"])
        await reply_fn(ai_reply)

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