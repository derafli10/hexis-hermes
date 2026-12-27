/**
 * Grace Watchdog Timer
 * 
 * Implements the grace period watchdog that monitors idle sessions
 * and fires a timeout if no next session starts within 10 minutes.
 * TimerEngine then finalizes the session as completed.
 * 
 * Based on design.md §8.3 "Grace Watchdog Timer"
 */

import { SessionData, TimerState, GRACE_WINDOW_MS } from './TimerTypes';

/**
 * Grace watchdog telemetry event
 */
export interface GraceWatchdogEvent {
  /** Event type */
  type: 'GRACE_STARTED' | 'GRACE_CANCELLED' | 'GRACE_TIMEOUT';
  
  /** Session ID */
  sessionId: string;
  
  /** Unix timestamp (ms) when event occurred */
  timestamp: number;
  
  /** Remaining time in grace window when event occurred (ms) */
  remainingMs?: number;
  
  /** Additional metadata */
  metadata?: Record<string, unknown>;
}

/**
 * Grace watchdog telemetry callback
 */
export type GraceWatchdogCallback = (event: GraceWatchdogEvent) => void;

/**
 * Grace watchdog function
 * 
 * Starts a 10-minute countdown after break ends (session in IDLE state).
 * If no next session starts within grace window, calls onTimeout
 * and logs telemetry event.
 * 
 * @param session - Session in IDLE state
 * @param onTimeout - Callback when grace timeout occurs
 * @param onTelemetry - Callback for telemetry events
 * @returns Cancel function to abort watchdog
 * 
 * @example
 * ```ts
 * const session: SessionData = {
 *   sessionId: 'uuid-123',
 *   state: TimerState.IDLE,
 *   idleStartTimeMs: Date.now(),
 *   // ... other fields
 * };
 * 
 * const cancelWatchdog = graceWatchdog(
 *   session,
 *   (sessionId) => {
 *     console.log('Grace timeout for session:', sessionId);
 *     // Finalize the session
 *   },
 *   (event) => {
 *     console.log('Telemetry:', event.type);
 *   }
 * );
 * 
 * // Later, if user starts next session:
 * cancelWatchdog();
 * ```
 */
export function graceWatchdog(
  session: SessionData,
  onTimeout: (sessionId: string) => void,
  onTelemetry?: GraceWatchdogCallback
): () => void {
  if (session.state !== TimerState.IDLE) {
    throw new Error(`Grace watchdog requires IDLE state, got ${session.state}`);
  }

  if (!session.idleStartTimeMs) {
    throw new Error('Grace watchdog requires idleStartTimeMs');
  }

  // Calculate grace deadline
  const graceDeadlineMs = session.idleStartTimeMs + GRACE_WINDOW_MS;
  const now = Date.now();

  // Check if already expired
  if (now >= graceDeadlineMs) {
    console.warn('[GraceWatchdog] Grace window already expired, firing timeout immediately');
    onTimeout(session.sessionId);
    
    onTelemetry?.({
      type: 'GRACE_TIMEOUT',
      sessionId: session.sessionId,
      timestamp: now,
      remainingMs: 0,
    });
    
    return () => {}; // No-op cancel function
  }

  // Log grace started
  onTelemetry?.({
    type: 'GRACE_STARTED',
    sessionId: session.sessionId,
    timestamp: now,
    remainingMs: graceDeadlineMs - now,
  });

  // Set timeout for grace deadline
  const timeoutId = setTimeout(() => {
    onTimeout(session.sessionId);
    
    onTelemetry?.({
      type: 'GRACE_TIMEOUT',
      sessionId: session.sessionId,
      timestamp: Date.now(),
      remainingMs: 0,
    });
  }, graceDeadlineMs - now);

  // Return cancel function
  return () => {
    clearTimeout(timeoutId);
    
    onTelemetry?.({
      type: 'GRACE_CANCELLED',
      sessionId: session.sessionId,
      timestamp: Date.now(),
      remainingMs: Math.max(0, graceDeadlineMs - Date.now()),
    });
  };
}

/**
 * Calculate remaining grace time
 * 
 * @param session - Session in IDLE state
 * @returns Remaining grace time in milliseconds, or 0 if expired
 * 
 * @example
 * ```ts
 * const remaining = getRemainingGraceTime(session);
 * console.log(`Grace expires in ${remaining / 1000} seconds`);
 * ```
 */
export function getRemainingGraceTime(session: SessionData): number {
  if (session.state !== TimerState.IDLE || !session.idleStartTimeMs) {
    return 0;
  }

  const graceDeadlineMs = session.idleStartTimeMs + GRACE_WINDOW_MS;
  const now = Date.now();
  
  return Math.max(0, graceDeadlineMs - now);
}

/**
 * Check if session is within grace window
 * 
 * @param session - Session to check
 * @returns true if session is in IDLE state and within grace window
 * 
 * @example
 * ```ts
 * if (isWithinGraceWindow(session)) {
 *   console.log('User can still start next session');
 * } else {
 *   console.log('Grace window expired');
 * }
 * ```
 */
export function isWithinGraceWindow(session: SessionData): boolean {
  if (session.state !== TimerState.IDLE || !session.idleStartTimeMs) {
    return false;
  }

  return getRemainingGraceTime(session) > 0;
}

/**
 * Calculate grace window progress (0.0 - 1.0)
 * 
 * @param session - Session in IDLE state
 * @returns Progress ratio (0.0 = just started, 1.0 = expired)
 * 
 * @example
 * ```ts
 * const progress = getGraceProgress(session);
 * console.log(`Grace window is ${(progress * 100).toFixed(0)}% expired`);
 * ```
 */
export function getGraceProgress(session: SessionData): number {
  if (session.state !== TimerState.IDLE || !session.idleStartTimeMs) {
    return 1.0;
  }

  const elapsedMs = Date.now() - session.idleStartTimeMs;
  const progress = Math.min(1.0, elapsedMs / GRACE_WINDOW_MS);
  
  return progress;
}

/**
 * Log telemetry event (placeholder for future implementation)
 * 
 * In production, this would send events to analytics service
 * or store in local telemetry database.
 * 
 * @param event - Telemetry event to log
 * 
 * @example
 * ```ts
 * logTelemetry({
 *   type: 'GRACE_TIMEOUT',
 *   sessionId: 'uuid-123',
 *   timestamp: Date.now(),
 * });
 * ```
 */
export function logTelemetry(event: GraceWatchdogEvent): void {
  // TODO: Implement telemetry storage/transmission
  console.log('[GraceWatchdog] Telemetry:', JSON.stringify(event));
}
