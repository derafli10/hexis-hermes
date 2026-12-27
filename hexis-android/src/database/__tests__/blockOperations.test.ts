import { dbService } from '../DatabaseService';
import { duplicateLastNonEmptyDay, shiftBlocksForward } from '../blockOperations';

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(),
}));

describe('blockOperations', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shifts blocks forward in descending slot order and emits BLOCK_UPDATED', async () => {
    const runCalls: Array<{ sql: string; params: unknown[] }> = [];
    const fakeDb = {
      withTransactionAsync: async (fn: () => Promise<void>) => fn(),
      getAllAsync: jest.fn().mockResolvedValue([
        {
          id: 'b2',
          task_id: 't2',
          task_title: 'Second',
          block_type: 'LOCK_IN',
          logical_day: '2026-12-12',
          slot_index: 12,
          duration_ms: 1_800_000,
          created_at: 100,
          updated_at: 100,
        },
        {
          id: 'b1',
          task_id: 't1',
          task_title: 'First',
          block_type: 'DEEP_LAB',
          logical_day: '2026-12-12',
          slot_index: 10,
          duration_ms: 3_600_000,
          created_at: 100,
          updated_at: 100,
        },
      ]),
      runAsync: jest.fn(async (sql: string, ...params: unknown[]) => {
        runCalls.push({ sql, params });
      }),
    };

    jest.spyOn(dbService, 'getConnection').mockReturnValue(fakeDb as never);

    const res = await shiftBlocksForward('2026-12-12', 10, 1);
    expect(res.shiftedCount).toBe(2);
    expect(res.blocks[0].slot_index).toBe(13);
    expect(res.blocks[1].slot_index).toBe(11);

    const updateCalls = runCalls.filter((c) => c.sql.startsWith('UPDATE schedule_blocks'));
    expect(updateCalls).toHaveLength(2);
    expect(updateCalls[0].params[2]).toBe('b2'); // descending order
    expect(updateCalls[1].params[2]).toBe('b1');

    const outboxCalls = runCalls.filter((c) => c.sql.includes('INSERT INTO outbox_events'));
    expect(outboxCalls).toHaveLength(2);
    expect(outboxCalls[0].params[1]).toBe('BLOCK_UPDATED');
  });

  it('rejects shift when a block would overflow slot 47', async () => {
    const runMock = jest.fn();
    const fakeDb = {
      withTransactionAsync: async (fn: () => Promise<void>) => fn(),
      getAllAsync: jest.fn().mockResolvedValue([
        {
          id: 'b46',
          task_id: null,
          block_type: 'DEEP_LAB',
          logical_day: '2026-12-12',
          slot_index: 46,
          duration_ms: 3_600_000, // spans 46..47
          created_at: 100,
          updated_at: 100,
        },
      ]),
      runAsync: runMock,
    };

    jest.spyOn(dbService, 'getConnection').mockReturnValue(fakeDb as never);

    await expect(shiftBlocksForward('2026-12-12', 46, 1)).rejects.toThrow(/batas slot terakhir/i);
    expect(runMock).not.toHaveBeenCalled();
  });

  it('duplicates the most recent non-empty day and emits BLOCK_CREATED events', async () => {
    const runCalls: Array<{ sql: string; params: unknown[] }> = [];
    const fakeDb = {
      withTransactionAsync: async (fn: () => Promise<void>) => fn(),
      getAllAsync: jest
        .fn()
        .mockResolvedValueOnce([]) // target has no blocks
        .mockResolvedValueOnce([
          {
            id: 'src-1',
            task_id: 't1',
            task_title: 'Morning Lock-In',
            block_type: 'LOCK_IN',
            logical_day: '2026-12-11',
            slot_index: 8,
            duration_ms: 1_800_000,
            created_at: 100,
            updated_at: 100,
          },
        ]),
      getFirstAsync: jest.fn().mockResolvedValue({ logical_day: '2026-12-11' }),
      runAsync: jest.fn(async (sql: string, ...params: unknown[]) => {
        runCalls.push({ sql, params });
      }),
    };

    jest.spyOn(dbService, 'getConnection').mockReturnValue(fakeDb as never);

    const res = await duplicateLastNonEmptyDay('2026-12-12');
    expect(res.skipped).toBe(false);
    expect(res.sourceLogicalDay).toBe('2026-12-11');
    expect(res.duplicatedCount).toBe(1);
    expect(res.blocks[0].logical_day).toBe('2026-12-12');
    expect(res.blocks[0].id).not.toBe('src-1');

    const outboxCalls = runCalls.filter((c) => c.sql.includes('INSERT INTO outbox_events'));
    expect(outboxCalls).toHaveLength(1);
    expect(outboxCalls[0].params[1]).toBe('BLOCK_CREATED');
  });
});
