/**
 * BlockEditorSheet - Full modal sheet for creating and editing schedule blocks.
 *
 * Requirements: FR-2, FR-11, FR-21, NFR-Usability
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ScheduleBlock, Task } from '../database';
import { useTheme } from '../theme';
import { BLOCK_TYPE_COLORS, BlockType, formatSlotRange } from './BlockCard';

export interface BlockEditorTarget {
  logicalDay: string;
  slotIndex: number;
  block?: ScheduleBlock;
}

export interface BlockEditorSavePayload {
  taskId: string | null;
  taskTitle: string;
  blockType: BlockType;
  logicalDay: string;
  slotIndex: number;
  durationMs: number;
  startImmediately: boolean;
}

export interface BlockEditorSheetProps {
  visible: boolean;
  request: BlockEditorTarget | null;
  existingTasks: Task[];
  existingBlocks: ScheduleBlock[];
  saving?: boolean;
  onClose: () => void;
  onSave: (payload: BlockEditorSavePayload) => void;
  onDelete?: (blockId: string) => void;
  onShiftForward?: (logicalDay: string, shiftFromSlot: number) => Promise<void>;
}

const LIFE_DURATIONS_MIN = [30, 60, 90, 120, 180, 240] as const;
const SLOT_MS = 30 * 60 * 1000;

function getDefaultDurationMin(type: BlockType): number {
  if (type === 'LOCK_IN') return 30;
  return 60;
}

function getBlockTypeMeta(type: BlockType): { label: string; subtitle: string; color: string } {
  switch (type) {
    case 'LOCK_IN':
      return {
        label: 'Lock-In',
        subtitle: '23m / 7m',
        color: BLOCK_TYPE_COLORS.LOCK_IN,
      };
    case 'DEEP_LAB':
      return {
        label: 'Deep-Lab',
        subtitle: '50m / 10m',
        color: BLOCK_TYPE_COLORS.DEEP_LAB,
      };
    case 'LIFE':
      return {
        label: 'Life',
        subtitle: 'No timer',
        color: BLOCK_TYPE_COLORS.LIFE,
      };
  }
}

export function BlockEditorSheet({
  visible,
  request,
  existingTasks,
  existingBlocks,
  saving = false,
  onClose,
  onSave,
  onDelete,
  onShiftForward,
}: BlockEditorSheetProps) {
  const { tokens } = useTheme();
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [taskTitle, setTaskTitle] = useState('');
  const [blockType, setBlockType] = useState<BlockType>('LOCK_IN');
  const [slotIndex, setSlotIndex] = useState(0);
  const [durationMin, setDurationMin] = useState(30);
  const [shifting, setShifting] = useState(false);

  useEffect(() => {
    if (!request) return;
    setSlotIndex(request.slotIndex);

    if (request.block) {
      const resolvedType: BlockType =
        request.block.block_type ??
        (request.block.duration_ms >= 50 * 60 * 1000 ? 'DEEP_LAB' : 'LOCK_IN');
      setBlockType(resolvedType);
      setDurationMin(Math.max(30, Math.round(request.block.duration_ms / 60_000)));
      setSelectedTaskId(request.block.task_id);
      const matchedTask = existingTasks.find((t) => t.id === request.block?.task_id);
      setTaskTitle(matchedTask?.title ?? '');
    } else {
      setBlockType('LOCK_IN');
      setDurationMin(30);
      setSelectedTaskId(null);
      setTaskTitle('');
    }
  }, [request, existingTasks]);

  const durationMs = durationMin * 60 * 1000;
  const slotSpan = Math.max(1, Math.ceil(durationMs / SLOT_MS));
  const endSlot = slotIndex + slotSpan - 1;
  const trimmedTitle = taskTitle.trim();

  const isTitleValid = trimmedTitle.length > 0;
  const isSlotRangeValid = slotIndex >= 0 && slotIndex <= 47 && endSlot <= 47;

  const collidingBlock = useMemo(() => {
    if (!request) return null;
    return (
      existingBlocks.find((b) => {
        if (request.block && b.id === request.block.id) return false;
        const bSpan = Math.max(1, Math.ceil(b.duration_ms / SLOT_MS));
        const bStart = b.slot_index;
        const bEnd = bStart + bSpan - 1;
        return slotIndex <= bEnd && bStart <= endSlot;
      }) ?? null
    );
  }, [request, existingBlocks, slotIndex, endSlot]);

  const canSave = isTitleValid && isSlotRangeValid && collidingBlock === null && !saving && !shifting;
  const canStartFocus = canSave && blockType !== 'LIFE';

  const handleSelectBlockType = (nextType: BlockType) => {
    setBlockType(nextType);
    setDurationMin(getDefaultDurationMin(nextType));
  };

  const handleSelectExistingTask = (task: Task) => {
    setSelectedTaskId(task.id);
    setTaskTitle(task.title);
  };

  const handleChangeTitle = (text: string) => {
    setTaskTitle(text);
    const matched = existingTasks.find(
      (t) => t.id === selectedTaskId && t.title === text
    );
    if (!matched) {
      setSelectedTaskId(null);
    }
  };

  const handleShiftPress = async () => {
    if (!request || !onShiftForward || !collidingBlock) return;
    const shiftFrom =
      collidingBlock.slot_index >= slotIndex ? collidingBlock.slot_index : slotIndex + 1;
    setShifting(true);
    try {
      await onShiftForward(request.logicalDay, shiftFrom);
    } catch (err) {
      Alert.alert(
        'Tidak Bisa Digeser',
        err instanceof Error ? err.message : 'Jadwal melewati batas slot terakhir.'
      );
    } finally {
      setShifting(false);
    }
  };

  const submit = (startImmediately: boolean) => {
    if (!request || !canSave) return;
    onSave({
      taskId: selectedTaskId,
      taskTitle: trimmedTitle,
      blockType,
      logicalDay: request.logicalDay,
      slotIndex,
      durationMs,
      startImmediately,
    });
  };

  const timeRangePreview = formatSlotRange(slotIndex, durationMs);

  return (
    <Modal visible={visible && request !== null} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}
      >
        <View style={[styles.sheet, { backgroundColor: tokens.colors.surface }]}>
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.headerRow}>
              <Text style={[styles.title, { color: tokens.colors.textPrimary }]}>
                {request?.block ? 'Edit Block' : 'New Schedule Block'}
              </Text>
              <Pressable onPress={onClose} accessibilityLabel="Close editor">
                <Text style={[styles.closeText, { color: tokens.colors.textSecondary }]}>Tutup</Text>
              </Pressable>
            </View>

            {/* Task Selector */}
            <Text style={[styles.label, { color: tokens.colors.textSecondary }]}>Task</Text>
            <TextInput
              value={taskTitle}
              onChangeText={handleChangeTitle}
              placeholder="Ketik judul task baru atau pilih di bawah..."
              placeholderTextColor={tokens.colors.textTertiary}
              style={[
                styles.input,
                {
                  borderColor: isTitleValid ? tokens.colors.borderDefault : tokens.colors.accentError,
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.background,
                },
              ]}
            />
            {!isTitleValid && (
              <Text style={[styles.errorText, { color: tokens.colors.accentError }]}>
                Judul task wajib diisi.
              </Text>
            )}

            {existingTasks.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
                {existingTasks.slice(0, 12).map((task) => {
                  const active = selectedTaskId === task.id;
                  return (
                    <Pressable
                      key={task.id}
                      onPress={() => handleSelectExistingTask(task)}
                      style={[
                        styles.taskChip,
                        {
                          borderColor: active ? tokens.colors.accentFocus : tokens.colors.borderDefault,
                          backgroundColor: active ? tokens.colors.surfaceElevated : tokens.colors.background,
                        },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={{
                          color: tokens.colors.textPrimary,
                          fontSize: 12,
                          fontWeight: active ? '600' : '400',
                        }}
                      >
                        {task.title}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            {/* Slot Index Picker */}
            <Text style={[styles.label, { color: tokens.colors.textSecondary }]}>
              Slot Waktu (0–47)
            </Text>
            <View
              style={[
                styles.slotPickerRow,
                {
                  borderColor: isSlotRangeValid ? tokens.colors.borderDefault : tokens.colors.accentError,
                  backgroundColor: tokens.colors.background,
                },
              ]}
            >
              <Pressable
                onPress={() => setSlotIndex((prev) => Math.max(0, prev - 1))}
                style={[styles.stepperBtn, { borderColor: tokens.colors.borderDefault }]}
                accessibilityLabel="Previous slot"
              >
                <Text style={[styles.stepperText, { color: tokens.colors.textPrimary }]}>−</Text>
              </Pressable>
              <View style={styles.slotPreviewBox}>
                <Text style={[styles.slotTimeText, { color: tokens.colors.textPrimary }]}>
                  {timeRangePreview}
                </Text>
                <Text style={{ color: tokens.colors.textTertiary, fontSize: 12 }}>
                  Slot #{slotIndex} {slotSpan > 1 ? `→ #${Math.min(47, endSlot)}` : ''}
                </Text>
              </View>
              <Pressable
                onPress={() => setSlotIndex((prev) => Math.min(47, prev + 1))}
                style={[styles.stepperBtn, { borderColor: tokens.colors.borderDefault }]}
                accessibilityLabel="Next slot"
              >
                <Text style={[styles.stepperText, { color: tokens.colors.textPrimary }]}>+</Text>
              </Pressable>
            </View>
            {!isSlotRangeValid && (
              <Text style={[styles.errorText, { color: tokens.colors.accentError }]}>
                Durasi melebihi batas slot terakhir (slot 47 / 02:30 WIB).
              </Text>
            )}

            {/* Block Type Selector */}
            <Text style={[styles.label, { color: tokens.colors.textSecondary }]}>Block Type</Text>
            <View style={styles.typeRow}>
              {(['LOCK_IN', 'DEEP_LAB', 'LIFE'] as BlockType[]).map((type) => {
                const meta = getBlockTypeMeta(type);
                const selected = blockType === type;
                return (
                  <Pressable
                    key={type}
                    onPress={() => handleSelectBlockType(type)}
                    style={[
                      styles.typeCard,
                      {
                        borderColor: selected ? meta.color : tokens.colors.borderDefault,
                        backgroundColor: selected ? `${meta.color}18` : tokens.colors.background,
                      },
                    ]}
                  >
                    <View style={[styles.typeDot, { backgroundColor: meta.color }]} />
                    <Text style={[styles.typeLabel, { color: tokens.colors.textPrimary }]}>
                      {meta.label}
                    </Text>
                    <Text style={{ color: tokens.colors.textSecondary, fontSize: 11 }}>
                      {meta.subtitle}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Duration Selector */}
            <Text style={[styles.label, { color: tokens.colors.textSecondary }]}>Durasi</Text>
            {blockType === 'LIFE' ? (
              <View style={styles.durationRow}>
                {LIFE_DURATIONS_MIN.map((mins) => {
                  const selected = durationMin === mins;
                  return (
                    <Pressable
                      key={mins}
                      onPress={() => setDurationMin(mins)}
                      style={[
                        styles.durationChip,
                        {
                          borderColor: selected ? BLOCK_TYPE_COLORS.LIFE : tokens.colors.borderDefault,
                          backgroundColor: selected ? `${BLOCK_TYPE_COLORS.LIFE}22` : tokens.colors.background,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: tokens.colors.textPrimary,
                          fontWeight: selected ? '600' : '400',
                          fontSize: 13,
                        }}
                      >
                        {mins >= 60 ? `${mins / 60}j` : `${mins}m`}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <View
                style={[
                  styles.presetBanner,
                  {
                    borderColor: tokens.colors.borderDefault,
                    backgroundColor: tokens.colors.background,
                  },
                ]}
              >
                <Text style={{ color: tokens.colors.textPrimary, fontSize: 13 }}>
                  {blockType === 'LOCK_IN'
                    ? 'Preset Lock-In: 30 menit (1 slot • 23m fokus / 7m istirahat)'
                    : 'Preset Deep-Lab: 60 menit (2 slot • 50m fokus / 10m istirahat)'}
                </Text>
              </View>
            )}

            {/* Collision Banner with +1 Shift */}
            {collidingBlock && (
              <View
                style={[
                  styles.collisionBox,
                  {
                    borderColor: tokens.colors.accentWarning,
                    backgroundColor: `${tokens.colors.accentWarning}20`,
                  },
                ]}
              >
                <Text style={{ color: tokens.colors.textPrimary, fontSize: 13, marginBottom: 8 }}>
                  Slot bentrok dengan blok lain di slot #{collidingBlock.slot_index}.
                </Text>
                {onShiftForward && (
                  <Pressable
                    onPress={handleShiftPress}
                    disabled={shifting}
                    style={[
                      styles.shiftButton,
                      { backgroundColor: tokens.colors.accentWarning },
                    ]}
                  >
                    <Text style={{ color: tokens.colors.textPrimary, fontWeight: '600', fontSize: 13 }}>
                      {shifting ? 'Menggeser...' : 'Geser jadwal di bawahnya (+1 slot)'}
                    </Text>
                  </Pressable>
                )}
              </View>
            )}

            {/* Action Buttons */}
            <View style={styles.actionsRow}>
              <Pressable
                onPress={() => submit(false)}
                disabled={!canSave}
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor: canSave ? tokens.colors.surfaceElevated : tokens.colors.borderDefault,
                    borderWidth: 1,
                    borderColor: tokens.colors.borderFocus,
                  },
                ]}
              >
                <Text style={{ color: tokens.colors.textPrimary, fontWeight: '600' }}>
                  Simpan
                </Text>
              </Pressable>

              <Pressable
                onPress={() => submit(true)}
                disabled={!canStartFocus}
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor: canStartFocus
                      ? getBlockTypeMeta(blockType).color
                      : tokens.colors.borderDefault,
                  },
                ]}
              >
                <Text
                  style={{
                    color: canStartFocus ? '#FFFFFF' : tokens.colors.textTertiary,
                    fontWeight: '700',
                  }}
                >
                  {blockType === 'LIFE' ? 'No Timer (Life)' : 'Start Focus'}
                </Text>
              </Pressable>
            </View>

            {request?.block && onDelete && (
              <Pressable
                onPress={() => onDelete(request.block!.id)}
                style={styles.deleteBtn}
              >
                <Text style={{ color: tokens.colors.accentError, fontWeight: '600' }}>
                  Hapus Blok
                </Text>
              </Pressable>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(44, 36, 25, 0.35)',
  },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '88%',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
  },
  closeText: {
    fontSize: 14,
    fontWeight: '600',
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 12,
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  errorText: {
    fontSize: 12,
    marginTop: 4,
  },
  chipRow: {
    marginTop: 8,
    flexDirection: 'row',
  },
  taskChip: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 8,
    maxWidth: 180,
  },
  slotPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 10,
    padding: 8,
  },
  stepperBtn: {
    width: 38,
    height: 38,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperText: {
    fontSize: 20,
    fontWeight: '600',
  },
  slotPreviewBox: {
    alignItems: 'center',
  },
  slotTimeText: {
    fontSize: 15,
    fontWeight: '600',
  },
  typeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  typeCard: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 10,
    padding: 10,
    alignItems: 'center',
  },
  typeDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginBottom: 4,
  },
  typeLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  durationRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  durationChip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  presetBanner: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  collisionBox: {
    marginTop: 12,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  shiftButton: {
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  actionBtn: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  deleteBtn: {
    marginTop: 14,
    alignItems: 'center',
    paddingVertical: 8,
  },
});
