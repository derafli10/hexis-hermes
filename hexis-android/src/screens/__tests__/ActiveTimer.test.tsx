/**
 * ActiveTimer Screen Tests (Task 13)
 */

import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '../../theme';
import { TimerEngine } from '../../services/TimerEngine';
import { SessionData, TimerState } from '../../services/TimerTypes';
import { ActiveTimer, getActiveTimerStateLabel } from '../ActiveTimer';

jest.mock('expo-font', () => ({
  loadAsync: jest.fn(),
  isLoaded: jest.fn(() => true),
}));

jest.mock('@notifee/react-native', () => ({
  AuthorizationStatus: { AUTHORIZED: 1 },
  AndroidNotificationSetting: { ENABLED: 1 },
}));

jest.mock('../../database/DatabaseService', () => ({
  DatabaseService: {
    getInstance: jest.fn(),
  },
}));

function makeSession(overrides: Partial<SessionData> = {}): SessionData {
  const now = Date.now();
  return {
    sessionId: 'session-123',
    blockId: 'block-123',
    taskTitle: 'Implement ActiveTimer',
    state: TimerState.RUNNING_FOCUS,
    focusDurationMs: 23 * 60 * 1000,
    breakDurationMs: 7 * 60 * 1000,
    startTimeMs: now,
    breakStartTimeMs: null,
    idleStartTimeMs: null,
    logicalDay: '2025-01-15',
    slotIndex: 10,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('ActiveTimer (Task 13)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('maps timer states to expected indicator labels', () => {
    expect(getActiveTimerStateLabel(TimerState.RUNNING_FOCUS)).toBe('Focus Mode');
    expect(getActiveTimerStateLabel(TimerState.RUNNING_BREAK)).toBe('Break Time');
    expect(getActiveTimerStateLabel(TimerState.IDLE)).toBe('Session Complete');
    expect(getActiveTimerStateLabel(TimerState.INTERRUPTED)).toBe('Session Cancelled');
  });

  it('renders task header, Focus Mode indicator, countdown, slot range, and logical day', async () => {
    const session = makeSession();
    const { getByTestId } = await render(
      <ThemeProvider>
        <ActiveTimer initialSession={session} />
      </ThemeProvider>,
    );

    expect(getByTestId('active-timer-state-indicator').props.children).toBe('Focus Mode');
    expect(getByTestId('active-timer-task-title').props.children).toBe('Implement ActiveTimer');
    expect(getByTestId('active-timer-slot-range').props.children).toBe('Slot 10 (08:00 - 08:29)');
    expect(getByTestId('active-timer-logical-day').props.children).toBe('Wed, Jan 15 2025');
    expect(getByTestId('timer-state-label').props.children).toBe('Focus');
  });

  it('renders Break Time indicator when in RUNNING_BREAK state', async () => {
    const now = Date.now();
    const session = makeSession({
      state: TimerState.RUNNING_BREAK,
      breakStartTimeMs: now,
    });

    const { getByTestId } = await render(
      <ThemeProvider>
        <ActiveTimer initialSession={session} />
      </ThemeProvider>,
    );

    expect(getByTestId('active-timer-state-indicator').props.children).toBe('Break Time');
    expect(getByTestId('timer-state-label').props.children).toBe('Break');
  });

  it('prompts confirmation on Cancel and calls engine.cancel() + onNavigateBack()', async () => {
    const mockCancel = jest.fn().mockResolvedValue(undefined);
    const mockEngine = {
      getCurrentSession: jest.fn(() => makeSession()),
      cancel: mockCancel,
    } as unknown as TimerEngine;
    const onNavigateBack = jest.fn();

    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

    const { getByTestId } = await render(
      <ThemeProvider>
        <ActiveTimer
          timerEngine={mockEngine}
          initialSession={makeSession()}
          onNavigateBack={onNavigateBack}
        />
      </ThemeProvider>,
    );

    await fireEvent.press(getByTestId('cancel-timer-button'));

    expect(alertSpy).toHaveBeenCalledTimes(1);
    const buttons = alertSpy.mock.calls[0][2];
    const confirmButton = buttons?.[1];
    expect(confirmButton?.text).toBe('Cancel Session');

    confirmButton?.onPress?.();

    await waitFor(() => {
      expect(mockCancel).toHaveBeenCalledTimes(1);
      expect(onNavigateBack).toHaveBeenCalledTimes(1);
    });

    alertSpy.mockRestore();
  });

  it('tells the user a session cancelled during Break still counts', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

    const { getByTestId } = await render(
      <ThemeProvider>
        <ActiveTimer
          initialSession={makeSession({
            state: TimerState.RUNNING_BREAK,
            breakStartTimeMs: Date.now(),
          })}
        />
      </ThemeProvider>,
    );

    await fireEvent.press(getByTestId('cancel-timer-button'));

    expect(alertSpy.mock.calls[0][1]).toBe(
      'Your focus is done. The break will end and the session stays completed.',
    );

    alertSpy.mockRestore();
  });

  it('navigates back automatically when session transitions to IDLE', async () => {
    const onNavigateBack = jest.fn();
    const idleSession = makeSession({ state: TimerState.IDLE });

    await render(
      <ThemeProvider>
        <ActiveTimer initialSession={idleSession} onNavigateBack={onNavigateBack} />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(onNavigateBack).toHaveBeenCalledTimes(1);
    });
  });

  it('renders empty state when no active session exists', async () => {
    const onNavigateBack = jest.fn();
    const { getByTestId, getByText } = await render(
      <ThemeProvider>
        <ActiveTimer initialSession={null} onNavigateBack={onNavigateBack} />
      </ThemeProvider>,
    );

    expect(getByText('No Active Session')).toBeTruthy();
    await fireEvent.press(getByTestId('back-to-timeline-button'));
    expect(onNavigateBack).toHaveBeenCalledTimes(1);
  });
});
