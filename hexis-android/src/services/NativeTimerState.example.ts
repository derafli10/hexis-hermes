/**
 * Usage Examples for NativeTimerState Module
 * 
 * This file demonstrates how to use the NativeTimerState module
 * in various scenarios within the Hexis application.
 */

import { NativeTimerState, TimerState, NativeTimerStateError } from './NativeTimerState';

/**
 * Example 1: Basic Save and Load Pattern
 * 
 * This is the most common usage pattern - save state during timer transitions,
 * then load it when needed (e.g., after app restart or device reboot).
 */
export async function exampleBasicSaveLoad() {
  try {
    // Create a timer state object
    const timerState: TimerState = {
      sessionId: 'session-abc-123',
      blockId: 'block-def-456',
      taskTitle: 'Deep Work - Algorithm Design',
      state: 'RUNNING_FOCUS',
      focusDurationMs: 1380000, // 23 minutes in milliseconds
      breakDurationMs: 420000,  // 7 minutes in milliseconds
      startTimeMs: Date.now(),
      logicalDay: '2025-01-15',
      slotIndex: 10,
    };

    // Save the state
    console.log('Saving timer state...');
    await NativeTimerState.saveTimerState(timerState.sessionId, timerState);
    console.log('✓ Timer state saved successfully');

    // Later, load the state (e.g., after reboot)
    console.log('Loading timer state...');
    const loadedState = await NativeTimerState.loadTimerState();
    
    if (loadedState) {
      console.log('✓ Timer state loaded:', loadedState);
      return loadedState;
    } else {
      console.log('No saved timer state found');
      return null;
    }
  } catch (error) {
    if (error instanceof NativeTimerStateError) {
      console.error('Native timer state error:', error.code, error.message);
    } else {
      console.error('Unexpected error:', error);
    }
    throw error;
  }
}

/**
 * Example 2: Timer State Transitions with Persistence
 * 
 * Demonstrates how to persist state during different timer transitions.
 */
export class TimerStateManager {
  private currentState: TimerState | null = null;

  /**
   * Start a focus session and persist the state
   */
  async startFocusSession(blockId: string, taskTitle: string, logicalDay: string, slotIndex: number) {
    const sessionId = `session-${Date.now()}`;
    
    this.currentState = {
      sessionId,
      blockId,
      taskTitle,
      state: 'RUNNING_FOCUS',
      focusDurationMs: 1380000, // 23 minutes for Lock-In
      breakDurationMs: 420000,  // 7 minutes break
      startTimeMs: Date.now(),
      logicalDay,
      slotIndex,
    };

    // Persist to SharedPreferences for boot restoration
    await NativeTimerState.saveTimerState(sessionId, this.currentState);
    console.log('Focus session started and persisted');
    
    return sessionId;
  }

  /**
   * Transition to break period
   */
  async transitionToBreak() {
    if (!this.currentState) {
      throw new Error('No active session');
    }

    const now = Date.now();
    this.currentState = {
      ...this.currentState,
      state: 'RUNNING_BREAK',
      focusEndTimeMs: now,
    };

    // Update persisted state
    await NativeTimerState.saveTimerState(
      this.currentState.sessionId,
      this.currentState
    );
    console.log('Transitioned to break and persisted');
  }

  /**
   * Transition to idle state
   */
  async transitionToIdle() {
    if (!this.currentState) {
      throw new Error('No active session');
    }

    const now = Date.now();
    this.currentState = {
      ...this.currentState,
      state: 'IDLE',
      breakEndTimeMs: now,
    };

    // Update persisted state
    await NativeTimerState.saveTimerState(
      this.currentState.sessionId,
      this.currentState
    );
    console.log('Transitioned to idle and persisted');
  }

  /**
   * Complete the session and clear persisted state
   */
  async completeSession() {
    if (!this.currentState) {
      throw new Error('No active session');
    }

    console.log('Completing session:', this.currentState.sessionId);
    
    // Clear SharedPreferences since session is done
    await NativeTimerState.clearTimerState();
    this.currentState = null;
    
    console.log('Session completed and state cleared');
  }

