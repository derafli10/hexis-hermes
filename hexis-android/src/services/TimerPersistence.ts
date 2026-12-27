/**
 * Timer State Persistence Layer
 * 
 * Manages MMKV-based persistence of timer session state.
 * Ensures state survives app restarts, crashes, and device reboots.
 * 
 * Based on design.md §5.2 "Implement MMKV state persistence"
 */

import { createMMKV } from 'react-native-mmkv';
import { SessionData, MMKV_ACTIVE_SESSION_KEY } from './TimerTypes';

/**
 * MMKV storage instance with encryption enabled
 * 
 * Note: In production, the encryption key should be stored in
 * expo-secure-store or generated per-device. For MVP, using
 * a static key stored in the app binary.
 */
const storage = createMMKV({
  id: 'hexis-timer-storage',
  encryptionKey: 'hexis-timer-encryption-key-v1', // TODO: Use secure key storage in production
});

/**
 * Save timer state to MMKV
 * 
 * Persists the current session data to encrypted MMKV storage.
 * Called on every state transition to ensure crash resilience.
 * 
 * @param session - Current session data
 * @throws Error if serialization fails
 * 
 * @example
 * ```ts
 * const session: SessionData = {
 *   sessionId: 'uuid-123',
 *   state: TimerState.RUNNING_FOCUS,
 *   // ... other fields
 * };
 * saveTimerState(session);
 * ```
 */
export function saveTimerState(session: SessionData): void {
  try {
    const serialized = JSON.stringify(session);
    storage.set(MMKV_ACTIVE_SESSION_KEY, serialized);
  } catch (error) {
    console.error('[TimerPersistence] Failed to save timer state:', error);
    throw new Error('Failed to persist timer state');
  }
}

/**
 * Load timer state from MMKV
 * 
 * Restores the most recent session data on app launch.
 * Returns null if no session exists or deserialization fails.
 * 
 * @returns Restored session data or null
 * 
 * @example
 * ```ts
 * const session = loadTimerState();
 * if (session) {
 *   console.log('Restored session:', session.sessionId);
 * } else {
 *   console.log('No active session');
 * }
 * ```
 */
export function loadTimerState(): SessionData | null {
  try {
    const serialized = storage.getString(MMKV_ACTIVE_SESSION_KEY);
    
    if (!serialized) {
      return null;
    }
    
    const session = JSON.parse(serialized) as SessionData;
    
    // Validate required fields
    if (!session.sessionId || !session.blockId || !session.state) {
      console.warn('[TimerPersistence] Invalid session data, ignoring');
      return null;
    }
    
    return session;
  } catch (error) {
    console.error('[TimerPersistence] Failed to load timer state:', error);
    return null;
  }
}

/**
 * Clear timer state from MMKV
 * 
 * Removes the active session from storage after completion or interruption.
 * Called when session reaches terminal state (IDLE → next session, or INTERRUPTED).
 * 
 * @example
 * ```ts
 * // After session completes
 * clearTimerState();
 * console.log('Timer state cleared');
 * ```
 */
export function clearTimerState(): void {
  try {
    storage.remove(MMKV_ACTIVE_SESSION_KEY);
  } catch (error) {
    console.error('[TimerPersistence] Failed to clear timer state:', error);
    // Don't throw - clearing is best-effort
  }
}

/**
 * Clears active timer state only if it belongs to the
 * specified session.
 *
 * @returns true if the matching session was cleared.
 */
export function clearTimerStateIfSession(sessionId: string): boolean {
  try {
    const current = loadTimerState();

    if (!current || current.sessionId !== sessionId) {
      return false;
    }

    storage.remove(MMKV_ACTIVE_SESSION_KEY);
    return true;
  } catch (error) {
    console.error(
      '[TimerPersistence] Failed to conditionally clear timer state:',
      error
    );
    return false;
  }
}

/**
 * Check if there is an active session in storage
 * 
 * @returns true if an active session exists
 * 
 * @example
 * ```ts
 * if (hasActiveSession()) {
 *   const session = loadTimerState();
 *   // Resume timer...
 * }
 * ```
 */
export function hasActiveSession(): boolean {
  return storage.contains(MMKV_ACTIVE_SESSION_KEY);
}

/**
 * Update specific fields in the active session
 * 
 * Convenience method for partial updates without loading/saving entire session.
 * Uses read-modify-write pattern.
 * 
 * @param updates - Partial session data to merge
 * @returns Updated session data or null if no active session
 * 
 * @example
 * ```ts
 * // Transition to break state
 * const updated = updateTimerState({
 *   state: TimerState.RUNNING_BREAK,
 *   breakStartTimeMs: Date.now(),
 *   updatedAt: Date.now(),
 * });
 * ```
 */
export function updateTimerState(
  updates: Partial<SessionData>,
): SessionData | null {
  const current = loadTimerState();

  if (!current) {
    console.warn('[TimerPersistence] Cannot update: no active session');
    return null;
  }

  const updated: SessionData = {
    ...current,
    ...updates,
    // Preserve the original transition time when explicitly supplied.
    updatedAt: updates.updatedAt ?? Date.now(),
  };

  saveTimerState(updated);
  return updated;
}
