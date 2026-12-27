/**
 * TimerDisplay Component
 *
 * Circular countdown display in MM:SS format using JetBrains Mono font,
 * with an animated progress ring and Focus / Break state indicator.
 *
 * Requirements: FR-3 (Lock-In Timer), FR-4 (Deep-Lab Timer), FR-21 (UI Visual Design)
 */

import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';

export type TimerDisplayMode = 'focus' | 'break';

export interface TimerDisplayProps {
  remainingMs: number;
  totalMs: number;
  mode: TimerDisplayMode;
  size?: number;
  strokeWidth?: number;
  testID?: string;
}

export function formatCountdownMMSS(remainingMs: number): string {
  const safeMs = Math.max(0, remainingMs);
  const totalSeconds = Math.ceil(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, '0')}:${seconds
    .toString()
    .padStart(2, '0')}`;
}

export function TimerDisplay({
  remainingMs,
  totalMs,
  mode,
  size = 240,
  strokeWidth = 12,
  testID,
}: TimerDisplayProps): React.ReactElement {
  const { tokens } = useTheme();
  const progressAnim = useRef(new Animated.Value(0)).current;

  const progress =
    totalMs > 0 ? Math.min(1, Math.max(0, 1 - remainingMs / totalMs)) : 0;

  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: progress,
      duration: 250,
      useNativeDriver: true,
    }).start();
  }, [progress, progressAnim]);

  const accentColor =
    mode === 'focus' ? tokens.colors.accentFocus : tokens.colors.accentBreak;
  const stateLabel = mode === 'focus' ? 'Focus' : 'Break';
  const formattedTime = formatCountdownMMSS(remainingMs);

  const halfSize = size / 2;

  // Rotate right half from -135deg to 45deg for progress 0..0.5
  const rightRotation = progressAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: ['-135deg', '45deg', '45deg'],
  });

  // Rotate left half from -135deg to 45deg for progress 0.5..1
  const leftRotation = progressAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: ['-135deg', '-135deg', '45deg'],
  });

  return (
    <View
      testID={testID ?? 'timer-display'}
      style={[
        styles.wrapper,
        {
          width: size,
          height: size,
        },
      ]}
    >
      {/* Background track ring */}
      <View
        style={[
          styles.trackRing,
          {
            width: size,
            height: size,
            borderRadius: halfSize,
            borderWidth: strokeWidth,
            borderColor: tokens.colors.borderDefault,
          },
        ]}
      />

      {/* Right half animated arc */}
      <View
        style={[
          styles.halfClip,
          {
            width: halfSize,
            height: size,
            left: halfSize,
          },
        ]}
      >
        <Animated.View
          style={[
            styles.halfCircle,
            {
              width: size,
              height: size,
              left: -halfSize,
              borderRadius: halfSize,
              borderWidth: strokeWidth,
              borderTopColor: accentColor,
              borderRightColor: accentColor,
              borderBottomColor: 'transparent',
              borderLeftColor: 'transparent',
              transform: [{ rotate: rightRotation }],
            },
          ]}
        />
      </View>

      {/* Left half animated arc */}
      <View
        style={[
          styles.halfClip,
          {
            width: halfSize,
            height: size,
            left: 0,
          },
        ]}
      >
        <Animated.View
          style={[
            styles.halfCircle,
            {
              width: size,
              height: size,
              left: 0,
              borderRadius: halfSize,
              borderWidth: strokeWidth,
              borderTopColor: 'transparent',
              borderRightColor: 'transparent',
              borderBottomColor: accentColor,
              borderLeftColor: accentColor,
              transform: [{ rotate: leftRotation }],
            },
          ]}
        />
      </View>

      {/* Center content */}
      <View style={styles.centerContent}>
        <Text
          testID="timer-state-label"
          style={[
            styles.stateLabel,
            {
              color: accentColor,
              fontFamily: tokens.typography.body.fontFamily,
            },
          ]}
        >
          {stateLabel}
        </Text>

        <Text
          testID="timer-countdown-text"
          style={[
            styles.timeText,
            {
              color: tokens.colors.textPrimary,
              fontFamily: tokens.typography.timeLarge.fontFamily,
              fontSize: tokens.typography.timeLarge.fontSize,
              lineHeight: tokens.typography.timeLarge.lineHeight,
              fontWeight: tokens.typography.timeLarge.fontWeight,
            },
          ]}
        >
          {formattedTime}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  trackRing: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  halfClip: {
    position: 'absolute',
    top: 0,
    overflow: 'hidden',
  },
  halfCircle: {
    position: 'absolute',
    top: 0,
  },
  centerContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateLabel: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  timeText: {
    textAlign: 'center',
  },
});
