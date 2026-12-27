/**
 * useCountdown Hook
 * 
 * Manages countdown timer with tick events for timer UI updates.
 * Calculates remaining time based on start time and current time,
 * emits tick events every second, and completion callback.
 * 
 * Based on design.md §5.4 "Implement countdown timer with tick events"
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { TICK_INTERVAL_MS } from '../services/TimerTypes';

/**
 * Countdown configuration
 */
export interface CountdownConfig {
  /** Unix timestamp (ms) when countdown started */
  startTimeMs: number;
  
  /** Duration in milliseconds */
  durationMs: number;
  
  /** Callback fired every second with remaining time */
  onTick?: (remainingMs: number) => void;
  
  /** Callback fired when countdown reaches 0 */
  onComplete?: () => void;
  
  /** If true, countdown is paused */
  paused?: boolean;
}

/**
 * Countdown state
 */
export interface CountdownState {
  /** Remaining time in milliseconds */
  remainingMs: number;
  
  /** Elapsed time in milliseconds */
  elapsedMs: number;
  
  /** Progress ratio (0.0 - 1.0) */
  progress: number;
  
  /** Is countdown completed? */
  isCompleted: boolean;
  
  /** Is countdown running? */
  isRunning: boolean;
}

/**
 * useCountdown Hook
 * 
 * Provides real-time countdown state with tick events.
 * Uses elapsed time calculation to avoid drift and survive app background.
 * 
 * @param config - Countdown configuration
 * @returns Countdown state
 * 
 * @example
 * ```tsx
 * const countdown = useCountdown({
 *   startTimeMs: Date.now(),
 *   durationMs: 23 * 60 * 1000, // 23 minutes
 *   onTick: (remainingMs) => {
 *     console.log('Remaining:', Math.floor(remainingMs / 1000), 'seconds');
 *   },
 *   onComplete: () => {
 *     console.log('Focus period complete!');
 *     transitionToBreak();
 *   },
 * });
 * 
 * return (
 *   <View>
 *     <Text>{formatTime(countdown.remainingMs)}</Text>
 *     <ProgressBar progress={countdown.progress} />
 *   </View>
 * );
 * ```
 */
export function useCountdown(config: CountdownConfig): CountdownState {
  const { startTimeMs, durationMs, onTick, onComplete, paused = false } = config;
  
  const [state, setState] = useState<CountdownState>(() =>
    calculateState(startTimeMs, durationMs)
  );
  
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const onCompleteRef = useRef(onComplete);
  const onTickRef = useRef(onTick);
  const completedRef = useRef(false);
  const countdownIdentityRef = useRef({
    startTimeMs,
    durationMs,
  });

  // Keep callback refs up to date
  useEffect(() => {
    onCompleteRef.current = onComplete;
    onTickRef.current = onTick;
  }, [onComplete, onTick]);

  // Main countdown effect
  // Main countdown effect
useEffect(() => {
  // Reset completion state only when a different countdown is supplied.
  const timerChanged =
    countdownIdentityRef.current.startTimeMs !== startTimeMs ||
    countdownIdentityRef.current.durationMs !== durationMs;

  if (timerChanged) {
    countdownIdentityRef.current = {
      startTimeMs,
      durationMs,
    };
    completedRef.current = false;
  }

  if (paused) {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    return;
  }

  const initialState = calculateState(startTimeMs, durationMs);
  setState(initialState);

  // Handle a countdown that expired while the app was inactive.
  // The callback must run once even if the hook mounts after expiration.
  if (initialState.isCompleted) {
    if (!completedRef.current) {
      completedRef.current = true;
      onCompleteRef.current?.();
    }
    return;
  }

  onTickRef.current?.(initialState.remainingMs);

  intervalRef.current = setInterval(() => {
    const newState = calculateState(startTimeMs, durationMs);
    setState(newState);

    if (newState.isCompleted && !completedRef.current) {
      completedRef.current = true;
      onCompleteRef.current?.();

      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    } else if (!newState.isCompleted) {
      onTickRef.current?.(newState.remainingMs);
    }
  }, TICK_INTERVAL_MS);

  return () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };
}, [startTimeMs, durationMs, paused]);

  return state;
}

/**
 * Calculate countdown state at current moment
 * 
 * Uses elapsed time calculation: remainingMs = durationMs - (now - startTimeMs)
 * This approach is resilient to app backgrounding and device sleep.
 * 
 * @param startTimeMs - Unix timestamp when countdown started
 * @param durationMs - Total duration in milliseconds
 * @returns Current countdown state
 */
function calculateState(startTimeMs: number, durationMs: number): CountdownState {
  const now = Date.now();
  const elapsedMs = now - startTimeMs;
  const remainingMs = Math.max(0, durationMs - elapsedMs);
  const isCompleted = remainingMs === 0;
  const progress = durationMs > 0 ? Math.min(1, elapsedMs / durationMs) : 1;

  return {
    remainingMs,
    elapsedMs,
    progress,
    isCompleted,
    isRunning: !isCompleted,
  };
}

/**
 * Format milliseconds to MM:SS display format
 * 
 * @param ms - Milliseconds to format
 * @returns Formatted time string (MM:SS)
 * 
 * @example
 * ```ts
 * formatTime(90000)  // "01:30"
 * formatTime(3661000) // "61:01"
 * formatTime(500)    // "00:00"
 * ```
 */
export function formatTime(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Format milliseconds to human-readable string
 * 
 * @param ms - Milliseconds to format
 * @returns Human-readable string
 * 
 * @example
 * ```ts
 * formatDuration(90000)   // "1m 30s"
 * formatDuration(3661000) // "1h 1m"
 * formatDuration(500)     // "0s"
 * ```
 */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  } else if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  } else {
    return `${seconds}s`;
  }
}
