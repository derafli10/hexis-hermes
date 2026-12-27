/**
 * DatabaseService - SQLite database service wrapper with transaction support
 * 
 * Provides CRUD operations for tasks, schedule blocks, and outbox events.
 * All operations use proper parameter binding to prevent SQL injection.
 * 
 * Requirements: FR-11, NFR-Reliability
 * Design: Components §12.1 (DatabaseService interface)
 */

import * as SQLite from 'expo-sqlite';
import { v4 as uuidv4 } from 'uuid';
import { SCHEMA_STATEMENTS } from './schema';

/**
 * Task entity type
 */
export interface Task {
  id: string;
  title: string;
  status: 'PENDING' | 'DONE';
  created_at: number;
  updated_at: number;
}

export type BlockType = 'LOCK_IN' | 'DEEP_LAB' | 'LIFE';

/**
 * Schedule block entity type
 */
export interface ScheduleBlock {
  id: string;
  task_id: string | null;
  block_type: BlockType;
  logical_day: string;
  slot_index: number;
  duration_ms: number;
  created_at: number;
  updated_at: number;
}

/**
 * Outbox event entity type
 */
export interface OutboxEvent {
  id: string;
  event_type: string;
  payload: string;
  created_at: number;
  synced_at: number | null;
}

/**
 * DatabaseService class
 * Singleton service for all database operations
 */
export class DatabaseService {
  private db: SQLite.SQLiteDatabase | null = null;
  private initializing: Promise<void> | null = null;
  private scheduleListeners = new Set<() => void>();
  private static instance: DatabaseService | null = null;

  private constructor() {}

  /**
   * Get singleton instance
   */
  static getInstance(): DatabaseService {
    if (!DatabaseService.instance) {
      DatabaseService.instance = new DatabaseService();
    }
    return DatabaseService.instance;
  }

  /**
   * Initialize the database and create tables
   * Safe to call more than once, also while an earlier call is still running
   */
  async initialize(): Promise<void> {
    if (this.db) {
      return; // Already initialized
    }

    this.initializing ??= this.open().finally(() => {
      this.initializing = null;
    });
    await this.initializing;
  }

  private async open(): Promise<void> {
    const db = await SQLite.openDatabaseAsync('hexis.db');

    // Execute all schema statements
    for (const statement of SCHEMA_STATEMENTS) {
      await db.execAsync(statement);
    }

    // Enable WAL mode for better performance
    await db.execAsync('PRAGMA journal_mode = WAL');
    
    // Enable foreign keys
    await db.execAsync('PRAGMA foreign_keys = ON');

    // Safe migration: ensure block_type column exists on schedule_blocks
    const columns = await db.getAllAsync<{ name: string }>(
      'PRAGMA table_info(schedule_blocks)'
    );
    const hasBlockType = columns.some((col) => col.name === 'block_type');
    if (!hasBlockType) {
      await db.execAsync(
        "ALTER TABLE schedule_blocks ADD COLUMN block_type TEXT NOT NULL DEFAULT 'LOCK_IN'"
      );
    }

    // Only now is the database ready for other callers.
    this.db = db;
  }

  /**
   * Expose underlying database connection for atomic multi-step operations
   */
  getConnection(): SQLite.SQLiteDatabase {
    return this.getDb();
  }

  /**
   * Check whether the SQLite database has been initialized
   */
  isInitialized(): boolean {
    return this.db !== null;
  }

  /**
   * Get the database instance
   * Throws if not initialized
   */
  private getDb(): SQLite.SQLiteDatabase {
    if (!this.db) {
      throw new Error('Database not initialized. Call initialize() first.');
    }
    return this.db;
  }

  /**
   * Run a transaction with automatic rollback on error
   * @param callback Transaction callback function that performs operations
   */
  async runTransaction(callback: () => Promise<void>): Promise<void> {
    const db = this.getDb();
    await db.withTransactionAsync(callback);
  }

  /** Be told after blocks, or tasks shown in them, have changed. */
  onScheduleChange(listener: () => void): () => void {
    this.scheduleListeners.add(listener);
    return () => {
      this.scheduleListeners.delete(listener);
    };
  }

  /** Call after changing blocks or tasks with SQL outside this class. */
  notifyScheduleChanged(): void {
    this.scheduleListeners.forEach((listener) => listener());
  }

  // ==================== Task CRUD Operations ====================

