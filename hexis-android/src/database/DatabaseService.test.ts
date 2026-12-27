/**
 * DatabaseService tests
 *
 * Runs the real schema and queries on an in-memory SQLite database.
 * Only the expo-sqlite native binding is replaced.
 */

import { dbService } from './DatabaseService';

jest.mock('expo-sqlite', () => {
  const { DatabaseSync } = require('node:sqlite');

  return {
    openDatabaseAsync: async () => {
      const db = new DatabaseSync(':memory:');

      return {
        execAsync: async (sql: string) => db.exec(sql),
        runAsync: async (sql: string, ...params: any[]) =>
          db.prepare(sql).run(...params),
        getAllAsync: async (sql: string, ...params: any[]) =>
          db.prepare(sql).all(...params),
        getFirstAsync: async (sql: string, ...params: any[]) =>
          db.prepare(sql).get(...params) ?? null,
        withTransactionAsync: async (callback: () => Promise<void>) => {
          db.exec('BEGIN');
          try {
            await callback();
            db.exec('COMMIT');
          } catch (error) {
            db.exec('ROLLBACK');
            throw error;
          }
        },
        closeAsync: async () => db.close(),
      };
    },
  };
});

const DAY = '2026-12-27';

const newBlock = (slotIndex = 0, taskId: string | null = null) => ({
  task_id: taskId,
  logical_day: DAY,
  slot_index: slotIndex,
  duration_ms: 30 * 60 * 1000,
});

const outbox = async () =>
  (await dbService.getUnsyncedOutboxEvents(100)).map((event) => ({
    type: event.event_type,
    payload: JSON.parse(event.payload),
  }));

describe('DatabaseService', () => {
  beforeEach(async () => {
    await dbService.initialize();
  });

  afterEach(async () => {
    await dbService.close();
  });

  it('creates, updates and deletes tasks', async () => {
    const task = await dbService.createTask('Write tests');
    expect(await dbService.getTaskById(task.id)).toMatchObject({
      title: 'Write tests',
      status: 'PENDING',
    });

    await dbService.updateTask(task.id, { status: 'DONE' });
    expect((await dbService.getTaskById(task.id))?.status).toBe('DONE');

    await dbService.deleteTask(task.id);
    expect(await dbService.getTaskById(task.id)).toBeNull();
  });

  it('writes an outbox event for every block change', async () => {
    const task = await dbService.createTask('Deep work');
    const block = await dbService.createBlock(newBlock(3, task.id));
    await dbService.updateBlock(block.id, { slot_index: 4 });
    await dbService.deleteBlock(block.id);

    expect(await dbService.getBlocksByDay(DAY)).toEqual([]);

    const events = await outbox();
    expect(events.map((event) => event.type).sort()).toEqual([
      'BLOCK_CREATED',
      'BLOCK_DELETED',
      'BLOCK_UPDATED',
    ]);
    expect(
      events.find((event) => event.type === 'BLOCK_UPDATED')?.payload,
    ).toMatchObject({ id: block.id, task_title: 'Deep work', slot_index: 4 });
  });

  it('does not save a block when its outbox event cannot be written', async () => {
    await dbService.getConnection().execAsync(`
      CREATE TRIGGER reject_outbox BEFORE INSERT ON outbox_events
      BEGIN SELECT RAISE(ABORT, 'outbox unavailable'); END;
    `);

    await expect(dbService.createBlock(newBlock())).rejects.toThrow(
      'outbox unavailable',
    );
    expect(await dbService.getBlocksByDay(DAY)).toEqual([]);
  });

  it('rejects two blocks in the same slot without queuing an event', async () => {
    await dbService.createBlock(newBlock(5));

    await expect(dbService.createBlock(newBlock(5))).rejects.toThrow();
    expect(await outbox()).toHaveLength(1);
  });

  it('keeps the block when its task is deleted', async () => {
    const task = await dbService.createTask('Temporary');
    const block = await dbService.createBlock(newBlock(1, task.id));

    await dbService.deleteTask(task.id);

    expect(await dbService.getBlockAtSlot(DAY, 1)).toMatchObject({
      id: block.id,
      task_id: null,
    });
  });

  it('cleans up only old events that were already synced', async () => {
    const synced = await dbService.createOutboxEvent('TIMER_STARTED', {});
    const pending = await dbService.createOutboxEvent('TIMER_FOCUS_END', {});
    await dbService.markEventSynced(synced.id);

    await dbService.cleanupSyncedEvents(Date.now() + 1);

    const rows = await dbService
      .getConnection()
      .getAllAsync<{ id: string }>('SELECT id FROM outbox_events');
    expect(rows.map((row) => row.id)).toEqual([pending.id]);
  });

  it('rolls back a failed transaction', async () => {
    await expect(
      dbService.runTransaction(async () => {
        await dbService.createTask('Rolled back');
        throw new Error('Simulated error');
      }),
    ).rejects.toThrow('Simulated error');

    expect(await dbService.getTasks()).toEqual([]);
  });
});
