
/**
 * Timer Engine - Core State Machine
 *
 * Implements the timer state machine with transitions, validation guards,
 * and integration with persistence layer (MMKV + Native SharedPreferences).
 *
 * Grace period handling is delegated to GraceWatchdog.
 */

import { v4 as uuidv4 } from 'uuid';
import { getSettings } from './SettingsService';
import {
  TimerState,
  SessionData,
  LOCK_IN_PRESET,
  DEEP_LAB_PRESET,
  TimerCyclePreset,
} from './TimerTypes';
import {
  saveTimerState,
  loadTimerState,
  clearTimerState,
  updateTimerState,
} from './TimerPersistence';
import {
  graceWatchdog,
  isWithinGraceWindow,
} from './GraceWatchdog';
import {
  scheduleFocusEndAlarm,
  scheduleBreakEndAlarm,
  cancelAllSessionAlarms,
} from './AlarmScheduler';
import {
  NativeTimerState,
  TimerState as NativeTimerStateData,
} from './NativeTimerState';
import { dbService } from '../database/DatabaseService';

export type BlockType = 'LOCK_IN' | 'DEEP_LAB' | 'LIFE';
export type TimerEventCallback = (session: SessionData) => void;
export type TimerErrorCallback = (error: Error) => void;

export interface TimerEngineConfig {
  onStateChange?: TimerEventCallback;
  onFocusComplete?: TimerEventCallback;
  onBreakComplete?: TimerEventCallback;
  onInterrupted?: TimerEventCallback;
  onGraceTimeout?: TimerEventCallback;
  onError?: TimerErrorCallback;
}

export class TimerEngine {
  private config: TimerEngineConfig;

  /**
   * Cancel function returned by GraceWatchdog.
   * Only one grace watchdog can be active per TimerEngine instance.
   */
  private graceWatchdogCancel: (() => void) | null = null;

  /**
   * Serializes native SharedPreferences writes.
   *
   * This prevents an older RUNNING_FOCUS or RUNNING_BREAK write
   * from overwriting a newer state during rapid timer transitions.
   */
  private nativeStateQueue: Promise<void> = Promise.resolve();

  /** Outbox writes that have been started. See settled(). */
  private outboxWrites: Promise<unknown> = Promise.resolve();

  constructor(config: TimerEngineConfig = {}) {
    this.config = config;
  }

  /**
   * Start a new focus session.
   *
   * A new session can start when:
   * - No previous session exists.
   * - Previous session is INTERRUPTED.
   * - Previous session is IDLE and still within its grace window.
   *
   * Starting a new session always generates a new UUID.
   */
  async startFocus(
    blockId: string,
    taskTitle: string,
    blockType: BlockType,
    logicalDay: string,
    slotIndex: number
  ): Promise<SessionData> {
    try {
      this.validateBlockId(blockId);
      this.validateTaskTitle(taskTitle);
      this.validateSlotIndex(slotIndex);

      const previousSession = this.checkNoActiveSession();

      const preset = this.getPresetForBlockType(blockType);
      const { defaultFocusMin } = getSettings();

      const focusDurationMs =
        blockType === 'LOCK_IN'
          ? Math.max(1, defaultFocusMin) * 60 * 1000
          : preset.focusDurationMs;

      // For short LOCK_IN test sessions, use a 1-minute break.
      const breakDurationMs =
        blockType === 'LOCK_IN' && defaultFocusMin < 5
          ? 60 * 1000
          : preset.breakDurationMs;

      const now = Date.now();

      const session: SessionData = {
        sessionId: uuidv4(),
        blockId,
        taskTitle,
        state: TimerState.RUNNING_FOCUS,
        focusDurationMs,
        breakDurationMs,
        startTimeMs: now,
        breakStartTimeMs: null,
        idleStartTimeMs: null,
        logicalDay,
        slotIndex,
        createdAt: now,
        updatedAt: now,
      };

      // Stop the previous IDLE session's watchdog before replacing its
      // active MMKV state with the new session.
      this.cancelGraceWatchdog();

      // The previous session has already completed its focus/break cycle.
      // Cancel any remaining alarms associated with it.
      if (previousSession) {
        try {
          void cancelAllSessionAlarms(previousSession.sessionId).catch(
            (error) => {
              console.warn(
                '[TimerEngine] Failed to cancel previous session alarms:',
                error
              );
            }
          );
        } catch (error) {
          console.warn(
            '[TimerEngine] Error cancelling previous session alarms:',
            error
          );
        }
      }

      if (previousSession) {
        this.emitOutboxEvent('TIMER_COMPLETED', previousSession);
      }

      saveTimerState(session);
      this.syncNativeState(session);
      this.emitOutboxEvent('TIMER_STARTED', session, blockType);

      // Use the actual session duration, including any Settings override.
      const focusEndTime = now + session.focusDurationMs;

      try {
        await scheduleFocusEndAlarm(session.sessionId, focusEndTime);
      } catch (alarmError) {
        console.warn(
          '[TimerEngine] Failed to schedule focus end alarm:',
          alarmError
        );
      }

      this.config.onStateChange?.(session);

      return session;
    } catch (error) {
      this.handleError(error as Error);
      throw error;
    }
  }

