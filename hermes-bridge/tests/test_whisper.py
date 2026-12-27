import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from app.services.whisper_transcriber import WhisperTranscriber


class FakeWhisperModel:
    def __init__(self, segments, info, should_raise: Exception | None = None) -> None:
        self._segments = segments
        self._info = info
        self._should_raise = should_raise

    def transcribe(self, audio_path: str, **kwargs):
        if self._should_raise:
            raise self._should_raise
        return iter(self._segments), self._info


class WhisperTranscriberTests(unittest.IsolatedAsyncioTestCase):
    async def test_transcribe_success_and_cleanup(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            audio_file = Path(tmp_dir) / "voice.ogg"
            audio_file.write_bytes(b"OggS-fake-opus-payload")

            fake_model = FakeWhisperModel(
                segments=[
                    SimpleNamespace(text=" Selesai ", avg_logprob=-0.2),
                    SimpleNamespace(text="implementasi endpoint.", avg_logprob=-0.2),
                ],
                info=SimpleNamespace(language="id", duration=4.5, language_probability=0.95),
            )
            transcriber = WhisperTranscriber(model_size="small", lazy=True, model=fake_model)

            result = await transcriber.transcribe(str(audio_file), cleanup=True)
            self.assertIsNone(result.error)
            self.assertEqual(result.text, "Selesai implementasi endpoint.")
            self.assertEqual(result.language, "id")
            self.assertEqual(result.duration, 4.5)
            self.assertIsNotNone(result.confidence)
            self.assertFalse(audio_file.exists())

    async def test_empty_and_missing_and_corrupt_audio(self) -> None:
        transcriber = WhisperTranscriber(model_size="small", lazy=True, model=FakeWhisperModel([], None))

        missing = await transcriber.transcribe("nonexistent_audio.ogg")
        self.assertEqual(missing.text, "")
        self.assertIsNotNone(missing.error)

        with tempfile.TemporaryDirectory() as tmp_dir:
            empty_file = Path(tmp_dir) / "empty.ogg"
            empty_file.write_bytes(b"")
            empty = await transcriber.transcribe(str(empty_file), cleanup=True)
            self.assertEqual(empty.text, "")
            self.assertIn("empty", empty.error.lower())
            self.assertFalse(empty_file.exists())

            corrupt_file = Path(tmp_dir) / "corrupt.ogg"
            corrupt_file.write_bytes(b"corrupt-bytes")
            corrupt_transcriber = WhisperTranscriber(
                model_size="small",
                lazy=True,
                model=FakeWhisperModel([], None, should_raise=RuntimeError("Invalid OGG stream")),
            )
            corrupt = await corrupt_transcriber.transcribe(str(corrupt_file), cleanup=True)
            self.assertEqual(corrupt.text, "")
            self.assertIn("Invalid OGG stream", corrupt.error)
            self.assertFalse(corrupt_file.exists())


if __name__ == "__main__":
    unittest.main()
