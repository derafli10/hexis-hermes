/**
 * Starting focus from the schedule.
 *
 * Native code (ScheduledFocusManager.kt) prompts and starts sessions, also
 * while the app is closed. This module sends it the schedule, and brings the
 * sessions it started into the timer and the outbox.
 */

import { addDays, format, parseISO } from 'date-fns';
import { DeviceEventEmitter, NativeModules } from 'react-native';
import { dbService } from '../database/DatabaseService';
import { calculateLogicalDay, getSlotStartTime } from '../utils/logicalDay';
import { getFocusCycle } from './focusCycle';
import { NativeTimerState } from './NativeTimerState';
import { getSettings } from './SettingsService';
import { subscribeToTimer, timerEngine } from './sharedTimer';
import { syncTimerNotification } from './timerNotifications';
import { NativeSession, TimerState } from './TimerTypes';

interface ScheduledFocusModuleInterface {
  syncSchedule(blocksJson: string): Promise<null>;
  setKeepAlive(enabled: boolean): Promise<null>;
  markStarted(blockId: string): Promise<null>;
  readSessions(): Promise<string>;
  acknowledgeSessions(sessionIds: string[]): Promise<null>;
}

const DAYS_AHEAD = 7;
const EVENT_STARTED = 'HexisScheduledFocusStarted';

const nativeModule = (): ScheduledFocusModuleInterface | undefined =>
  NativeModules.ScheduledFocusModule;

// Native calls run one at a time, so an older schedule cannot replace a newer one.
let queue: Promise<unknown> = Promise.resolve();

function inOrder<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.catch(() => undefined);
  return result;
}

async function upcomingFocusBlocks() {
  if (!getSettings().autoStartFromSchedule) {
    return [];
  }

  const now = Date.now();
  const today = calculateLogicalDay(now);
  const lastDay = format(addDays(parseISO(today), DAYS_AHEAD), 'yyyy-MM-dd');
  const blocks = await dbService.getOpenFocusBlocks(today, lastDay);

  return blocks
    .map((block) => {
      const startMs = getSlotStartTime(block.logical_day, block.slot_index);
      const cycle = getFocusCycle(block.block_type);
      return {
        blockId: block.id,
        taskTitle: block.task_title ?? 'Fokus',
        blockType: block.block_type,
        logicalDay: block.logical_day,
        slotIndex: block.slot_index,
        startMs,
        endMs: startMs + block.duration_ms,
        focusMs: cycle.focusDurationMs,
        breakMs: cycle.breakDurationMs,
      };
    })
    .filter((block) => block.endMs > now);
}

/** Start or stop the permanent notification, see KeepAliveService.kt. */
export function applyKeepAlive(): Promise<void> {
  return inOrder(async () => {
    await nativeModule()?.setKeepAlive(getSettings().keepAlive);
    // Exactly one of the two shows a running session.
    syncTimerNotification(timerEngine.getCurrentSession());
  });
}

/** Send the schedule of the coming week to native code. */
export function syncScheduledFocus(): Promise<void> {
  return inOrder(async () => {
    const module = nativeModule();
    if (module && dbService.isInitialized()) {
      await module.syncSchedule(JSON.stringify(await upcomingFocusBlocks()));
    }
  });
}

/**
 * Bring the timer up to date with everything native code did while JavaScript
 * was not running: sessions it started and phases it ended.
 */
export function catchUpWithNative(): Promise<void> {
  return inOrder(async () => {
    if (!dbService.isInitialized()) {
      return;
    }

    const module = nativeModule();
    if (module) {
      const sessions = JSON.parse(await module.readSessions()) as NativeSession[];

      if (sessions.length > 0) {
        timerEngine.adoptNativeSessions(sessions);
        // Only drop them on the native side once they are stored here.
        await timerEngine.settled();
        await module.acknowledgeSessions(sessions.map((s) => s.sessionId));
      }
    }

    if (NativeTimerState.isAvailable()) {
      const nativeState = await NativeTimerState.loadTimerState();
      if (nativeState) {
        await timerEngine.reconcileNativeState(nativeState);
      }
    }
  });
}

function report(work: Promise<unknown>): void {
  work.catch((error) => {
    console.error('[ScheduledFocus] Native update failed:', error);
  });
}

/** Keep native code and the app in step until the returned function is called. */
export function startScheduledFocus(): () => void {
  const stopSchedule = dbService.onScheduleChange(() => report(syncScheduledFocus()));

  const stopTimer = subscribeToTimer((session) => {
    if (session.state === TimerState.RUNNING_FOCUS) {
      if (session.startSource === 'manual') {
        // Do not prompt for a block that was started by hand.
        report(inOrder(async () => nativeModule()?.markStarted(session.blockId)));
      }
    } else if (session.state !== TimerState.RUNNING_BREAK) {
      // A block may have been waiting for this session to end.
      report(timerEngine.settled().then(syncScheduledFocus));
    }
  });

  const started = DeviceEventEmitter.addListener(EVENT_STARTED, () =>
    report(catchUpWithNative()),
  );

  report(syncScheduledFocus());

  return () => {
    stopSchedule();
    stopTimer();
    started.remove();
  };
}
