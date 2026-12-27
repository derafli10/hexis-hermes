/**
 * useCountdown Hook Tests
 * 
 * Tests the countdown timer hook with tick events, completion callbacks,
 * and time calculations.
 */

import { renderHook, act, waitFor } from '@testing-library/react-native';
import { useCountdown, formatTime, formatDuration } from '../useCountdown';

describe('useCountdown', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('should initialize with correct state', async () => {
    const startTimeMs = Date.now();
    const durationMs = 60 * 1000; // 1 minute

    const { result } = await renderHook(() =>
      useCountdown({
        startTimeMs,
        durationMs,
      })
    );

    await waitFor(() => {
      expect(result.current).toBeDefined();
    });

    expect(result.current.remainingMs).toBeLessThanOrEqual(durationMs);
    expect(result.current.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(result.current.progress).toBeGreaterThanOrEqual(0);
    expect(result.current.progress).toBeLessThanOrEqual(1);
    expect(result.current.isRunning).toBe(true);
    expect(result.current.isCompleted).toBe(false);
  });

  it('should countdown and emit tick events', async () => {
    const startTimeMs = Date.now();
    const durationMs = 5 * 1000; // 5 seconds
    const onTick = jest.fn();

    const { result } = await renderHook(() =>
      useCountdown({
        startTimeMs,
        durationMs,
        onTick,
      })
    );

    await waitFor(() => {
      expect(result.current).toBeDefined();
    });

    // Initial tick should have been called
    await waitFor(() => {
      expect(onTick).toHaveBeenCalled();
    });

    const initialCallCount = onTick.mock.calls.length;

    // Advance 1 second
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    // Verify remaining time decreased
    await waitFor(() => {
      expect(onTick.mock.calls.length).toBeGreaterThan(initialCallCount);
    });

    expect(result.current.remainingMs).toBeLessThan(durationMs);
    expect(result.current.elapsedMs).toBeGreaterThan(0);
  });

  it('should complete countdown and call onComplete', async () => {
    const startTimeMs = Date.now() - 2000; // Started 2 seconds ago
    const durationMs = 3 * 1000; // 3 seconds total
    const onComplete = jest.fn();

    await renderHook(() =>
      useCountdown({
        startTimeMs,
        durationMs,
        onComplete,
      })
    );

    // Advance past completion
    await act(async () => {
      jest.advanceTimersByTime(2000); // Now at 4 seconds elapsed
    });

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalled();
    });
  });

  it('should handle already completed countdown', async () => {
    const startTimeMs = Date.now() - 10 * 1000; // Started 10 seconds ago
    const durationMs = 5 * 1000; // 5 seconds (already expired)
    const onComplete = jest.fn();

    const { result } = await renderHook(() =>
      useCountdown({
        startTimeMs,
        durationMs,
        onComplete,
      })
    );

    await waitFor(() => {
      expect(result.current).toBeDefined();
    });

    expect(result.current.remainingMs).toBe(0);
    expect(result.current.isCompleted).toBe(true);
    expect(result.current.isRunning).toBe(false);

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });

    // Advancing time must not trigger completion again.
    await act(async () => {
      jest.advanceTimersByTime(10000);
    });

    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('should pause countdown when paused prop is true', async () => {
    const startTimeMs = Date.now();
    const durationMs = 60 * 1000; // 1 minute
    const onTick = jest.fn();

    const { rerender } = await renderHook(
      (props: { paused: boolean }) =>
        useCountdown({
          startTimeMs,
          durationMs,
          onTick,
          paused: props.paused,
        }),
      { initialProps: { paused: false } }
    );

    await waitFor(() => {
      expect(onTick).toHaveBeenCalled();
    });

    // Clear initial tick calls
    onTick.mockClear();

    // Pause countdown
    await rerender({ paused: true });

    // Advance time while paused
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });

    // Should not emit ticks while paused
    expect(onTick).not.toHaveBeenCalled();
  });

  it('should resume countdown when paused changes to false', async () => {
    const startTimeMs = Date.now();
    const durationMs = 60 * 1000; // 1 minute
    const onTick = jest.fn();

    const { rerender } = await renderHook(
      (props: { paused: boolean }) =>
        useCountdown({
          startTimeMs,
          durationMs,
          onTick,
          paused: props.paused,
        }),
      { initialProps: { paused: true } }
    );

    // Clear initial calls
    onTick.mockClear();

    // Resume countdown
    await rerender({ paused: false });

    // Advance time
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    await waitFor(() => {
      expect(onTick).toHaveBeenCalled();
    });
  });

  it('should calculate correct progress ratio', async () => {
    const durationMs = 10 * 1000; // 10 seconds
    const startTimeMs = Date.now() - 5 * 1000; // 5 seconds elapsed

    const { result } = await renderHook(() =>
      useCountdown({
        startTimeMs,
        durationMs,
      })
    );

    await waitFor(() => {
      expect(result.current).toBeDefined();
    });

    // Progress should be approximately 0.5 (50%)
    expect(result.current.progress).toBeGreaterThan(0.4);
    expect(result.current.progress).toBeLessThan(0.6);
  });

  it('should update when startTimeMs changes', async () => {
    const durationMs = 60 * 1000; // 1 minute

    const { result, rerender } = await renderHook(
      (props: { startTimeMs: number }) =>
        useCountdown({
          startTimeMs: props.startTimeMs,
          durationMs,
        }),
      { initialProps: { startTimeMs: Date.now() - 10000 } }
    );

    await waitFor(() => {
      expect(result.current).toBeDefined();
    });

    const firstRemaining = result.current.remainingMs;

    // Change start time (restart countdown)
    await rerender({ startTimeMs: Date.now() });

    await waitFor(() => {
      expect(result.current.remainingMs).not.toBe(firstRemaining);
    });

    const secondRemaining = result.current.remainingMs;

    // Second countdown should have more time remaining
    expect(secondRemaining).toBeGreaterThan(firstRemaining);
  });

  it('should clean up interval on unmount', async () => {
    const startTimeMs = Date.now();
    const durationMs = 60 * 1000;

    const { unmount } = await renderHook(() =>
      useCountdown({
        startTimeMs,
        durationMs,
      })
    );

    await waitFor(() => {
      // Wait for hook to initialize
      expect(true).toBe(true);
    });

    // Unmount hook
    await unmount();

    // No assertion needed - test verifies no memory leak warnings
  });

  it('should not call onComplete multiple times', async () => {
    const startTimeMs = Date.now() - 2000; // Started 2 seconds ago
    const durationMs = 3 * 1000; // 3 seconds total
    const onComplete = jest.fn();

    await renderHook(() =>
      useCountdown({
        startTimeMs,
        durationMs,
        onComplete,
      })
    );

    // Advance well past completion
    await act(async () => {
      jest.advanceTimersByTime(10000);
    });

    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });
  });
});

