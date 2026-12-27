
/**
 * Notification Service
 *
 * Separates timer progress notifications from one-shot alarm events.
 *
 * Timer Status:
 * - Focus progress: silent
 * - Break progress: silent
 *
 * Timer Events:
 * - Focus completion: alarm_chime
 * - Break completion: alarm_chime
 *
 * Requirements:
 * - FR-20 (Alarm Audio)
 * - FR-5 (Timer Hardening)
 * - FR-3 (Lock-In Timer)
 * - FR-4 (Deep-Lab Timer)
 */

import notifee, {
  AndroidImportance,
  AndroidCategory,
  EventType,
} from '@notifee/react-native';

import { tokens } from '../theme/tokens';

/**
 * Notification channel IDs
 */
const CHANNEL_ID_ALARM = 'hexis_timer_alarm';

// Use a new ID because Android notification channel settings
// cannot reliably be changed after a channel has been created.
const CHANNEL_ID_TIMER_STATUS = 'hexis_timer_status_silent_v1';

/**
 * Notification IDs
 */
const NOTIFICATION_ID_FOCUS = 'focus_notification';
const NOTIFICATION_ID_BREAK = 'break_notification';
const NOTIFICATION_ID_COMPLETION = 'completion_notification';

/**
 * Format milliseconds into MM:SS.
 */