  /**
   * Restore session after reboot
   */
  async restoreSession(): Promise<boolean> {
    const savedState = await NativeTimerState.loadTimerState();
    
    if (!savedState) {
      console.log('No session to restore');
      return false;
    }

    // Calculate elapsed time
    const elapsedMs = Date.now() - savedState.startTimeMs;
    
    if (savedState.state === 'RUNNING_FOCUS') {
      const remainingFocusMs = savedState.focusDurationMs - elapsedMs;
      
      if (remainingFocusMs > 0) {
        console.log(`Restoring focus session with ${remainingFocusMs}ms remaining`);
        this.currentState = savedState;
        return true;
      } else {
        console.log('Focus period already ended during downtime');
        // Could transition to break or handle as needed
        return false;
      }
    } else if (savedState.state === 'RUNNING_BREAK') {
      const breakElapsed = Date.now() - (savedState.focusEndTimeMs || savedState.startTimeMs);
      const remainingBreakMs = savedState.breakDurationMs - breakElapsed;
      
      if (remainingBreakMs > 0) {
        console.log(`Restoring break session with ${remainingBreakMs}ms remaining`);
        this.currentState = savedState;
        return true;
      } else {
        console.log('Break period already ended during downtime');
        return false;
      }
    }

    return false;
  }
}

/**
 * Example 3: Error Handling Patterns
 * 
 * Demonstrates proper error handling when using NativeTimerState.
 */
export async function exampleErrorHandling() {
  try {
    // Always check if module is available first
    if (!NativeTimerState.isAvailable()) {
      console.warn('NativeTimerState not available on this platform');
      // Fall back to alternative persistence (e.g., MMKV only)
      return;
    }

    // Attempt save operation
    const state: TimerState = {
      sessionId: 'test-session',
      blockId: 'test-block',
      taskTitle: 'Test Task',
      state: 'RUNNING_FOCUS',
      focusDurationMs: 1500000,
      breakDurationMs: 300000,
      startTimeMs: Date.now(),
      logicalDay: '2025-01-15',
      slotIndex: 0,
    };

    await NativeTimerState.saveTimerState(state.sessionId, state);
    console.log('Save successful');

  } catch (error) {
    if (error instanceof NativeTimerStateError) {
      // Handle specific native module errors
      switch (error.code) {
        case 'MODULE_UNAVAILABLE':
          console.error('Module not loaded - check native build');
          // Maybe disable timer functionality
          break;
          
        case 'SAVE_ERROR':
          console.error('Failed to save state:', error.message);
          // Retry or use fallback persistence
          break;
          
        case 'LOAD_ERROR':
          console.error('Failed to load state:', error.message);
          // Start fresh without restored state
          break;
          
        case 'CLEAR_ERROR':
          console.error('Failed to clear state:', error.message);
          // Log but don't block - state will be overwritten next save
          break;
          
        default:
          console.error('Unknown native error:', error.message);
      }
      
      // Access underlying native error if available
      if (error.nativeError) {
        console.error('Native error details:', error.nativeError);
      }
    } else {
      // Handle unexpected errors
      console.error('Unexpected error:', error);
    }
  }
}

/**
 * Example 4: Integration with Boot Restoration Flow
 * 
 * This demonstrates how App.tsx would use NativeTimerState
 * to restore timer state after device reboot.
 */
