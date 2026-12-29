"""The endpoint that run-fastapi.ps1 polls to see whether the bridge still works."""

import logging

from fastapi.testclient import TestClient

from app.main import create_app


def _access_record(path: str) -> logging.LogRecord:
    return logging.LogRecord(
        "uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:1", "GET", path, "1.1", 200), None,
    )


def test_alive_answers_without_checking_other_services() -> None:
    # Not a context manager: startup would connect to Telegram.
    response = TestClient(create_app()).get("/api/alive")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_only_the_polling_is_left_out_of_the_access_log() -> None:
    create_app()
    access_log = logging.getLogger("uvicorn.access")

    assert not access_log.filter(_access_record("/api/alive"))
    assert access_log.filter(_access_record("/api/health"))
    assert access_log.filter(_access_record("/api/events"))
