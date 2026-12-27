/**
 * GraceWatchdog Tests
 * 
 * Tests the grace watchdog timer that monitors idle sessions
 * and transitions them to INTERRUPTED after 10 minutes.
 */

import {
  graceWatchdog,
  getRemainingGraceTime,
  isWithinGraceWindow,
  getGraceProgress,
} from '../GraceWatchdog';
import { TimerState, SessionData, GRACE_WINDOW_MS } from '../TimerTypes';

describe('graceWatchdog', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const createIdleSession = (idleStartTimeMs: number): SessionData => ({
    sessionId: 'session-123',
    blockId: 'block-123',
    taskTitle: 'Deep Work',
    state: TimerState.IDLE,
    focusDurationMs: 23 * 60 * 1000,
    breakDurationMs: 7 * 60 * 1000,
    startTimeMs: idleStartTimeMs - 30 * 60 * 1000,
    breakStartTimeMs: idleStartTimeMs - 7 * 60 * 1000,
    idleStartTimeMs,
    logicalDay: '2025-01-15',
    slotIndex: 0,
    createdAt: idleStartTimeMs - 30 * 60 * 1000,
    updatedAt: idleStartTimeMs,
  });

  it('should start grace watchdog and fire timeout after 10 minutes', () => {
    const session = createIdleSession(Date.now());
    const onTimeout = jest.fn();
    const onTelemetry = jest.fn();

    graceWatchdog(session, onTimeout, onTelemetry);

    // Verify GRACE_STARTED telemetry
    expect(onTelemetry).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'GRACE_STARTED',
        sessionId: 'session-123',
      })
    );

    // Advance time just before timeout
    jest.advanceTimersByTime(GRACE_WINDOW_MS - 1000);
    expect(onTimeout).not.toHaveBeenCalled();

    // Advance to trigger timeout
    jest.advanceTimersByTime(1000);

    expect(onTimeout).toHaveBeenCalledWith('session-123');
    expect(onTelemetry).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'GRACE_TIMEOUT',
        sessionId: 'session-123',
        remainingMs: 0,
      })
    );
  });

  it('should cancel grace watchdog before timeout', () => {
    const session = createIdleSession(Date.now());
    const onTimeout = jest.fn();
    const onTelemetry = jest.fn();

    const cancel = graceWatchdog(session, onTimeout, onTelemetry);

    // Advance time partway
    jest.advanceTimersByTime(5 * 60 * 1000); // 5 minutes

    // Cancel watchdog
    cancel();

    expect(onTelemetry).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'GRACE_CANCELLED',
        sessionId: 'session-123',
      })
    );

    // Advance past grace window
    jest.advanceTimersByTime(GRACE_WINDOW_MS);

    // Should not fire timeout
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('should fire timeout immediately if grace window already expired', () => {
    const session = createIdleSession(Date.now() - GRACE_WINDOW_MS - 5000);
    const onTimeout = jest.fn();
    const onTelemetry = jest.fn();

    const cancel = graceWatchdog(session, onTimeout, onTelemetry);

    // Should fire immediately
    expect(onTimeout).toHaveBeenCalledWith('session-123');
    expect(onTelemetry).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'GRACE_TIMEOUT',
        remainingMs: 0,
      })
    );

    // Cancel should be no-op
    cancel();
  });

  it('should throw error if session is not in IDLE state', () => {
    const session: SessionData = {
      sessionId: 'session-123',
      blockId: 'block-123',
      taskTitle: 'Deep Work',
      state: TimerState.RUNNING_FOCUS,
      focusDurationMs: 23 * 60 * 1000,
      breakDurationMs: 7 * 60 * 1000,
      startTimeMs: Date.now(),
      breakStartTimeMs: null,
      idleStartTimeMs: null,
      logicalDay: '2025-01-15',
      slotIndex: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const onTimeout = jest.fn();

    expect(() => {
      graceWatchdog(session, onTimeout);
    }).toThrow('Grace watchdog requires IDLE state');
  });

  it('should throw error if idleStartTimeMs is null', () => {
    const session: SessionData = {
      sessionId: 'session-123',
      blockId: 'block-123',
      taskTitle: 'Deep Work',
      state: TimerState.IDLE,
      focusDurationMs: 23 * 60 * 1000,
      breakDurationMs: 7 * 60 * 1000,
      startTimeMs: Date.now(),
      breakStartTimeMs: Date.now() - 7 * 60 * 1000,
      idleStartTimeMs: null,
      logicalDay: '2025-01-15',
      slotIndex: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const onTimeout = jest.fn();

    expect(() => {
      graceWatchdog(session, onTimeout);
    }).toThrow('Grace watchdog requires idleStartTimeMs');
  });

  it('should work without telemetry callback', () => {
    const session = createIdleSession(Date.now());
    const onTimeout = jest.fn();

    // No telemetry callback provided
    const cancel = graceWatchdog(session, onTimeout);

    // Advance to timeout
    jest.advanceTimersByTime(GRACE_WINDOW_MS);

    expect(onTimeout).toHaveBeenCalled();

    // Cancel should work
    cancel();
  });
});

