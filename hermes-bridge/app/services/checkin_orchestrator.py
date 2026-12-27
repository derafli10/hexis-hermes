"""Check-in lifecycle, sleep/wake recovery, and 90s multi-voice-note merging."""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

from app.config import settings
from app.services.database import DatabaseRepository, db_repo
from app.services.lookahead import lookahead_contiguous_sessions
from app.services.ollama_client import OllamaClient, ollama_client

logger = logging.getLogger(__name__)

VOICE_ACK_MESSAGE = (
    "🎙️ Voice note diterima. Kirim lanjutan dalam 90 detik jika ada, "
    "atau ketik /done untuk langsung proses."
)


@dataclass
class _VoiceMergeBuffer:
    key: str
    pending_checkin: dict[str, Any] | None
    reply_fn: Callable[[str], Awaitable[Any]] | None
    transcripts: list[str] = field(default_factory=list)
    timer_task: asyncio.Task[None] | None = None


class CheckinOrchestrator:
    """Orchestrates check-in dispatch, recovery flushing, AI replies, and voice merging."""

    def __init__(
        self,
        repo: DatabaseRepository | None = None,
        telegram_router: Any | None = None,
        ollama: OllamaClient | None = None,
        merge_window_seconds: float = 90.0,
        recovery_interval_seconds: float = 60.0,
        max_checkin_age_minutes: int | None = None,
    ) -> None:
        self.repo = repo or db_repo
        self.telegram_router = telegram_router
        self.ollama = ollama or ollama_client
        self.merge_window_seconds = merge_window_seconds
        self.recovery_interval_seconds = recovery_interval_seconds
        self.max_checkin_age_ms = 60_000 * (
            max_checkin_age_minutes
            if max_checkin_age_minutes is not None
            else settings.checkin_max_age_minutes
        )
        # New events and the recovery worker may flush at the same time.
        self._flush_lock = asyncio.Lock()

        if self.telegram_router is not None:
            self.telegram_router.orchestrator = self

        self._voice_buffer: _VoiceMergeBuffer | None = None
        self._recovery_task: asyncio.Task[None] | None = None

    async def _get_next_block_for_session(
        self, session: dict[str, Any] | None
    ) -> dict[str, Any] | None:
        if not session:
            return None
        next_slot = int(session.get("slot_index", 0)) + 1
        lookahead = await lookahead_contiguous_sessions(
            logical_day=session["logical_day"],
            start_slot_index=next_slot,
            max_sessions=1,
            repo=self.repo,
        )
        upcoming = lookahead.get("sessions") or []
        return upcoming[0] if upcoming else None

    async def flush_unsent_checkins(self) -> int:
        """Deliver queued PENDING check-ins, expiring those that are too old (TC-12)."""
        if self.telegram_router is None:
            return 0

        async with self._flush_lock:
            return await self._flush_unsent_checkins()

    async def _flush_unsent_checkins(self) -> int:
        unsent = await self.repo.get_unsent_pending_checkins()
        oldest_allowed_ms = int(time.time() * 1000) - self.max_checkin_age_ms
        delivered = 0
        for pending in unsent:
            if pending["due_at_ms"] < oldest_allowed_ms:
                await self.repo.mark_checkin_expired(pending["id"])
                logger.info("Check-in %s expired before it was sent", pending["id"])
                continue

            session = await self.repo.get_session(pending["session_id"])
            if session is None:
                continue
            next_block = await self._get_next_block_for_session(session)
            ok = await self.telegram_router.send_checkin(
                pending_checkin=pending,
                session=session,
                next_block=next_block,
            )
            if ok:
                delivered += 1
        return delivered

    def start_recovery_worker(self) -> None:
        if self._recovery_task is not None and not self._recovery_task.done():
            return
        self._recovery_task = asyncio.create_task(self._recovery_loop())

    async def _recovery_loop(self) -> None:
        try:
            while True:
                await asyncio.sleep(self.recovery_interval_seconds)
                try:
                    await self.flush_unsent_checkins()
                except Exception as exc:
                    logger.warning("Recovery flush error: %s", exc)
        except asyncio.CancelledError:
            pass

    async def stop(self) -> None:
        if self._recovery_task is not None and not self._recovery_task.done():
            self._recovery_task.cancel()
            try:
                await self._recovery_task
            except asyncio.CancelledError:
                pass
            self._recovery_task = None

        if self._voice_buffer is not None and self._voice_buffer.timer_task is not None:
            self._voice_buffer.timer_task.cancel()
            try:
                await self._voice_buffer.timer_task
            except asyncio.CancelledError:
                pass
            self._voice_buffer = None

    async def handle_text_response(
        self,
        user_text: str,
        reply_fn: Callable[[str], Awaitable[Any]] | None = None,
    ) -> str:
        return await self._finalize_response(
            user_text=user_text,
            transcript=None,
            reply_fn=reply_fn,
        )

    async def handle_voice_transcript(
        self,
        transcript: str,
        reply_fn: Callable[[str], Awaitable[Any]] | None = None,
    ) -> None:
        clean = transcript.strip()
        if not clean:
            return

        open_checkin = await self.repo.get_latest_open_checkin()
        key = open_checkin["id"] if open_checkin else "adhoc"

        if self._voice_buffer is not None and self._voice_buffer.key == key:
            self._voice_buffer.transcripts.append(clean)
            if reply_fn is not None:
                self._voice_buffer.reply_fn = reply_fn
            return

        if self._voice_buffer is not None and self._voice_buffer.key != key:
            await self.flush_voice_buffer()

        buf = _VoiceMergeBuffer(
            key=key,
            pending_checkin=open_checkin,
            reply_fn=reply_fn,
            transcripts=[clean],
        )
        buf.timer_task = asyncio.create_task(self._voice_merge_timer(key))
        self._voice_buffer = buf

        if reply_fn is not None:
            await reply_fn(VOICE_ACK_MESSAGE)

    async def _voice_merge_timer(self, expected_key: str) -> None:
        try:
            await asyncio.sleep(self.merge_window_seconds)
            if self._voice_buffer is not None and self._voice_buffer.key == expected_key:
                await self.flush_voice_buffer()
        except asyncio.CancelledError:
            pass

    async def flush_voice_buffer(
        self,
        reply_fn: Callable[[str], Awaitable[Any]] | None = None,
    ) -> str | None:
        buf = self._voice_buffer
        if buf is None:
            return None
        self._voice_buffer = None

        current_task = asyncio.current_task()
        if buf.timer_task is not None and buf.timer_task is not current_task and not buf.timer_task.done():
            buf.timer_task.cancel()
            try:
                await buf.timer_task
            except asyncio.CancelledError:
                pass

        merged_transcript = " ".join(buf.transcripts).strip()
        target_reply_fn = reply_fn or buf.reply_fn
        return await self._finalize_response(
            user_text=None,
            transcript=merged_transcript,
            reply_fn=target_reply_fn,
            pending_checkin=buf.pending_checkin,
        )

    async def _finalize_response(
        self,
        user_text: str | None,
        transcript: str | None,
        reply_fn: Callable[[str], Awaitable[Any]] | None,
        pending_checkin: dict[str, Any] | None = None,
    ) -> str:
        content = (transcript or user_text or "").strip()
        open_checkin = pending_checkin or await self.repo.get_latest_open_checkin()

        session: dict[str, Any] | None = None
        if open_checkin is not None:
            session = await self.repo.get_session(open_checkin["session_id"])

        task_title = session["task_title"] if session else "Ad-hoc Check-in"
        duration_min = (
            max(1, int(session.get("planned_duration_ms", 1_500_000)) // 60_000)
            if session
            else 25
        )
        next_block = await self._get_next_block_for_session(session)

        if self.telegram_router is not None and hasattr(self.telegram_router, "send_typing"):
            await self.telegram_router.send_typing()

        ai_reply = await self.ollama.generate_ai_response(
            task_title=task_title,
            duration_minutes=duration_min,
            user_text=content,
            next_block=next_block,
        )

        if open_checkin is not None:
            await self.repo.create_session_checkin(
                session_id=open_checkin["session_id"],
                checkin_type=open_checkin["checkin_type"],
                pending_checkin_id=open_checkin["id"],
                user_text=user_text,
                transcript=transcript,
                ai_response=ai_reply,
            )
            await self.repo.mark_checkin_answered(open_checkin["id"])

        if reply_fn is not None:
            await reply_fn(ai_reply)
        elif self.telegram_router is not None:
            await self.telegram_router.send_message(ai_reply)

        return ai_reply
