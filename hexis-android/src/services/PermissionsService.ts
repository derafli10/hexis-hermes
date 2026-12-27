/**
 * Permissions Service
 *
 * Manages Android runtime and special permissions required for reliable
 * background timer execution and notifications:
 * - SCHEDULE_EXACT_ALARM (Android 12+ / API 31+)
 * - POST_NOTIFICATIONS (Android 13+ / API 33+)
 * - REQUEST_IGNORE_BATTERY_OPTIMIZATIONS (Android 6+ / API 23+)
 *
 * Requirements: FR-5 (Timer Hardening), FR-25 (Onboarding), NFR-Usability
 * Design: Native Integration §11.4, Error Scenario 7
 */

import { Alert, Linking, Platform } from 'react-native';
import notifee, {
  AndroidNotificationSetting,
  AuthorizationStatus,
} from '@notifee/react-native';
import {
  canScheduleExactAlarms,
  isAlarmManagerAvailable,
} from './AlarmScheduler';
import {
  requestNotificationPermission as requestNotifeeNotificationPermission,
} from './NotificationService';

export type PermissionType = 'exactAlarm' | 'notification' | 'batteryExemption';

export interface PermissionStatus {
  exactAlarm: boolean;
  notification: boolean;
  batteryExemption: boolean;
  allGranted: boolean;
}

const ANDROID_PACKAGE_NAME = 'com.hexis';

interface PromptCopy {
  title: string;
  message: string;
}

const PERMISSION_PROMPT_COPY: Record<PermissionType, PromptCopy> = {
  exactAlarm: {
    title: 'Exact Alarm Permission Required',
    message:
      'Timer may be delayed. Grant exact alarm permission. Focus and break transitions require it to fire on time.',
  },
  notification: {
    title: 'Notification Permission Required',
    message:
      'Enable notifications so Hexis can alert you when focus and break cycles start or finish.',
  },
  batteryExemption: {
    title: 'Battery Optimization Exemption',
    message:
      'Exclude Hexis from battery optimization so Android does not pause timers during Doze mode.',
  },
};

/**
 * Check if the app has permission to schedule exact alarms (Android 12+).
 * Returns true on non-Android platforms or Android < 12.
 */
export async function hasExactAlarmPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }

  try {
    if (isAlarmManagerAvailable()) {
      return await canScheduleExactAlarms();
    }

    const settings = await notifee.getNotificationSettings();
    return settings.android?.alarm === AndroidNotificationSetting.ENABLED;
  } catch (error) {
    console.error('[PermissionsService] Failed to check exact alarm permission:', error);
    return false;
  }
}

/**
 * Check if the app has notification permission (POST_NOTIFICATIONS on Android 13+).
 * Returns true on non-Android platforms.
 */
export async function hasNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }

  try {
    const settings = await notifee.getNotificationSettings();
    return settings.authorizationStatus >= AuthorizationStatus.AUTHORIZED;
  } catch (error) {
    console.error('[PermissionsService] Failed to check notification permission:', error);
    return false;
  }
}

/**
 * Check if the app is exempted from Android battery optimization.
 * Returns true on non-Android platforms.
 */
export async function hasBatteryExemption(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }

  try {
    const optimizationEnabled = await notifee.isBatteryOptimizationEnabled();
    return !optimizationEnabled;
  } catch (error) {
    console.error('[PermissionsService] Failed to check battery exemption:', error);
    return false;
  }
}

/**
 * Check all timer-critical permissions at once.
 */
export async function checkAllPermissions(): Promise<PermissionStatus> {
  const [exactAlarm, notification, batteryExemption] = await Promise.all([
    hasExactAlarmPermission(),
    hasNotificationPermission(),
    hasBatteryExemption(),
  ]);

  return {
    exactAlarm,
    notification,
    batteryExemption,
    allGranted: exactAlarm && notification && batteryExemption,
  };
}

/**
 * Request SCHEDULE_EXACT_ALARM permission (Android 12+).
 * Opens the system Alarms & Reminders settings screen if not already granted.
 */
export async function requestExactAlarmPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }

  try {
    if (await hasExactAlarmPermission()) {
      return true;
    }

    await notifee.openAlarmPermissionSettings();
    return await hasExactAlarmPermission();
  } catch (error) {
    console.error('[PermissionsService] Failed to request exact alarm permission:', error);
    return false;
  }
}

/**
 * Request POST_NOTIFICATIONS permission (Android 13+).
 * Delegates to Notifee's permission request flow.
 */
export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }

  try {
    if (await hasNotificationPermission()) {
      return true;
    }

    return await requestNotifeeNotificationPermission();
  } catch (error) {
    console.error('[PermissionsService] Failed to request notification permission:', error);
    return false;
  }
}

/**
 * Request battery optimization exemption (REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).
 * Attempts direct system intent first and falls back to Notifee's battery settings screen.
 */
export async function requestBatteryExemption(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }

  try {
    if (await hasBatteryExemption()) {
      return true;
    }

    try {
      await Linking.sendIntent(
        'android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
        [{ key: 'package', value: ANDROID_PACKAGE_NAME }],
      );
    } catch {
      await notifee.openBatteryOptimizationSettings();
    }

    return await hasBatteryExemption();
  } catch (error) {
    console.error('[PermissionsService] Failed to request battery exemption:', error);
    return false;
  }
}

/**
 * Request all required permissions sequentially.
 */
export async function requestAllPermissions(): Promise<PermissionStatus> {
  await requestNotificationPermission();

  if (!(await hasExactAlarmPermission())) {
    await requestExactAlarmPermission();
  }

  if (!(await hasBatteryExemption())) {
    await requestBatteryExemption();
  }

  return checkAllPermissions();
}

/**
 * Open the relevant Android Settings screen for a given permission type.
 */
export async function openPermissionSettings(type?: PermissionType): Promise<void> {
  try {
    switch (type) {
      case 'exactAlarm':
        await notifee.openAlarmPermissionSettings();
        break;
      case 'batteryExemption':
        await notifee.openBatteryOptimizationSettings();
        break;
      case 'notification':
      default:
        await Linking.openSettings();
        break;
    }
  } catch (error) {
    console.error('[PermissionsService] Failed to open settings:', error);
    await Linking.openSettings();
  }
}

/**
 * Show a native alert guiding the user to Settings when a permission is denied.
 * Matches Error Scenario 7 ("Timer may be delayed. Grant exact alarm permission.").
 */
export function showPermissionDeniedPrompt(
  type: PermissionType,
  onOpenSettings?: () => void,
): void {
  const { title, message } = PERMISSION_PROMPT_COPY[type];

  Alert.alert(title, message, [
    {
      text: 'Later',
      style: 'cancel',
    },
    {
      text: 'Open Settings',
      onPress: () => {
        void openPermissionSettings(type);
        onOpenSettings?.();
      },
    },
  ]);
}
