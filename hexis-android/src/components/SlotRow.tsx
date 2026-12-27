/**
 * SlotRow Component
 *
 * Represents a single 30-minute time slot (fixed 60px height) in the
 * 48-slot Logical Day timeline. Renders an assigned BlockCard, a
 * multi-slot continuation card, or a dashed empty slot, with accent
 * highlight when current.
 *
 * Requirements: FR-1 (Timeline Management), FR-21 (UI Visual Design)
 */

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { slotIndexToTime } from '../utils/logicalDay';
import {
  BlockCard,
  BlockExecutionState,
  BlockType,
} from './BlockCard';

export const SLOT_ROW_HEIGHT = 60;

export interface SlotBlockData {
  id: string;
  taskTitle: string;
  durationMs: number;
  blockType?: BlockType;
  state?: BlockExecutionState;
  isContinuation?: boolean;
  hasContinuation?: boolean;
}

export interface SlotRowProps {
  slotIndex: number;
  block?: SlotBlockData | null;
  isCurrentSlot?: boolean;
  onPressBlock?: (block: SlotBlockData) => void;
  onLongPressBlock?: (block: SlotBlockData) => void;
  onPressEmpty?: (slotIndex: number) => void;
  testID?: string;
}

export function SlotRow({
  slotIndex,
  block,
  isCurrentSlot = false,
  onPressBlock,
  onLongPressBlock,
  onPressEmpty,
  testID,
}: SlotRowProps): React.ReactElement {
  const { tokens } = useTheme();
  const timeLabel = slotIndexToTime(slotIndex);

  const isDeepLab = block?.blockType === 'DEEP_LAB';
  const continuationAccent = isDeepLab ? '#4169E1' : tokens.colors.accentFocus;
  const continuationBg = isDeepLab
    ? 'rgba(65, 105, 225, 0.08)'
    : 'rgba(255, 102, 0, 0.08)';

  return (
    <View
      testID={testID ?? `slot-row-${slotIndex}`}
      style={[
        styles.row,
        {
          height: SLOT_ROW_HEIGHT,
          paddingHorizontal: tokens.spacing.md,
          paddingTop: block?.isContinuation ? 0 : 4,
          paddingBottom: block?.hasContinuation ? 0 : 4,
          borderColor: isCurrentSlot ? tokens.colors.accentFocus : 'transparent',
          borderWidth: isCurrentSlot ? 1.5 : 0,
          backgroundColor: isCurrentSlot
            ? tokens.colors.surfaceElevated
            : 'transparent',
        },
      ]}
    >
      <View style={styles.timeColumn}>
        <Text
          style={[
            styles.timeLabel,
            {
              color: isCurrentSlot
                ? tokens.colors.accentFocus
                : tokens.colors.textTertiary,
              fontFamily: tokens.typography.timeSmall.fontFamily,
              fontWeight: isCurrentSlot ? '700' : '500',
            },
          ]}
        >
          {timeLabel}
        </Text>
      </View>

      <View style={styles.contentColumn}>
        {block ? (
          block.isContinuation ? (
            <Pressable
              testID={`slot-block-continuation-${slotIndex}`}
              onPress={onPressBlock ? () => onPressBlock(block) : undefined}
              onLongPress={
                onLongPressBlock ? () => onLongPressBlock(block) : undefined
              }
              accessibilityRole="button"
              accessibilityLabel={`${block.taskTitle} continuation`}
              style={({ pressed }) => [
                styles.continuationCard,
                {
                  borderLeftColor: continuationAccent,
                  borderColor: tokens.colors.borderDefault,
                  borderBottomLeftRadius: block.hasContinuation
                    ? 0
                    : tokens.borderRadius.md,
                  borderBottomRightRadius: block.hasContinuation
                    ? 0
                    : tokens.borderRadius.md,
                  backgroundColor: pressed
                    ? tokens.colors.hoverOverlay
                    : continuationBg,
                  opacity: block.state === 'completed' ? 0.65 : 1,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={{
                  color: tokens.colors.textSecondary,
                  fontFamily: tokens.typography.caption.fontFamily,
                  fontSize: 12,
                }}
              >
                ↳ {block.taskTitle} (lanjutan)
              </Text>
            </Pressable>
          ) : (
            <BlockCard
              testID={`slot-block-${slotIndex}`}
              taskTitle={block.taskTitle}
              durationMs={block.durationMs}
              slotIndex={slotIndex}
              blockType={block.blockType}
              state={block.state}
              onPress={onPressBlock ? () => onPressBlock(block) : undefined}
              onLongPress={
                onLongPressBlock ? () => onLongPressBlock(block) : undefined
              }
            />
          )
        ) : (
          <Pressable
            testID={`slot-empty-${slotIndex}`}
            onPress={onPressEmpty ? () => onPressEmpty(slotIndex) : undefined}
            accessibilityRole="button"
            accessibilityLabel={`Empty slot ${timeLabel}`}
            style={({ pressed }) => [
              styles.emptySlot,
              {
                borderColor: isCurrentSlot
                  ? tokens.colors.accentFocus
                  : tokens.colors.borderDefault,
                borderRadius: tokens.borderRadius.md,
                backgroundColor: pressed
                  ? tokens.colors.hoverOverlay
                  : 'transparent',
              },
            ]}
          >
            <Text
              style={[
                styles.emptyText,
                {
                  color: tokens.colors.textDisabled,
                  fontFamily: tokens.typography.caption.fontFamily,
                },
              ]}
            >
              Tap to schedule
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  timeColumn: {
    width: 102,
    paddingRight: 8,
    justifyContent: 'center',
  },
  timeLabel: {
    fontSize: 12,
  },
  contentColumn: {
    flex: 1,
    height: '100%',
    justifyContent: 'center',
  },
  continuationCard: {
    flex: 1,
    borderLeftWidth: 4,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  emptySlot: {
    flex: 1,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 11,
  },
});