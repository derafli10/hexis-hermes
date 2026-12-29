/**
 * Starting focus from the schedule: which blocks native code gets, and how
 * sessions it started end up in the outbox.
 */

import notifee from '@notifee/react-native';
import { DeviceEventEmitter, NativeModules } from 'react-native';
import { dbService } from '../../database/DatabaseService';
import { shiftBlocksForward } from '../../database/blockOperations';
import { getSlotStartTime } from '../../utils/logicalDay';
import { focusUntilBlockEnd, getFocusCycle } from '../focusCycle';
import { NativeTimerState } from '../NativeTimerState';
import {
  applyKeepAlive,
  catchUpWithNative,
  startScheduledFocus,
  syncScheduledFocus,
} from '../scheduledFocus';
import { resetSettings, updateSettings } from '../SettingsService';
import { subscribeToTimer, timerEngine } from '../sharedTimer';
import { timerNotificationsSettled } from '../timerNotifications';
import { TimerState } from '../TimerTypes';

jest.mock('expo-sqlite', () =>
  require('../../database/testing/inMemorySqlite').createInMemorySqlite(),
);

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => {
    const values = new Map<string, string>();
    return {
      set: (key: string, value: string) => values.set(key, value),
      getString: (key: string) => values.get(key),
      remove: (key: string) => values.delete(key),
      contains: (key: string) => values.has(key),
    };
  },
}));

jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    displayNotification: jest.fn(async () => undefined),
    cancelNotification: jest.fn(async () => undefined),
  },
  AndroidImportance: { LOW: 2, HIGH: 4 },
  AndroidCategory: { ALARM: 'alarm' },
  EventType: { ACTION_PRESS: 2 },
}));

jest.mock('../AlarmScheduler', () => ({
  scheduleFocusEndAlarm: jest.fn(async () => true),
  scheduleBreakEndAlarm: jest.fn(async () => true),
  cancelAllSessionAlarms: jest.fn(async () => undefined),
}));

jest.mock('../NativeTimerState', () => ({
  NativeTimerState: {
    isAvailable: () => true,
    loadTimerState: jest.fn(async () => null),
    saveTimerState: jest.fn(async () => true),
    clearTimerStateIfSession: jest.fn(async () => true),
  },
}));

const MINUTE = 60_000;
const DAY = '2026-12-27';
const NINE = getSlotStartTime(DAY, 12);

const native = {
  syncSchedule: jest.fn(async (_json: string) => null),
  setKeepAlive: jest.fn(async (_enabled: boolean) => null),
  markStarted: jest.fn(async (_blockId: string) => null),
  readSessions: jest.fn(async () => '[]'),
  acknowledgeSessions: jest.fn(async (_ids: string[]) => null),
};

const lastSchedule = () => JSON.parse(native.syncSchedule.mock.calls.at(-1)![0]);

const flush = async () => {
  for (let i = 0; i < 30; i += 1) {
    await Promise.resolve();
  }
};

const addBlock = async (
  slot: number,
  overrides: { day?: string; type?: 'LOCK_IN' | 'DEEP_LAB' | 'LIFE'; title?: string } = {},
) => {
  const task = await dbService.createTask(overrides.title ?? 'Baca jurnal');
  const type = overrides.type ?? 'LOCK_IN';
  return dbService.createBlock({
    task_id: task.id,
    block_type: type,
    logical_day: overrides.day ?? DAY,
    slot_index: slot,
    duration_ms: (type === 'DEEP_LAB' ? 60 : 30) * MINUTE,
  });
};

const nativeSession = (
  sessionId: string,
  startMs: number,
  overrides: { focusMs?: number; breakMs?: number; blockType?: string; source?: string } = {},
) => ({
  sessionId,
  block: {
    blockId: `block-${sessionId}`,
    taskTitle: 'Baca jurnal',
    blockType: overrides.blockType ?? 'LOCK_IN',
    logicalDay: DAY,
    slotIndex: 12,
    startMs,
    endMs: startMs + 30 * MINUTE,
    focusMs: 23 * MINUTE,
    breakMs: overrides.breakMs ?? 7 * MINUTE,
  },
  startMs,
  focusMs: overrides.focusMs ?? 22 * MINUTE,
  startSource: overrides.source ?? 'auto',
});