function formatTime(milliseconds: number): string {
  const safeMs = Math.max(0, milliseconds);

  const minutes = Math.floor(safeMs / 60000);
  const seconds = Math.floor((safeMs % 60000) / 1000);

  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

/**
 * Initialize notification channels.
 *
 * ALARM channel:
 * One-shot notifications with alarm_chime.
 *
 * TIMER STATUS channel:
 * Silent persistent progress notifications.
 */
export async function initializeNotifications(): Promise<void> {
  try {
    await notifee.createChannel({
      id: CHANNEL_ID_ALARM,
      name: 'Timer Alarms',
      description: 'Sound alerts when timer phases complete',
      importance: AndroidImportance.HIGH,
      bypassDnd: true,
      vibration: true,
      sound: 'alarm_chime',
      lights: true,
      lightColor: tokens.colors.accentFocus,
    });

    await notifee.createChannel({
      id: CHANNEL_ID_TIMER_STATUS,
      name: 'Timer Status',
      description: 'Silent ongoing Focus and Break progress notifications',
      importance: AndroidImportance.DEFAULT,
      sound: '',
      vibration: false,
      lights: false,
    });

    console.log(
      '[NotificationService] Notification channels initialized',
    );
  } catch (error) {
    console.error(
      '[NotificationService] Failed to initialize notification channels:',
      error,
    );

    throw error;
  }
}

/**
 * Request notification permissions.
 */
export async function requestNotificationPermission(): Promise<boolean> {
  try {
    const settings = await notifee.requestPermission();

    if (settings.authorizationStatus >= 1) {
      console.log(
        '[NotificationService] Notification permission granted',
      );

      return true;
    }

    console.warn(
      '[NotificationService] Notification permission denied',
    );

    return false;
  } catch (error) {
    console.error(
      '[NotificationService] Failed to request notification permission:',
      error,
    );

    return false;
  }
}

/**
 * Show silent Focus progress notification.
 */
export async function showFocusNotification(
  sessionId: string,
  taskTitle: string,
  remainingMs: number,
): Promise<void> {
  try {
    const timeString = formatTime(remainingMs);
    const totalDurationMs = Math.max(1, remainingMs);

    await notifee.displayNotification({
      id: NOTIFICATION_ID_FOCUS,
      title: '🎯 Focus Mode Active',
      subtitle: taskTitle,
      body: `${timeString} remaining`,

      android: {
        channelId: CHANNEL_ID_TIMER_STATUS,

        category: AndroidCategory.ALARM,
        importance: AndroidImportance.DEFAULT,

        ongoing: true,
        autoCancel: false,

        showTimestamp: true,
        timestamp: Date.now(),

        color: tokens.colors.accentFocus,

        progress: {
          max: totalDurationMs,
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

        visibility: 1,
      },

      data: {
        sessionId,
        type: 'focus',
      },
    });

    console.log(
      '[NotificationService] Focus notification displayed:',
      {
        sessionId,
        taskTitle,
        remainingMs,
      },
    );
  } catch (error) {
    console.error(
      '[NotificationService] Failed to show focus notification:',
      error,
    );

    throw error;
  }
}

/**
 * Show silent Break progress notification.
 *
 * IMPORTANT:
 * This notification does not play alarm_chime.
 * Focus completion sound is handled separately by
 * showFocusCompleteNotification().
 */
export async function showBreakNotification(
  sessionId: string,
  breakDurationMs: number,
): Promise<void> {
  try {
    const timeString = formatTime(breakDurationMs);

    await notifee.displayNotification({
      id: NOTIFICATION_ID_BREAK,
      title: '☕ Break Time',
      body: `Relax for ${timeString}`,

      android: {
        channelId: CHANNEL_ID_TIMER_STATUS,

        category: AndroidCategory.ALARM,
        importance: AndroidImportance.DEFAULT,

        ongoing: true,
        autoCancel: false,

        showTimestamp: true,
        timestamp: Date.now(),

        color: tokens.colors.accentBreak,

        progress: {
          max: Math.max(1, breakDurationMs),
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

        visibility: 1,
      },

      data: {
        sessionId,
        type: 'break',
      },
    });

    console.log(
      '[NotificationService] Break notification displayed:',
      {
        sessionId,
        breakDurationMs,
      },
    );
  } catch (error) {
    console.error(
      '[NotificationService] Failed to show break notification:',
      error,
    );

    throw error;
  }
}

/**
 * Show ONE-SHOT notification when Focus completes.
 *
 * This notification uses a unique ID for each session.
 * It is separate from the ongoing Break progress notification.
 */
export async function showFocusCompleteNotification(
  sessionId: string,
  taskTitle: string,
): Promise<void> {
  try {
    const notificationId = `focus_complete_${sessionId}`;

    await notifee.displayNotification({
      id: notificationId,

      title: '🎯 Focus Complete!',
      body: `Great work on "${taskTitle}". Time for a break.`,

      android: {
        channelId: CHANNEL_ID_ALARM,

        category: AndroidCategory.ALARM,
        importance: AndroidImportance.HIGH,

        ongoing: false,
        autoCancel: true,

        showTimestamp: true,
        timestamp: Date.now(),

        color: tokens.colors.accentFocus,

        sound: 'alarm_chime',

        visibility: 1,

        timeoutAfter: 10000,
      },

      data: {
        sessionId,
        type: 'focus_complete',
      },
    });

    console.log(
      '[NotificationService] Focus completion notification displayed:',
      {
        sessionId,
        taskTitle,
      },
    );
  } catch (error) {
    console.error(
      '[NotificationService] Failed to show Focus completion notification:',
      error,
    );

    throw error;
  }
}

/**
 * Show ONE-SHOT notification when the entire session completes.
 *
 * This is called after Break finishes.
 */
export async function showCompletionNotification(
  sessionId: string,
  taskTitle: string,
): Promise<void> {
  try {
    await notifee.displayNotification({
      id: NOTIFICATION_ID_COMPLETION,

      title: '✅ Session Complete!',
      body: `Great work on "${taskTitle}"`,

      android: {
        channelId: CHANNEL_ID_ALARM,

        category: AndroidCategory.ALARM,
        importance: AndroidImportance.HIGH,

        ongoing: false,
        autoCancel: true,

        showTimestamp: true,
        timestamp: Date.now(),

        color: tokens.colors.accentSuccess,

        sound: 'alarm_chime',

        visibility: 1,

        timeoutAfter: 10000,
      },

      data: {
        sessionId,
        type: 'completion',
      },
    });

    console.log(
      '[NotificationService] Completion notification displayed:',
      {
        sessionId,
        taskTitle,
      },
    );
  } catch (error) {
    console.error(
      '[NotificationService] Failed to show completion notification:',
      error,
    );

    throw error;
  }
}

/**
 * Update Focus notification progress.
 *
 * This notification uses the silent Timer Status channel.
 */
export async function updateFocusNotification(
  sessionId: string,
  taskTitle: string,
  remainingMs: number,
  totalDurationMs: number,
): Promise<void> {
  try {
    const timeString = formatTime(remainingMs);

    await notifee.displayNotification({
      id: NOTIFICATION_ID_FOCUS,

      title: '🎯 Focus Mode Active',
      subtitle: taskTitle,
      body: `${timeString} remaining`,

      android: {
        channelId: CHANNEL_ID_TIMER_STATUS,

        category: AndroidCategory.ALARM,
        importance: AndroidImportance.DEFAULT,

        ongoing: true,
        autoCancel: false,

        showTimestamp: true,
        timestamp: Date.now(),

        color: tokens.colors.accentFocus,

        progress: {
          max: Math.max(1, totalDurationMs),
          current: Math.max(
            0,
            Math.min(totalDurationMs, totalDurationMs - remainingMs),
          ),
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

        visibility: 1,

        onlyAlertOnce: true,
      },

      data: {
        sessionId,
        type: 'focus',
      },
    });
  } catch (error) {
    console.error(
      '[NotificationService] Failed to update focus notification:',
      error,
    );
  }
}

/**
 * Update Break notification progress.
 *
 * This notification uses the silent Timer Status channel.
 */
export async function updateBreakNotification(
  sessionId: string,
  remainingMs: number,
  totalDurationMs: number,
): Promise<void> {
  try {
    const timeString = formatTime(remainingMs);

    await notifee.displayNotification({
      id: NOTIFICATION_ID_BREAK,

      title: '☕ Break Time',
      body: `Relax for ${timeString}`,

      android: {
        channelId: CHANNEL_ID_TIMER_STATUS,

        category: AndroidCategory.ALARM,
        importance: AndroidImportance.DEFAULT,

        ongoing: true,
        autoCancel: false,

        showTimestamp: true,
        timestamp: Date.now(),

        color: tokens.colors.accentBreak,

        progress: {
          max: Math.max(1, totalDurationMs),
          current: Math.max(
            0,
            Math.min(totalDurationMs, totalDurationMs - remainingMs),
          ),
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

        visibility: 1,

        onlyAlertOnce: true,
      },

      data: {
        sessionId,
        type: 'break',
      },
    });
  } catch (error) {
    console.error(
      '[NotificationService] Failed to update break notification:',
      error,
    );
  }
}

/**
 * Cancel an active notification by type.
 */
export async function cancelNotification(
  type: 'focus' | 'break' | 'completion',
): Promise<void> {
  try {
    let notificationId: string;

    switch (type) {
      case 'focus':
        notificationId = NOTIFICATION_ID_FOCUS;
        break;

      case 'break':
        notificationId = NOTIFICATION_ID_BREAK;
        break;

      case 'completion':
        notificationId = NOTIFICATION_ID_COMPLETION;
        break;

      default:
        throw new Error(`Unknown notification type: ${type}`);
    }

    await notifee.cancelNotification(notificationId);

    console.log(
      '[NotificationService] Notification cancelled:',
      type,
    );
  } catch (error) {
    console.error(
      '[NotificationService] Failed to cancel notification:',
      error,
    );
  }
}

/**
 * Cancel all active notifications.
 */
export async function cancelAllNotifications(): Promise<void> {
  try {
    await notifee.cancelAllNotifications();

    console.log(
      '[NotificationService] All notifications cancelled',
    );
  } catch (error) {
    console.error(
      '[NotificationService] Failed to cancel all notifications:',
      error,
    );
  }
}

/**
 * Register foreground notification event handler.
 */
export function registerNotificationEventHandler(
  handler: (type: EventType, detail: any) => void,
): () => void {
  return notifee.onForegroundEvent(({ type, detail }) => {
    console.log(
      '[NotificationService] Foreground event:',
      type,
      detail,
    );

    handler(type, detail);
  });
}

/**
 * Register background notification event handler.
 */
export function registerBackgroundNotificationHandler(
  handler: (type: EventType, detail: any) => Promise<void>,
): void {
  notifee.onBackgroundEvent(async ({ type, detail }) => {
    console.log(
      '[NotificationService] Background event:',
      type,
      detail,
    );

    await handler(type, detail);
  });
}

/**
 * Preview alarm sound.
 *
 * Uses the same channel as Focus and Break completion events.
 */
export async function previewAlarmSound(): Promise<void> {
  await initializeNotifications();

  await notifee.displayNotification({
    id: 'hexis_alarm_preview',

    title: 'Preview Alarm Hexis',
    body: 'Menguji suara alarm_chime.',

    android: {
      channelId: CHANNEL_ID_ALARM,

      category: AndroidCategory.ALARM,
      importance: AndroidImportance.HIGH,

      sound: 'alarm_chime',

      autoCancel: true,
      timeoutAfter: 5000,
    },
  });
}
