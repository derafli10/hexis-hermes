/**
 * Handles Cancel and Skip Break on the notification of a running session.
 *
 * The permanent notification of KeepAliveService.kt sends a link. The Notifee
 * notification sends an event, also to its background handler without any UI.
 */

import notifee, { EventType } from '@notifee/react-native';
import { dbService } from '../database/DatabaseService';
import { cancelBreakEndAlarm } from './AlarmScheduler';
import { catchUpWithNative } from './scheduledFocus';
import { timerEngine } from './sharedTimer';
import { syncTimerNotification, timerNotificationsSettled } from './timerNotifications';
import { TimerState } from './TimerTypes';

interface TimerNotificationDetail {
  pressAction?: { id: string };
  notification?: { data?: { [key: string]: unknown } };
}

async function runAction(action: string | undefined, sessionId: unknown): Promise<void> {
  if (action !== 'cancel' && action !== 'skip_break') {
    return;
  }

  try {
    // The app may have been closed, and events need the outbox.
    await dbService.initialize();

    // Native code may have ended a phase while JavaScript was suspended.
    await catchUpWithNative();

    const session = timerEngine.getCurrentSession();

    if (!session) {
      syncTimerNotification(null);
    } else if (session.sessionId === sessionId) {
      if (action === 'cancel') {
        await timerEngine.cancel();
      } else if (session.state === TimerState.RUNNING_BREAK) {
        await cancelBreakEndAlarm(session.sessionId).catch((error) => {
          console.warn('[TimerNotificationActions] Break alarm not cancelled:', error);
        });

        // The Break may have ended while the alarm was being cancelled.
        if (timerEngine.getCurrentSession()?.state === TimerState.RUNNING_BREAK) {
          timerEngine.transitionToIdle(Date.now());
        }
      }
    }
  } catch (error) {
    console.error(`[TimerNotificationActions] ${action} failed:`, error);
  } finally {
    // Android may stop the process as soon as this handler returns.
    await timerEngine.settled();
    await timerNotificationsSettled();
  }
}

export async function handleTimerNotificationEvent(
  type: EventType,
  detail: TimerNotificationDetail,
): Promise<void> {
  if (type === EventType.ACTION_PRESS) {
    await runAction(detail.pressAction?.id, detail.notification?.data?.sessionId);
  }
}

/** Handle a button on the permanent notification. Safe to repeat. */
export async function handleTimerActionUrl(url: string): Promise<void> {
  const match = /^hexis:\/\/timer-action\?action=(\w+)&sessionId=([\w-]+)$/.exec(url);
  if (match) {
    await runAction(match[1], match[2]);
  }
}

/**
 * Handle a button that started the app. Notifee sends no event in that case,
 * so this must be called once during startup.
 */
export async function handleInitialTimerNotification(): Promise<void> {
  try {
    const initial = await notifee.getInitialNotification();
    if (initial) {
      await handleTimerNotificationEvent(EventType.ACTION_PRESS, initial);
    }
  } catch (error) {
    console.error('[TimerNotificationActions] Initial notification failed:', error);
  }
}