  /**
   * Transition from RUNNING_FOCUS to RUNNING_BREAK.
   *
   * transitionAtMs should be the original Focus deadline, not
   * the time at which JavaScript happens to process the transition.
   *
   * Repeated calls are safe and do not emit duplicate outbox events.
   */
  async transitionToBreak(
    transitionAtMs?: number
  ): Promise<SessionData> {
    try {
      const session = loadTimerState();

      if (!session) {
        throw new Error('No active session');
      }

      // A native alarm and the countdown may complete almost
      // simultaneously. Treat an already-completed transition as success.
      if (
        session.state === TimerState.RUNNING_BREAK ||
        session.state === TimerState.IDLE
      ) {
        return session;
      }

      if (session.state !== TimerState.RUNNING_FOCUS) {
        throw new Error(
          `Invalid transition: ${session.state} → RUNNING_BREAK`
        );
      }

      const completedAt =
        typeof transitionAtMs === 'number' &&
        Number.isFinite(transitionAtMs) &&
        transitionAtMs > 0
          ? transitionAtMs
          : Date.now();

      const updated = updateTimerState({
        state: TimerState.RUNNING_BREAK,
        breakStartTimeMs: completedAt,
      });

      if (!updated) {
        throw new Error('Failed to update session state');
      }

      // Native state mirroring is serialized internally.
      this.syncNativeState(updated);

      // Record the actual Focus completion in SQLite outbox.
      this.emitOutboxEvent('TIMER_FOCUS_END', updated);

      const breakEndTime = completedAt + updated.breakDurationMs;

      /*
       * The native AlarmReceiver also schedules the Break alarm.
       * Scheduling it here is intentional: it provides a fallback
       * when the JS countdown performs the transition first.
       *
       * Both paths use the same alarm ID and deadline.
       */
      if (breakEndTime > Date.now()) {
        try {
          await scheduleBreakEndAlarm(
            updated.sessionId,
            breakEndTime
          );
        } catch (alarmError) {
          console.warn(
            '[TimerEngine] Failed to schedule break end alarm:',
            alarmError
          );
        }
      }

      this.config.onFocusComplete?.(updated);
      this.config.onStateChange?.(updated);

      return updated;
    } catch (error) {
      this.handleError(error as Error);
      throw error;
    }
  }