const timerEvents = async () =>
  (await dbService.getUnsyncedOutboxEvents(100))
    .filter((e) => e.event_type.startsWith('TIMER'))
    .map((e) => ({ id: e.id, type: e.event_type, ...JSON.parse(e.payload) }));

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.setSystemTime(NINE - 60 * MINUTE);
  NativeModules.ScheduledFocusModule = native;
  resetSettings();
  await dbService.initialize();
});

afterEach(async () => {
  if (timerEngine.getCurrentSession()) {
    await timerEngine.completeSession();
  }
  await timerEngine.settled();
  await dbService.close();
  native.readSessions.mockResolvedValue('[]');
  jest.clearAllMocks();
  jest.useRealTimers();
});

describe('focus durations', () => {
  it('shortens only the focus when starting late', () => {
    const cycle = getFocusCycle('LOCK_IN');
    const end = NINE + 30 * MINUTE;

    expect(cycle).toEqual({ focusDurationMs: 23 * MINUTE, breakDurationMs: 7 * MINUTE });
    expect(focusUntilBlockEnd(cycle, NINE, end)).toBe(23 * MINUTE);
    expect(focusUntilBlockEnd(cycle, NINE + 10 * MINUTE, end)).toBe(13 * MINUTE);
    expect(focusUntilBlockEnd(cycle, NINE + 19 * MINUTE, end)).toBeNull();
  });

  it('shortens a manual start inside the block and records the type', async () => {
    const block = await addBlock(12, { type: 'DEEP_LAB' });
    jest.setSystemTime(NINE + 20 * MINUTE);

    const session = await timerEngine.startFocus(
      block.id, 'Baca', 'DEEP_LAB', DAY, 12, NINE + 60 * MINUTE,
    );
    await timerEngine.settled();

    expect(session.focusDurationMs).toBe(30 * MINUTE);
    expect(session.breakDurationMs).toBe(10 * MINUTE);

    await timerEngine.transitionToBreak(NINE + 50 * MINUTE);
    await timerEngine.settled();
    expect((await timerEvents()).map((e) => [e.block_type, e.start_source])).toEqual([
      ['DEEP_LAB', 'manual'],
      ['DEEP_LAB', 'manual'],
    ]);
  });

  it('keeps the full duration outside the block', async () => {
    const session = await timerEngine.startFocus(
      'b', 'Baca', 'LOCK_IN', DAY, 12, NINE + 30 * MINUTE,
    );
    expect(session.focusDurationMs).toBe(23 * MINUTE);
  });

  it('refuses a manual start when too little is left', async () => {
    jest.setSystemTime(NINE + 25 * MINUTE);
    await expect(
      timerEngine.startFocus('b', 'Baca', 'LOCK_IN', DAY, 12, NINE + 30 * MINUTE),
    ).rejects.toThrow('Sisa waktu blok ini terlalu sedikit');
  });
});