describe('getRemainingGraceTime', () => {
  it('should return remaining time for IDLE session', () => {
    const idleStartTimeMs = Date.now() - 5 * 60 * 1000; // 5 minutes ago
    const session = {
      sessionId: 'session-123',
      blockId: 'block-123',
      taskTitle: 'Deep Work',
      state: TimerState.IDLE,
      focusDurationMs: 23 * 60 * 1000,
      breakDurationMs: 7 * 60 * 1000,
      startTimeMs: idleStartTimeMs - 23 * 60 * 1000,
      breakStartTimeMs: idleStartTimeMs - 7 * 60 * 1000,
      idleStartTimeMs,
      logicalDay: '2025-01-15',
      slotIndex: 0,
      createdAt: idleStartTimeMs - 23 * 60 * 1000,
      updatedAt: idleStartTimeMs,
    } as SessionData;

    const remaining = getRemainingGraceTime(session);

    // Should have ~5 minutes remaining (10 - 5 = 5)
    expect(remaining).toBeGreaterThan(4 * 60 * 1000);
    expect(remaining).toBeLessThanOrEqual(5 * 60 * 1000);
  });

  it('should return 0 for expired grace window', () => {
    const idleStartTimeMs = Date.now() - GRACE_WINDOW_MS - 5000;
    const session = {
      sessionId: 'session-123',
      blockId: 'block-123',
      taskTitle: 'Deep Work',
      state: TimerState.IDLE,
      focusDurationMs: 23 * 60 * 1000,
      breakDurationMs: 7 * 60 * 1000,
      startTimeMs: idleStartTimeMs - 23 * 60 * 1000,
      breakStartTimeMs: idleStartTimeMs - 7 * 60 * 1000,
      idleStartTimeMs,
      logicalDay: '2025-01-15',
      slotIndex: 0,
      createdAt: idleStartTimeMs - 23 * 60 * 1000,
      updatedAt: idleStartTimeMs,
    } as SessionData;

    const remaining = getRemainingGraceTime(session);
    expect(remaining).toBe(0);
  });

  it('should return 0 for non-IDLE session', () => {
    const session = {
      sessionId: 'session-123',
      blockId: 'block-123',
      taskTitle: 'Deep Work',
      state: TimerState.RUNNING_FOCUS,
      focusDurationMs: 23 * 60 * 1000,
      breakDurationMs: 7 * 60 * 1000,
      startTimeMs: Date.now(),
      breakStartTimeMs: null,
      idleStartTimeMs: null,
      logicalDay: '2025-01-15',
      slotIndex: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    } as SessionData;

    const remaining = getRemainingGraceTime(session);
    expect(remaining).toBe(0);
  });

  it('should return 0 if idleStartTimeMs is null', () => {
    const session = {
      sessionId: 'session-123',
      blockId: 'block-123',
      taskTitle: 'Deep Work',
      state: TimerState.IDLE,
      focusDurationMs: 23 * 60 * 1000,
      breakDurationMs: 7 * 60 * 1000,
      startTimeMs: Date.now(),
      breakStartTimeMs: Date.now() - 7 * 60 * 1000,
      idleStartTimeMs: null,
      logicalDay: '2025-01-15',
      slotIndex: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    } as SessionData;

    const remaining = getRemainingGraceTime(session);
    expect(remaining).toBe(0);
  });
});