  /**
   * Create a new task
   * @param title Task title
   * @param status Task status (default: 'PENDING')
   * @returns Created task
   */
  async createTask(title: string, status: 'PENDING' | 'DONE' = 'PENDING'): Promise<Task> {
    const db = this.getDb();
    const now = Date.now();
    const task: Task = {
      id: uuidv4(),
      title,
      status,
      created_at: now,
      updated_at: now,
    };

    await db.runAsync(
      'INSERT INTO tasks (id, title, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      task.id,
      task.title,
      task.status,
      task.created_at,
      task.updated_at
    );

    return task;
  }

  /**
   * Update a task
   * @param id Task ID
   * @param updates Partial task updates
   */
  async updateTask(id: string, updates: Partial<Pick<Task, 'title' | 'status'>>): Promise<void> {
    const db = this.getDb();
    const now = Date.now();

    if (updates.title !== undefined && updates.status !== undefined) {
      await db.runAsync(
        'UPDATE tasks SET title = ?, status = ?, updated_at = ? WHERE id = ?',
        updates.title,
        updates.status,
        now,
        id
      );
    } else if (updates.title !== undefined) {
      await db.runAsync(
        'UPDATE tasks SET title = ?, updated_at = ? WHERE id = ?',
        updates.title,
        now,
        id
      );
    } else if (updates.status !== undefined) {
      await db.runAsync(
        'UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?',
        updates.status,
        now,
        id
      );
    }
    this.notifyScheduleChanged();
  }

  /**
   * Delete a task
   * @param id Task ID
   */
  async deleteTask(id: string): Promise<void> {
    const db = this.getDb();
    await db.runAsync('DELETE FROM tasks WHERE id = ?', id);
    this.notifyScheduleChanged();
  }

  /**
   * Get all tasks
   * @returns Array of tasks
   */
  async getTasks(): Promise<Task[]> {
    const db = this.getDb();
    return await db.getAllAsync<Task>('SELECT * FROM tasks ORDER BY created_at DESC');
  }

  /**
   * Get a task by ID
   * @param id Task ID
   * @returns Task or null if not found
   */
  async getTaskById(id: string): Promise<Task | null> {
    const db = this.getDb();
    return await db.getFirstAsync<Task>('SELECT * FROM tasks WHERE id = ?', id);
  }

  // ==================== Schedule Block CRUD Operations ====================

  private async insertOutboxEventTx(
    db: SQLite.SQLiteDatabase,
    eventType: string,
    payload: Record<string, unknown>
  ): Promise<OutboxEvent> {
    const now = Date.now();
    const event: OutboxEvent = {
      id: uuidv4(),
      event_type: eventType,
      payload: JSON.stringify(payload),
      created_at: now,
      synced_at: null,
    };

    await db.runAsync(
      'INSERT INTO outbox_events (id, event_type, payload, created_at, synced_at) VALUES (?, ?, ?, ?, ?)',
      event.id,
      event.event_type,
      event.payload,
      event.created_at,
      event.synced_at
    );

    return event;
  }

  /**
   * Create a new schedule block (with transactional BLOCK_CREATED outbox event)
   * @param block Schedule block data (without id, timestamps)
   * @returns Created schedule block
   */
  async createBlock(
    block: Omit<ScheduleBlock, 'id' | 'created_at' | 'updated_at' | 'block_type'> & {
      block_type?: BlockType;
    }
  ): Promise<ScheduleBlock> {
    const db = this.getDb();
    const now = Date.now();
    const newBlock: ScheduleBlock = {
      id: uuidv4(),
      ...block,
      block_type: block.block_type ?? 'LOCK_IN',
      created_at: now,
      updated_at: now,
    };

    await db.withTransactionAsync(async () => {
      await db.runAsync(
        'INSERT INTO schedule_blocks (id, task_id, block_type, logical_day, slot_index, duration_ms, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        newBlock.id,
        newBlock.task_id,
        newBlock.block_type,
        newBlock.logical_day,
        newBlock.slot_index,
        newBlock.duration_ms,
        newBlock.created_at,
        newBlock.updated_at
      );

      let taskTitle = 'Untitled';
      if (newBlock.task_id) {
        const taskRow = await db.getFirstAsync<{ title: string }>(
          'SELECT title FROM tasks WHERE id = ?',
          newBlock.task_id
        );
        if (taskRow?.title) {
          taskTitle = taskRow.title;
        }
      }

      await this.insertOutboxEventTx(db, 'BLOCK_CREATED', {
        id: newBlock.id,
        task_id: newBlock.task_id,
        task_title: taskTitle,
        block_type: newBlock.block_type,
        logical_day: newBlock.logical_day,
        slot_index: newBlock.slot_index,
        duration_ms: newBlock.duration_ms,
        created_at: newBlock.created_at,
        updated_at: newBlock.updated_at,
      });
    });

    this.notifyScheduleChanged();
    return newBlock;
  }

