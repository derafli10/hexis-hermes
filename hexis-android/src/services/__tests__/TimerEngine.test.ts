/**
 * TimerEngine Unit Tests
 * 
 * Tests the core timer state machine logic, state transitions,
 * validation guards, and persistence integration.
 */

import { TimerEngine } from '../TimerEngine';
import { TimerState, SessionData, GRACE_WINDOW_MS } from '../TimerTypes';
import {
  saveTimerState,
  loadTimerState,
  clearTimerState,
  updateTimerState,
} from '../TimerPersistence';

// Mock the persistence and alarm modules
jest.mock('../TimerPersistence');
jest.mock('../AlarmScheduler');

jest.mock('../../database/DatabaseService', () => ({
  dbService: {
    isInitialized: jest.fn().mockReturnValue(false),
    createOutboxEvent: jest.fn().mockResolvedValue(undefined),
  },
}));

const mockedSaveTimerState = saveTimerState as jest.MockedFunction<typeof saveTimerState>;
const mockedLoadTimerState = loadTimerState as jest.MockedFunction<typeof loadTimerState>;
const mockedClearTimerState = clearTimerState as jest.MockedFunction<typeof clearTimerState>;
const mockedUpdateTimerState =
  updateTimerState as jest.MockedFunction<typeof updateTimerState>;

