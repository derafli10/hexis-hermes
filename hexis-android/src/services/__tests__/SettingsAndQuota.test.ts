jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(),
}));

const mockStore = new Map<string, string>();
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k: string) => mockStore.get(k),
    set: (k: string, v: string) => {
      mockStore.set(k, v);
    },
    remove: (k: string) => {
      mockStore.delete(k);
    },
    contains: (k: string) => mockStore.has(k),
  }),
}));

import { dbService, ScheduleBlock, Task } from '../../database';
import { getSettings, resetSettings, updateSettings } from '../SettingsService';
import { calculateDailyQuota, computeQuotaProgress, getQuotaProgress } from '../QuotaService';

describe('SettingsService & QuotaService', () => {
  beforeEach(() => {
    mockStore.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('persists, normalizes, and resets encrypted settings', () => {
    const initial = getSettings();
    expect(initial.defaultFocusMin).toBe(23);
    expect(initial.onboardingComplete).toBe(false);

    const updated = updateSettings({
      hostUrl: 'http://100.92.183.125:8765/',
      hexisToken: ' my-secret ',
      defaultFocusMin: 50,
      breakRatio: '50/10',
      onboardingComplete: true,
    });
    expect(updated.hostUrl).toBe('http://100.92.183.125:8765');
    expect(updated.hexisToken).toBe('my-secret');
    expect(updated.defaultFocusMin).toBe(50);
    expect(updated.onboardingComplete).toBe(true);

    const reset = resetSettings();
    expect(reset.hostUrl).toBe('');
    expect(reset.defaultFocusMin).toBe(23);
  });

  it('excludes LIFE blocks and computes quota progress accurately', async () => {
    const blocks: ScheduleBlock[] = [
      {
        id: 'b1',
        task_id: 't1',
        block_type: 'LOCK_IN',
        logical_day: '2026-12-12',
        slot_index: 10,
        duration_ms: 1_800_000,
        created_at: 1,
        updated_at: 1,
      },
      {
        id: 'b2',
        task_id: 't2',
        block_type: 'DEEP_LAB',
        logical_day: '2026-12-12',
        slot_index: 11,
        duration_ms: 3_600_000,
        created_at: 1,
        updated_at: 1,
      },
      {
        id: 'b3',
        task_id: 't3',
        block_type: 'LIFE',
        logical_day: '2026-12-12',
        slot_index: 13,
        duration_ms: 3_600_000,
        created_at: 1,
        updated_at: 1,
      },
    ];
    const tasks: Task[] = [
      { id: 't1', title: 'Task 1', status: 'DONE', created_at: 1, updated_at: 1 },
      { id: 't2', title: 'Task 2', status: 'PENDING', created_at: 1, updated_at: 1 },
      { id: 't3', title: 'Lunch', status: 'DONE', created_at: 1, updated_at: 1 },
    ];

    const pure = computeQuotaProgress(blocks, {
      t1: tasks[0],
      t2: tasks[1],
      t3: tasks[2],
    });
    expect(pure).toEqual({ completed: 1, total: 2, percentage: 50, met: false });

    jest.spyOn(dbService, 'getBlocksByDay').mockResolvedValue(blocks);
    jest.spyOn(dbService, 'getTasks').mockResolvedValue(tasks);
    jest.spyOn(dbService, 'isInitialized').mockReturnValue(false);

    expect(await calculateDailyQuota('2026-12-12')).toBe(2);
    const progress = await getQuotaProgress('2026-12-12');
    expect(progress).toEqual({ completed: 1, total: 2, percentage: 50, met: false });
  });
});
