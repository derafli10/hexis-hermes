/**
 * Atomic schedule block operations: +1 shift with overflow guard & day duplication.
 *
 * Requirements: FR-1, FR-2, FR-11, NFR-Reliability
 * Design: Algorithms §8.4, §8.5, SQLite Transactions §9.1
 */

import { v4 as uuidv4 } from 'uuid';
import { BlockType, dbService, ScheduleBlock } from './DatabaseService';

const SLOT_DURATION_MS = 30 * 60 * 1000;
const MAX_SLOT_INDEX = 47;

export interface ShiftResult {
  shiftedCount: number;
  blocks: ScheduleBlock[];
}

export interface DuplicateDayResult {
  duplicatedCount: number;
  sourceLogicalDay: string | null;
  skipped: boolean;
  blocks: ScheduleBlock[];
}

export function calculateSlotSpan(durationMs: number): number {
  return Math.max(1, Math.ceil(durationMs / SLOT_DURATION_MS));
}

/**
 * Shift all blocks at or after startSlotIndex forward by shiftBy slots.
 * Rejects with an error (and rolls back) if any block would overflow slot 47.
 */
export async function shiftBlocksForward(
  logicalDay: string,
  startSlotIndex: number,
  shiftBy: number = 1
): Promise<ShiftResult> {
  if (shiftBy < 1) {
    throw new Error('shiftBy must be at least 1');
  }
  if (startSlotIndex < 0 || startSlotIndex > MAX_SLOT_INDEX) {
    throw new Error(`startSlotIndex must be between 0 and ${MAX_SLOT_INDEX}`);
  }

  const db = dbService.getConnection();
  const updatedBlocks: ScheduleBlock[] = [];

  await db.withTransactionAsync(async () => {
    const rows = await db.getAllAsync<ScheduleBlock & { task_title?: string | null }>(
      `SELECT b.*, t.title AS task_title
       FROM schedule_blocks b
       LEFT JOIN tasks t ON b.task_id = t.id
       WHERE b.logical_day = ? AND b.slot_index >= ?
       ORDER BY b.slot_index DESC`,
      logicalDay,
      startSlotIndex
    );

    if (rows.length === 0) {
      return;
    }

    for (const row of rows) {
      const span = calculateSlotSpan(row.duration_ms);
      const newEndSlot = row.slot_index + span - 1 + shiftBy;
      if (newEndSlot > MAX_SLOT_INDEX) {
        throw new Error(
          'Jadwal tidak bisa digeser (+1 slot) karena akan melewati batas slot terakhir (02:30 WIB).'
        );
      }
    }

    const now = Date.now();
    // Update in descending slot_index order to satisfy UNIQUE(logical_day, slot_index)
    for (const row of rows) {
      const nextSlot = row.slot_index + shiftBy;
      await db.runAsync(
        'UPDATE schedule_blocks SET slot_index = ?, updated_at = ? WHERE id = ?',
        nextSlot,
        now,
        row.id
      );

      const updated: ScheduleBlock = {
        id: row.id,
        task_id: row.task_id,
        block_type: (row.block_type ?? 'LOCK_IN') as BlockType,
        logical_day: row.logical_day,
        slot_index: nextSlot,
        duration_ms: row.duration_ms,
        created_at: row.created_at,
        updated_at: now,
      };
      updatedBlocks.push(updated);

      await db.runAsync(
        'INSERT INTO outbox_events (id, event_type, payload, created_at, synced_at) VALUES (?, ?, ?, ?, NULL)',
        uuidv4(),
        'BLOCK_UPDATED',
        JSON.stringify({
          id: updated.id,
          task_id: updated.task_id,
          task_title: row.task_title ?? 'Untitled',
          block_type: updated.block_type,
          logical_day: updated.logical_day,
          slot_index: updated.slot_index,
          duration_ms: updated.duration_ms,
          created_at: updated.created_at,
          updated_at: updated.updated_at,
        }),
        now
      );
    }
  });

  dbService.notifyScheduleChanged();

  return {
    shiftedCount: updatedBlocks.length,
    blocks: updatedBlocks,
  };
}

