"""SQLite schema definitions for the Windows Hermes bridge (hermes.db)."""

PRAGMA_STATEMENTS: tuple[str, ...] = (
    "PRAGMA journal_mode = WAL;",
    "PRAGMA foreign_keys = ON;",
    "PRAGMA busy_timeout = 5000;",
)

CREATE_TABLES_SQL: tuple[str, ...] = (
    """
    CREATE TABLE IF NOT EXISTS schedule_blocks (
        id TEXT PRIMARY KEY,
        task_id TEXT,
        task_title TEXT NOT NULL,
        block_type TEXT NOT NULL DEFAULT 'LOCK_IN'
            CHECK(block_type IN ('LOCK_IN', 'DEEP_LAB', 'LIFE')),
        logical_day TEXT NOT NULL,
        slot_index INTEGER NOT NULL
            CHECK(slot_index >= 0 AND slot_index <= 47),
        duration_ms INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(logical_day, slot_index)
    );
    """,
    """
    CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        block_id TEXT NOT NULL,
        task_title TEXT NOT NULL,
        block_type TEXT NOT NULL DEFAULT 'LOCK_IN'
            CHECK(block_type IN ('LOCK_IN', 'DEEP_LAB', 'LIFE')),
        logical_day TEXT NOT NULL,
        slot_index INTEGER NOT NULL
            CHECK(slot_index >= 0 AND slot_index <= 47),
        planned_duration_ms INTEGER NOT NULL,
        state TEXT NOT NULL
            CHECK(state IN ('PLANNED', 'RUNNING_FOCUS', 'RUNNING_BREAK', 'IDLE', 'COMPLETED', 'INTERRUPTED')),
        actual_start_ms INTEGER,
        actual_end_ms INTEGER,
        actual_break_end_ms INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    );
    """,
    """
    CREATE TABLE IF NOT EXISTS blocks_telemetry (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL UNIQUE,
        session_id TEXT,
        event_type TEXT NOT NULL,
        timestamp_ms INTEGER NOT NULL,
        metadata TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL
    );
    """,
    """
    CREATE TABLE IF NOT EXISTS pending_checkins (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        checkin_type TEXT NOT NULL
            CHECK(checkin_type IN ('FOCUS_END', 'BREAK_END', 'INTERRUPTED')),
        status TEXT NOT NULL DEFAULT 'PENDING'
            CHECK(status IN ('PENDING', 'SENT', 'ANSWERED', 'EXPIRED')),
        due_at_ms INTEGER NOT NULL,
        sent_at_ms INTEGER,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );
    """,
    """
    CREATE TABLE IF NOT EXISTS session_checkins (
        id TEXT PRIMARY KEY,
        pending_checkin_id TEXT,
        session_id TEXT NOT NULL,
        checkin_type TEXT NOT NULL,
        user_text TEXT,
        audio_path TEXT,
        transcript TEXT,
        ai_response TEXT,
        responded_at_ms INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (pending_checkin_id) REFERENCES pending_checkins(id) ON DELETE SET NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    );
    """,
    """
    CREATE TABLE IF NOT EXISTS daily_rollups (
        id TEXT PRIMARY KEY,
        logical_day TEXT NOT NULL UNIQUE,
        total_sessions INTEGER NOT NULL DEFAULT 0,
        completed_sessions INTEGER NOT NULL DEFAULT 0,
        quota_met INTEGER NOT NULL DEFAULT 0 CHECK(quota_met IN (0, 1)),
        streak_count INTEGER NOT NULL DEFAULT 0,
        total_planned_ms INTEGER NOT NULL DEFAULT 0,
        total_actual_ms INTEGER NOT NULL DEFAULT 0,
        rollup_json TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    );
    """,
    """
    CREATE TABLE IF NOT EXISTS journal_entries (
        id TEXT PRIMARY KEY,
        content TEXT NOT NULL
            CHECK(length(trim(content)) > 0),
        summary TEXT,
        occurred_at_ms INTEGER NOT NULL,
        recorded_at_ms INTEGER NOT NULL,
        logical_day TEXT NOT NULL,
        tags_json TEXT NOT NULL DEFAULT '[]',
        related_session_id TEXT,
        source TEXT NOT NULL DEFAULT 'telegram',

        FOREIGN KEY (related_session_id)
            REFERENCES sessions(id)
            ON DELETE SET NULL
    );
    """,
)

CREATE_INDICES_SQL: tuple[str, ...] = (
    "CREATE INDEX IF NOT EXISTS idx_schedule_blocks_logical_day ON schedule_blocks(logical_day, slot_index);",
    "CREATE INDEX IF NOT EXISTS idx_sessions_logical_day ON sessions(logical_day, slot_index);",
    "CREATE INDEX IF NOT EXISTS idx_blocks_telemetry_session_id ON blocks_telemetry(session_id);",
    "CREATE INDEX IF NOT EXISTS idx_blocks_telemetry_event_id ON blocks_telemetry(event_id);",
    "CREATE INDEX IF NOT EXISTS idx_pending_checkins_session_id ON pending_checkins(session_id);",
    "CREATE INDEX IF NOT EXISTS idx_pending_checkins_status ON pending_checkins(status);",
    "CREATE INDEX IF NOT EXISTS idx_session_checkins_session_id ON session_checkins(session_id);",
    "CREATE INDEX IF NOT EXISTS idx_daily_rollups_logical_day ON daily_rollups(logical_day);",
    "CREATE INDEX IF NOT EXISTS idx_journal_entries_logical_day ON journal_entries(logical_day, occurred_at_ms);",
    "CREATE INDEX IF NOT EXISTS idx_journal_entries_related_session_id ON journal_entries(related_session_id);",
)