describe('TimerEngine', () => {
  let engine: TimerEngine;
  let onStateChange: jest.Mock;
  let onFocusComplete: jest.Mock;
  let onBreakComplete: jest.Mock;
  let onInterrupted: jest.Mock;
  let onGraceTimeout: jest.Mock;
  let onError: jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();

  // Reset queued one-time return values to prevent test leakage.
  mockedLoadTimerState.mockReset();
  mockedLoadTimerState.mockReturnValue(null);

  // Reset and implement the mocked persistence update.
  mockedUpdateTimerState.mockReset();
  mockedUpdateTimerState.mockImplementation((updates) => {
    const current = mockedLoadTimerState();

    if (!current) {
      return null;
    }

    const updated: SessionData = {
      ...current,
      ...updates,
      updatedAt: Date.now(),
    };

    // Keep subsequent reads consistent with the updated state.
    mockedLoadTimerState.mockReturnValue(updated);

    return updated;
  });

  // Reset callback mocks.
  onStateChange = jest.fn();
  onFocusComplete = jest.fn();
  onBreakComplete = jest.fn();
  onInterrupted = jest.fn();
  onGraceTimeout = jest.fn();
  onError = jest.fn();

  engine = new TimerEngine({
    onStateChange,
    onFocusComplete,
    onBreakComplete,
    onInterrupted,
    onGraceTimeout,
    onError,
  });
});

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('startFocus', () => {
    it('should create a new LOCK_IN session', async () => {
      const session = await engine.startFocus(
        'block-123',
        'Deep Work on React',
        'LOCK_IN',
        '2025-01-15',
        0
      );

      expect(session.state).toBe(TimerState.RUNNING_FOCUS);
      expect(session.blockId).toBe('block-123');
      expect(session.taskTitle).toBe('Deep Work on React');
      expect(session.focusDurationMs).toBe(23 * 60 * 1000); // 23 minutes
      expect(session.breakDurationMs).toBe(7 * 60 * 1000); // 7 minutes
      expect(session.logicalDay).toBe('2025-01-15');
      expect(session.slotIndex).toBe(0);
      expect(session.startTimeMs).toBeDefined();
      expect(session.sessionId).toBeDefined();

      expect(mockedSaveTimerState).toHaveBeenCalledWith(session);
      expect(onStateChange).toHaveBeenCalledWith(session);
    });

    it('should create a new DEEP_LAB session', async () => {
      const session = await engine.startFocus(
        'block-456',
        'Deep Lab Session',
        'DEEP_LAB',
        '2025-01-15',
        5
      );

      expect(session.state).toBe(TimerState.RUNNING_FOCUS);
      expect(session.focusDurationMs).toBe(50 * 60 * 1000); // 50 minutes
      expect(session.breakDurationMs).toBe(10 * 60 * 1000); // 10 minutes
      expect(session.slotIndex).toBe(5);
    });

    it('should throw error for LIFE block type', async () => {
      await expect(engine.startFocus(
        'block-789',
        'Lunch Break',
        'LIFE',
        '2025-01-15',
        12
      )).rejects.toThrow('LIFE blocks do not have timer cycles');

      expect(onError).toHaveBeenCalled();
    });

    it('should throw error for invalid block ID', async () => {
      await expect(engine.startFocus('', 'Task', 'LOCK_IN', '2025-01-15', 0))
        .rejects.toThrow('Block ID is required');
    });

    it('should throw error for invalid task title', async () => {
      await expect(engine.startFocus('block-123', '', 'LOCK_IN', '2025-01-15', 0))
        .rejects.toThrow('Task title is required');
    });

    it('should throw error for invalid slot index', async () => {
      await expect(engine.startFocus('block-123', 'Task', 'LOCK_IN', '2025-01-15', -1))
        .rejects.toThrow('Slot index must be 0-47');

      await expect(engine.startFocus('block-123', 'Task', 'LOCK_IN', '2025-01-15', 48))
        .rejects.toThrow('Slot index must be 0-47');
    });

    it('should throw error if active session exists', async () => {
      const existingSession: SessionData = {
        sessionId: 'existing-123',
        blockId: 'block-999',
        taskTitle: 'Existing Task',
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

      mockedLoadTimerState.mockReturnValue(existingSession);

      await expect(engine.startFocus('block-123', 'New Task', 'LOCK_IN', '2025-01-15', 1))
        .rejects.toThrow('Cannot start new session: active session exists');
    });

    it('should allow starting new session if previous was INTERRUPTED', async () => {
      const interruptedSession: SessionData = {
        sessionId: 'interrupted-123',
        blockId: 'block-999',
        taskTitle: 'Interrupted Task',
        state: TimerState.INTERRUPTED,
        focusDurationMs: 23 * 60 * 1000,
        breakDurationMs: 7 * 60 * 1000,
        startTimeMs: Date.now() - 1000,
        breakStartTimeMs: null,
        idleStartTimeMs: null,
        logicalDay: '2025-01-15',
        slotIndex: 0,
        createdAt: Date.now() - 1000,
        updatedAt: Date.now(),
      };

      mockedLoadTimerState.mockReturnValueOnce(interruptedSession);
      mockedLoadTimerState.mockReturnValueOnce(null); // After check

      const session = await engine.startFocus(
        'block-123',
        'New Task',
        'LOCK_IN',
        '2025-01-15',
        1
      );

      expect(session.state).toBe(TimerState.RUNNING_FOCUS);
    });
  });

  describe('transitionToBreak', () => {
    it('should transition from RUNNING_FOCUS to RUNNING_BREAK', async () => {
      const focusSession: SessionData = {
        sessionId: 'session-123',
        blockId: 'block-123',
        taskTitle: 'Deep Work',
        state: TimerState.RUNNING_FOCUS,
        focusDurationMs: 23 * 60 * 1000,
        breakDurationMs: 7 * 60 * 1000,
        startTimeMs: Date.now() - 23 * 60 * 1000,
        breakStartTimeMs: null,
        idleStartTimeMs: null,
        logicalDay: '2025-01-15',
        slotIndex: 0,
        createdAt: Date.now() - 23 * 60 * 1000,
        updatedAt: Date.now(),
      };

      mockedLoadTimerState.mockReturnValue(focusSession);

      const updatedSession: SessionData = {
        ...focusSession,
        state: TimerState.RUNNING_BREAK,
        breakStartTimeMs: Date.now(),
      };

      // Mock updateTimerState behavior
      mockedLoadTimerState.mockReturnValueOnce(focusSession);
      mockedLoadTimerState.mockReturnValueOnce(updatedSession);

      const session = await engine.transitionToBreak();

      expect(session.state).toBe(TimerState.RUNNING_BREAK);
      expect(session.breakStartTimeMs).toBeDefined();
      expect(onFocusComplete).toHaveBeenCalled();
      expect(onStateChange).toHaveBeenCalled();
    });

    it('should throw error if no active session', async () => {
      mockedLoadTimerState.mockReturnValue(null);

      await expect(engine.transitionToBreak())
        .rejects.toThrow('No active session');
    });

    it('should throw error if the session was INTERRUPTED', async () => {
      const now = Date.now();
      mockedLoadTimerState.mockReturnValue({
        sessionId: 'session-123',
        blockId: 'block-123',
        taskTitle: 'Deep Work',
        state: TimerState.INTERRUPTED,
        focusDurationMs: 23 * 60 * 1000,
        breakDurationMs: 7 * 60 * 1000,
        startTimeMs: now,
        breakStartTimeMs: null,
        idleStartTimeMs: null,
        logicalDay: '2025-01-15',
        slotIndex: 0,
        createdAt: now,
        updatedAt: now,
      });

      await expect(engine.transitionToBreak())
        .rejects.toThrow('Invalid transition: INTERRUPTED → RUNNING_BREAK');
    });

    it('should leave an already IDLE session unchanged', async () => {
      const idleSession: SessionData = {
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
      };

      mockedLoadTimerState.mockReturnValue(idleSession);

      await expect(engine.transitionToBreak()).resolves.toEqual(idleSession);
      expect(mockedUpdateTimerState).not.toHaveBeenCalled();
      expect(onStateChange).not.toHaveBeenCalled();
    });
  });

  describe('cancel', () => {
    it('should cancel RUNNING_FOCUS session', async () => {
      const focusSession: SessionData = {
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

      mockedLoadTimerState.mockReturnValue(focusSession);

      const updatedSession: SessionData = {
        ...focusSession,
        state: TimerState.INTERRUPTED,
      };

      mockedLoadTimerState.mockReturnValueOnce(focusSession);
      mockedLoadTimerState.mockReturnValueOnce(updatedSession);

      await engine.cancel();

      expect(onInterrupted).toHaveBeenCalled();
      expect(onStateChange).toHaveBeenCalled();
      expect(mockedClearTimerState).toHaveBeenCalled();
    });

    it('should throw error if no active session', async () => {
      mockedLoadTimerState.mockReturnValue(null);

      await expect(engine.cancel())
        .rejects.toThrow('No active session to cancel');
    });
  });

  describe('getCurrentSession', () => {
    it('should return current session', () => {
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

      mockedLoadTimerState.mockReturnValue(session);

      const current = engine.getCurrentSession();
      expect(current).toEqual(session);
    });

    it('should return null if no session', () => {
      mockedLoadTimerState.mockReturnValue(null);

      const current = engine.getCurrentSession();
      expect(current).toBeNull();
    });
  });

  describe('hasActiveSession', () => {
    it('should return true for RUNNING_FOCUS session', () => {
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

      mockedLoadTimerState.mockReturnValue(session);

      expect(engine.hasActiveSession()).toBe(true);
    });

    it('should return false for INTERRUPTED session', () => {
      const session: SessionData = {
        sessionId: 'session-123',
        blockId: 'block-123',
        taskTitle: 'Deep Work',
        state: TimerState.INTERRUPTED,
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

      mockedLoadTimerState.mockReturnValue(session);

      expect(engine.hasActiveSession()).toBe(false);
    });

    it('should return false if no session', () => {
      mockedLoadTimerState.mockReturnValue(null);

      expect(engine.hasActiveSession()).toBe(false);
    });
  });

  describe('completeSession', () => {
    it('should clear timer state', async () => {
      mockedLoadTimerState.mockReturnValue(null);
      
      await engine.completeSession();

      expect(mockedClearTimerState).toHaveBeenCalled();
    });
  });
});
