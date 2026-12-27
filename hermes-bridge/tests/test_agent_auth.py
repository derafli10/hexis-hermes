
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException

from app.routes.agent_auth import verify_hexis_agent_token


class HexisAgentAuthTests(unittest.IsolatedAsyncioTestCase):

    async def test_valid_token(self) -> None:
        token = "a" * 64

        with patch(
            "app.routes.agent_auth.settings",
            SimpleNamespace(hexis_agent_token=token),
        ):
            result = await verify_hexis_agent_token(token)

        self.assertEqual(result, token)

    async def test_missing_token(self) -> None:
        with patch(
            "app.routes.agent_auth.settings",
            SimpleNamespace(hexis_agent_token="a" * 64),
        ):
            with self.assertRaises(HTTPException) as ctx:
                await verify_hexis_agent_token(None)

        self.assertEqual(ctx.exception.status_code, 401)

    async def test_invalid_token(self) -> None:
        with patch(
            "app.routes.agent_auth.settings",
            SimpleNamespace(hexis_agent_token="a" * 64),
        ):
            with self.assertRaises(HTTPException) as ctx:
                await verify_hexis_agent_token("b" * 64)

        self.assertEqual(ctx.exception.status_code, 401)

    async def test_missing_server_configuration(self) -> None:
        with patch(
            "app.routes.agent_auth.settings",
            SimpleNamespace(hexis_agent_token=""),
        ):
            with self.assertRaises(HTTPException) as ctx:
                await verify_hexis_agent_token("a" * 64)

        self.assertEqual(ctx.exception.status_code, 503)


if __name__ == "__main__":
    unittest.main()
