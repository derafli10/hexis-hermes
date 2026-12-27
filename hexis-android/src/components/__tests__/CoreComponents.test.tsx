/**
 * Core UI Components Tests (Task 11)
 *
 * Tests Button, BlockCard, SlotRow, and TimerDisplay components.
 */

import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { ThemeProvider } from '../../theme';
import { tokens } from '../../theme/tokens';
import {
  BLOCK_TYPE_COLORS,
  BlockCard,
  Button,
  SLOT_ROW_HEIGHT,
  SlotRow,
  TimerDisplay,
  formatCountdownMMSS,
  formatDurationLabel,
  formatSlotRange,
} from '../index';

jest.mock('expo-font', () => ({
  loadAsync: jest.fn(),
  isLoaded: jest.fn(() => true),
}));

jest.mock('@notifee/react-native', () => ({
  AuthorizationStatus: { AUTHORIZED: 1 },
  AndroidNotificationSetting: { ENABLED: 1 },
}));

async function renderWithTheme(ui: React.ReactElement) {
  return await render(<ThemeProvider>{ui}</ThemeProvider>);
}

describe('Core UI Components (Task 11)', () => {
  describe('Button', () => {
    it('renders primary, secondary, and danger variants and calls onPress', async () => {
      const onPress = jest.fn();
      const { getByText, rerender } = await renderWithTheme(
        <Button title="Start Focus" onPress={onPress} variant="primary" />,
      );

      await fireEvent.press(getByText('Start Focus'));
      expect(onPress).toHaveBeenCalledTimes(1);

      await rerender(
        <ThemeProvider>
          <Button title="Cancel" onPress={onPress} variant="secondary" />
        </ThemeProvider>,
      );
      expect(getByText('Cancel')).toBeTruthy();

      await rerender(
        <ThemeProvider>
          <Button title="Delete" onPress={onPress} variant="danger" />
        </ThemeProvider>,
      );
      expect(getByText('Delete')).toBeTruthy();
    });

    it('does not call onPress when disabled', async () => {
      const onPress = jest.fn();
      const { getByTestId } = await renderWithTheme(
        <Button testID="disabled-btn" title="Save" onPress={onPress} disabled />,
      );

      await fireEvent.press(getByTestId('disabled-btn'));
      expect(onPress).not.toHaveBeenCalled();
    });
  });

  describe('BlockCard', () => {
    it('formats duration and slot range labels accurately', () => {
      expect(formatDurationLabel(23 * 60 * 1000)).toBe('23m');
      expect(formatDurationLabel(90 * 60 * 1000)).toBe('1h 30m');
      expect(formatSlotRange(0, 30 * 60 * 1000)).toBe('03:00 - 03:29');
      expect(formatSlotRange(0, 60 * 60 * 1000)).toBe('03:00 - 03:59');
    });

    it('displays task title, duration, slot range, and state indicators', async () => {
      const onPress = jest.fn();
      const onLongPress = jest.fn();

      const { getByText, getByTestId, queryByTestId, rerender } = await renderWithTheme(
        <BlockCard
          testID="block-card"
          taskTitle="Write Thesis"
          durationMs={23 * 60 * 1000}
          slotIndex={10}
          blockType="LOCK_IN"
          state="upcoming"
          onPress={onPress}
          onLongPress={onLongPress}
        />,
      );

      expect(getByText('Write Thesis')).toBeTruthy();
      expect(getByText('23m')).toBeTruthy();
      expect(getByText('08:00 - 08:29')).toBeTruthy();
      expect(queryByTestId('block-card-completed-check')).toBeNull();

      await fireEvent.press(getByTestId('block-card'));
      expect(onPress).toHaveBeenCalledTimes(1);

      await fireEvent(getByTestId('block-card'), 'longPress');
      expect(onLongPress).toHaveBeenCalledTimes(1);

      await rerender(
        <ThemeProvider>
          <BlockCard
            testID="block-card"
            taskTitle="Write Thesis"
            durationMs={50 * 60 * 1000}
            slotIndex={10}
            blockType="DEEP_LAB"
            state="completed"
          />
        </ThemeProvider>,
      );

      expect(getByTestId('block-card-completed-check')).toBeTruthy();
    });

    it('defines distinct colors for Lock-In, Deep-Lab, and Life blocks', () => {
      expect(BLOCK_TYPE_COLORS.LOCK_IN).toBe('#FF5722');
      expect(BLOCK_TYPE_COLORS.DEEP_LAB).toBe('#2962FF');
      expect(BLOCK_TYPE_COLORS.LIFE).toBe('#A8C5A8');
    });
  });

  describe('SlotRow', () => {
    it('renders empty dashed slot with 60px height and handles onPressEmpty', async () => {
      const onPressEmpty = jest.fn();
      const { getByText, getByTestId } = await renderWithTheme(
        <SlotRow slotIndex={0} isCurrentSlot onPressEmpty={onPressEmpty} />,
      );

      expect(getByText('03:00 - 03:29')).toBeTruthy();
      expect(SLOT_ROW_HEIGHT).toBe(60);

      await fireEvent.press(getByTestId('slot-empty-0'));
      expect(onPressEmpty).toHaveBeenCalledWith(0);
    });

    it('renders assigned BlockCard and handles block press events', async () => {
      const onPressBlock = jest.fn();
      const block = {
        id: 'block-1',
        taskTitle: 'Algorithm Study',
        durationMs: 30 * 60 * 1000,
        blockType: 'DEEP_LAB' as const,
        state: 'in-progress' as const,
      };

      const { getAllByText, getByText, getByTestId } = await renderWithTheme(
        <SlotRow slotIndex={4} block={block} onPressBlock={onPressBlock} />,
      );

      expect(getAllByText('05:00 - 05:29').length).toBeGreaterThanOrEqual(1);
      expect(getByText('Algorithm Study')).toBeTruthy();

      await fireEvent.press(getByTestId('slot-block-4'));
      expect(onPressBlock).toHaveBeenCalledWith(block);
    });
  });

  describe('TimerDisplay', () => {
    it('formats remaining milliseconds as MM:SS', () => {
      expect(formatCountdownMMSS(23 * 60 * 1000)).toBe('23:00');
      expect(formatCountdownMMSS(5 * 60 * 1000 + 30 * 1000)).toBe('05:30');
      expect(formatCountdownMMSS(0)).toBe('00:00');
    });

    it('renders Focus and Break states with appropriate colors', async () => {
      const { getByTestId, rerender } = await renderWithTheme(
        <TimerDisplay
          remainingMs={23 * 60 * 1000}
          totalMs={23 * 60 * 1000}
          mode="focus"
        />,
      );

      expect(getByTestId('timer-state-label').props.children).toBe('Focus');
      expect(getByTestId('timer-countdown-text').props.children).toBe('23:00');
      expect(getByTestId('timer-state-label')).toHaveStyle({
        color: tokens.colors.accentFocus,
      });

      await rerender(
        <ThemeProvider>
          <TimerDisplay
            remainingMs={7 * 60 * 1000}
            totalMs={7 * 60 * 1000}
            mode="break"
          />
        </ThemeProvider>,
      );

      expect(getByTestId('timer-state-label').props.children).toBe('Break');
      expect(getByTestId('timer-countdown-text').props.children).toBe('07:00');
      expect(getByTestId('timer-state-label')).toHaveStyle({
        color: tokens.colors.accentBreak,
      });
    });
  });
});
