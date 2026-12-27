import { NativeModules, Platform } from 'react-native';
import { NativeTimerState, NativeTimerStateError, TimerState } from './NativeTimerState';

// Mock React Native modules
jest.mock('react-native', () => ({
  Platform: {
    OS: 'android',
  },
  NativeModules: {
    TimerStateModule: {
      saveTimerState: jest.fn(),
      loadTimerState: jest.fn(),
      clearTimerState: jest.fn(),
    },
  },
}));

describe('NativeTimerState', () => {
  const mockModule = NativeModules.TimerStateModule;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('isAvailable', () => {
    it('should return true when module is available on Android', () => {
      expect(NativeTimerState.isAvailable()).toBe(true);
    });

    it('should return false when platform is not Android', () => {
      (Platform as any).OS = 'ios';
      const iosInstance = new (NativeTimerState.constructor as any)();
      expect(iosInstance.isAvailable()).toBe(false);
      (Platform as any).OS = 'android'; // Reset
    });
  });

  describe('saveTimerState', () => {
    const mockSessionId = 'session-123';
    const mockTimerState: TimerState = {
      sessionId: mockSessionId,
      blockId: 'block-456',
      taskTitle: 'Deep Work Session',
      state: 'RUNNING_FOCUS',
      focusDurationMs: 1380000, // 23 minutes
      breakDurationMs: 420000, // 7 minutes
      startTimeMs: 1736900000000,
      logicalDay: '2025-01-15',
      slotIndex: 10,
    };

    it('should successfully save timer state', async () => {
      mockModule.saveTimerState.mockResolvedValue(true);

      const result = await NativeTimerState.saveTimerState(mockSessionId, mockTimerState);

      expect(result).toBe(true);
      expect(mockModule.saveTimerState).toHaveBeenCalledWith(
        mockSessionId,
        expect.stringContaining('"blockId":"block-456"')
      );
    });

    it('should serialize state correctly', async () => {
      mockModule.saveTimerState.mockResolvedValue(true);

      await NativeTimerState.saveTimerState(mockSessionId, mockTimerState);

      const callArgs = mockModule.saveTimerState.mock.calls[0];
      const serializedState = JSON.parse(callArgs[1]);

      expect(serializedState).toMatchObject({
        blockId: 'block-456',
        taskTitle: 'Deep Work Session',
        state: 'RUNNING_FOCUS',
        focusDurationMs: 1380000,
        breakDurationMs: 420000,
        startTimeMs: 1736900000000,
        logicalDay: '2025-01-15',
        slotIndex: 10,
      });
    });

    it('should handle optional fields correctly', async () => {
      mockModule.saveTimerState.mockResolvedValue(true);

      const stateWithOptionals: TimerState = {
        ...mockTimerState,
        focusEndTimeMs: 1736901380000,
        breakEndTimeMs: 1736901800000,
      };

      await NativeTimerState.saveTimerState(mockSessionId, stateWithOptionals);

      const callArgs = mockModule.saveTimerState.mock.calls[0];
      const serializedState = JSON.parse(callArgs[1]);

      expect(serializedState.focusEndTimeMs).toBe(1736901380000);
      expect(serializedState.breakEndTimeMs).toBe(1736901800000);
    });

    it('should throw NativeTimerStateError on save failure', async () => {
      const nativeError = new Error('Native save failed');
      mockModule.saveTimerState.mockRejectedValue(nativeError);

      await expect(
        NativeTimerState.saveTimerState(mockSessionId, mockTimerState)
      ).rejects.toThrow(NativeTimerStateError);

      await expect(
        NativeTimerState.saveTimerState(mockSessionId, mockTimerState)
      ).rejects.toMatchObject({
        message: 'Failed to save timer state',
        code: 'SAVE_ERROR',
      });
    });
  });

  describe('loadTimerState', () => {
    it('should successfully load timer state', async () => {
      const mockLoadedState: TimerState = {
        sessionId: 'session-789',
        blockId: 'block-101',
        taskTitle: 'Email Processing',
        state: 'RUNNING_BREAK',
        focusDurationMs: 3000000, // 50 minutes
        breakDurationMs: 600000, // 10 minutes
        startTimeMs: 1736905000000,
        focusEndTimeMs: 1736908000000,
        logicalDay: '2025-01-15',
        slotIndex: 15,
      };

      mockModule.loadTimerState.mockResolvedValue(mockLoadedState);

      const result = await NativeTimerState.loadTimerState();

      expect(result).toEqual(mockLoadedState);
      expect(mockModule.loadTimerState).toHaveBeenCalledTimes(1);
    });

    it('should return null when no state exists', async () => {
      mockModule.loadTimerState.mockResolvedValue(null);

      const result = await NativeTimerState.loadTimerState();

      expect(result).toBeNull();
    });

    it('should throw NativeTimerStateError on load failure', async () => {
      const nativeError = new Error('Native load failed');
      mockModule.loadTimerState.mockRejectedValue(nativeError);

      await expect(NativeTimerState.loadTimerState()).rejects.toThrow(
        NativeTimerStateError
      );

      await expect(NativeTimerState.loadTimerState()).rejects.toMatchObject({
        message: 'Failed to load timer state',
        code: 'LOAD_ERROR',
      });
    });
  });

  describe('clearTimerState', () => {
    it('should successfully clear timer state', async () => {
      mockModule.clearTimerState.mockResolvedValue(true);

      const result = await NativeTimerState.clearTimerState();

      expect(result).toBe(true);
      expect(mockModule.clearTimerState).toHaveBeenCalledTimes(1);
    });

    it('should throw NativeTimerStateError on clear failure', async () => {
      const nativeError = new Error('Native clear failed');
      mockModule.clearTimerState.mockRejectedValue(nativeError);

      await expect(NativeTimerState.clearTimerState()).rejects.toThrow(
        NativeTimerStateError
      );

      await expect(NativeTimerState.clearTimerState()).rejects.toMatchObject({
        message: 'Failed to clear timer state',
        code: 'CLEAR_ERROR',
      });
    });
  });

  describe('error handling', () => {
    it('should include error details in NativeTimerStateError', async () => {
      const nativeError = new Error('Detailed native error');
      mockModule.saveTimerState.mockRejectedValue(nativeError);

      try {
        await NativeTimerState.saveTimerState('session-123', {
          sessionId: 'session-123',
          blockId: 'block-1',
          taskTitle: 'Test',
          state: 'PLANNED',
          focusDurationMs: 1000,
          breakDurationMs: 200,
          startTimeMs: Date.now(),
          logicalDay: '2025-01-15',
          slotIndex: 0,
        });
        fail('Should have thrown error');
      } catch (error) {
        expect(error).toBeInstanceOf(NativeTimerStateError);
        const timerError = error as NativeTimerStateError;
        expect(timerError.code).toBe('SAVE_ERROR');
        expect(timerError.nativeError).toBe(nativeError);
      }
    });
  });
});