export async function exampleBootRestoration() {
  console.log('App launched - checking for timer restoration...');

  if (!NativeTimerState.isAvailable()) {
    console.log('Platform does not support boot restoration');
    return;
  }

  try {
    // Load saved state from SharedPreferences
    const savedState = await NativeTimerState.loadTimerState();

    if (!savedState) {
      console.log('No saved timer state - normal startup');
      return;
    }

    console.log('Found saved timer state:', savedState.sessionId);

    // Calculate elapsed time since timer started
    const now = Date.now();
    const elapsedMs = now - savedState.startTimeMs;

    console.log(`Timer was running for ${elapsedMs}ms before reboot`);

    // Restore based on current state
    if (savedState.state === 'RUNNING_FOCUS') {
      const remainingFocusMs = savedState.focusDurationMs - elapsedMs;

      if (remainingFocusMs > 0) {
        console.log(`Resuming focus with ${remainingFocusMs}ms remaining`);
        // Resume timer with remaining time
        // timerEngine.resumeFocus(savedState.sessionId, remainingFocusMs);
      } else {
        // Focus ended during reboot - check if break should start
        const timeSinceFocusEnd = elapsedMs - savedState.focusDurationMs;
        const remainingBreakMs = savedState.breakDurationMs - timeSinceFocusEnd;

        if (remainingBreakMs > 0) {
          console.log(`Starting break with ${remainingBreakMs}ms remaining`);
          // Start break period
          // timerEngine.startBreak(savedState.sessionId, remainingBreakMs);
        } else {
          console.log('Both focus and break completed during reboot');
          // Transition to idle or complete
          // timerEngine.transitionToIdle(savedState.sessionId);
        }
      }
    } else if (savedState.state === 'RUNNING_BREAK') {
      const breakStartMs = savedState.focusEndTimeMs || savedState.startTimeMs;
      const breakElapsedMs = now - breakStartMs;
      const remainingBreakMs = savedState.breakDurationMs - breakElapsedMs;

      if (remainingBreakMs > 0) {
        console.log(`Resuming break with ${remainingBreakMs}ms remaining`);
        // Resume break
        // timerEngine.resumeBreak(savedState.sessionId, remainingBreakMs);
      } else {
        console.log('Break completed during reboot - transitioning to idle');
        // Transition to idle
        // timerEngine.transitionToIdle(savedState.sessionId);
      }
    } else {
      console.log(`Timer in ${savedState.state} state - no restoration needed`);
    }

  } catch (error) {
    console.error('Failed to restore timer state:', error);
    // Continue with normal app startup
  }
}

/**
 * Example 5: Testing Helper Functions
 * 
 * Utility functions for testing NativeTimerState integration.
 */
export const TestHelpers = {
  /**
   * Create a mock timer state for testing
   */
  createMockState(overrides?: Partial<TimerState>): TimerState {
    return {
      sessionId: 'test-session-' + Date.now(),
      blockId: 'test-block-' + Date.now(),
      taskTitle: 'Test Task',
      state: 'RUNNING_FOCUS',
      focusDurationMs: 1380000,
      breakDurationMs: 420000,
      startTimeMs: Date.now(),
      logicalDay: new Date().toISOString().split('T')[0],
      slotIndex: 0,
      ...overrides,
    };
  },

  /**
   * Save and immediately load state to verify round-trip
   */
  async verifyRoundTrip(state: TimerState): Promise<boolean> {
    try {
      await NativeTimerState.saveTimerState(state.sessionId, state);
      const loaded = await NativeTimerState.loadTimerState();
      
      if (!loaded) return false;
      
      // Compare all fields
      return (
        loaded.sessionId === state.sessionId &&
        loaded.blockId === state.blockId &&
        loaded.taskTitle === state.taskTitle &&
        loaded.state === state.state &&
        loaded.focusDurationMs === state.focusDurationMs &&
        loaded.breakDurationMs === state.breakDurationMs &&
        loaded.startTimeMs === state.startTimeMs &&
        loaded.logicalDay === state.logicalDay &&
        loaded.slotIndex === state.slotIndex
      );
    } catch (error) {
      console.error('Round-trip verification failed:', error);
      return false;
    }
  },

  /**
   * Clean up test state
   */
  async cleanup(): Promise<void> {
    try {
      await NativeTimerState.clearTimerState();
      console.log('Test state cleaned up');
    } catch (error) {
      console.warn('Cleanup failed:', error);
    }
  },
};
