/**
 * BlockCard Component
 *
 * Displays a scheduled work/life block inside the timeline with task title,
 * formatted duration, slot range, execution state indicator, and block type accent.
 *
 * Requirements: FR-2 (Block Type Management), FR-12 (Execution State), FR-21 (UI Visual Design)
 * Design: Core UI Components §10.4
 */

import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../theme';
import { slotIndexToTime } from '../utils/logicalDay';

export type BlockType = 'LOCK_IN' | 'DEEP_LAB' | 'LIFE';
export type BlockExecutionState = 'upcoming' | 'in-progress' | 'completed';

export interface BlockCardProps {
  taskTitle: string;
  durationMs: number;
  slotIndex: number;
  blockType?: BlockType;
  state?: BlockExecutionState;
  onPress?: () => void;
  onLongPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export const BLOCK_TYPE_COLORS: Record<BlockType, string> = {
  LOCK_IN: '#FF5722', // Blaze Orange
  DEEP_LAB: '#2962FF', // Royal Blue
  LIFE: '#A8C5A8', // Sage Green
};

const SLOT_DURATION_MS = 30 * 60 * 1000;

export function formatDurationLabel(durationMs: number): string {
  const totalMinutes = Math.max(1, Math.round(durationMs / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours > 0 && minutes > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (hours > 0) {
    return `${hours}h`;
  }
  return `${minutes}m`;
}

export function formatSlotRange(slotIndex: number, durationMs: number): string {
  const slotSpan = Math.max(1, Math.ceil(durationMs / SLOT_DURATION_MS));
  const endSlot = Math.min(47, slotIndex + slotSpan - 1);

  const startRange = slotIndexToTime(slotIndex);
  if (endSlot === slotIndex) {
    return startRange;
  }

  const endRange = slotIndexToTime(endSlot);
  const startLabel = startRange.split(' - ')[0];
  const endLabel = endRange.split(' - ')[1];
  return `${startLabel} - ${endLabel}`;
}

export function BlockCard({
  taskTitle,
  durationMs,
  slotIndex,
  blockType = 'LOCK_IN',
  state = 'upcoming',
  onPress,
  onLongPress,
  style,
  testID,
}: BlockCardProps): React.ReactElement {
  const { tokens } = useTheme();
  const accentColor = BLOCK_TYPE_COLORS[blockType];
  const durationLabel = formatDurationLabel(durationMs);
  const slotRangeLabel = formatSlotRange(slotIndex, durationMs);
  const isCompleted = state === 'completed';
  const isInProgress = state === 'in-progress';
  const cardOpacity = isCompleted ? 0.5 : 1;

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      android_ripple={{ color: 'rgba(0,0,0,0.08)' }}
      accessibilityRole="button"
      accessibilityLabel={`${taskTitle}, ${durationLabel}, ${slotRangeLabel}`}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: isInProgress
            ? `${accentColor}14`
            : isCompleted
              ? tokens.colors.background
              : tokens.colors.surface,
          borderColor: isInProgress ? accentColor : tokens.colors.borderDefault,
          borderWidth: isInProgress ? 2 : 1,
          borderLeftColor: isCompleted ? `${accentColor}70` : accentColor,
          borderRadius: tokens.borderRadius.md,
          paddingHorizontal: tokens.spacing.sm,
          paddingVertical: tokens.spacing.xs + 2,
          opacity: pressed ? 0.85 : cardOpacity,
        },
        !isCompleted && tokens.shadows.sm,
        pressed && { backgroundColor: tokens.colors.surfaceElevated },
        style,
      ]}
    >

      <View style={styles.mainRow}>
        <Text
          numberOfLines={1}
          style={[
            styles.title,
            {
              color: tokens.colors.textPrimary,
              fontFamily: tokens.typography.bodySmall.fontFamily,
            },
          ]}
        >
          {taskTitle}
        </Text>

        <View style={styles.badges}>
          {state === 'completed' && (
            <Text
              testID={testID ? `${testID}-completed-check` : 'block-completed-check'}
              style={[
                styles.checkmark,
                { color: tokens.colors.accentSuccess },
              ]}
            >
              ✓
            </Text>
          )}
          <View
            style={[
              styles.durationBadge,
              {
                backgroundColor: tokens.colors.background,
                borderRadius: tokens.borderRadius.sm,
                paddingHorizontal: tokens.spacing.xs + 2,
                paddingVertical: 2,
              },
            ]}
          >
            <Text
              style={[
                styles.durationText,
                {
                  color: tokens.colors.textSecondary,
                  fontFamily: tokens.typography.timeSmall.fontFamily,
                },
              ]}
            >
              {durationLabel}
            </Text>
          </View>
        </View>
      </View>

      <Text
        numberOfLines={1}
        style={[
          styles.slotRange,
          {
            color: tokens.colors.textTertiary,
            fontFamily: tokens.typography.timeSmall.fontFamily,
          },
        ]}
      >
        {slotRangeLabel}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    justifyContent: 'center',
    borderWidth: 1,
    borderLeftWidth: 4,
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    marginRight: 8,
  },
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkmark: {
    fontSize: 14,
    fontWeight: '700',
    marginRight: 6,
  },
  durationBadge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  durationText: {
    fontSize: 11,
    fontWeight: '500',
  },
  slotRange: {
    fontSize: 11,
    marginTop: 2,
  },
});