  /**
   * Transition from RUNNING_BREAK to IDLE.
   *
   * transitionAtMs should be the original Break deadline.
   * The session enters its grace window from this timestamp.
   *
   * Repeated calls are safe and do not emit duplicate outbox events.
   */
  transitionToIdle(
    transitionAtMs?: number
  ): SessionData {
    try {
      const session = loadTimerState();

      if (!session) {
        throw new Error('No active session');
      }

      // Avoid duplicate completion when the countdown and native alarm
      // process the same Break deadline.
      if (session.state === TimerState.IDLE) {
        return session;
      }

      if (session.state !== TimerState.RUNNING_BREAK) {
        throw new Error(
          `Invalid transition: ${session.state} → IDLE`
        );
      }

      const completedAt =
        typeof transitionAtMs === 'number' &&
        Number.isFinite(transitionAtMs) &&
        transitionAtMs > 0
          ? transitionAtMs
          : Date.now();

      const updated = updateTimerState({
        state: TimerState.IDLE,
        idleStartTimeMs: completedAt,
      });

      if (!updated) {
        throw new Error('Failed to update session state');
      }

      this.syncNativeState(updated);

      // Record the actual Break completion in SQLite outbox.
      this.emitOutboxEvent('TIMER_BREAK_END', updated);

      // Start the shared GraceWatchdog implementation.
      // It calculates its deadline from idleStartTimeMs.
      this.startGraceWatchdog(updated);

      this.config.onBreakComplete?.(updated);
      this.config.onStateChange?.(updated);

      return updated;
    } catch (error) {
      this.handleError(error as Error);
      throw error;
    }
  }

  /**
   * Cancel the current session.
   *
   * Cancelling during Focus interrupts the session. Once Focus has ended
   * the session counts as completed, so cancelling only ends the Break.
   */
  async cancel(): Promise<void> {
    try {
      const session = loadTimerState();

      if (!session) {
        throw new Error('No active session to cancel');
      }

      this.cancelGraceWatchdog();

      try {
        await cancelAllSessionAlarms(session.sessionId);
      } catch (alarmError) {
        console.warn(
          '[TimerEngine] Failed to cancel alarms:',
          alarmError
        );
      }

      // Re-read the state: Focus may have ended while alarms were cancelled.
      const latest = loadTimerState() ?? session;
      const focusCompleted =
        latest.state === TimerState.RUNNING_BREAK ||
        latest.state === TimerState.IDLE;

      const updated = updateTimerState(
        focusCompleted
          ? {
              state: TimerState.IDLE,
              idleStartTimeMs: latest.idleStartTimeMs ?? Date.now(),
            }
          : { state: TimerState.INTERRUPTED }
      );

      if (!updated) {
        throw new Error('Failed to update session state');
      }

      if (focusCompleted) {
        this.emitOutboxEvent('TIMER_COMPLETED', updated);
      } else {
        this.emitOutboxEvent('TIMER_INTERRUPTED', updated);
        this.config.onInterrupted?.(updated);
      }

      this.config.onStateChange?.(updated);

      clearTimerState();
      this.clearNativeState();
    } catch (error) {
      this.handleError(error as Error);
      throw error;
    }
  }

  /**
   * Resolves once pending outbox and native state writes are done.
   */
  async settled(): Promise<void> {
    await this.outboxWrites;
    await this.nativeStateQueue;
  }

  /**
   * Get the current persisted session.
   */
  getCurrentSession(): SessionData | null {
    return loadTimerState();
  }

