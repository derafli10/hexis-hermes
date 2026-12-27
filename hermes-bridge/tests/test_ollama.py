import json
import unittest

import httpx

from app.services.ollama_client import FALLBACK_OFFLINE_RESPONSE, OllamaClient


class OllamaClientTests(unittest.IsolatedAsyncioTestCase):
    async def test_health_check_true_and_false(self) -> None:
        ok_transport = httpx.MockTransport(
            lambda request: httpx.Response(200, json={"data": [{"id": "gemma4-64k:latest"}]})
        )
        client = OllamaClient(base_url="http://localhost:11434/v1", transport=ok_transport)
        self.assertTrue(await client.health_check())

        fail_transport = httpx.MockTransport(
            lambda request: (_ for _ in ()).throw(httpx.ConnectError("Connection refused"))
        )
        offline_client = OllamaClient(base_url="http://localhost:11434/v1", transport=fail_transport)
        self.assertFalse(await offline_client.health_check())

    async def test_generate_ai_response_success(self) -> None:
        captured: dict = {}

        def handler(request: httpx.Request) -> httpx.Response:
            captured["url"] = str(request.url)
            captured["auth"] = request.headers.get("Authorization")
            captured["content_type"] = request.headers.get("Content-Type")
            captured["body"] = json.loads(request.content.decode())
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "content": "Bagus! Skema database sudah selesai, siap lanjut ke endpoint berikutnya.",
                            }
                        }
                    ]
                },
            )

        client = OllamaClient(
            base_url="http://localhost:11434/v1",
            model="gemma4-64k:latest",
            api_key="test-bearer-key",
            transport=httpx.MockTransport(handler),
        )
        reply = await client.generate_ai_response(
            task_title="SQLite Schema",
            duration_minutes=23,
            user_text="Selesai buat 6 tabel dan 4 unit test lulus.",
            next_block={"task_title": "FastAPI Routes", "block_type": "DEEP_LAB", "duration_ms": 3_600_000},
        )
        self.assertIn("Bagus!", reply)
        self.assertEqual(captured["url"], "http://localhost:11434/v1/chat/completions")
        self.assertEqual(captured["auth"], "Bearer test-bearer-key")
        self.assertEqual(captured["content_type"], "application/json")
        self.assertEqual(captured["body"]["model"], "gemma4-64k:latest")
        self.assertEqual(captured["body"]["max_tokens"], 250)
        self.assertIn("FastAPI Routes", captured["body"]["messages"][1]["content"])

    async def test_generate_ai_response_offline_fallback(self) -> None:
        timeout_transport = httpx.MockTransport(
            lambda request: (_ for _ in ()).throw(httpx.ReadTimeout("Timed out"))
        )
        client = OllamaClient(
            base_url="http://localhost:11434/v1",
            transport=timeout_transport,
        )
        reply = await client.generate_ai_response(
            task_title="Focus",
            duration_minutes=23,
            user_text="Done",
        )
        self.assertEqual(reply, FALLBACK_OFFLINE_RESPONSE)


if __name__ == "__main__":
    unittest.main()
