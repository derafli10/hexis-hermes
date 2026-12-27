"""Async SQLite connection and initialization helpers."""

from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

import aiosqlite

from app.config import settings
from app.database.schema import (
    CREATE_INDICES_SQL,
    CREATE_TABLES_SQL,
    PRAGMA_STATEMENTS,
)


def resolve_db_path(db_path: str | None = None) -> Path:
    raw = db_path or settings.database_path
    path = Path(raw)
    if not path.is_absolute():
        base_dir = Path(__file__).resolve().parent.parent.parent
        path = base_dir / path
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


@asynccontextmanager
async def get_connection(db_path: str | None = None) -> AsyncIterator[aiosqlite.Connection]:
    """Yield an aiosqlite connection with WAL/foreign-keys pragmas and Row factory."""
    resolved = resolve_db_path(db_path)
    conn = await aiosqlite.connect(str(resolved))
    conn.row_factory = aiosqlite.Row
    try:
        for pragma in PRAGMA_STATEMENTS:
            await conn.execute(pragma)
        yield conn
    finally:
        await conn.close()


async def init_database(db_path: str | None = None) -> Path:
    """Initialize SQLite database tables, indices, and WAL mode."""
    resolved = resolve_db_path(db_path)
    async with get_connection(str(resolved)) as conn:
        for stmt in CREATE_TABLES_SQL:
            await conn.execute(stmt)
        for stmt in CREATE_INDICES_SQL:
            await conn.execute(stmt)
        await conn.commit()
    return resolved
