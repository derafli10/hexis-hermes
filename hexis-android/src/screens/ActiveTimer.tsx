/**
 * ActiveTimer Screen
 *
 * Full-screen timer display during active focus and break sessions.
 * Connects TimerDisplay, useCountdown tick updates, and TimerEngine state
 * transitions, with a confirmation-guarded Cancel action and automatic
 * navigation back to the timeline on completion.
 *
 * Requirements: FR-3 (Lock-In Timer), FR-4 (Deep-Lab Timer), FR-21 (UI Visual Design)
 * Design: Core UI Components §10.2 (ActiveTimer Screen)
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { Button, TimerDisplay, formatSlotRange } from '../components';
import { useCountdown } from '../hooks/useCountdown';
import { TimerEngine } from '../services/TimerEngine';
import { SessionData, TimerState } from '../services/TimerTypes';
import { formatLogicalDayHeader } from './DailyTimeline48';

export interface ActiveTimerProps {
  timerEngine?: TimerEngine;
  initialSession?: SessionData | null;
  onNavigateBack?: () => void;
  onTick?: (remainingMs: number) => void;
}

export function getActiveTimerStateLabel(state: TimerState): string {
  switch (state) {
    case TimerState.RUNNING_FOCUS:
      return 'Focus Mode';
    case TimerState.RUNNING_BREAK:
      return 'Break Time';
    case TimerState.IDLE:
      return 'Session Complete';
    case TimerState.INTERRUPTED:
      return 'Session Cancelled';
    case TimerState.PLANNED:
    default:
      return 'Focus Mode';
  }
}

export function ActiveTimer({
  timerEngine: providedEngine,
  initialSession,
  onNavigateBack,
  onTick,
}: ActiveTimerProps): React.ReactElement {
  const { tokens } = useTheme();
  const hasNavigatedBackRef = useRef(false);

  const [session, setSession] = useState<SessionData | null>(() => {
    if (initialSession !== undefined) {
      return initialSession;
    }
    return providedEngine?.getCurrentSession() ?? null;
  });

  const engine = useMemo(() => {
    if (providedEngine) {
      return providedEngine;
    }
    return new TimerEngine({
      onStateChange: (updatedSession) => {
        setSession(updatedSession);
      },
    });
  }, [providedEngine]);

  // Sync initial session from engine if not explicitly provided
  useEffect(() => {
    if (initialSession === undefined) {
      setSession(engine.getCurrentSession());
    }
  }, [engine, initialSession]);

  // Navigate back to timeline when session completes or is interrupted
  const triggerNavigateBack = useCallback(() => {
    if (!hasNavigatedBackRef.current) {
      hasNavigatedBackRef.current = true;
      onNavigateBack?.();
    }
  }, [onNavigateBack]);

  useEffect(() => {
    if (
      session &&
      (session.state === TimerState.IDLE || session.state === TimerState.INTERRUPTED)
    ) {
      triggerNavigateBack();
    }
  }, [session, triggerNavigateBack]);

  const isBreak = session?.state === TimerState.RUNNING_BREAK;
  const activeStartTimeMs = isBreak
    ? (session?.breakStartTimeMs ?? Date.now())
    : (session?.startTimeMs ?? Date.now());
  const activeDurationMs = isBreak
    ? (session?.breakDurationMs ?? 0)
    : (session?.focusDurationMs ?? 0);
  const isTimerRunning =
    session?.state === TimerState.RUNNING_FOCUS ||
    session?.state === TimerState.RUNNING_BREAK;

  const handlePhaseComplete = useCallback(async () => {
    if (!session) {
      return;
    }

    try {
      if (session.state === TimerState.RUNNING_FOCUS) {
        const focusEndTimeMs =
          (session.startTimeMs ?? session.createdAt) +
          session.focusDurationMs;

       const updated = await engine.transitionToBreak(
          focusEndTimeMs,
       );

       setSession(updated);
      } else if (session.state === TimerState.RUNNING_BREAK) {
        const breakEndTimeMs =
          (session.breakStartTimeMs ?? Date.now()) +
         session.breakDurationMs;

        const updated = engine.transitionToIdle(
          breakEndTimeMs,
       );

       setSession(updated);
       triggerNavigateBack();
      }
    } catch (error) {
      console.error(
       '[ActiveTimer] Failed to transition timer phase:',
        error,
      );
   }
  }, [session, engine, triggerNavigateBack]);

  const countdown = useCountdown({
    startTimeMs: activeStartTimeMs,
    durationMs: activeDurationMs,
    paused: !isTimerRunning,
    onTick,
    onComplete: () => {
      void handlePhaseComplete();
    },
  });

  const handleConfirmCancel = useCallback(async () => {
    try {
      await engine.cancel();
      setSession((prev) =>
        prev
          ? {
              ...prev,
              state:
                prev.state === TimerState.RUNNING_BREAK
                  ? TimerState.IDLE
                  : TimerState.INTERRUPTED,
            }
          : null,
      );
      triggerNavigateBack();
    } catch (error) {
      console.error('[ActiveTimer] Failed to cancel session:', error);
    }
  }, [engine, triggerNavigateBack]);

  const handleCancelPress = useCallback(() => {
    Alert.alert(
      'Cancel Timer?',
      isBreak
        ? 'Your focus is done. The break will end and the session stays completed.'
        : 'Are you sure you want to stop this session? It will be marked as interrupted.',
      [
        { text: 'Keep Going', style: 'cancel' },
        {
          text: 'Cancel Session',
          style: 'destructive',
          onPress: () => {
            void handleConfirmCancel();
          },
        },
      ],
    );
  }, [handleConfirmCancel, isBreak]);

  if (!session) {
    return (
      <View
        testID="active-timer-empty"
        style={[
          styles.container,
          styles.centered,
          { backgroundColor: tokens.colors.background, padding: tokens.spacing.lg },
        ]}
      >
        <Text
          style={[
            styles.emptyTitle,
            {
              color: tokens.colors.textPrimary,
              fontFamily: tokens.typography.h2.fontFamily,
              marginBottom: tokens.spacing.md,
            },
          ]}
        >
          No Active Session
        </Text>
        <Button
          testID="back-to-timeline-button"
          title="Back to Timeline"
          variant="secondary"
          onPress={triggerNavigateBack}
        />
      </View>
    );
  }

  const stateLabel = getActiveTimerStateLabel(session.state);
  const slotRangeText = formatSlotRange(session.slotIndex, session.focusDurationMs);
  const logicalDayText = formatLogicalDayHeader(session.logicalDay);

  return (
    <View
      testID="active-timer-screen"
      style={[
        styles.container,
        {
          backgroundColor: tokens.colors.background,
          paddingHorizontal: tokens.spacing.lg,
          paddingVertical: tokens.spacing.xl,
        },
      ]}
    >
      {/* Task Title Header */}
      <View style={styles.header}>
        <Text
          testID="active-timer-state-indicator"
          style={[
            styles.modeBadge,
            {
              color: isBreak ? tokens.colors.accentBreak : tokens.colors.accentFocus,
              fontFamily: tokens.typography.bodySmall.fontFamily,
            },
          ]}
        >
          {stateLabel}
        </Text>
        <Text
          testID="active-timer-task-title"
          numberOfLines={2}
          style={[
            styles.taskTitle,
            {
              color: tokens.colors.textPrimary,
              fontFamily: tokens.typography.h2.fontFamily,
              fontSize: tokens.typography.h2.fontSize,
              lineHeight: tokens.typography.h2.lineHeight,
            },
          ]}
        >
          {session.taskTitle}
        </Text>
      </View>

      {/* Large Timer Display */}
      <View style={styles.timerWrapper}>
        <TimerDisplay
          remainingMs={countdown.remainingMs}
          totalMs={activeDurationMs}
          mode={isBreak ? 'break' : 'focus'}
          size={260}
        />
      </View>

      {/* Session Info */}
      <View
        style={[
          styles.sessionInfoCard,
          {
            backgroundColor: tokens.colors.surface,
            borderColor: tokens.colors.borderDefault,
            borderRadius: tokens.borderRadius.md,
            padding: tokens.spacing.md,
          },
          tokens.shadows.sm,
        ]}
      >
        <View style={styles.infoRow}>
          <Text
            style={[
              styles.infoLabel,
              {
                color: tokens.colors.textTertiary,
                fontFamily: tokens.typography.caption.fontFamily,
              },
            ]}
          >
            Slot Range
          </Text>
          <Text
            testID="active-timer-slot-range"
            style={[
              styles.infoValue,
              {
                color: tokens.colors.textPrimary,
                fontFamily: tokens.typography.timeSmall.fontFamily,
              },
            ]}
          >
            {`Slot ${session.slotIndex} (${slotRangeText})`}
          </Text>
        </View>

        <View
          style={[
            styles.infoRow,
            styles.infoRowBorder,
            { borderTopColor: tokens.colors.borderDefault },
          ]}
        >
          <Text
            style={[
              styles.infoLabel,
              {
                color: tokens.colors.textTertiary,
                fontFamily: tokens.typography.caption.fontFamily,
              },
            ]}
          >
            Logical Day
          </Text>
          <Text
            testID="active-timer-logical-day"
            style={[
              styles.infoValue,
              {
                color: tokens.colors.textPrimary,
                fontFamily: tokens.typography.bodySmall.fontFamily,
              },
            ]}
          >
            {logicalDayText}
          </Text>
        </View>
      </View>

      {/* Action Buttons */}
      <View style={styles.actions}>
        <Button
          testID="cancel-timer-button"
          title="Cancel"
          variant="danger"
          onPress={handleCancelPress}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'space-between',
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 22,
    fontWeight: '600',
  },
  header: {
    alignItems: 'center',
  },
  modeBadge: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  taskTitle: {
    textAlign: 'center',
    fontWeight: '600',
  },
  timerWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 16,
  },
  sessionInfoCard: {
    borderWidth: 1,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  infoRowBorder: {
    borderTopWidth: 1,
    marginTop: 4,
    paddingTop: 10,
  },
  infoLabel: {
    fontSize: 12,
  },
  infoValue: {
    fontSize: 13,
    fontWeight: '600',
  },
  actions: {
    marginTop: 16,
  },
});
