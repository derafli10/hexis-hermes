/**
 * Session completion rule: a session counts as completed once its Focus
 * period has ended. Only cancelling during Focus makes it INTERRUPTED.
 *
 * Uses the real TimerPersistence on an in-memory MMKV.
 */

import { TimerEngine } from '../TimerEngine';
import {
  scheduleBreakEndAlarm,
  scheduleFocusEndAlarm,
} from '../AlarmScheduler';
import { loadTimerState } from '../TimerPersistence';
import { GRACE_WINDOW_MS, SessionData, TimerState } from '../TimerTypes';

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

jest.mock('../AlarmScheduler');

const mockCreateOutboxEvent = jest.fn();

jest.mock('../../database/DatabaseService', () => ({
  dbService: {
    isInitialized: () => true,
    createOutboxEvent: async (type: string, payload: unknown) =>
      mockCreateOutboxEvent(type, payload),
  },
}));

const START = new Date('2026-12-27T09:00:00+07:00').getTime();
const LOGICAL_DAY = '2026-12-27';

describe('session completion', () => {
  let engine: TimerEngine;
  let states: TimerState[];
  let onInterrupted: jest.Mock;

  const eventsFor = (session: SessionData): string[] =>
    mockCreateOutboxEvent.mock.calls
      .filter(([, payload]) => payload.session_id === session.sessionId)
      .map(([type]) => type);

  const start = (blockId = 'block-1') =>
    engine.startFocus(blockId, 'Task', 'LOCK_IN', LOGICAL_DAY, 12);

  const focusEnd = (session: SessionData) =>
    START + session.focusDurationMs;

  const breakEnd = (session: SessionData) =>
    focusEnd(session) + session.breakDurationMs;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(START);
    mockCreateOutboxEvent.mockClear();
    states = [];
    onInterrupted = jest.fn();
    engine = new TimerEngine({
      onStateChange: (session) => states.push(session.state),
      onInterrupted,
    });
  });

  afterEach(async () => {
    if (engine.getCurrentSession()) {
      await engine.completeSession();
    }
    jest.useRealTimers();
  });

  it('completes the session when the grace window expires', async () => {
    const session = await start();
    jest.setSystemTime(focusEnd(session));
    await engine.transitionToBreak(focusEnd(session));
    jest.setSystemTime(breakEnd(session));
    engine.transitionToIdle(breakEnd(session));

    jest.advanceTimersByTime(GRACE_WINDOW_MS);

    expect(eventsFor(session)).toEqual([
      'TIMER_STARTED',
      'TIMER_FOCUS_END',
      'TIMER_BREAK_END',
      'TIMER_COMPLETED',
    ]);
    expect(states).not.toContain(TimerState.INTERRUPTED);
    expect(loadTimerState()).toBeNull();
  });

  it('completes the session when the app reopens after grace expired', async () => {
    const session = await start();
    jest.setSystemTime(breakEnd(session) + GRACE_WINDOW_MS + 60_000);

    await engine.reconcileNativeState({
      sessionId: session.sessionId,
      blockId: session.blockId,
      taskTitle: session.taskTitle,
      state: 'IDLE',
      focusDurationMs: session.focusDurationMs,
      breakDurationMs: session.breakDurationMs,
      startTimeMs: START,
      focusEndTimeMs: focusEnd(session),
      breakStartTimeMs: focusEnd(session),
      breakEndTimeMs: breakEnd(session),
      idleStartTimeMs: breakEnd(session),
      logicalDay: LOGICAL_DAY,
      slotIndex: 12,
    });

    expect(eventsFor(session)).toEqual([
      'TIMER_STARTED',
      'TIMER_FOCUS_END',
      'TIMER_BREAK_END',
      'TIMER_COMPLETED',
    ]);
    expect(states).not.toContain(TimerState.INTERRUPTED);
  });

  it('completes the session when cancelled during Break', async () => {
    const session = await start();
    jest.setSystemTime(focusEnd(session));
    await engine.transitionToBreak(focusEnd(session));
    jest.setSystemTime(focusEnd(session) + 60_000);

    await engine.cancel();

    expect(eventsFor(session)).toEqual([
      'TIMER_STARTED',
      'TIMER_FOCUS_END',
      'TIMER_COMPLETED',
    ]);
    const payload = mockCreateOutboxEvent.mock.calls.at(-1)?.[1];
    expect(payload.actual_end_ms).toBe(focusEnd(session));
    expect(states.at(-1)).toBe(TimerState.IDLE);
    expect(onInterrupted).not.toHaveBeenCalled();
    expect(loadTimerState()).toBeNull();
  });

  it('interrupts the session when cancelled during Focus', async () => {
    const session = await start();
    jest.setSystemTime(START + 60_000);

    await engine.cancel();

    expect(eventsFor(session)).toEqual([
      'TIMER_STARTED',
      'TIMER_INTERRUPTED',
    ]);
    expect(states.at(-1)).toBe(TimerState.INTERRUPTED);
    expect(onInterrupted).toHaveBeenCalledTimes(1);
    expect(loadTimerState()).toBeNull();
  });

  describe('restoreAlarms', () => {
    const focusAlarm = scheduleFocusEndAlarm as jest.Mock;
    const breakAlarm = scheduleBreakEndAlarm as jest.Mock;

    it('schedules the Focus alarm again at its original deadline', async () => {
      const session = await start();
      focusAlarm.mockClear();
      jest.setSystemTime(START + 60_000);

      await engine.restoreAlarms();

      expect(focusAlarm.mock.calls).toEqual([
        [session.sessionId, focusEnd(session)],
      ]);
    });

    it('schedules the Break alarm again at its original deadline', async () => {
      const session = await start();
      jest.setSystemTime(focusEnd(session));
      await engine.transitionToBreak(focusEnd(session));
      focusAlarm.mockClear();
      breakAlarm.mockClear();

      await engine.restoreAlarms();

      expect(focusAlarm).not.toHaveBeenCalled();
      expect(breakAlarm.mock.calls).toEqual([
        [session.sessionId, breakEnd(session)],
      ]);
    });

    it('does not schedule an alarm whose deadline has passed', async () => {
      const session = await start();
      focusAlarm.mockClear();
      jest.setSystemTime(focusEnd(session));

      await engine.restoreAlarms();

      expect(focusAlarm).not.toHaveBeenCalled();
    });
  });

  it('completes the previous session when a new Focus starts within grace', async () => {
    const first = await start();
    jest.setSystemTime(breakEnd(first));
    await engine.transitionToBreak(focusEnd(first));
    engine.transitionToIdle(breakEnd(first));

    const second = await start('block-2');

    expect(eventsFor(first).at(-1)).toBe('TIMER_COMPLETED');
    expect(eventsFor(second)).toEqual(['TIMER_STARTED']);
    expect(loadTimerState()?.sessionId).toBe(second.sessionId);
  });
});
