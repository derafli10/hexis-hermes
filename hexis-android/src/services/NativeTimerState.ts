import { NativeModules, Platform } from 'react-native';

/**
 * Timer state data structure matching the native module interface.
 * 
 * This represents the complete state needed to restore a timer session
 * after device reboot or app restart.
 */
export interface TimerState {
  sessionId: string;
  blockId: string;
  taskTitle: string;
  state: 'PLANNED' | 'RUNNING_FOCUS' | 'RUNNING_BREAK' | 'IDLE' | 'INTERRUPTED';
  focusDurationMs: number;
  breakDurationMs: number;
  startTimeMs: number;
  focusEndTimeMs?: number;
  breakStartTimeMs?: number;
  breakEndTimeMs?: number;
  idleStartTimeMs?: number;
  logicalDay: string;
  slotIndex: number;
}

/**
 * Native module interface for TimerStateModule.
 */
interface TimerStateModuleInterface {
  saveTimerState(sessionId: string, state: string): Promise<boolean>;
  loadTimerState(): Promise<TimerState | null>;
  clearTimerState(): Promise<boolean>;
  clearTimerStateIfSession(sessionId: string): Promise<boolean>;
}

/**
 * Error thrown when native module operations fail.
 */
export class NativeTimerStateError extends Error {
  constructor(
    message: string,
    public readonly code?: string,
    public readonly nativeError?: Error
  ) {
    super(message);
    this.name = 'NativeTimerStateError';
  }
}

/**
 * TypeScript wrapper for the native TimerStateModule.
 * 
 * Provides a SharedPreferences mirror of MMKV timer state to enable
 * BootCompletedReceiver to restore timer state after device reboot.
 * 
 * The receiver cannot access MMKV directly, so SharedPreferences acts
 * as a redundant persistence layer specifically for boot restoration.
 * 
 * Requirements: FR-5 (Timer Hardening), NFR-Reliability
 * Design: Native Integration §11.2 (SharedPreferences Mirror)
 * 
 * @example
 * ```typescript
 * // Save timer state
 * await NativeTimerState.saveTimerState('session-123', {
 *   sessionId: 'session-123',
 *   blockId: 'block-456',
 *   taskTitle: 'Deep Work',
 *   state: 'RUNNING_FOCUS',
 *   focusDurationMs: 1380000, // 23 minutes
 *   breakDurationMs: 420000,  // 7 minutes
 *   startTimeMs: Date.now(),
 *   logicalDay: '2025-01-15',
 *   slotIndex: 10
 * });
 * 
 * // Load timer state
 * const state = await NativeTimerState.loadTimerState();
 * if (state) {
 *   console.log('Restored session:', state.sessionId);
 * }
 * 
 * // Clear timer state
 * await NativeTimerState.clearTimerState();
 * ```
 */
class NativeTimerStateWrapper {
  private module: TimerStateModuleInterface | null = null;

  constructor() {
    if (Platform.OS === 'android') {
      this.module = NativeModules.TimerStateModule;
      
      if (!this.module) {
        console.warn(
          'TimerStateModule is not available. ' +
          'SharedPreferences mirror will not work. ' +
          'Timer restoration after reboot will fail.'
        );
      }
    }
  }

  /**
   * Checks if the native module is available.
   * 
   * @returns true if module is available (Android only), false otherwise
   */
  isAvailable(): boolean {
    return this.module !== null;
  }

  /**
   * Saves timer state to SharedPreferences.
   * 
   * This should be called on every timer state transition to ensure
   * boot restoration can recover the most recent state.
   * 
   * @param sessionId - Unique session identifier
   * @param state - Complete timer state object
   * @throws {NativeTimerStateError} If save operation fails
   * @returns Promise that resolves to true on success
   */
  async saveTimerState(sessionId: string, state: TimerState): Promise<boolean> {
    if (!this.module) {
      throw new NativeTimerStateError(
        'TimerStateModule is not available',
        'MODULE_UNAVAILABLE'
      );
    }

    try {
      // Serialize state to JSON string for native module
      const stateJson = JSON.stringify({
        blockId: state.blockId,
        taskTitle: state.taskTitle,
        state: state.state,
        focusDurationMs: state.focusDurationMs,
        breakDurationMs: state.breakDurationMs,
        startTimeMs: state.startTimeMs,
        focusEndTimeMs: state.focusEndTimeMs || 0,
        breakEndTimeMs: state.breakEndTimeMs || 0,
        breakStartTimeMs: state.breakStartTimeMs || 0,
        idleStartTimeMs: state.idleStartTimeMs || 0,
        logicalDay: state.logicalDay,
        slotIndex: state.slotIndex,
      });

      const result = await this.module.saveTimerState(sessionId, stateJson);
      return result;
    } catch (error) {
      throw new NativeTimerStateError(
        'Failed to save timer state',
        'SAVE_ERROR',
        error as Error
      );
    }
  }

  /**
   * Loads timer state from SharedPreferences.
   * 
   * Returns null if no active timer state exists.
   * 
   * @throws {NativeTimerStateError} If load operation fails
   * @returns Promise that resolves to TimerState or null
   */
  async loadTimerState(): Promise<TimerState | null> {
    if (!this.module) {
      throw new NativeTimerStateError(
        'TimerStateModule is not available',
        'MODULE_UNAVAILABLE'
      );
    }

    try {
      const state = await this.module.loadTimerState();
      return state;
    } catch (error) {
      throw new NativeTimerStateError(
        'Failed to load timer state',
        'LOAD_ERROR',
        error as Error
      );
    }
  }

  /**
   * Clears all timer state from SharedPreferences.
   * 
   * Should be called when a session completes or is interrupted
   * to clean up persisted state.
   * 
   * @throws {NativeTimerStateError} If clear operation fails
   * @returns Promise that resolves to true on success
   */
  async clearTimerState(): Promise<boolean> {
    if (!this.module) {
      throw new NativeTimerStateError(
        'TimerStateModule is not available',
        'MODULE_UNAVAILABLE'
      );
    }

    try {
      const result = await this.module.clearTimerState();
      return result;
    } catch (error) {
      throw new NativeTimerStateError(
        'Failed to clear timer state',
        'CLEAR_ERROR',
        error as Error
      );
    }
  }
  async clearTimerStateIfSession(
    sessionId: string
  ): Promise<boolean> {
    if (!this.module) {
      throw new NativeTimerStateError(
        'TimerStateModule is not available',
        'MODULE_UNAVAILABLE'
      );
    }

    try {
      return await this.module.clearTimerStateIfSession(sessionId);
    } catch (error) {
      throw new NativeTimerStateError(
        'Failed to conditionally clear native timer state',
        'CLEAR_IF_SESSION_ERROR',
        error as Error
      );
    }
  }
}

/**
 * Singleton instance of NativeTimerState wrapper.
 * 
 * Use this export to interact with the native timer state module.
 */
export const NativeTimerState = new NativeTimerStateWrapper();