/**
 * Clone all schedule blocks from the most recent non-empty logical_day < targetLogicalDay
 * into targetLogicalDay, emitting BLOCK_CREATED outbox events.
 */
export async function duplicateLastNonEmptyDay(
  targetLogicalDay: string,
  options: { overwrite?: boolean } = {}
): Promise<DuplicateDayResult> {
  const db = dbService.getConnection();
  let sourceLogicalDay: string | null = null;
  let skipped = false;
  const clonedBlocks: ScheduleBlock[] = [];

  await db.withTransactionAsync(async () => {
    const existingTarget = await db.getAllAsync<{ id: string }>(
      'SELECT id FROM schedule_blocks WHERE logical_day = ?',
      targetLogicalDay
    );

    if (existingTarget.length > 0 && !options.overwrite) {
      skipped = true;
      return;
    }

    const latestSource = await db.getFirstAsync<{ logical_day: string }>(
      'SELECT logical_day FROM schedule_blocks WHERE logical_day < ? ORDER BY logical_day DESC LIMIT 1',
      targetLogicalDay
    );

    if (!latestSource) {
      return;
    }

    sourceLogicalDay = latestSource.logical_day;
    const now = Date.now();

    if (existingTarget.length > 0 && options.overwrite) {
      for (const existing of existingTarget) {
        await db.runAsync('DELETE FROM schedule_blocks WHERE id = ?', existing.id);
        await db.runAsync(
          'INSERT INTO outbox_events (id, event_type, payload, created_at, synced_at) VALUES (?, ?, ?, ?, NULL)',
          uuidv4(),
          'BLOCK_DELETED',
          JSON.stringify({ id: existing.id }),
          now
        );
      }
    }

    const sourceRows = await db.getAllAsync<ScheduleBlock & { task_title?: string | null }>(
      `SELECT b.*, t.title AS task_title
       FROM schedule_blocks b
       LEFT JOIN tasks t ON b.task_id = t.id
       WHERE b.logical_day = ?
       ORDER BY b.slot_index ASC`,
      sourceLogicalDay
    );

    for (const src of sourceRows) {
      const cloned: ScheduleBlock = {
        id: uuidv4(),
        task_id: src.task_id,
        block_type: (src.block_type ?? 'LOCK_IN') as BlockType,
        logical_day: targetLogicalDay,
        slot_index: src.slot_index,
        duration_ms: src.duration_ms,
        created_at: now,
        updated_at: now,
      };

      await db.runAsync(
        'INSERT INTO schedule_blocks (id, task_id, block_type, logical_day, slot_index, duration_ms, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        cloned.id,
        cloned.task_id,
        cloned.block_type,
        cloned.logical_day,
        cloned.slot_index,
        cloned.duration_ms,
        cloned.created_at,
        cloned.updated_at
      );
      clonedBlocks.push(cloned);

      await db.runAsync(
        'INSERT INTO outbox_events (id, event_type, payload, created_at, synced_at) VALUES (?, ?, ?, ?, NULL)',
        uuidv4(),
        'BLOCK_CREATED',
        JSON.stringify({
          id: cloned.id,
          task_id: cloned.task_id,
          task_title: src.task_title ?? 'Untitled',
          block_type: cloned.block_type,
          logical_day: cloned.logical_day,
          slot_index: cloned.slot_index,
          duration_ms: cloned.duration_ms,
          created_at: cloned.created_at,
          updated_at: cloned.updated_at,
        }),
        now
      );
    }
  });

  dbService.notifyScheduleChanged();

  return {
    duplicatedCount: clonedBlocks.length,
    sourceLogicalDay,
    skipped,
    blocks: clonedBlocks,
  };
}
