"""Async-safe faster-whisper voice transcription service."""

from __future__ import annotations

import asyncio
import logging
import math
import os
from dataclasses import dataclass
from typing import Any

from faster_whisper import WhisperModel

from app.config import settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class TranscriptionResult:
    text: str
    language: str | None = None
    duration: float = 0.0
    confidence: float | None = None
    error: str | None = None


class WhisperTranscriber:
    """Wraps faster-whisper WhisperModel for non-blocking async transcription."""

    def __init__(
        self,
        model_size: str | None = None,
        device: str = "cpu",
        compute_type: str = "int8",
        lazy: bool = True,
        model: Any | None = None,
    ) -> None:
        self.model_size = model_size or settings.whisper_model
        self.device = device
        self.compute_type = compute_type
        self._model = model
        if not lazy and self._model is None:
            self._model = self._build_model()

    @property
    def is_ready(self) -> bool:
        return self._model is not None

    def _build_model(self) -> WhisperModel:
        return WhisperModel(
            self.model_size,
            device=self.device,
            compute_type=self.compute_type,
        )

    def load_model(self) -> None:
        if self._model is None:
            self._model = self._build_model()

    def _transcribe_sync(self, audio_path: str) -> TranscriptionResult:
        self.load_model()
        assert self._model is not None

        segments_iter, info = self._model.transcribe(
            audio_path,
            beam_size=5,
            vad_filter=False,
        )
        segments = list(segments_iter)
        text = " ".join(seg.text.strip() for seg in segments if getattr(seg, "text", "").strip()).strip()

        confidence: float | None = None
        logprobs = [
            float(seg.avg_logprob)
            for seg in segments
            if getattr(seg, "avg_logprob", None) is not None
        ]
        if logprobs:
            confidence = round(math.exp(sum(logprobs) / len(logprobs)), 4)
        elif getattr(info, "language_probability", None) is not None:
            confidence = round(float(info.language_probability), 4)

        return TranscriptionResult(
            text=text,
            language=getattr(info, "language", None),
            duration=float(getattr(info, "duration", 0.0) or 0.0),
            confidence=confidence,
            error=None,
        )

    async def transcribe(
        self,
        audio_path: str,
        cleanup: bool = True,
    ) -> TranscriptionResult:
        """Transcribe an audio file in a worker thread and clean up the temp file."""
        try:
            if not audio_path or not os.path.exists(audio_path):
                err = f"Audio file not found: {audio_path}"
                logger.error("Transcription failed: %s", err)
                return TranscriptionResult(text="", error=err)

            if os.path.getsize(audio_path) == 0:
                err = f"Audio file is empty: {audio_path}"
                logger.error("Transcription failed: %s", err)
                return TranscriptionResult(text="", error=err)

            return await asyncio.to_thread(self._transcribe_sync, audio_path)
        except Exception as exc:
            logger.exception("Transcription error for %s: %s", audio_path, exc)
            return TranscriptionResult(text="", error=str(exc))
        finally:
            if cleanup and audio_path and os.path.exists(audio_path):
                try:
                    os.remove(audio_path)
                except OSError as rm_exc:
                    logger.warning("Failed to remove temp audio %s: %s", audio_path, rm_exc)
