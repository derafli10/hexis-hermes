/**
 * SQLite Database Schema for Hexis Android Client
 * 
 * This module defines the database schema with CREATE TABLE statements
 * for tasks, schedule blocks, and outbox events.
 * 
 * Requirements: FR-1, FR-11, NFR-Reliability
 * Design: Data Models §4 (Android SQLite Schema)
 */

/**
 * Tasks table: Stores user tasks that can be assigned to schedule blocks
 * 
 * Fields:
 * - id: UUID (TEXT) primary key
 * - title: Task description (TEXT, NOT NULL)
 * - status: Task status CHECK constraint ('PENDING' | 'DONE')
 * - created_at: Unix timestamp in milliseconds (INTEGER)
 * - updated_at: Unix timestamp in milliseconds (INTEGER)
 */
export const CREATE_TASKS_TABLE = `
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('PENDING', 'DONE')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
`;

/**
 * Schedule blocks table: Stores time blocks in the 48-slot timeline
 * 
 * Fields:
 * - id: UUID (TEXT) primary key
 * - task_id: Foreign key to tasks.id (TEXT, nullable)
 * - logical_day: Date string 'YYYY-MM-DD' (TEXT, NOT NULL)
 * - slot_index: 0-47 index in 48-slot timeline (INTEGER, CHECK constraint)
 * - duration_ms: Block duration in milliseconds (INTEGER, > 0)
 * - created_at: Unix timestamp in milliseconds (INTEGER)
 * - updated_at: Unix timestamp in milliseconds (INTEGER)
 * 
 * Constraints:
 * - UNIQUE(logical_day, slot_index): One block per slot per day
 * - FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE SET NULL
 */
export const CREATE_SCHEDULE_BLOCKS_TABLE = `
  CREATE TABLE IF NOT EXISTS schedule_blocks (
    id TEXT PRIMARY KEY,
    task_id TEXT,
    block_type TEXT NOT NULL DEFAULT 'LOCK_IN' CHECK(block_type IN ('LOCK_IN', 'DEEP_LAB', 'LIFE')),
    logical_day TEXT NOT NULL,
    slot_index INTEGER NOT NULL CHECK(slot_index >= 0 AND slot_index < 48),
    duration_ms INTEGER NOT NULL CHECK(duration_ms > 0),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL,
    UNIQUE(logical_day, slot_index)
  );
`;

/**
 * Outbox events table: Implements the outbox pattern for reliable event delivery
 * 
 * Fields:
 * - id: UUID (TEXT) primary key
 * - event_type: Event type identifier (TEXT, NOT NULL)
 * - payload: JSON string containing event data (TEXT, NOT NULL)
 * - created_at: Unix timestamp in milliseconds (INTEGER)
 * - synced_at: Unix timestamp when synced to laptop (INTEGER, nullable)
 * 
 * Purpose: Queue events for synchronization with Windows bridge service
 */
export const CREATE_OUTBOX_EVENTS_TABLE = `
  CREATE TABLE IF NOT EXISTS outbox_events (
    id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    synced_at INTEGER
  );
`;

export const CREATE_APP_STATE_TABLE = `
  CREATE TABLE IF NOT EXISTS app_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`;

/**
 * Index for querying unsynced outbox events efficiently
 */
export const CREATE_OUTBOX_SYNCED_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_outbox_synced 
  ON outbox_events(synced_at) 
  WHERE synced_at IS NULL;
`;

/**
 * Index for querying schedule blocks by logical day
 */
export const CREATE_SCHEDULE_BLOCKS_DAY_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_schedule_blocks_day 
  ON schedule_blocks(logical_day);
`;

/**
 * Index for querying schedule blocks by logical day and slot index
 */
export const CREATE_SCHEDULE_BLOCKS_DAY_SLOT_INDEX = `
  CREATE INDEX IF NOT EXISTS idx_schedule_blocks_day_slot 
  ON schedule_blocks(logical_day, slot_index);
`;

/**
 * All schema statements in execution order
 */
export const SCHEMA_STATEMENTS = [
  CREATE_TASKS_TABLE,
  CREATE_SCHEDULE_BLOCKS_TABLE,
  CREATE_OUTBOX_EVENTS_TABLE,
  CREATE_APP_STATE_TABLE,
  CREATE_OUTBOX_SYNCED_INDEX,
  CREATE_SCHEDULE_BLOCKS_DAY_INDEX,
  CREATE_SCHEDULE_BLOCKS_DAY_SLOT_INDEX,
] as const;
