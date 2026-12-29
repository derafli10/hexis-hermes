/**
 * Cancel and Skip Break pressed on the notification, including while the app
 * is closed: the database is not open yet and native code may be ahead.
 */

import notifee from '@notifee/react-native';
import { dbService } from '../../database/DatabaseService';
import { cancelBreakEndAlarm } from '../AlarmScheduler';
import { NativeTimerState } from '../NativeTimerState';
import { subscribeToTimer, timerEngine } from '../sharedTimer';
import {
  handleInitialTimerNotification,
  handleTimerActionUrl,
  handleTimerNotificationEvent,
} from '../timerNotificationActions';
import { SessionData, TimerState } from '../TimerTypes';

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
    getInitialNotification: jest.fn(async () => null),
  },
  AndroidImportance: { LOW: 2, HIGH: 4 },
  AndroidCategory: { ALARM: 'alarm' },
  EventType: { DELIVERED: 3, ACTION_PRESS: 2 },
}));

jest.mock('../AlarmScheduler', () => ({
  scheduleFocusEndAlarm: jest.fn(async () => true),
  scheduleBreakEndAlarm: jest.fn(async () => true),
  cancelBreakEndAlarm: jest.fn(async () => true),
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

const ACTION_PRESS = 2;

const press = (id: string, sessionId: string, type = ACTION_PRESS) =>
  handleTimerNotificationEvent(type, {
    pressAction: { id },
    notification: { data: { sessionId } },
  });

const outboxTypes = async () =>
  (await dbService.getUnsyncedOutboxEvents(50)).map((e) => e.event_type);

describe('timer notification actions', () => {
  const start = async (): Promise<SessionData> => {
    await dbService.initialize();
    return timerEngine.startFocus('b1', 'Task', 'LOCK_IN', '2026-12-27', 1);
  };

  const startBreak = async () => {
    const session = await start();
    await timerEngine.transitionToBreak(Date.now());
    return session;
  };

  afterEach(async () => {
    if (timerEngine.getCurrentSession()) {
      await timerEngine.completeSession();
    }
    await dbService.close();
    jest.clearAllMocks();
  });

  it('interrupts the session when Cancel is pressed during Focus', async () => {
    const { sessionId } = await start();

    await press('cancel', sessionId);

    expect(timerEngine.getCurrentSession()).toBeNull();
    expect(await outboxTypes()).toEqual(['TIMER_STARTED', 'TIMER_INTERRUPTED']);
  });

  it('completes the session when native code already ended Focus', async () => {
    const session = await start();
    const breakStart = Date.now();
    (NativeTimerState.loadTimerState as jest.Mock).mockResolvedValueOnce({
      ...session,
      state: 'RUNNING_BREAK',
      breakStartTimeMs: breakStart,
      breakEndTimeMs: breakStart + session.breakDurationMs,
    });

    await press('cancel', session.sessionId);

    expect(await outboxTypes()).toEqual([
      'TIMER_STARTED',
      'TIMER_FOCUS_END',
      'TIMER_COMPLETED',
    ]);
  });

  it('ends the Break and its alarm when Skip Break is pressed', async () => {
    const { sessionId } = await startBreak();

    await press('skip_break', sessionId);

    expect(cancelBreakEndAlarm).toHaveBeenCalledWith(sessionId);
    expect(timerEngine.getCurrentSession()?.state).toBe(TimerState.IDLE);
    expect(await outboxTypes()).toContain('TIMER_BREAK_END');
  });

  it('opens the database itself when the app was closed', async () => {
    const { sessionId } = await start();
    await dbService.close();

    await press('cancel', sessionId);

    expect(dbService.isInitialized()).toBe(true);
    expect(await outboxTypes()).toEqual(['TIMER_INTERRUPTED']);
  });

  describe('when the button itself started the app', () => {
    // Seen on the phone: XOS kills the app when it is swiped away. Notifee then
    // sends no event and only offers the press as the initial notification.
    const startedBy = (id: string, sessionId: string) =>
      (notifee.getInitialNotification as jest.Mock).mockResolvedValueOnce({
        pressAction: { id },
        notification: { data: { sessionId } },
      });

    it('handles Cancel', async () => {
      const { sessionId } = await start();
      startedBy('cancel', sessionId);

      await handleInitialTimerNotification();

      expect(await outboxTypes()).toEqual(['TIMER_STARTED', 'TIMER_INTERRUPTED']);
    });

    it('keeps the session when the notification body was tapped', async () => {
      const { sessionId } = await start();
      startedBy('default', sessionId);

      await handleInitialTimerNotification();

      expect(timerEngine.getCurrentSession()?.state).toBe(TimerState.RUNNING_FOCUS);
    });

    it('keeps the session on a normal start or a Notifee error', async () => {
      await start();
      await handleInitialTimerNotification();

      (notifee.getInitialNotification as jest.Mock).mockRejectedValueOnce(new Error('x'));
      await handleInitialTimerNotification();

      expect(timerEngine.getCurrentSession()?.state).toBe(TimerState.RUNNING_FOCUS);
    });
  });

  describe('on the permanent notification', () => {
    const pressUrl = (id: string, sessionId: string) =>
      handleTimerActionUrl(`hexis://timer-action?action=${id}&sessionId=${sessionId}`);

    it('handles Cancel', async () => {
      const { sessionId } = await start();

      await pressUrl('cancel', sessionId);

      expect(timerEngine.getCurrentSession()).toBeNull();
      expect(await outboxTypes()).toEqual(['TIMER_STARTED', 'TIMER_INTERRUPTED']);
    });

    it('handles Skip Break', async () => {
      const { sessionId } = await startBreak();

      await pressUrl('skip_break', sessionId);

      expect(cancelBreakEndAlarm).toHaveBeenCalledWith(sessionId);
      expect(timerEngine.getCurrentSession()?.state).toBe(TimerState.IDLE);
    });

    it('keeps the session for an older session or another link', async () => {
      // Android can hand the same link to the app again when it is reopened.
      const { sessionId } = await start();

      await pressUrl('cancel', 'old-session');
      await pressUrl('restore', sessionId);
      await handleTimerActionUrl('hexis://timer-alarm?alarmId=cancel');

      expect(timerEngine.getCurrentSession()?.state).toBe(TimerState.RUNNING_FOCUS);
    });
  });

  it('ignores a button from an older session', async () => {
    const { sessionId } = await start();

    await press('cancel', 'old-session');

    expect(timerEngine.getCurrentSession()?.sessionId).toBe(sessionId);
  });

  it('ignores other events and Skip Break during Focus', async () => {
    const { sessionId } = await start();

    await press('cancel', sessionId, 3);
    await press('skip_break', sessionId);

    expect(timerEngine.getCurrentSession()?.state).toBe(TimerState.RUNNING_FOCUS);
  });

  it('tells the open screen about the change', async () => {
    const { sessionId } = await start();
    const states: TimerState[] = [];
    const unsubscribe = subscribeToTimer((s) => states.push(s.state));

    await press('cancel', sessionId);
    unsubscribe();

    expect(states).toEqual([TimerState.INTERRUPTED]);
  });
});
