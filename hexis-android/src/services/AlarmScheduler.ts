/**
 * AlarmScheduler - Native AlarmManager Integration
 * 
 * Provides type-safe interface to the native AlarmManagerModule.
 * Schedules exact alarms for timer transitions (focus → break, break → idle).
 * 
 * Requirements: FR-5 (Timer Hardening), FR-20 (Alarm Audio)
 * Design: Native Integration §11.4 (AlarmManager Integration)
 */

import { NativeModules, Platform } from 'react-native';

interface AlarmManagerModuleInterface {
  scheduleExactAlarm(alarmId: string, triggerAtMs: number): Promise<boolean>;
  cancelAlarm(alarmId: string): Promise<boolean>;
  canScheduleExactAlarms(): Promise<boolean>;
}

// Access the native module
const AlarmManagerModule: AlarmManagerModuleInterface | undefined =
  Platform.OS === 'android' ? NativeModules.AlarmManagerModule : undefined;

/**
 * Check if AlarmManager is available on this platform
 */
export function isAlarmManagerAvailable(): boolean {
  return Platform.OS === 'android' && AlarmManagerModule !== undefined;
}

/**
 * Check if the app has permission to schedule exact alarms (Android 12+)
 * 
 * @returns true if permission granted or not required (Android 11 and below)
 * @throws Error if AlarmManager not available
 */
export async function canScheduleExactAlarms(): Promise<boolean> {
  if (!isAlarmManagerAvailable()) {
    throw new Error('AlarmManager not available on this platform');
  }

  try {
    const canSchedule = await AlarmManagerModule!.canScheduleExactAlarms();
    return canSchedule;
  } catch (error) {
    console.error('[AlarmScheduler] Failed to check alarm permission:', error);
    throw error;
  }
}

/**
 * Schedule an exact alarm for a timer transition
 * 
 * Uses setExactAndAllowWhileIdle to ensure alarm fires even during Doze mode.
 * On Android 12+, requires SCHEDULE_EXACT_ALARM permission.
 * 
 * @param alarmId Unique identifier (e.g., "focus_end_session123")
 * @param triggerAtMs Unix timestamp in milliseconds when alarm should fire
 * @returns true on success
 * @throws Error if scheduling fails or permission denied
 * 
 * @example
 * ```ts
 * const focusEndTime = Date.now() + 25 * 60 * 1000; // 25 minutes
 * await scheduleAlarm('focus_end_abc123', focusEndTime);
 * ```
 */
export async function scheduleAlarm(
  alarmId: string,
  triggerAtMs: number
): Promise<boolean> {
  if (!isAlarmManagerAvailable()) {
    throw new Error('AlarmManager not available on this platform');
  }

  if (!alarmId || alarmId.trim().length === 0) {
    throw new Error('alarmId is required');
  }

  if (triggerAtMs <= Date.now()) {
    throw new Error('triggerAtMs must be in the future');
  }

  try {
    console.log(
      `[AlarmScheduler] Scheduling alarm: id=${alarmId}, triggerAt=${new Date(
        triggerAtMs
      ).toISOString()}`
    );

    const success = await AlarmManagerModule!.scheduleExactAlarm(alarmId, triggerAtMs);
    return success;
  } catch (error) {
    console.error('[AlarmScheduler] Failed to schedule alarm:', error);
    throw error;
  }
}

/**
 * Cancel a previously scheduled alarm
 * 
 * @param alarmId The unique identifier used when scheduling the alarm
 * @returns true on success
 * @throws Error if cancellation fails
 * 
 * @example
 * ```ts
 * await cancelAlarm('focus_end_abc123');
 * ```
 */
export async function cancelAlarm(alarmId: string): Promise<boolean> {
  if (!isAlarmManagerAvailable()) {
    throw new Error('AlarmManager not available on this platform');
  }

  if (!alarmId || alarmId.trim().length === 0) {
    throw new Error('alarmId is required');
  }

  try {
    console.log(`[AlarmScheduler] Cancelling alarm: id=${alarmId}`);

    const success = await AlarmManagerModule!.cancelAlarm(alarmId);
    return success;
  } catch (error) {
    console.error('[AlarmScheduler] Failed to cancel alarm:', error);
    throw error;
  }
}

/**
 * Generate alarm ID for focus end event
 * 
 * @param sessionId The session UUID
 * @returns Alarm ID string
 */
export function getFocusEndAlarmId(sessionId: string): string {
  return `focus_end_${sessionId}`;
}

/**
 * Generate alarm ID for break end event
 * 
 * @param sessionId The session UUID
 * @returns Alarm ID string
 */
export function getBreakEndAlarmId(sessionId: string): string {
  return `break_end_${sessionId}`;
}

/**
 * Schedule alarm for focus end time
 * 
 * @param sessionId The session UUID
 * @param focusEndTimeMs Unix timestamp when focus period ends
 * @returns true on success
 */
export async function scheduleFocusEndAlarm(
  sessionId: string,
  focusEndTimeMs: number
): Promise<boolean> {
  const alarmId = getFocusEndAlarmId(sessionId);
  return scheduleAlarm(alarmId, focusEndTimeMs);
}

/**
 * Schedule alarm for break end time
 * 
 * @param sessionId The session UUID
 * @param breakEndTimeMs Unix timestamp when break period ends
 * @returns true on success
 */
export async function scheduleBreakEndAlarm(
  sessionId: string,
  breakEndTimeMs: number
): Promise<boolean> {
  const alarmId = getBreakEndAlarmId(sessionId);
  return scheduleAlarm(alarmId, breakEndTimeMs);
}

/**
 * Cancel focus end alarm
 * 
 * @param sessionId The session UUID
 * @returns true on success
 */
export async function cancelFocusEndAlarm(sessionId: string): Promise<boolean> {
  const alarmId = getFocusEndAlarmId(sessionId);
  return cancelAlarm(alarmId);
}

/**
 * Cancel break end alarm
 * 
 * @param sessionId The session UUID
 * @returns true on success
 */
export async function cancelBreakEndAlarm(sessionId: string): Promise<boolean> {
  const alarmId = getBreakEndAlarmId(sessionId);
  return cancelAlarm(alarmId);
}

/**
 * Cancel all alarms for a session
 * 
 * Cancels both focus end and break end alarms.
 * Swallows errors to ensure cleanup completes even if alarms don't exist.
 * 
 * @param sessionId The session UUID
 */
export async function cancelAllSessionAlarms(sessionId: string): Promise<void> {
  try {
    await cancelFocusEndAlarm(sessionId).catch(() => {
      // Ignore error if alarm doesn't exist
    });
  } catch (error) {
    console.warn('[AlarmScheduler] Failed to cancel focus end alarm:', error);
  }

  try {
    await cancelBreakEndAlarm(sessionId).catch(() => {
      // Ignore error if alarm doesn't exist
    });
  } catch (error) {
    console.warn('[AlarmScheduler] Failed to cancel break end alarm:', error);
  }
}
