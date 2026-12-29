/**
 * DailyTimeline48 Screen
 *
 * Main 48-slot timeline view for a Logical Day (03:00 WIB to 02:59 WIB).
 * Displays virtualized 30-minute slots, current time indicator, scheduled
 * blocks from SQLite, day navigation, and a "+" FAB to create blocks.
 *
 * Requirements: FR-1 (Timeline Management), FR-11 (Day Plan Creation), FR-27 (Historical Data), NFR-Performance, NFR-Usability
 * Design: Core UI Components §10.1, Performance §14
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  ListRenderItemInfo,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { addDays, format, parseISO, subDays } from 'date-fns';
import { useTheme } from '../theme';
import {
  BlockExecutionState,
  formatSlotRange,
  SLOT_ROW_HEIGHT,
  SlotBlockData,
  SlotRow,
} from '../components';
import { DatabaseService, ScheduleBlock, Task } from '../database/DatabaseService';
import { duplicateLastNonEmptyDay } from '../database/blockOperations';
import { computeQuotaProgress, getCompletedBlockIds } from '../services/QuotaService';
import { calculateStreak } from '../services/StreakService';
import {
  fetchHistoricalDayCheckins,
  HistoricalCheckinItem,
  HistoricalRollup,
} from '../services/HistoricalDayService';
import { calculateLogicalDay, timeToSlotIndex } from '../utils/logicalDay';

const TOTAL_SLOTS = 48;
const SLOT_DURATION_MS = 30 * 60 * 1000;
const SLOT_INDICES: number[] = Array.from({ length: TOTAL_SLOTS }, (_, i) => i);
const CURRENT_TIME_LINE_COLOR = '#E53935';

export interface BlockEditorRequest {
  logicalDay: string;
  slotIndex: number;
  block?: ScheduleBlock;
}

export interface DailyTimeline48Props {
  initialLogicalDay?: string;
  refreshKey?: number;
  onOpenBlockEditor?: (request: BlockEditorRequest) => void;
  onLongPressBlock?: (block: ScheduleBlock) => void;
  onOpenSettings?: () => void;
}

export function formatLogicalDayHeader(logicalDay: string): string {
  try {
    return format(parseISO(logicalDay), 'EEE, MMM d yyyy');
  } catch {
    return logicalDay;
  }
}

export function shiftLogicalDay(logicalDay: string, deltaDays: number): string {
  const baseDate = parseISO(logicalDay);
  const shifted = deltaDays >= 0 ? addDays(baseDate, deltaDays) : subDays(baseDate, Math.abs(deltaDays));
  return format(shifted, 'yyyy-MM-dd');
}

function getSlotSpan(durationMs: number): number {
  return Math.max(1, Math.ceil(durationMs / SLOT_DURATION_MS));
}

function resolveBlockState(
  logicalDay: string,
  todayLogicalDay: string,
  slotIndex: number,
  slotSpan: number,
  currentSlotIndex: number,
  task?: Task,
): BlockExecutionState {
  if (task?.status === 'DONE') {
    return 'completed';
  }
  if (logicalDay < todayLogicalDay) {
    return 'completed';
  }
  if (logicalDay > todayLogicalDay) {
    return 'upcoming';
  }
  const endSlotIndex = slotIndex + slotSpan - 1;
  if (currentSlotIndex >= slotIndex && currentSlotIndex <= endSlotIndex) {
    return 'in-progress';
  }
  return endSlotIndex < currentSlotIndex ? 'completed' : 'upcoming';
}

export function DailyTimeline48({
  initialLogicalDay,
  refreshKey = 0,
  onOpenBlockEditor,
  onLongPressBlock,
  onOpenSettings,
}: DailyTimeline48Props): React.ReactElement {
  const { tokens } = useTheme();
  const flatListRef = useRef<FlatList<number>>(null);

  const [todayLogicalDay, setTodayLogicalDay] = useState<string>(() =>
    calculateLogicalDay(),
  );
  const [logicalDay, setLogicalDay] = useState<string>(
    () => initialLogicalDay ?? calculateLogicalDay(),
  );
  const [currentSlotIndex, setCurrentSlotIndex] = useState<number>(() =>
    timeToSlotIndex(),
  );

  const [blocks, setBlocks] = useState<ScheduleBlock[]>([]);
  const [tasksById, setTasksById] = useState<Record<string, Task>>({});
  const [completedBlockIds, setCompletedBlockIds] = useState<Set<string>>(() => new Set());
  const [streakCount, setStreakCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [datePickerVisible, setDatePickerVisible] = useState<boolean>(false);
  const [customDateInput, setCustomDateInput] = useState<string>('');
  const [historicalCheckins, setHistoricalCheckins] = useState<HistoricalCheckinItem[]>([]);
  const [historicalRollup, setHistoricalRollup] = useState<HistoricalRollup | null>(null);
  const [historyOnline, setHistoryOnline] = useState<boolean>(true);
  const [pastBlockDetail, setPastBlockDetail] = useState<ScheduleBlock | null>(null);
  const hasAutoScrolledRef = useRef<boolean>(false);

  // Update current time indicator every minute and roll over at 03:00 WIB
  useEffect(() => {
    const interval = setInterval(() => {
      const nextToday = calculateLogicalDay();
      setTodayLogicalDay((prevToday) => {
        if (prevToday !== nextToday) {
          setLogicalDay((currentDay) => (currentDay === prevToday ? nextToday : currentDay));
        }
        return nextToday;
      });
      setCurrentSlotIndex(timeToSlotIndex());
    }, 60_000);

    return () => clearInterval(interval);
  }, []);

  // Fetch schedule_blocks and tasks for the selected logical day
  const fetchDayBlocks = useCallback(async () => {
    setLoading(true);
    try {
      const db = DatabaseService.getInstance();
      await db.initialize();
      const [dayBlocks, allTasks, completedIds] = await Promise.all([
        db.getBlocksByDay(logicalDay),
        db.getTasks(),
        getCompletedBlockIds(),
      ]);

      const taskMap: Record<string, Task> = {};
      for (const task of allTasks) {
        taskMap[task.id] = task;
      }

      setTasksById(taskMap);
      setCompletedBlockIds(completedIds);
      setBlocks(dayBlocks);
      const streak = await calculateStreak(todayLogicalDay).catch(() => 0);
      setStreakCount(streak);

      if (logicalDay < todayLogicalDay) {
        const hist = await fetchHistoricalDayCheckins(logicalDay).catch(() => ({
          online: false,
          checkins: [],
          rollup: null,
        }));
        setHistoryOnline(hist.online);
        setHistoricalCheckins(hist.checkins);
        setHistoricalRollup(hist.rollup);
      } else {
        setHistoryOnline(true);
        setHistoricalCheckins([]);
        setHistoricalRollup(null);
      }
    } catch (error) {
      console.error('[DailyTimeline48] Failed to fetch schedule blocks:', error);
      setBlocks([]);
    } finally {
      setLoading(false);
    }
  }, [logicalDay, todayLogicalDay]);

  useEffect(() => {
    void fetchDayBlocks();
  }, [fetchDayBlocks, refreshKey]);

  // Auto-scroll to current slot on mount
  useEffect(() => {
    if (!loading && !hasAutoScrolledRef.current) {
      hasAutoScrolledRef.current = true;
      flatListRef.current?.scrollToIndex({
        index: currentSlotIndex,
        animated: false,
        viewPosition: 0.25,
      });
    }
  }, [loading, currentSlotIndex]);

  const rawBlocksBySlot = useMemo(() => {
    const map: Record<number, ScheduleBlock> = {};
    for (const block of blocks) {
      const span = getSlotSpan(block.duration_ms);
      for (let offset = 0; offset < span; offset++) {
        const targetSlot = block.slot_index + offset;
        if (targetSlot < TOTAL_SLOTS) {
          map[targetSlot] = block;
        }
      }
    }
    return map;
  }, [blocks]);

  const slotBlocksMap = useMemo(() => {
    const map: Record<number, SlotBlockData> = {};
    for (const block of blocks) {
      const task = block.task_id ? tasksById[block.task_id] : undefined;
      const span = getSlotSpan(block.duration_ms);
      const blockType =
        block.block_type ??
        (block.duration_ms >= 50 * 60 * 1000 ? 'DEEP_LAB' : 'LOCK_IN');
      const state = resolveBlockState(
        logicalDay,
        todayLogicalDay,
        block.slot_index,
        span,
        currentSlotIndex,
        task,
      );

      for (let offset = 0; offset < span; offset++) {
        const targetSlot = block.slot_index + offset;
        if (targetSlot >= TOTAL_SLOTS) break;
        map[targetSlot] = {
          id: block.id,
          taskTitle: task?.title ?? 'Focus Block',
          durationMs: block.duration_ms,
          blockType,
          state,
          isContinuation: offset > 0,
          hasContinuation: offset < span - 1,
        };
      }
    }
    return map;
  }, [blocks, tasksById, logicalDay, todayLogicalDay, currentSlotIndex]);

  const isViewingToday = logicalDay === todayLogicalDay;
  const isPastDay = logicalDay < todayLogicalDay;

  const quotaProgress = useMemo(
    () => computeQuotaProgress(blocks, tasksById, completedBlockIds),
    [blocks, tasksById, completedBlockIds],
  );

  const handlePreviousDay = useCallback(() => {
    setLogicalDay((prev) => shiftLogicalDay(prev, -1));
  }, []);

  const handleNextDay = useCallback(() => {
    setLogicalDay((prev) => shiftLogicalDay(prev, 1));
  }, []);

  const handleJumpToday = useCallback(() => {
    const today = calculateLogicalDay();
    const slot = timeToSlotIndex();
    setTodayLogicalDay(today);
    setCurrentSlotIndex(slot);
    setLogicalDay(today);
    flatListRef.current?.scrollToIndex({
      index: slot,
      animated: true,
      viewPosition: 0.25,
    });
  }, []);

  const handleDuplicateLastDay = useCallback(async () => {
    try {
      const result = await duplicateLastNonEmptyDay(logicalDay);
      if (result.duplicatedCount === 0) {
        Alert.alert(
          'Tidak Ada Jadwal Sebelumnya',
          'Belum ada hari sebelumnya yang memiliki blok jadwal untuk disalin.',
        );
        return;
      }
      await fetchDayBlocks();
    } catch (error) {
      Alert.alert(
        'Gagal Menyalin',
        error instanceof Error ? error.message : 'Gagal menyalin jadwal hari sebelumnya.',
      );
    }
  }, [logicalDay, fetchDayBlocks]);

  const getItemLayout = useCallback(
    (_: ArrayLike<number> | null | undefined, index: number) => ({
      length: SLOT_ROW_HEIGHT,
      offset: SLOT_ROW_HEIGHT * index,
      index,
    }),
    [],
  );

  const keyExtractor = useCallback((slotIndex: number) => `slot-${slotIndex}`, []);

  const renderSlotItem = useCallback(
    ({ item: slotIndex }: ListRenderItemInfo<number>) => {
      const isCurrent = isViewingToday && slotIndex === currentSlotIndex;
      const slotBlock = slotBlocksMap[slotIndex] ?? null;
      const rawBlock = rawBlocksBySlot[slotIndex];

      return (
        <View style={styles.slotWrapper}>
          <SlotRow
            slotIndex={slotIndex}
            block={slotBlock}
            isCurrentSlot={isCurrent}
            onPressEmpty={(idx) => {
              if (!isPastDay) {
                onOpenBlockEditor?.({ logicalDay, slotIndex: idx });
              }
            }}
            onPressBlock={() => {
              if (!rawBlock) return;
              if (isPastDay) {
                setPastBlockDetail(rawBlock);
              } else {
                onOpenBlockEditor?.({
                  logicalDay,
                  slotIndex: rawBlock.slot_index,
                  block: rawBlock,
                });
              }
            }}
            onLongPressBlock={() => {
              if (!isPastDay && rawBlock) {
                onLongPressBlock?.(rawBlock);
              }
            }}
          />
          {isCurrent && (
            <View
              testID="current-time-indicator"
              pointerEvents="none"
              style={styles.currentTimeLine}
            >
              <View style={styles.currentTimeDot} />
              <View style={styles.currentTimeBar} />
            </View>
          )}
        </View>
      );
    },
    [
      isViewingToday,
      isPastDay,
      currentSlotIndex,
      slotBlocksMap,
      rawBlocksBySlot,
      logicalDay,
      onOpenBlockEditor,
      onLongPressBlock,
    ],
  );

  return (
    <View
      testID="daily-timeline-screen"
      style={[styles.container, { backgroundColor: tokens.colors.background }]}
    >
      {/* Header */}
      <View
        style={[
          styles.header,
          {
            backgroundColor: tokens.colors.surface,
            borderBottomColor: tokens.colors.borderDefault,
            paddingHorizontal: tokens.spacing.md,
            paddingTop: tokens.spacing.sm + 2,
            paddingBottom: tokens.spacing.sm + 4,
          },
        ]}
      >
        {/* Row 1: Date Navigation & Settings */}
        <View style={styles.headerTopRow}>
          <View style={styles.navControls}>
            <Pressable
              testID="prev-day-button"
              onPress={handlePreviousDay}
              accessibilityLabel="Previous day"
              android_ripple={{ color: 'rgba(0,0,0,0.08)' }}
              style={({ pressed }) => [
                styles.navButton,
                {
                  backgroundColor: tokens.colors.background,
                  borderColor: tokens.colors.borderFocus,
                  borderRadius: tokens.borderRadius.sm,
                  opacity: pressed ? 0.72 : 1,
                  transform: [{ scale: pressed ? 0.94 : 1 }],
                },
              ]}
            >
              <Text style={[styles.navButtonText, { color: tokens.colors.textPrimary }]}>
                ‹
              </Text>
            </Pressable>

            <Pressable
              testID="date-picker-trigger"
              onPress={() => {
                setCustomDateInput(logicalDay);
                setDatePickerVisible(true);
              }}
              style={({ pressed }) => [
                styles.headerTitleGroup,
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Text
                testID="logical-day-header"
                numberOfLines={1}
                style={[
                  styles.headerTitle,
                  {
                    color: tokens.colors.textPrimary,
                    fontFamily: tokens.typography.h3.fontFamily,
                  },
                ]}
              >
                {formatLogicalDayHeader(logicalDay)}
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.headerSubtitle,
                  {
                    color: tokens.colors.textTertiary,
                    fontFamily: tokens.typography.caption.fontFamily,
                  },
                ]}
              >
                {isPastDay
                  ? 'History (Read-Only) • Tap to pick date'
                  : 'Logical Day • 03:00 - 02:59 WIB'}
              </Text>
            </Pressable>

            <Pressable
              testID="next-day-button"
              onPress={handleNextDay}
              accessibilityLabel="Next day"
              android_ripple={{ color: 'rgba(0,0,0,0.08)' }}
              style={({ pressed }) => [
                styles.navButton,
                {
                  backgroundColor: tokens.colors.background,
                  borderColor: tokens.colors.borderFocus,
                  borderRadius: tokens.borderRadius.sm,
                  opacity: pressed ? 0.72 : 1,
                  transform: [{ scale: pressed ? 0.94 : 1 }],
                },
              ]}
            >
              <Text style={[styles.navButtonText, { color: tokens.colors.textPrimary }]}>
                ›
              </Text>
            </Pressable>
          </View>

          {onOpenSettings && (
            <Pressable
              testID="settings-gear-button"
              onPress={onOpenSettings}
              accessibilityLabel="Open settings"
              android_ripple={{ color: 'rgba(0,0,0,0.08)' }}
              style={({ pressed }) => [
                styles.navButton,
                {
                  marginLeft: 8,
                  backgroundColor: tokens.colors.background,
                  borderColor: tokens.colors.borderFocus,
                  borderRadius: tokens.borderRadius.sm,
                  opacity: pressed ? 0.72 : 1,
                  transform: [{ scale: pressed ? 0.94 : 1 }],
                },
              ]}
            >
              <Text style={{ fontSize: 16 }}>⚙️</Text>
            </Pressable>
          )}
        </View>

        {/* Row 2: Streak, Quota & Today Action */}
        <View style={styles.headerBottomRow}>
          <View style={styles.badgeGroup}>
            <View
              testID="streak-badge"
              style={{
                backgroundColor: tokens.colors.background,
                borderColor: tokens.colors.borderDefault,
                borderWidth: 1,
                borderRadius: tokens.borderRadius.full,
                paddingHorizontal: 10,
                paddingVertical: 5,
              }}
            >
              <Text
                style={{
                  color: tokens.colors.textPrimary,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                🔥 {streakCount}d
              </Text>
            </View>

            <View
              testID="quota-badge"
              style={{
                backgroundColor: quotaProgress.met
                  ? `${tokens.colors.accentSuccess}20`
                  : tokens.colors.background,
                borderColor: quotaProgress.met
                  ? tokens.colors.accentSuccess
                  : tokens.colors.borderDefault,
                borderWidth: 1,
                borderRadius: tokens.borderRadius.full,
                paddingHorizontal: 10,
                paddingVertical: 5,
              }}
            >
              <Text
                style={{
                  color: quotaProgress.met
                    ? tokens.colors.accentSuccess
                    : tokens.colors.textSecondary,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                {quotaProgress.completed}/{quotaProgress.total} blocks{quotaProgress.met ? ' ✓' : ''}
              </Text>
            </View>
          </View>

          <Pressable
            testID="today-button"
            onPress={handleJumpToday}
            android_ripple={{
              color: isViewingToday ? 'rgba(217,93,43,0.16)' : 'rgba(255,255,255,0.25)',
            }}
            style={({ pressed }) => [
              styles.todayButton,
              {
                backgroundColor: isViewingToday ? '#FFF0E8' : tokens.colors.accentFocus,
                borderColor: tokens.colors.accentFocus,
                borderWidth: 1.5,
                borderRadius: tokens.borderRadius.full,
                paddingHorizontal: 14,
                paddingVertical: 6,
                elevation: isViewingToday ? 0 : 2,
                opacity: pressed ? 0.78 : 1,
                transform: [{ scale: pressed ? 0.95 : 1 }],
              },
            ]}
          >
            <Text
              style={[
                styles.todayButtonText,
                {
                  color: isViewingToday ? tokens.colors.accentFocus : '#FFFFFF',
                  fontFamily: tokens.typography.bodySmall.fontFamily,
                },
              ]}
            >
              Today
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Timeline Content */}
      {loading ? (
        <View testID="timeline-loading" style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={tokens.colors.accentFocus} />
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          {isPastDay && (
            <View
              testID="historical-summary-banner"
              style={{
                paddingHorizontal: tokens.spacing.md,
                paddingVertical: tokens.spacing.sm,
                backgroundColor: tokens.colors.surfaceElevated,
                borderBottomWidth: 1,
                borderBottomColor: tokens.colors.borderDefault,
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 12, fontWeight: '600' }}>
                Riwayat: {quotaProgress.completed}/{quotaProgress.total} selesai • Streak{' '}
                {historicalRollup?.streak_count ?? streakCount}d
              </Text>
              <Text
                style={{
                  color: historyOnline ? tokens.colors.accentSuccess : tokens.colors.textTertiary,
                  fontSize: 11,
                  fontWeight: '600',
                }}
              >
                {historyOnline
                  ? `${historicalCheckins.length} check-in`
                  : 'Offline (transkrip tidak tersedia)'}
              </Text>
            </View>
          )}
          {!isPastDay && blocks.length === 0 && (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: tokens.spacing.md,
                paddingVertical: tokens.spacing.sm,
                backgroundColor: tokens.colors.surfaceElevated,
                borderBottomWidth: 1,
                borderBottomColor: tokens.colors.borderDefault,
              }}
            >
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 13 }}>
                Jadwal hari ini masih kosong
              </Text>
              <Pressable
                testID="duplicate-last-day-button"
                onPress={() => {
                  void handleDuplicateLastDay();
                }}
                android_ripple={{ color: 'rgba(255,255,255,0.25)' }}
                style={({ pressed }) => ({
                  backgroundColor: tokens.colors.accentFocus,
                  borderRadius: tokens.borderRadius.full,
                  paddingHorizontal: 14,
                  paddingVertical: 7,
                  elevation: 2,
                  opacity: pressed ? 0.8 : 1,
                  transform: [{ scale: pressed ? 0.96 : 1 }],
                })}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                  Duplicate Last Day
                </Text>
              </Pressable>
            </View>
          )}
          <FlatList
            ref={flatListRef}
            testID="timeline-flatlist"
            data={SLOT_INDICES}
            renderItem={renderSlotItem}
            keyExtractor={keyExtractor}
            getItemLayout={getItemLayout}
            windowSize={10}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 112 }}
            onScrollToIndexFailed={() => {
              // Safe no-op if list hasn't measured yet
            }}
          />
        </View>
      )}

      {/* Floating Action Button (hidden on read-only past days) */}
      {!isPastDay && (
        <Pressable
          testID="timeline-fab"
          accessibilityRole="button"
          accessibilityLabel="Add schedule block"
          onPress={() =>
            onOpenBlockEditor?.({ logicalDay, slotIndex: currentSlotIndex })
          }
          android_ripple={{ color: 'rgba(255,255,255,0.28)' }}
          style={({ pressed }) => [
            styles.fab,
            {
              backgroundColor: tokens.colors.accentFocus,
              borderRadius: tokens.borderRadius.full,
              elevation: 6,
              opacity: pressed ? 0.85 : 1,
              transform: [{ scale: pressed ? 0.93 : 1 }],
            },
            tokens.shadows.lg,
          ]}
        >
          <Text style={[styles.fabText, { color: '#FFFFFF' }]}>+</Text>
        </Pressable>
      )}

      {/* Date Picker Modal */}
      <Modal
        visible={datePickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setDatePickerVisible(false)}
      >
        <View style={styles.historyModalOverlay}>
          <View style={[styles.historyModalCard, { backgroundColor: tokens.colors.surface }]}>
            <View style={styles.historyModalHeader}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 17, fontWeight: '700' }}>
                Pilih Tanggal (Logical Day)
              </Text>
              <Pressable
                onPress={() => setDatePickerVisible(false)}
                style={({ pressed }) => ({
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  opacity: pressed ? 0.65 : 1,
                })}
              >
                <Text style={{ color: tokens.colors.accentFocus, fontWeight: '700' }}>Tutup</Text>
              </Pressable>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
              <TextInput
                value={customDateInput}
                onChangeText={setCustomDateInput}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={tokens.colors.textTertiary}
                style={{
                  flex: 1,
                  borderWidth: 1,
                  borderColor: tokens.colors.borderDefault,
                  borderRadius: 8,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  color: tokens.colors.textPrimary,
                }}
              />
              <Pressable
                onPress={() => {
                  if (/^\d{4}-\d{2}-\d{2}$/.test(customDateInput.trim())) {
                    setLogicalDay(customDateInput.trim());
                    setDatePickerVisible(false);
                  } else {
                    Alert.alert('Format Salah', 'Gunakan format YYYY-MM-DD.');
                  }
                }}
                android_ripple={{ color: 'rgba(255,255,255,0.25)' }}
                style={({ pressed }) => ({
                  backgroundColor: tokens.colors.accentFocus,
                  borderRadius: 8,
                  paddingHorizontal: 16,
                  justifyContent: 'center',
                  elevation: 2,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Go</Text>
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 260 }}>
              {Array.from({ length: 14 }, (_, idx) => shiftLogicalDay(todayLogicalDay, -idx)).map(
                (dayOption) => (
                  <Pressable
                    key={dayOption}
                    onPress={() => {
                      setLogicalDay(dayOption);
                      setDatePickerVisible(false);
                    }}
                    style={({ pressed }) => ({
                      paddingVertical: 10,
                      paddingHorizontal: 12,
                      borderRadius: 8,
                      backgroundColor:
                        dayOption === logicalDay
                          ? `${tokens.colors.accentFocus}22`
                          : pressed
                            ? tokens.colors.background
                            : 'transparent',
                    })}
                  >
                    <Text style={{ color: tokens.colors.textPrimary, fontWeight: '600' }}>
                      {formatLogicalDayHeader(dayOption)}{' '}
                      {dayOption === todayLogicalDay ? '(Today)' : ''}
                    </Text>
                  </Pressable>
                ),
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Read-Only Past Block Detail + Transcripts Modal */}
      <Modal
        visible={pastBlockDetail !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setPastBlockDetail(null)}
      >
        <View style={styles.historyModalOverlay}>
          <View style={[styles.historyModalCard, { backgroundColor: tokens.colors.surface }]}>
            {pastBlockDetail && (
              <>
                <View style={styles.historyModalHeader}>
                  <Text
                    style={{
                      color: tokens.colors.textPrimary,
                      fontSize: 18,
                      fontWeight: '700',
                      flex: 1,
                    }}
                  >
                    {pastBlockDetail.task_id
                      ? tasksById[pastBlockDetail.task_id]?.title ?? 'Focus Block'
                      : 'Focus Block'}
                  </Text>
                  <Pressable
                    onPress={() => setPastBlockDetail(null)}
                    style={({ pressed }) => ({
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                      opacity: pressed ? 0.65 : 1,
                    })}
                  >
                    <Text style={{ color: tokens.colors.accentFocus, fontWeight: '700' }}>
                      Tutup
                    </Text>
                  </Pressable>
                </View>

                <Text style={{ color: tokens.colors.textSecondary, fontSize: 13, marginBottom: 8 }}>
                  {formatSlotRange(pastBlockDetail.slot_index, pastBlockDetail.duration_ms)} •{' '}
                  {pastBlockDetail.block_type ?? 'LOCK_IN'} •{' '}
                  {pastBlockDetail.task_id &&
                    tasksById[pastBlockDetail.task_id]?.status === 'DONE'
                    ? 'Completed ✓'
                    : 'Missed'}
                </Text>

                <ScrollView style={{ maxHeight: 280 }}>
                  {!historyOnline ? (
                    <Text style={{ color: tokens.colors.textTertiary, fontSize: 13 }}>
                      Offline — tidak dapat memuat transkrip check-in dari Hermes Bridge.
                    </Text>
                  ) : (
                    (() => {
                      const matched = historicalCheckins.filter(
                        (c) => c.slot_index === pastBlockDetail.slot_index,
                      );
                      if (matched.length === 0) {
                        return (
                          <Text style={{ color: tokens.colors.textTertiary, fontSize: 13 }}>
                            Belum ada transkrip check-in untuk blok ini.
                          </Text>
                        );
                      }
                      return matched.map((item) => (
                        <View
                          key={item.id}
                          style={{
                            borderWidth: 1,
                            borderColor: tokens.colors.borderDefault,
                            borderRadius: 10,
                            padding: 10,
                            marginBottom: 8,
                            backgroundColor: tokens.colors.background,
                          }}
                        >
                          <Text
                            style={{
                              color: tokens.colors.textPrimary,
                              fontSize: 13,
                              fontWeight: '600',
                            }}
                          >
                            Kamu: {item.transcript ?? item.user_text ?? '-'}
                          </Text>
                          {item.ai_response && (
                            <Text
                              style={{
                                color: tokens.colors.textSecondary,
                                fontSize: 13,
                                marginTop: 4,
                              }}
                            >
                              Hermes AI: {item.ai_response}
                            </Text>
                          )}
                        </View>
                      ));
                    })()
                  )}
                </ScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    borderBottomWidth: 1,
    gap: 10,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badgeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  navControls: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  navButton: {
    width: 34,
    height: 34,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  navButtonText: {
    fontSize: 20,
    lineHeight: 22,
    fontWeight: '600',
  },
  headerTitleGroup: {
    marginHorizontal: 10,
    flex: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  headerSubtitle: {
    fontSize: 11,
    marginTop: 2,
  },
  todayButton: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  todayButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotWrapper: {
    position: 'relative',
  },
  currentTimeLine: {
    position: 'absolute',
    left: 10,
    right: 10,
    top: '50%',
    flexDirection: 'row',
    alignItems: 'center',
  },
  currentTimeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: CURRENT_TIME_LINE_COLOR,
  },
  currentTimeBar: {
    flex: 1,
    height: 2,
    backgroundColor: CURRENT_TIME_LINE_COLOR,
  },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 32,
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  historyModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(44, 36, 25, 0.35)',
    justifyContent: 'center',
    padding: 20,
  },
  historyModalCard: {
    borderRadius: 16,
    padding: 16,
    maxHeight: '80%',
  },
  historyModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  fabText: {
    fontSize: 28,
    fontWeight: '700',
    lineHeight: 30,
  },
});