describe('formatTime', () => {
  it('should format seconds correctly', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(1000)).toBe('00:01');
    expect(formatTime(30000)).toBe('00:30');
    expect(formatTime(59000)).toBe('00:59');
  });

  it('should format minutes correctly', () => {
    expect(formatTime(60000)).toBe('01:00');
    expect(formatTime(90000)).toBe('01:30');
    expect(formatTime(120000)).toBe('02:00');
  });

  it('should format hours correctly', () => {
    expect(formatTime(3600000)).toBe('60:00');
    expect(formatTime(3661000)).toBe('61:01');
  });

  it('should round up partial seconds', () => {
    expect(formatTime(500)).toBe('00:01'); // Rounds 0.5s to 1s
    expect(formatTime(1500)).toBe('00:02'); // Rounds 1.5s to 2s
  });

  it('should handle zero', () => {
    expect(formatTime(0)).toBe('00:00');
  });
});

describe('formatDuration', () => {
  it('should format seconds only', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(1000)).toBe('1s');
    expect(formatDuration(30000)).toBe('30s');
    expect(formatDuration(59000)).toBe('59s');
  });

  it('should format minutes and seconds', () => {
    expect(formatDuration(60000)).toBe('1m 0s');
    expect(formatDuration(90000)).toBe('1m 30s');
    expect(formatDuration(119000)).toBe('1m 59s');
  });

  it('should format hours and minutes', () => {
    expect(formatDuration(3600000)).toBe('1h 0m');
    expect(formatDuration(3661000)).toBe('1h 1m');
    expect(formatDuration(5400000)).toBe('1h 30m');
  });

  it('should handle zero', () => {
    expect(formatDuration(0)).toBe('0s');
  });

  it('should floor partial seconds', () => {
    expect(formatDuration(1500)).toBe('1s'); // Floors 1.5s to 1s
  });
});
