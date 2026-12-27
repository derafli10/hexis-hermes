/**
 * Keeps the silent progress notification in line with the timer state.
 *
 * Notifee calls are asynchronous, so all of them go through one queue. Work for
 * a state that has been replaced in the meantime is skipped. Without this, a
 * Break notification could appear after the session had already ended.
 */

import {
  cancelNotification,
  showBreakNotification,
  showFocusNotification,
  updateBreakNotification,
  updateFocusNotification,
} from './NotificationService';
import { SessionData, TimerState } from './TimerTypes';

// undefined until the first state change after the app started.
let current: SessionData | null | undefined;
let queue: Promise<void> = Promise.resolve();

function enqueue(work: () => Promise<void>): void {
  queue = queue.then(work).catch((error) => {
    console.error('[TimerNotifications] Update failed:', error);
  });
}

async function show(session: SessionData | null): Promise<void> {
  if (session?.state === TimerState.RUNNING_FOCUS) {
    await cancelNotification('break');
    await showFocusNotification(
      session.sessionId,
      session.taskTitle,
      session.focusDurationMs,
    );
  } else if (session?.state === TimerState.RUNNING_BREAK) {
    await cancelNotification('focus');
    await showBreakNotification(session.sessionId, session.breakDurationMs);
  } else {
    // Progress only. Never cancel the native alarm notification here.
    await cancelNotification('focus');
    await cancelNotification('break');
  }
}

/** Show the notification for this state, or hide it when no phase is running. */
export function syncTimerNotification(session: SessionData | null): void {
  current = session;
  enqueue(async () => {
    if (current === session) {
      await show(session);
    }
  });
}

/** Update the countdown of the running phase. */
export function updateTimerProgress(session: SessionData, remainingMs: number): void {
  if (current === undefined) {
    // The app was restarted during this phase.
    current = session;
  }

  enqueue(async () => {
    if (current?.sessionId !== session.sessionId || current.state !== session.state) {
      return;
    }

    if (session.state === TimerState.RUNNING_FOCUS) {
      await updateFocusNotification(
        session.sessionId,
        session.taskTitle,
        remainingMs,
        session.focusDurationMs,
      );
    } else if (session.state === TimerState.RUNNING_BREAK) {
      await updateBreakNotification(
        session.sessionId,
        remainingMs,
        session.breakDurationMs,
      );
    }
  });
}

/** Resolves once all queued notification work is done. */
export function timerNotificationsSettled(): Promise<void> {
  return queue;
}