  /**
   * Reconcile MMKV state with the native SharedPreferences mirror.
   *
   * AlarmReceiver can complete timer transitions while the JavaScript
   * runtime is suspended or the application is closed.
   *
   * This method replays missed transitions through TimerEngine so that
   * the SQLite outbox receives the corresponding events.
   */
  async reconcileNativeState(
    nativeState: NativeTimerStateData
  ): Promise<SessionData | null> {
    try {
      let current = loadTimerState();

      if (!current) {
        return null;
      }

      // Never apply an old native session to a newer MMKV session.
      if (current.sessionId !== nativeState.sessionId) {
        console.warn(
          '[TimerEngine] Native reconciliation skipped: session mismatch',
          {
            mmkvSessionId: current.sessionId,
            nativeSessionId: nativeState.sessionId,
          }
        );

        return current;
      }

      const nativeHasReachedBreak =
        nativeState.state === 'RUNNING_BREAK' ||
        nativeState.state === 'IDLE';

      /*
       * Recover Focus → Break if the receiver already transitioned
       * the native state while MMKV still contains RUNNING_FOCUS.
       */
      if (
        current.state === TimerState.RUNNING_FOCUS &&
        nativeHasReachedBreak
      ) {
        const expectedFocusEnd =
          (current.startTimeMs ?? current.createdAt) +
          current.focusDurationMs;

        const focusEndTimeMs =
          nativeState.breakStartTimeMs &&
          nativeState.breakStartTimeMs > 0
            ? nativeState.breakStartTimeMs
            : nativeState.focusEndTimeMs &&
                nativeState.focusEndTimeMs > 0
              ? nativeState.focusEndTimeMs
              : expectedFocusEnd;

        console.log(
          '[TimerEngine] Reconciling missed Focus transition:',
          {
            sessionId: current.sessionId,
            focusEndTimeMs,
          }
        );

        await this.transitionToBreak(focusEndTimeMs);

        // Reload because the transition may have updated or cleared state.
        current = loadTimerState();

        if (!current || current.sessionId !== nativeState.sessionId) {
          return current;
        }
      }

      /*
       * Recover Break → IDLE if native already completed the Break.
       */
      if (
        current.state === TimerState.RUNNING_BREAK &&
        nativeState.state === 'IDLE'
      ) {
        const fallbackBreakStart =
          current.breakStartTimeMs ??
          nativeState.breakStartTimeMs ??
          (current.startTimeMs ?? current.createdAt) +
            current.focusDurationMs;

        const fallbackBreakEnd =
          fallbackBreakStart + current.breakDurationMs;

        const breakEndTimeMs =
          nativeState.breakEndTimeMs &&
          nativeState.breakEndTimeMs > 0
            ? nativeState.breakEndTimeMs
            : nativeState.idleStartTimeMs &&
                nativeState.idleStartTimeMs > 0
              ? nativeState.idleStartTimeMs
              : fallbackBreakEnd;

        console.log(
          '[TimerEngine] Reconciling missed Break transition:',
          {
            sessionId: current.sessionId,
            breakEndTimeMs,
          }
        );

        this.transitionToIdle(breakEndTimeMs);

        current = loadTimerState();
      }

      return current;
    } catch (error) {
      this.handleError(error as Error);
      throw error;
    }
  }

  /**
   * Check whether an active session exists.
   *
   * IDLE is considered active only while its grace window is valid.
   */
  hasActiveSession(): boolean {
    const session = loadTimerState();

    if (!session || session.state === TimerState.INTERRUPTED) {
      return false;
    }

    if (session.state === TimerState.IDLE) {
      return isWithinGraceWindow(session);
    }

    return true;
  }

  /**
   * Restore the grace watchdog after application startup.
   *
   * Call this after MMKV is available and application bootstrap
   * has completed.
   */
  restoreGraceWatchdog(): void {
    const session = loadTimerState();

    if (!session || session.state !== TimerState.IDLE) {
      return;
    }

    // A legacy or corrupted IDLE session without a timestamp cannot
    // safely resume its grace window. Finalize it immediately.
    if (!session.idleStartTimeMs) {
      this.handleGraceTimeout(session.sessionId);
      return;
    }

    this.startGraceWatchdog(session);
  }

  /**
   * Schedule the current phase's alarm again at its original deadline.
   *
   * Android drops alarms on reboot and force stop. Scheduling an alarm that
   * still exists only replaces it, because the alarm ID is the same.
   */
  async restoreAlarms(): Promise<void> {
    const session = loadTimerState();

    if (!session) {
      return;
    }

    try {
      if (session.state === TimerState.RUNNING_FOCUS) {
        const focusEnd =
          (session.startTimeMs ?? session.createdAt) +
          session.focusDurationMs;

        if (focusEnd > Date.now()) {
          await scheduleFocusEndAlarm(session.sessionId, focusEnd);
        }
      } else if (
        session.state === TimerState.RUNNING_BREAK &&
        session.breakStartTimeMs
      ) {
        const breakEnd =
          session.breakStartTimeMs + session.breakDurationMs;

        if (breakEnd > Date.now()) {
          await scheduleBreakEndAlarm(session.sessionId, breakEnd);
        }
      }
    } catch (error) {
      console.warn('[TimerEngine] Failed to restore alarms:', error);
    }
  }

