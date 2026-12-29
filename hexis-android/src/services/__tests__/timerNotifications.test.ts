/**
 * The timer shows at most one progress notification, and it always matches the
 * latest state, even when state changes arrive faster than Notifee responds.
 */

import notifee from '@notifee/react-native';
import { updateSettings } from '../SettingsService';
import { SessionData, TimerState } from '../TimerTypes';
import {
  syncTimerNotification,
  timerNotificationsSettled,
  updateTimerProgress,
} from '../timerNotifications';

const mockVisible = new Map<string, string>();
// Showing takes longer than cancelling, as seen in the log of the phone.
const mockWait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
    displayNotification: jest.fn(async ({ id, body }) => {
      await mockWait(10);
      mockVisible.set(id, body);
    }),
    cancelNotification: jest.fn(async (id) => {
      await mockWait(1);
      mockVisible.delete(id);
    }),
  },
  AndroidImportance: { LOW: 2, HIGH: 4 },
  AndroidCategory: { ALARM: 'alarm' },
  EventType: { ACTION_PRESS: 2 },
}));

const session = (state: TimerState, sessionId = 's1'): SessionData => ({
  sessionId,
  blockId: 'b1',
  taskTitle: 'Task',
  state,
  focusDurationMs: 23 * 60_000,
  breakDurationMs: 7 * 60_000,
  startTimeMs: 1,
  breakStartTimeMs: null,
  idleStartTimeMs: null,
  logicalDay: '2026-12-27',
  slotIndex: 1,
  createdAt: 1,
  updatedAt: 1,
});

describe('with the permanent notification of KeepAliveService', () => {
  const settle = async () => {
    await timerNotificationsSettled();
    return [...mockVisible.keys()];
  };

  beforeEach(async () => {
    updateSettings({ keepAlive: true });
    syncTimerNotification(null);
    await timerNotificationsSettled();
    mockVisible.clear();
  });

  it.each([TimerState.RUNNING_FOCUS, TimerState.RUNNING_BREAK])(
    'shows no second notification during %s',
    async (state) => {
      syncTimerNotification(session(state));
      updateTimerProgress(session(state), 60_000);

      expect(await settle()).toEqual([]);
    },
  );

  it('removes the old notification when it is turned on during a session', async () => {
    updateSettings({ keepAlive: false });
    syncTimerNotification(session(TimerState.RUNNING_FOCUS));
    expect(await settle()).toEqual(['focus_notification']);

    updateSettings({ keepAlive: true });
    updateTimerProgress(session(TimerState.RUNNING_FOCUS), 60_000);
    expect(await settle()).toEqual([]);
  });
});

describe('timer notifications without the permanent notification', () => {
  beforeEach(async () => {
    updateSettings({ keepAlive: false });
    syncTimerNotification(null);
    await timerNotificationsSettled();
    mockVisible.clear();
    jest.clearAllMocks();
  });

  it('replaces the Focus notification with the Break notification', async () => {
    syncTimerNotification(session(TimerState.RUNNING_FOCUS));
    await timerNotificationsSettled();
    expect([...mockVisible.keys()]).toEqual(['focus_notification']);

    syncTimerNotification(session(TimerState.RUNNING_BREAK));
    await timerNotificationsSettled();
    expect([...mockVisible.keys()]).toEqual(['break_notification']);
  });

  it('leaves nothing behind when Focus and Break were both missed', async () => {
    // Seen on the phone: reopening the app replays all states at once.
    syncTimerNotification(session(TimerState.RUNNING_BREAK));
    syncTimerNotification(session(TimerState.IDLE));
    syncTimerNotification(session(TimerState.IDLE));
    await timerNotificationsSettled();

    expect([...mockVisible.keys()]).toEqual([]);
  });

  it('updates the visible countdown', async () => {
    const focus = session(TimerState.RUNNING_FOCUS);
    syncTimerNotification(focus);
    updateTimerProgress(focus, 90_000);
    await timerNotificationsSettled();

    expect(mockVisible.get('focus_notification')).toBe('1:30 remaining');
  });

  it('ignores a countdown update that arrives after the phase ended', async () => {
    const focus = session(TimerState.RUNNING_FOCUS);
    syncTimerNotification(focus);
    updateTimerProgress(focus, 1_000);
    syncTimerNotification(session(TimerState.INTERRUPTED));
    updateTimerProgress(focus, 500);
    await timerNotificationsSettled();

    expect([...mockVisible.keys()]).toEqual([]);
  });

  it('keeps working after a notification fails', async () => {
    (notifee.displayNotification as jest.Mock).mockRejectedValueOnce(new Error('x'));
    syncTimerNotification(session(TimerState.RUNNING_FOCUS));
    await timerNotificationsSettled();

    syncTimerNotification(session(TimerState.RUNNING_BREAK));
    await timerNotificationsSettled();
    expect([...mockVisible.keys()]).toEqual(['break_notification']);
  });
});
