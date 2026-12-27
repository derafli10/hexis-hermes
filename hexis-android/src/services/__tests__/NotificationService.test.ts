/**
 * NotificationService Tests
 * 
 * Tests for Notifee USAGE_ALARM notification service
 */

import notifee, { 
  AndroidImportance, 
  AndroidCategory,
  EventType,
} from '@notifee/react-native';
import {
  initializeNotifications,
  requestNotificationPermission,
  showFocusNotification,
  showBreakNotification,
  showCompletionNotification,
  updateFocusNotification,
  updateBreakNotification,
  cancelNotification,
  cancelAllNotifications,
  previewAlarmSound,
} from '../NotificationService';
import { tokens } from '../../theme/tokens';

// Mock notifee
jest.mock('@notifee/react-native', () => ({
  createChannel: jest.fn(),
  requestPermission: jest.fn(),
  displayNotification: jest.fn(),
  cancelNotification: jest.fn(),
  cancelAllNotifications: jest.fn(),
  onForegroundEvent: jest.fn(),
  onBackgroundEvent: jest.fn(),
  AndroidImportance: {
    LOW: 2,
    HIGH: 4,
  },
  AndroidCategory: {
    ALARM: 'alarm',
  },
  EventType: {
    PRESS: 1,
    DISMISSED: 2,
  },
}));