describe('isWithinGraceWindow', () => {
  it('should return true for IDLE session within grace window', () => {
    const session = {
      sessionId: 'session-123',
      blockId: 'block-123',
      taskTitle: 'Deep Work',
      state: TimerState.IDLE,
      focusDurationMs: 23 * 60 * 1000,
      breakDurationMs: 7 * 60 * 1000,
      startTimeMs: Date.now() - 30 * 60 * 1000,
      breakStartTimeMs: Date.now() - 10 * 60 * 1000,
      idleStartTimeMs: Date.now() - 5 * 60 * 1000,
      logicalDay: '2025-01-15',
      slotIndex: 0,
      createdAt: Date.now() - 30 * 60 * 1000,
      updatedAt: Date.now(),
    } as SessionData;

    expect(isWithinGraceWindow(session)).toBe(true);
  });

  it('should return false for expired grace window', () => {
    const session = {
      sessionId: 'session-123',
      blockId: 'block-123',
      taskTitle: 'Deep Work',
      state: TimerState.IDLE,
      focusDurationMs: 23 * 60 * 1000,
      breakDurationMs: 7 * 60 * 1000,
      startTimeMs: Date.now() - 40 * 60 * 1000,
      breakStartTimeMs: Date.now() - 20 * 60 * 1000,
      idleStartTimeMs: Date.now() - GRACE_WINDOW_MS - 1000,
      logicalDay: '2025-01-15',
      slotIndex: 0,
      createdAt: Date.now() - 40 * 60 * 1000,
      updatedAt: Date.now(),
    } as SessionData;

    expect(isWithinGraceWindow(session)).toBe(false);
  });

  it('should return false for non-IDLE session', () => {
    const session = {
      sessionId: 'session-123',
      blockId: 'block-123',
      taskTitle: 'Deep Work',
      state: TimerState.RUNNING_BREAK,
      focusDurationMs: 23 * 60 * 1000,
      breakDurationMs: 7 * 60 * 1000,
      startTimeMs: Date.now(),
      breakStartTimeMs: Date.now(),
      idleStartTimeMs: null,
      logicalDay: '2025-01-15',
      slotIndex: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    } as SessionData;

    expect(isWithinGraceWindow(session)).toBe(false);
  });
});

describe('getGraceProgress', () => {
  it('should return 0.0 for just-started grace window', () => {
    const session = {
      sessionId: 'session-123',
      blockId: 'block-123',
      taskTitle: 'Deep Work',
      state: TimerState.IDLE,
      focusDurationMs: 23 * 60 * 1000,
      breakDurationMs: 7 * 60 * 1000,
      startTimeMs: Date.now() - 30 * 60 * 1000,
      breakStartTimeMs: Date.now() - 7 * 60 * 1000,
      idleStartTimeMs: Date.now(),
      logicalDay: '2025-01-15',
      slotIndex: 0,
      createdAt: Date.now() - 30 * 60 * 1000,
      updatedAt: Date.now(),
    } as SessionData;

    const progress = getGraceProgress(session);
    expect(progress).toBeLessThan(0.01);
  });

  it('should return ~0.5 for half-expired grace window', () => {
    const session = {
      sessionId: 'session-123',
      blockId: 'block-123',
      taskTitle: 'Deep Work',
      state: TimerState.IDLE,
      focusDurationMs: 23 * 60 * 1000,
      breakDurationMs: 7 * 60 * 1000,
      startTimeMs: Date.now() - 35 * 60 * 1000,
      breakStartTimeMs: Date.now() - 12 * 60 * 1000,
      idleStartTimeMs: Date.now() - GRACE_WINDOW_MS / 2,
      logicalDay: '2025-01-15',
      slotIndex: 0,
      createdAt: Date.now() - 35 * 60 * 1000,
      updatedAt: Date.now(),
    } as SessionData;

    const progress = getGraceProgress(session);
    expect(progress).toBeGreaterThan(0.45);
    expect(progress).toBeLessThan(0.55);
  });

  it('should return 1.0 for expired grace window', () => {
    const session = {
      sessionId: 'session-123',
      blockId: 'block-123',
      taskTitle: 'Deep Work',
      state: TimerState.IDLE,
      focusDurationMs: 23 * 60 * 1000,
      breakDurationMs: 7 * 60 * 1000,
      startTimeMs: Date.now() - 45 * 60 * 1000,
      breakStartTimeMs: Date.now() - 22 * 60 * 1000,
      idleStartTimeMs: Date.now() - GRACE_WINDOW_MS - 5000,
      logicalDay: '2025-01-15',
      slotIndex: 0,
      createdAt: Date.now() - 45 * 60 * 1000,
      updatedAt: Date.now(),
    } as SessionData;

    const progress = getGraceProgress(session);
    expect(progress).toBe(1.0);
  });

  it('should return 1.0 for non-IDLE session', () => {
    const session = {
      sessionId: 'session-123',
      blockId: 'block-123',
      taskTitle: 'Deep Work',
      state: TimerState.RUNNING_FOCUS,
      focusDurationMs: 23 * 60 * 1000,
      breakDurationMs: 7 * 60 * 1000,
      startTimeMs: Date.now(),
      breakStartTimeMs: null,
      idleStartTimeMs: null,
      logicalDay: '2025-01-15',
      slotIndex: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    } as SessionData;

    const progress = getGraceProgress(session);
    expect(progress).toBe(1.0);
  });
});
