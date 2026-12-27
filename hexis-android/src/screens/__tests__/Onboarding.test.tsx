jest.mock('expo-font', () => ({
  loadAsync: jest.fn(),
  isLoaded: jest.fn(() => true),
}));

jest.mock('@notifee/react-native', () => ({
  AndroidImportance: { HIGH: 4 },
  AndroidCategory: { ALARM: 'alarm' },
  EventType: { ACTION_PRESS: 2 },
  AuthorizationStatus: { AUTHORIZED: 1 },
  default: {
    getNotificationSettings: jest.fn(),
    requestPermission: jest.fn(),
    openAlarmPermissionSettings: jest.fn(),
    openBatteryOptimizationSettings: jest.fn(),
    isBatteryOptimizationEnabled: jest.fn(),
  },
}));

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(),
}));

jest.mock('react-native-mmkv', () => {
  const store = new Map<string, string>();
  return {
    createMMKV: () => ({
      getString: (k: string) => store.get(k),
      set: (k: string, v: string) => {
        store.set(k, v);
      },
      remove: (k: string) => {
        store.delete(k);
      },
      contains: (k: string) => store.has(k),
      __clearMock: () => store.clear(),
    }),
  };
});

import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { dbService } from '../../database';
import { resetSettings, getSettings } from '../../services';
import { ThemeProvider } from '../../theme';
import { generateStarterDayPlan, Onboarding } from '../Onboarding';

describe('Onboarding', () => {
  beforeEach(() => {
    resetSettings();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('generates 2 Lock-In, 1 Deep-Lab, and 10 Life starter blocks', async () => {
    jest.spyOn(dbService, 'getBlocksByDay').mockResolvedValue([]);
    let taskCounter = 0;
    jest.spyOn(dbService, 'createTask').mockImplementation(async (title: string) => ({
      id: `task-${++taskCounter}`,
      title,
      status: 'PENDING',
      created_at: 1,
      updated_at: 1,
    }));
    const createBlockSpy = jest.spyOn(dbService, 'createBlock').mockImplementation(
      async (blk) => ({
        id: `blk-${blk.slot_index}`,
        task_id: blk.task_id,
        block_type: blk.block_type ?? 'LOCK_IN',
        logical_day: blk.logical_day,
        slot_index: blk.slot_index,
        duration_ms: blk.duration_ms,
        created_at: 1,
        updated_at: 1,
      })
    );

    const count = await generateStarterDayPlan('2026-12-12');
    expect(count).toBe(13);

    const types = createBlockSpy.mock.calls.map((c) => c[0].block_type);
    expect(types.filter((t) => t === 'LOCK_IN')).toHaveLength(2);
    expect(types.filter((t) => t === 'DEEP_LAB')).toHaveLength(1);
    expect(types.filter((t) => t === 'LIFE')).toHaveLength(10);
  });

  it('navigates 4 steps and sets onboardingComplete = true on Start Blank', async () => {
    jest.spyOn(dbService, 'isInitialized').mockReturnValue(false);
    const onComplete = jest.fn();

    const { getByTestId, getByText } = await render(
      <ThemeProvider>
        <Onboarding onComplete={onComplete} />
      </ThemeProvider>
    );

    expect(getByText('STEP 1 OF 4')).toBeTruthy();
    await fireEvent.press(getByTestId('onboarding-next-button'));
    expect(getByText('STEP 2 OF 4')).toBeTruthy();
    await fireEvent.press(getByTestId('onboarding-next-button'));
    expect(getByText('STEP 3 OF 4')).toBeTruthy();
    await fireEvent.press(getByTestId('onboarding-next-button'));
    expect(getByText('STEP 4 OF 4')).toBeTruthy();

    await fireEvent.press(getByTestId('onboarding-start-blank'));
    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });
    expect(getSettings().onboardingComplete).toBe(true);
  });
});