  /**
   * Update a schedule block (with transactional BLOCK_UPDATED outbox event)
   * @param id Block ID
   * @param updates Partial block updates
   */
  async updateBlock(
    id: string,
    updates: Partial<Pick<ScheduleBlock, 'task_id' | 'block_type' | 'slot_index' | 'duration_ms'>>
  ): Promise<void> {
    const db = this.getDb();
    const now = Date.now();

    // Build dynamic update query based on provided fields
    const fields: string[] = [];
    const values: any[] = [];

    if (updates.task_id !== undefined) {
      fields.push('task_id = ?');
      values.push(updates.task_id);
    }
    if (updates.block_type !== undefined) {
      fields.push('block_type = ?');
      values.push(updates.block_type);
    }
    if (updates.slot_index !== undefined) {
      fields.push('slot_index = ?');
      values.push(updates.slot_index);
    }
    if (updates.duration_ms !== undefined) {
      fields.push('duration_ms = ?');
      values.push(updates.duration_ms);
    }

    if (fields.length === 0) {
      return; // Nothing to update
    }

    fields.push('updated_at = ?');
    values.push(now);
    values.push(id);

    const query = `UPDATE schedule_blocks SET ${fields.join(', ')} WHERE id = ?`;

    await db.withTransactionAsync(async () => {
      await db.runAsync(query, ...values);

      const updated = await db.getFirstAsync<ScheduleBlock & { task_title?: string | null }>(
        `SELECT b.*, t.title AS task_title
         FROM schedule_blocks b
         LEFT JOIN tasks t ON b.task_id = t.id
         WHERE b.id = ?`,
        id
      );

      if (updated) {
        await this.insertOutboxEventTx(db, 'BLOCK_UPDATED', {
          id: updated.id,
          task_id: updated.task_id,
          task_title: updated.task_title ?? 'Untitled',
          block_type: updated.block_type ?? 'LOCK_IN',
          logical_day: updated.logical_day,
          slot_index: updated.slot_index,
          duration_ms: updated.duration_ms,
          created_at: updated.created_at,
          updated_at: updated.updated_at,
        });
      }
    });
    this.notifyScheduleChanged();
  }