  /**
   * Complete and clear the current session.
   */
  async completeSession(): Promise<void> {
    const session = loadTimerState();

    this.cancelGraceWatchdog();

    if (session) {
      this.emitOutboxEvent('TIMER_COMPLETED', {
        ...session,
        updatedAt: Date.now(),
      });

      try {
        await cancelAllSessionAlarms(session.sessionId);
      } catch (alarmError) {
        console.warn(
          '[TimerEngine] Failed to cancel alarms during completion:',
          alarmError
        );
      }
    }

    clearTimerState();
    this.clearNativeState();
  }

  /**
   * Mirror the current session into native SharedPreferences.
   *
   * Writes are queued to preserve the transition order:
   * RUNNING_FOCUS → RUNNING_BREAK → IDLE.
   */
  private syncNativeState(session: SessionData): void {
    try {
      if (!NativeTimerState.isAvailable()) {
        return;
      }

      const startTimeMs =
        session.startTimeMs ?? session.createdAt;

      const focusEndTimeMs =
        startTimeMs + session.focusDurationMs;

      const breakStartTimeMs =
        session.breakStartTimeMs ?? 0;

      const breakEndTimeMs =
        breakStartTimeMs > 0
          ? breakStartTimeMs + session.breakDurationMs
          : 0;

      const idleStartTimeMs =
        session.idleStartTimeMs ?? 0;

      this.nativeStateQueue = this.nativeStateQueue
        .catch(() => undefined)
        .then(async () => {
          await NativeTimerState.saveTimerState(
            session.sessionId,
            {
              sessionId: session.sessionId,
              blockId: session.blockId,
              taskTitle: session.taskTitle,
              state: session.state,
              focusDurationMs: session.focusDurationMs,
              breakDurationMs: session.breakDurationMs,
              startTimeMs,
              focusEndTimeMs,
              breakStartTimeMs,
              breakEndTimeMs,
              idleStartTimeMs,
              logicalDay: session.logicalDay,
              slotIndex: session.slotIndex,
            }
          );
        })
        .catch((error) => {
          console.warn(
            '[TimerEngine] Failed to mirror native state:',
            error
          );
        });
    } catch (error) {
      console.warn(
        '[TimerEngine] Native state sync error:',
        error
      );
    }
  }

  /**
   * Clear the native shared timer state.
   *
   * This operation is queued after preceding native writes, so an older
   * save operation cannot recreate a session after it has been cleared.
   */
  private clearNativeState(): void {
    try {
      if (!NativeTimerState.isAvailable()) {
        return;
      }

      this.nativeStateQueue = this.nativeStateQueue
        .catch(() => undefined)
        .then(async () => {
          await NativeTimerState.clearTimerState();
        })
        .catch((error) => {
          console.warn(
            '[TimerEngine] Failed to clear native state:',
            error
          );
        });
    } catch (error) {
      console.warn(
        '[TimerEngine] Native state clear error:',
        error
      );
    }
  }

  private validateBlockId(blockId: string): void {
    if (!blockId || blockId.trim().length === 0) {
      throw new Error('Block ID is required');
    }
  }

  private validateTaskTitle(taskTitle: string): void {
    if (!taskTitle || taskTitle.trim().length === 0) {
      throw new Error('Task title is required');
    }
  }

