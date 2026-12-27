/**
 * Timer State Machine Types and Constants
 * 
 * Defines the core types and constants for the Hexis timer state machine.
 * Based on design.md §6 State Machine Specification and §12.1 TimerEngine Interface.
 */

/**
 * Timer state machine states
 * 
 * State Transitions:
 * PLANNED → RUNNING_FOCUS (user starts timer)
 * RUNNING_FOCUS → RUNNING_BREAK (focus duration complete)
 * RUNNING_BREAK → IDLE (break duration complete)
 * IDLE → RUNNING_FOCUS (user starts next block within grace window)
 * RUNNING_FOCUS → INTERRUPTED (user cancels)
 *
 * A session is completed once Focus ends. TIMER_COMPLETED is emitted and the
 * active state cleared on grace timeout (10 minutes), on cancel during Break,
 * or when the next session starts.
 */
export enum TimerState {
  /** Block scheduled but not started */
  PLANNED = 'PLANNED',
  
  /** Focus period is active */
  RUNNING_FOCUS = 'RUNNING_FOCUS',
  
  /** Break period is active */
  RUNNING_BREAK = 'RUNNING_BREAK',
  
  /** Session complete, waiting for user action (grace window active) */
  IDLE = 'IDLE',
  
  /** Session cancelled or timed out */
  INTERRUPTED = 'INTERRUPTED',
}

/**
 * Session data interface
 * 
 * Represents the complete state of a timer session, persisted to MMKV
 * on every state transition.
 */
export interface SessionData {
  /** Unique session identifier (UUID) */
  sessionId: string;
  
  /** Reference to schedule_blocks.id from SQLite */
  blockId: string;
  
  /** Task title snapshot */
  taskTitle: string;
  
  /** Current state of the session */
  state: TimerState;
  
  /** Focus duration in milliseconds */
  focusDurationMs: number;
  
  /** Break duration in milliseconds (20% of focus) */
  breakDurationMs: number;
  
  /** Unix timestamp (ms) when focus period started */
  startTimeMs: number | null;
  
  /** Unix timestamp (ms) when break period started */
  breakStartTimeMs: number | null;
  
  /** Unix timestamp (ms) when session transitioned to IDLE */
  idleStartTimeMs: number | null;
  
  /** Logical day this session belongs to (YYYY-MM-DD) */
  logicalDay: string;
  
  /** Slot index (0-47) in the 48-slot timeline */
  slotIndex: number;
  
  /** Unix timestamp (ms) when session was created */
  createdAt: number;
  
  /** Unix timestamp (ms) when session was last updated */
  updatedAt: number;

  /** Missing in sessions saved by older app versions. */
  blockType?: 'LOCK_IN' | 'DEEP_LAB' | 'LIFE';

  /** How the session started. Missing in sessions saved by older app versions. */
  startSource?: StartSource;
}

/** manual: in the app. prompt: Jalankan on the notification. auto: no answer. */
export type StartSource = 'manual' | 'prompt' | 'auto';

/** A session started by ScheduledFocusManager.kt. */
export interface NativeSession {
  sessionId: string;
  block: {
    blockId: string;
    taskTitle: string;
    blockType: 'LOCK_IN' | 'DEEP_LAB';
    logicalDay: string;
    slotIndex: number;
    breakMs: number;
  };
  startMs: number;
  focusMs: number;
  startSource: StartSource;
}

/**
 * Timer cycle preset configurations
 * 
 * Based on requirements FR-3 (Lock-In) and FR-4 (Deep-Lab)
 */
export interface TimerCyclePreset {
  /** Preset name */
  name: string;
  
  /** Focus duration in milliseconds */
  focusDurationMs: number;
  
  /** Break duration in milliseconds */
  breakDurationMs: number;
  
  /** Display color for UI */
  color: string;
}

/**
 * Lock-In cycle preset: 23 minutes focus / 7 minutes break
 * Total cycle: 30 minutes
 */
export const LOCK_IN_PRESET: TimerCyclePreset = {
  name: 'Lock-In',
  focusDurationMs: 23 * 60 * 1000, // 23 minutes = 1,380,000 ms
  breakDurationMs: 7 * 60 * 1000,  // 7 minutes = 420,000 ms
  color: '#FF6600', // Blaze Orange
};

/**
 * Deep-Lab cycle preset: 50 minutes focus / 10 minutes break
 * Total cycle: 60 minutes
 */
export const DEEP_LAB_PRESET: TimerCyclePreset = {
  name: 'Deep-Lab',
  focusDurationMs: 50 * 60 * 1000, // 50 minutes = 3,000,000 ms
  breakDurationMs: 10 * 60 * 1000, // 10 minutes = 600,000 ms
  color: '#4169E1', // Royal Blue
};

/**
 * Grace window duration in milliseconds
 * 
 * After a break ends, the system transitions to IDLE state and starts
 * a grace watchdog timer. If no next session starts within this window,
 * the current session is finalized as completed.
 * 
 * Based on design.md §8.3 Grace Watchdog Timer
 */
export const GRACE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes = 600,000 ms

/**
 * Break duration calculation ratio
 * 
 * Break duration is 20% of focus duration
 * Example: 25 min focus → 5 min break (25 * 0.2 = 5)
 */
export const BREAK_RATIO = 0.2;

/**
 * MMKV storage key for active session
 */
export const MMKV_ACTIVE_SESSION_KEY = 'timer.activeSession';

/**
 * Tick interval for countdown timer (1 second)
 */
export const TICK_INTERVAL_MS = 1000;
