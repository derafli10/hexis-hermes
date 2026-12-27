/**
 * Handles Cancel and Skip Break on the progress notification, both in the
 * foreground and from Notifee's background handler, where no UI may exist.
 */

import notifee, { EventType } from '@notifee/react-native';
import { dbService } from '../database/DatabaseService';
import { cancelBreakEndAlarm } from './AlarmScheduler';
import { NativeTimerState } from './NativeTimerState';
import { timerEngine } from './sharedTimer';
import { syncTimerNotification, timerNotificationsSettled } from './timerNotifications';
import { TimerState } from './TimerTypes';

interface TimerNotificationDetail {
  pressAction?: { id: string };
  notification?: { data?: { [key: string]: unknown } };
}

export async function handleTimerNotificationEvent(
  type: EventType,
  detail: TimerNotificationDetail,
): Promise<void> {
  const action = detail.pressAction?.id;

  if (
    type !== EventType.ACTION_PRESS ||
    (action !== 'cancel' && action !== 'skip_break')
  ) {
    return;
  }

  try {
    // The app may have been closed, and events need the outbox.
    await dbService.initialize();

    // Native code may have ended a phase while JavaScript was suspended.
    if (NativeTimerState.isAvailable()) {
      const nativeState = await NativeTimerState.loadTimerState();
      if (nativeState) {
        await timerEngine.reconcileNativeState(nativeState);
      }
    }

    const session = timerEngine.getCurrentSession();

    if (!session) {
      syncTimerNotification(null);
    } else if (session.sessionId === detail.notification?.data?.sessionId) {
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
