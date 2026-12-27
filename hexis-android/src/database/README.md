# Database Module

SQLite database layer for Hexis Android client.

## Overview

This module provides the complete database schema and service layer for the Hexis application, including:

- **Tasks**: User tasks that can be assigned to schedule blocks
- **Schedule Blocks**: Time blocks in the 48-slot timeline (Logical Day)
- **Outbox Events**: Event queue for reliable synchronization with the Windows bridge

## Architecture

```
┌─────────────────────────────────────┐
│         DatabaseService             │
│   (Singleton, Transaction Support)  │
└─────────────────────────────────────┘
              │
              ▼
┌─────────────────────────────────────┐
│         expo-sqlite (v58)           │
│         hexis.db (SQLite)           │
└─────────────────────────────────────┘
```

## Files

- **schema.ts**: SQL CREATE TABLE statements and indices
- **DatabaseService.ts**: Service wrapper with CRUD operations
- **index.ts**: Module exports
- **DatabaseService.test.ts**: Jest tests on an in-memory SQLite database

## Usage

### Initialize Database

```typescript
import { dbService } from '@/database';

// Initialize once at app startup
await dbService.initialize();
```

### Task Operations

```typescript
// Create a task
const task = await dbService.createTask('Deep Work Session', 'PENDING');

// Get all tasks
const tasks = await dbService.getTasks();

// Update task status
await dbService.updateTask(task.id, { status: 'DONE' });

// Get task by ID
const task = await dbService.getTaskById('task-uuid');

// Delete task
await dbService.deleteTask('task-uuid');
```

### Schedule Block Operations

```typescript
// Create a schedule block
const block = await dbService.createBlock({
  task_id: 'task-uuid',
  logical_day: '2025-01-15',
  slot_index: 0,
  duration_ms: 3600000, // 60 minutes
});

// Get blocks for a specific day
const blocks = await dbService.getBlocksByDay('2025-01-15');

// Get block at specific slot
const block = await dbService.getBlockAtSlot('2025-01-15', 0);

// Update block
await dbService.updateBlock(block.id, { duration_ms: 7200000 });

// Delete block
await dbService.deleteBlock('block-uuid');

// Delete all blocks for a day
await dbService.deleteBlocksByDay('2025-01-15');
```

### Outbox Event Operations

```typescript
// Create outbox event
const event = await dbService.createOutboxEvent('BLOCK_CREATED', {
  blockId: 'block-uuid',
  logicalDay: '2025-01-15',
});

// Get unsynced events (for sync service)
const events = await dbService.getUnsyncedOutboxEvents(10);

// Mark event as synced
await dbService.markEventSynced('event-uuid');

// Cleanup old synced events
await dbService.cleanupSyncedEvents();
```

### Transactions

```typescript
// Run operations in a transaction
await dbService.runTransaction(async () => {
  const task = await dbService.createTask('Task 1');
  await dbService.createBlock({
    task_id: task.id,
    logical_day: '2025-01-15',
    slot_index: 0,
    duration_ms: 3600000,
  });
  // If any operation fails, entire transaction rolls back
});
```

## Schema

### tasks

| Column     | Type    | Constraints          |
|------------|---------|---------------------|
| id         | TEXT    | PRIMARY KEY         |
| title      | TEXT    | NOT NULL            |
| status     | TEXT    | CHECK IN ('PENDING', 'DONE') |
| created_at | INTEGER | NOT NULL (Unix ms)  |
| updated_at | INTEGER | NOT NULL (Unix ms)  |

### schedule_blocks

| Column      | Type    | Constraints                    |
|-------------|---------|-------------------------------|
| id          | TEXT    | PRIMARY KEY                   |
| task_id     | TEXT    | FK → tasks(id) ON DELETE SET NULL |
| logical_day | TEXT    | NOT NULL (YYYY-MM-DD)        |
| slot_index  | INTEGER | NOT NULL, CHECK 0-47         |
| duration_ms | INTEGER | NOT NULL, CHECK > 0          |
| created_at  | INTEGER | NOT NULL (Unix ms)           |
| updated_at  | INTEGER | NOT NULL (Unix ms)           |

**Constraints:**
- UNIQUE(logical_day, slot_index) - one block per slot per day

### outbox_events

| Column     | Type    | Constraints             |
|------------|---------|------------------------|
| id         | TEXT    | PRIMARY KEY            |
| event_type | TEXT    | NOT NULL               |
| payload    | TEXT    | NOT NULL (JSON string) |
| created_at | INTEGER | NOT NULL (Unix ms)     |
| synced_at  | INTEGER | NULL (Unix ms)         |

## Design References

- **Requirements**: FR-1 (Timeline Management), FR-11 (Day Plan Creation), NFR-Reliability
- **Design**: Data Models §4 (Android SQLite Schema), Components §12.1 (DatabaseService interface)

## Testing

Run from `hexis-android`. The tests use Node's built-in `node:sqlite` and never touch app data:

```powershell
npx jest DatabaseService
```

## Notes

- All timestamps are stored as Unix milliseconds (INTEGER)
- UUIDs are generated using `uuid` package (v4)
- Foreign keys are enforced (PRAGMA foreign_keys = ON)
- WAL journal mode is enabled for better concurrency
- All queries use parameter binding to prevent SQL injection