  private validateSlotIndex(slotIndex: number): void {
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 47) {
      throw new Error(
        `Slot index must be 0-47, got ${slotIndex}`
      );
    }
  }

  /**
   * Validate whether a new session may start.
   *
   * Returns the previous IDLE session when a new session starts
   * within its grace window.
   *
   * If the grace window has expired, the previous session is first
   * completed and its active state is cleared.
   */
  private checkNoActiveSession(): SessionData | null {
    const existing = loadTimerState();

    if (!existing || existing.state === TimerState.INTERRUPTED) {
      return null;
    }

    // Starting a new focus session is allowed during the grace window.
    if (existing.state === TimerState.IDLE) {
      if (isWithinGraceWindow(existing)) {
        return existing;
      }

      // Grace has expired. Finalize the previous session before
      // allowing the new session to start.
      this.handleGraceTimeout(existing.sessionId);

      return null;
    }

    // RUNNING_FOCUS and RUNNING_BREAK must never be overwritten.
    throw new Error(
      'Cannot start new session: active session exists. Cancel current session first.'
    );
  }

  private getPresetForBlockType(
    blockType: BlockType
  ): TimerCyclePreset {
    switch (blockType) {
      case 'LOCK_IN':
        return LOCK_IN_PRESET;

      case 'DEEP_LAB':
        return DEEP_LAB_PRESET;

      case 'LIFE':
        throw new Error('LIFE blocks do not have timer cycles');

      default:
        throw new Error(`Unknown block type: ${blockType}`);
    }
  }

  /**
   * Start the shared grace watchdog.
   *
   * GraceWatchdog calculates the deadline from idleStartTimeMs,
   * so restoring the watchdog does not restart the 10-minute period.
   */
  private startGraceWatchdog(session: SessionData): void {
    this.cancelGraceWatchdog();

    let timeoutFiredSynchronously = false;

    const cancel = graceWatchdog(
      session,
      (sessionId) => {
        timeoutFiredSynchronously = true;

        this.graceWatchdogCancel = null;
        this.handleGraceTimeout(sessionId);
      }
    );

    // graceWatchdog may invoke onTimeout synchronously if the grace
    // period has already expired. Do not retain a stale cancel function.
    if (!timeoutFiredSynchronously) {
      this.graceWatchdogCancel = cancel;
    }
  }

  /**
   * Cancel the current grace watchdog.
   */
  private cancelGraceWatchdog(): void {
    const cancel = this.graceWatchdogCancel;

    this.graceWatchdogCancel = null;

    cancel?.();
  }

  /**
   * Handle grace timeout for a specific session.
   *
   * An IDLE session has finished its Focus, so it is completed here.
   * The session ID check protects a newer session from being
   * finalized by an old watchdog callback.
   */
  private handleGraceTimeout(sessionId: string): void {
    this.cancelGraceWatchdog();

    const session = loadTimerState();

    if (
      !session ||
      session.sessionId !== sessionId ||
      session.state !== TimerState.IDLE
    ) {
      return;
    }

    // Queue the completion event before clearing active MMKV state.
    this.emitOutboxEvent('TIMER_COMPLETED', session);

    this.config.onGraceTimeout?.(session);
    this.config.onStateChange?.(session);

    clearTimerState();
    this.clearNativeState();
  }

  /**
   * Insert an event into the SQLite outbox.
   *
   * The outbox remains the synchronization mechanism for timer events.
   * It is independent of the active MMKV timer state.
   */
  private emitOutboxEvent(
    eventType: string,
    session: SessionData,
    blockType?: BlockType
  ): void {
    try {
      if (!dbService.isInitialized()) {
        console.warn(
          `[TimerEngine] Cannot emit ${eventType}: database is not initialized`
        );
        return;
      }

      const resolvedBlockType =
        blockType ??
        (session.focusDurationMs >= 45 * 60_000
          ? 'DEEP_LAB'
          : 'LOCK_IN');

      const write = dbService
        .createOutboxEvent(eventType, {
          session_id: session.sessionId,
          block_id: session.blockId,
          task_title: session.taskTitle,
          block_type: resolvedBlockType,
          logical_day: session.logicalDay,
          slot_index: session.slotIndex,
          planned_duration_ms: session.focusDurationMs,
          state: session.state,
          actual_start_ms: session.startTimeMs,
          actual_end_ms:
            session.breakStartTimeMs ?? session.updatedAt,
          actual_break_end_ms: session.idleStartTimeMs,
        })
        .catch((error) => {
          console.warn(
            `[TimerEngine] Failed to emit outbox event ${eventType}:`,
            error
          );
        });

      this.outboxWrites = Promise.all([this.outboxWrites, write]);
    } catch (error) {
      console.warn(
        `[TimerEngine] Error preparing outbox event ${eventType}:`,
        error
      );
    }
  }

  private handleError(error: Error): void {
    console.error('[TimerEngine] Error:', error);
    this.config.onError?.(error);
  }
}