  /**
   * Delete a schedule block (with transactional BLOCK_DELETED outbox event)
   * @param id Block ID
   */
  async deleteBlock(id: string): Promise<void> {
    const db = this.getDb();
    await db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM schedule_blocks WHERE id = ?', id);
      await this.insertOutboxEventTx(db, 'BLOCK_DELETED', { id });
    });
    this.notifyScheduleChanged();
  }

  /**
   * Get all blocks for a specific logical day
   * @param logicalDay Logical day string (YYYY-MM-DD)
   * @returns Array of schedule blocks ordered by slot_index
   */
  async getBlocksByDay(logicalDay: string): Promise<ScheduleBlock[]> {
    const db = this.getDb();
    return await db.getAllAsync<ScheduleBlock>(
      'SELECT * FROM schedule_blocks WHERE logical_day = ? ORDER BY slot_index ASC',
      logicalDay
    );
  }

  /**
   * Get focus blocks whose task is not done, from one logical day to another
   */
  async getOpenFocusBlocks(
    fromDay: string,
    toDay: string
  ): Promise<(ScheduleBlock & { task_title: string | null })[]> {
    const db = this.getDb();
    return await db.getAllAsync<ScheduleBlock & { task_title: string | null }>(
      `SELECT b.*, t.title AS task_title
       FROM schedule_blocks b
       LEFT JOIN tasks t ON b.task_id = t.id
       WHERE b.logical_day BETWEEN ? AND ?
         AND b.block_type != 'LIFE'
         AND COALESCE(t.status, 'PENDING') != 'DONE'
       ORDER BY b.logical_day, b.slot_index`,
      fromDay,
      toDay
    );
  }

  /**
   * Get a block at a specific slot
   * @param logicalDay Logical day string (YYYY-MM-DD)
   * @param slotIndex Slot index (0-47)
   * @returns Schedule block or null if not found
   */
  async getBlockAtSlot(logicalDay: string, slotIndex: number): Promise<ScheduleBlock | null> {
    const db = this.getDb();
    return await db.getFirstAsync<ScheduleBlock>(
      'SELECT * FROM schedule_blocks WHERE logical_day = ? AND slot_index = ?',
      logicalDay,
      slotIndex
    );
  }

  /**
   * Delete all blocks for a specific logical day
   * @param logicalDay Logical day string (YYYY-MM-DD)
   */
  async deleteBlocksByDay(logicalDay: string): Promise<void> {
    const db = this.getDb();
    await db.runAsync('DELETE FROM schedule_blocks WHERE logical_day = ?', logicalDay);
    this.notifyScheduleChanged();
  }

  // ==================== Outbox Event Operations ====================

  /**
   * Create a new outbox event
   * @param eventType Event type identifier
   * @param payload Event payload object (will be JSON stringified)
   * @param id Pass a fixed ID for an event that must be stored only once
   * @returns Created outbox event
   */
  async createOutboxEvent(
    eventType: string,
    payload: any,
    id: string = uuidv4()
  ): Promise<OutboxEvent> {
    const db = this.getDb();
    const now = Date.now();
    const event: OutboxEvent = {
      id,
      event_type: eventType,
      payload: JSON.stringify(payload),
      created_at: now,
      synced_at: null,
    };

    await db.runAsync(
      'INSERT INTO outbox_events (id, event_type, payload, created_at, synced_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
      event.id,
      event.event_type,
      event.payload,
      event.created_at,
      event.synced_at
    );

    return event;
  }

  /**
   * Get all unsynced outbox events
   * @param limit Maximum number of events to retrieve
   * @param excludeIds Events to leave out, such as those the bridge rejected
   * @returns Array of unsynced outbox events, oldest first
   */
  async getUnsyncedOutboxEvents(
    limit: number = 10,
    excludeIds: string[] = []
  ): Promise<OutboxEvent[]> {
    const db = this.getDb();
    // rowid keeps insertion order for events created in the same millisecond.
    return await db.getAllAsync<OutboxEvent>(
      `SELECT * FROM outbox_events
       WHERE synced_at IS NULL AND id NOT IN (${excludeIds.map(() => '?').join(', ')})
       ORDER BY created_at ASC, rowid ASC
       LIMIT ?`,
      ...excludeIds,
      limit
    );
  }

  /**
   * Count the unsynced events and find when the oldest was created
   * @param excludeIds Events to leave out, such as those the bridge rejected
   */
  async getOutboxBacklog(
    excludeIds: string[] = []
  ): Promise<{ count: number; oldestCreatedAt: number | null }> {
    const db = this.getDb();
    const row = await db.getFirstAsync<{ count: number; oldest: number | null }>(
      `SELECT COUNT(*) AS count, MIN(created_at) AS oldest FROM outbox_events
       WHERE synced_at IS NULL AND id NOT IN (${excludeIds.map(() => '?').join(', ')})`,
      ...excludeIds
    );
    return { count: row?.count ?? 0, oldestCreatedAt: row?.oldest ?? null };
  }

  /**
   * Mark an outbox event as synced
   * @param id Event ID
   */
  async markEventSynced(id: string): Promise<void> {
    const db = this.getDb();
    const now = Date.now();
    await db.runAsync('UPDATE outbox_events SET synced_at = ? WHERE id = ?', now, id);
  }

  /**
   * Delete synced outbox events older than a certain timestamp
   * @param olderThan Timestamp threshold (default: 7 days ago)
   */
  async cleanupSyncedEvents(olderThan?: number): Promise<void> {
    const db = this.getDb();
    const threshold = olderThan ?? Date.now() - 7 * 24 * 60 * 60 * 1000; // 7 days
    await db.runAsync(
      'DELETE FROM outbox_events WHERE synced_at IS NOT NULL AND synced_at < ?',
      threshold
    );
  }

  // ==================== App State Key-Value Operations ====================

  async getAppState(key: string): Promise<string | null> {
    const db = this.getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_state WHERE key = ?',
      key
    );
    return row?.value ?? null;
  }

  async setAppState(key: string, value: string): Promise<void> {
    const db = this.getDb();
    const now = Date.now();
    await db.runAsync(
      `INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      key,
      value,
      now
    );
  }

  /**
   * Close the database connection
   */
  async close(): Promise<void> {
    if (this.db) {
      await this.db.closeAsync();
      this.db = null;
    }
  }
}

/**
 * Export singleton instance for convenience
 */
export const dbService = DatabaseService.getInstance();
