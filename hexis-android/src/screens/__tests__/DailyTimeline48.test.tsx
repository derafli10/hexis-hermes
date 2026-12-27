/**
 * DailyTimeline48 Screen Tests (Task 12)
 */

import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '../../theme';
import { SLOT_ROW_HEIGHT } from '../../components';
import { DatabaseService } from '../../database/DatabaseService';
import {
  DailyTimeline48,
  formatLogicalDayHeader,
  shiftLogicalDay,
} from '../DailyTimeline48';
import * as logicalDayUtils from '../../utils/logicalDay';

jest.mock('expo-font', () => ({
  loadAsync: jest.fn(),
  isLoaded: jest.fn(() => true),
}));

jest.mock('@notifee/react-native', () => ({
  AuthorizationStatus: { AUTHORIZED: 1 },
  AndroidNotificationSetting: { ENABLED: 1 },
}));

const mockInitialize = jest.fn().mockResolvedValue(undefined);
const mockGetBlocksByDay = jest.fn();
const mockGetTasks = jest.fn();

jest.mock('../../database/DatabaseService', () => ({
  DatabaseService: {
    getInstance: jest.fn(() => ({
      initialize: mockInitialize,
      getBlocksByDay: mockGetBlocksByDay,
      getTasks: mockGetTasks,
    })),
  },
}));

describe('DailyTimeline48 (Task 12)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(logicalDayUtils, 'calculateLogicalDay').mockReturnValue('2025-01-15');
    jest.spyOn(logicalDayUtils, 'timeToSlotIndex').mockReturnValue(2);

    mockGetTasks.mockResolvedValue([
      {
        id: 'task-1',
        title: 'Deep Focus Session',
        status: 'PENDING',
        created_at: 1000,
        updated_at: 1000,
      },
    ]);
    mockGetBlocksByDay.mockResolvedValue([
      {
        id: 'block-1',
        task_id: 'task-1',
        logical_day: '2025-01-15',
        slot_index: 2,
        duration_ms: 23 * 60 * 1000,
        created_at: 1000,
        updated_at: 1000,
      },
    ]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('formats logical day header and shifts days correctly', () => {
    expect(formatLogicalDayHeader('2025-01-15')).toBe('Wed, Jan 15 2025');
    expect(shiftLogicalDay('2025-01-15', -1)).toBe('2025-01-14');
    expect(shiftLogicalDay('2025-01-15', 1)).toBe('2025-01-16');
  });

  it('renders 48-slot FlatList with virtualization settings and fetched blocks', async () => {
    const { getByTestId, getByText } = await render(
      <ThemeProvider>
        <DailyTimeline48 />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(getByTestId('timeline-flatlist')).toBeTruthy();
    });

    const flatList = getByTestId('timeline-flatlist');
    expect(flatList.props.data).toHaveLength(48);
    expect(flatList.props.windowSize).toBe(10);
    expect(flatList.props.getItemLayout(null, 5)).toEqual({
      length: SLOT_ROW_HEIGHT,
      offset: SLOT_ROW_HEIGHT * 5,
      index: 5,
    });

    expect(DatabaseService.getInstance).toHaveBeenCalled();
    expect(mockGetBlocksByDay).toHaveBeenCalledWith('2025-01-15');
    expect(getByText('Wed, Jan 15 2025')).toBeTruthy();
    expect(getByText('Deep Focus Session')).toBeTruthy();
    expect(getByTestId('current-time-indicator')).toBeTruthy();
  });

  it('navigates between previous, next, and today logical days', async () => {
    const { getByTestId, getByText } = await render(
      <ThemeProvider>
        <DailyTimeline48 />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(getByTestId('timeline-flatlist')).toBeTruthy();
    });

    await fireEvent.press(getByTestId('prev-day-button'));
    await waitFor(() => {
      expect(getByText('Tue, Jan 14 2025')).toBeTruthy();
      expect(mockGetBlocksByDay).toHaveBeenCalledWith('2025-01-14');
    });

    await fireEvent.press(getByTestId('next-day-button'));
    await waitFor(() => {
      expect(getByText('Wed, Jan 15 2025')).toBeTruthy();
    });

    await fireEvent.press(getByTestId('next-day-button'));
    await waitFor(() => {
      expect(getByText('Thu, Jan 16 2025')).toBeTruthy();
    });

    await fireEvent.press(getByTestId('today-button'));
    await waitFor(() => {
      expect(getByText('Wed, Jan 15 2025')).toBeTruthy();
    });
  });

  it('opens block editor with current slot pre-selected when pressing FAB', async () => {
    const onOpenBlockEditor = jest.fn();
    const { getByTestId } = await render(
      <ThemeProvider>
        <DailyTimeline48 onOpenBlockEditor={onOpenBlockEditor} />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(getByTestId('timeline-flatlist')).toBeTruthy();
    });

    await fireEvent.press(getByTestId('timeline-fab'));
    expect(onOpenBlockEditor).toHaveBeenCalledWith({
      logicalDay: '2025-01-15',
      slotIndex: 2,
    });
  });
});