describe('syncScheduledFocus', () => {
  it('sends upcoming focus blocks with their times', async () => {
    const block = await addBlock(12);
    await syncScheduledFocus();

    expect(lastSchedule()).toEqual([
      {
        blockId: block.id,
        taskTitle: 'Baca jurnal',
        blockType: 'LOCK_IN',
        logicalDay: DAY,
        slotIndex: 12,
        startMs: NINE,
        endMs: NINE + 30 * MINUTE,
        focusMs: 23 * MINUTE,
        breakMs: 7 * MINUTE,
      },
    ]);
  });

  it('leaves out Life, finished tasks, past blocks, and days beyond a week', async () => {
    await addBlock(13, { type: 'LIFE' });
    await addBlock(2);
    await addBlock(12, { day: '2027-01-04' });
    const done = await addBlock(20);
    await dbService.updateTask(done.task_id!, { status: 'DONE' });
    const week = await addBlock(12, { day: '2027-01-03' });

    await syncScheduledFocus();

    expect(lastSchedule().map((b: any) => b.blockId)).toEqual([week.id]);
  });

  it('sends an empty schedule when the feature is off', async () => {
    await addBlock(12);
    updateSettings({ autoStartFromSchedule: false });

    await syncScheduledFocus();

    expect(lastSchedule()).toEqual([]);
  });

  it('follows every change to the schedule', async () => {
    const stop = startScheduledFocus();
    const starts = () => lastSchedule().map((b: any) => b.startMs);
    const settle = async () => {
      await flush();
      await syncScheduledFocus();
    };

    const block = await addBlock(12);
    await flush();
    expect(starts()).toEqual([NINE]);

    await dbService.updateBlock(block.id, { slot_index: 14 });
    await flush();
    expect(starts()).toEqual([NINE + 60 * MINUTE]);

    await shiftBlocksForward(DAY, 14, 1);
    await flush();
    expect(starts()).toEqual([NINE + 90 * MINUTE]);

    await dbService.deleteBlock(block.id);
    await flush();
    expect(starts()).toEqual([]);

    await settle();
    stop();
  });

  it('tells native code when a block was started in the app', async () => {
    const stop = startScheduledFocus();
    const block = await addBlock(12);

    await timerEngine.startFocus(block.id, 'Baca', 'LOCK_IN', DAY, 12);
    await flush();

    expect(native.markStarted).toHaveBeenCalledWith(block.id);
    stop();
  });
});

describe('applyKeepAlive', () => {
  it('is on by default and follows the setting', async () => {
    await applyKeepAlive();
    updateSettings({ keepAlive: false });
    await applyKeepAlive();

    expect(native.setKeepAlive.mock.calls).toEqual([[true], [false]]);
  });

  it('brings back the normal timer notification when turned off during Focus', async () => {
    await timerEngine.startFocus('b1', 'Task', 'LOCK_IN', DAY, 12);
    await timerNotificationsSettled();
    expect(notifee.displayNotification).not.toHaveBeenCalled();

    updateSettings({ keepAlive: false });
    await applyKeepAlive();
    await timerNotificationsSettled();
    expect(notifee.displayNotification).toHaveBeenCalledTimes(1);
  });
});