describe('NotificationService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('initializeNotifications', () => {
    it('leaves the alarm channel to native code', async () => {
      // Notifee can only create channels on the notification volume stream.
      await initializeNotifications();

      const ids = (notifee.createChannel as jest.Mock).mock.calls.map(
        ([channel]) => channel.id
      );
      expect(ids).toEqual(['hexis_timer_progress_v1']);
    });

    it('previews the chime on the native alarm channel', async () => {
      await previewAlarmSound();

      const { android } = (notifee.displayNotification as jest.Mock).mock.calls[0][0];
      expect(android.channelId).toBe('hexis_timer_chime_v2');
    });

    it('should create a silent channel for timer progress', async () => {
      await initializeNotifications();

      expect(notifee.createChannel).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'hexis_timer_progress_v1',
          importance: AndroidImportance.LOW,
          vibration: false,
        })
      );
      // An empty sound makes Android fall back to the default notification sound.
      const [channel] = (notifee.createChannel as jest.Mock).mock.calls[0];
      expect(channel).not.toHaveProperty('sound');
    });

    it('should throw error if channel creation fails', async () => {
      (notifee.createChannel as jest.Mock).mockRejectedValueOnce(
        new Error('Channel creation failed')
      );

      await expect(initializeNotifications()).rejects.toThrow();
    });
  });

  describe('requestNotificationPermission', () => {
    it('should return true when permission is granted', async () => {
      (notifee.requestPermission as jest.Mock).mockResolvedValueOnce({
        authorizationStatus: 1,
      });

      const result = await requestNotificationPermission();

      expect(result).toBe(true);
      expect(notifee.requestPermission).toHaveBeenCalled();
    });

    it('should return false when permission is denied', async () => {
      (notifee.requestPermission as jest.Mock).mockResolvedValueOnce({
        authorizationStatus: 0,
      });

      const result = await requestNotificationPermission();

      expect(result).toBe(false);
    });

    it('should return false on error', async () => {
      (notifee.requestPermission as jest.Mock).mockRejectedValueOnce(
        new Error('Permission request failed')
      );

      const result = await requestNotificationPermission();

      expect(result).toBe(false);
    });
  });

  describe('showFocusNotification', () => {
    it('should display focus notification with correct settings', async () => {
      const sessionId = 'test-session-123';
      const taskTitle = 'Deep Work on Project X';
      const remainingMs = 23 * 60 * 1000; // 23 minutes

      await showFocusNotification(sessionId, taskTitle, remainingMs);

      expect(notifee.displayNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'focus_notification',
          title: '🎯 Focus Mode Active',
          subtitle: taskTitle,
          body: '23:00 remaining',
          android: expect.objectContaining({
            channelId: 'hexis_timer_progress_v1',
            category: AndroidCategory.ALARM,
            importance: AndroidImportance.LOW,
            ongoing: true,
            autoCancel: false,
            color: tokens.colors.accentFocus,
            progress: {
              max: remainingMs,
              current: 0,
              indeterminate: false,
            },
            actions: [
              {
                title: 'Cancel',
                pressAction: {
                  id: 'cancel',
                  launchActivity: 'default',
                },
              },
            ],
          }),
          data: {
            sessionId,
            type: 'focus',
          },
        })
      );
    });

    it('should format time correctly for single digit seconds', async () => {
      const remainingMs = 5 * 60 * 1000 + 3000; // 5 minutes 3 seconds

      await showFocusNotification('session-1', 'Task', remainingMs);

      const call = (notifee.displayNotification as jest.Mock).mock.calls[0][0];
      expect(call.body).toBe('5:03 remaining');
    });

    it('should throw error if notification display fails', async () => {
      (notifee.displayNotification as jest.Mock).mockRejectedValueOnce(
        new Error('Display failed')
      );

      await expect(
        showFocusNotification('session-1', 'Task', 1000)
      ).rejects.toThrow();
    });
  });

  describe('showBreakNotification', () => {
    it('should display break notification with correct settings', async () => {
      const sessionId = 'test-session-456';
      const breakDurationMs = 7 * 60 * 1000; // 7 minutes

      await showBreakNotification(sessionId, breakDurationMs);

      expect(notifee.displayNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'break_notification',
          title: '☕ Break Time',
          body: 'Relax for 7:00',
          android: expect.objectContaining({
            channelId: 'hexis_timer_progress_v1',
            category: AndroidCategory.ALARM,
            importance: AndroidImportance.LOW,
            ongoing: true,
            autoCancel: false,
            color: tokens.colors.accentBreak,
            progress: {
              max: breakDurationMs,
              current: 0,
              indeterminate: false,
            },
            actions: [
              {
                title: 'Skip Break',
                pressAction: {
                  id: 'skip_break',
                  launchActivity: 'default',
                },
              },
            ],
          }),
          data: {
            sessionId,
            type: 'break',
          },
        })
      );
    });
  });

  describe('showCompletionNotification', () => {
    it('should display completion notification with correct settings', async () => {
      const sessionId = 'test-session-789';
      const taskTitle = 'Complete Project X';

      await showCompletionNotification(sessionId, taskTitle);

      expect(notifee.displayNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'completion_notification',
          title: '✅ Session Complete!',
          body: `Great work on "${taskTitle}"`,
          android: expect.objectContaining({
            channelId: 'hexis_timer_chime_v2',
            category: AndroidCategory.ALARM,
            importance: AndroidImportance.HIGH,
            ongoing: false,
            autoCancel: true,
            color: tokens.colors.accentSuccess,
            sound: 'alarm_chime',
            timeoutAfter: 10000,
          }),
          data: {
            sessionId,
            type: 'completion',
          },
        })
      );
    });
  });

  it.each([
    ['show focus', () => showFocusNotification('s', 'Task', 60_000)],
    ['update focus', () => updateFocusNotification('s', 'Task', 30_000, 60_000)],
    ['show break', () => showBreakNotification('s', 60_000)],
    ['update break', () => updateBreakNotification('s', 30_000, 60_000)],
  ])('keeps progress silent: %s', async (_name, display) => {
    await display();

    const { android } = (notifee.displayNotification as jest.Mock).mock.calls[0][0];
    expect(android.channelId).toBe('hexis_timer_progress_v1');
    expect(android.sound).toBeUndefined();
  });

  describe('updateFocusNotification', () => {
    it('should update focus notification with new countdown', async () => {
      const sessionId = 'session-1';
      const taskTitle = 'Task A';
      const remainingMs = 15 * 60 * 1000; // 15 minutes
      const totalDurationMs = 23 * 60 * 1000; // 23 minutes

      await updateFocusNotification(
        sessionId,
        taskTitle,
        remainingMs,
        totalDurationMs
      );

      expect(notifee.displayNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'focus_notification',
          body: '15:00 remaining',
          android: expect.objectContaining({
            progress: {
              max: totalDurationMs,
              current: totalDurationMs - remainingMs,
              indeterminate: false,
            },
            onlyAlertOnce: true, // Important: don't vibrate on updates
          }),
        })
      );
    });
  });

  describe('updateBreakNotification', () => {
    it('should update break notification with new countdown', async () => {
      const sessionId = 'session-1';
      const remainingMs = 3 * 60 * 1000; // 3 minutes
      const totalDurationMs = 7 * 60 * 1000; // 7 minutes

      await updateBreakNotification(sessionId, remainingMs, totalDurationMs);

      expect(notifee.displayNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'break_notification',
          body: 'Relax for 3:00',
          android: expect.objectContaining({
            progress: {
              max: totalDurationMs,
              current: totalDurationMs - remainingMs,
              indeterminate: false,
            },
            onlyAlertOnce: true,
          }),
        })
      );
    });
  });

  describe('cancelNotification', () => {
    it('should cancel focus notification', async () => {
      await cancelNotification('focus');

      expect(notifee.cancelNotification).toHaveBeenCalledWith(
        'focus_notification'
      );
    });

    it('should cancel break notification', async () => {
      await cancelNotification('break');

      expect(notifee.cancelNotification).toHaveBeenCalledWith(
        'break_notification'
      );
    });

    it('should cancel completion notification', async () => {
      await cancelNotification('completion');

      expect(notifee.cancelNotification).toHaveBeenCalledWith(
        'completion_notification'
      );
    });
  });

  describe('cancelAllNotifications', () => {
    it('should cancel all notifications', async () => {
      await cancelAllNotifications();

      expect(notifee.cancelAllNotifications).toHaveBeenCalled();
    });
  });
});
