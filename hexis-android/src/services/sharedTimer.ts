/**
 * The one TimerEngine of the app.
 *
 * Notification buttons can run before or without the UI, so the engine lives
 * outside React and screens subscribe to it. Completion chimes come only from
 * the native AlarmReceiver, never from here.
 */

import { TimerEngine } from './TimerEngine';
import { syncTimerNotification } from './timerNotifications';
import type { SessionData } from './TimerTypes';

type Listener = (session: SessionData) => void;

const listeners = new Set<Listener>();

export const timerEngine = new TimerEngine({
  onStateChange: (session) => {
    syncTimerNotification(session);
    listeners.forEach((listener) => listener(session));
  },
});

export function subscribeToTimer(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