describe('catchUpWithNative', () => {
  const started = (...sessions: object[]) =>
    native.readSessions.mockResolvedValueOnce(JSON.stringify(sessions));

  it('takes over a running session and shows it', async () => {
    const states: TimerState[] = [];
    const unsubscribe = subscribeToTimer((s) => states.push(s.state));
    jest.setSystemTime(NINE + 5 * MINUTE);
    started(nativeSession('s1', NINE + MINUTE));

    await catchUpWithNative();
    unsubscribe();

    expect(timerEngine.getCurrentSession()).toMatchObject({
      sessionId: 's1',
      state: TimerState.RUNNING_FOCUS,
      startTimeMs: NINE + MINUTE,
      focusDurationMs: 22 * MINUTE,
      breakDurationMs: 7 * MINUTE,
    });
    expect(states).toEqual([TimerState.RUNNING_FOCUS]);
    expect(await timerEvents()).toMatchObject([
      { type: 'TIMER_STARTED', start_source: 'auto', actual_start_ms: NINE + MINUTE },
    ]);
    expect(native.acknowledgeSessions).toHaveBeenCalledWith(['s1']);
  });

  it('takes over a session that is already in its break', async () => {
    jest.setSystemTime(NINE + 25 * MINUTE);
    started(nativeSession('s1', NINE + MINUTE));

    await catchUpWithNative();

    expect(timerEngine.getCurrentSession()).toMatchObject({
      state: TimerState.RUNNING_BREAK,
      breakStartTimeMs: NINE + 23 * MINUTE,
    });
    expect((await timerEvents()).map((e) => e.type)).toEqual([
      'TIMER_STARTED',
      'TIMER_FOCUS_END',
    ]);
  });

  it('records every session that finished while the app was closed', async () => {
    jest.setSystemTime(NINE + 120 * MINUTE);
    started(
      nativeSession('s1', NINE + MINUTE),
      nativeSession('s2', NINE + 31 * MINUTE, { blockType: 'DEEP_LAB', source: 'prompt' }),
    );

    await catchUpWithNative();

    const events = await timerEvents();
    expect(events.map((e) => `${e.session_id} ${e.type}`)).toEqual([
      's1 TIMER_STARTED',
      's1 TIMER_FOCUS_END',
      's1 TIMER_BREAK_END',
      's1 TIMER_COMPLETED',
      's2 TIMER_STARTED',
      's2 TIMER_FOCUS_END',
      's2 TIMER_BREAK_END',
      's2 TIMER_COMPLETED',
    ]);
    expect(events[2]).toMatchObject({
      actual_start_ms: NINE + MINUTE,
      actual_end_ms: NINE + 23 * MINUTE,
      actual_break_end_ms: NINE + 30 * MINUTE,
      planned_duration_ms: 22 * MINUTE,
    });
    expect(events[4]).toMatchObject({ block_type: 'DEEP_LAB', start_source: 'prompt' });
    expect(timerEngine.getCurrentSession()).toBeNull();
  });

  it('finishes the session the app still had open', async () => {
    jest.setSystemTime(NINE - 40 * MINUTE);
    const own = await timerEngine.startFocus('b0', 'Lama', 'LOCK_IN', DAY, 10);
    jest.setSystemTime(NINE + 5 * MINUTE);
    started(nativeSession('s1', NINE + MINUTE));

    await catchUpWithNative();

    const ownTypes = (await timerEvents())
      .filter((e) => e.session_id === own.sessionId)
      .map((e) => e.type);
    expect(ownTypes).toEqual([
      'TIMER_STARTED',
      'TIMER_FOCUS_END',
      'TIMER_BREAK_END',
      'TIMER_COMPLETED',
    ]);
    expect(timerEngine.getCurrentSession()?.sessionId).toBe('s1');
    // The native state already belongs to the new session.
    expect(NativeTimerState.clearTimerStateIfSession).not.toHaveBeenCalled();
  });

  it('adds nothing twice when it was interrupted before acknowledging', async () => {
    jest.setSystemTime(NINE + 120 * MINUTE);
    const session = nativeSession('s1', NINE + MINUTE);
    started(session);
    native.acknowledgeSessions.mockRejectedValueOnce(new Error('process died'));
    await catchUpWithNative().catch(() => undefined);

    started(session);
    await catchUpWithNative();

    expect(await timerEvents()).toHaveLength(4);
  });

  it('reacts at once when a session starts while the app is open', async () => {
    const stop = startScheduledFocus();
    await flush();
    jest.setSystemTime(NINE + MINUTE);
    started(nativeSession('s1', NINE + MINUTE));

    DeviceEventEmitter.emit('HexisScheduledFocusStarted');
    await flush();

    expect(timerEngine.getCurrentSession()?.sessionId).toBe('s1');
    stop();
  });

  it('sends the schedule after Cancel, which stops a start chime that still sounds', async () => {
    const stop = startScheduledFocus();
    await flush();
    started(nativeSession('s1', NINE + MINUTE));
    jest.setSystemTime(NINE + MINUTE);
    DeviceEventEmitter.emit('HexisScheduledFocusStarted');
    await flush();
    const clear = NativeTimerState.clearTimerStateIfSession as jest.Mock;
    clear.mockClear();
    native.syncSchedule.mockClear();

    await timerEngine.cancel();
    await flush();

    // Native code only stops the chime once no session is running.
    expect(clear).toHaveBeenCalledWith('s1');
    expect(native.syncSchedule).toHaveBeenCalled();
    expect(clear.mock.invocationCallOrder[0]).toBeLessThan(
      native.syncSchedule.mock.invocationCallOrder.at(-1)!,
    );
    stop();
  });
});
