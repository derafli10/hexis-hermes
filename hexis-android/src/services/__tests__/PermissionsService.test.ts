/**
 * PermissionsService Tests
 *
 * Tests for Android exact alarm, notification, and battery optimization
 * permission checks, requests, and Settings guidance prompts.
 */

import { Alert, Linking, Platform } from 'react-native';
import notifee, {
  AndroidNotificationSetting,
  AuthorizationStatus,
} from '@notifee/react-native';
import {
  canScheduleExactAlarms,
  isAlarmManagerAvailable,
} from '../AlarmScheduler';
import { requestNotificationPermission as requestNotifeeNotificationPermission } from '../NotificationService';
import {
  checkAllPermissions,
  hasBatteryExemption,
  hasExactAlarmPermission,
  hasNotificationPermission,
  openPermissionSettings,
  requestAllPermissions,
  requestBatteryExemption,
  requestExactAlarmPermission,
  requestNotificationPermission,
  showPermissionDeniedPrompt,
} from '../PermissionsService';

jest.mock('@notifee/react-native', () => ({
  getNotificationSettings: jest.fn(),
  openAlarmPermissionSettings: jest.fn(),
  openBatteryOptimizationSettings: jest.fn(),
  isBatteryOptimizationEnabled: jest.fn(),
  AuthorizationStatus: {
    NOT_DETERMINED: -1,
    DENIED: 0,
    AUTHORIZED: 1,
    PROVISIONAL: 2,
  },
  AndroidNotificationSetting: {
    DISABLED: 0,
    ENABLED: 1,
    NOT_SUPPORTED: -1,
  },
}));

jest.mock('../AlarmScheduler', () => ({
  isAlarmManagerAvailable: jest.fn(),
  canScheduleExactAlarms: jest.fn(),
}));

jest.mock('../NotificationService', () => ({
  requestNotificationPermission: jest.fn(),
}));

describe('PermissionsService', () => {
  const originalPlatformOS = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'android',
    });
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: originalPlatformOS,
    });
  });

  describe('hasExactAlarmPermission', () => {
    it('returns true on non-Android platforms', async () => {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
      await expect(hasExactAlarmPermission()).resolves.toBe(true);
    });

    it('uses AlarmScheduler when native module is available', async () => {
      (isAlarmManagerAvailable as jest.Mock).mockReturnValue(true);
      (canScheduleExactAlarms as jest.Mock).mockResolvedValueOnce(true);

      await expect(hasExactAlarmPermission()).resolves.toBe(true);
      expect(canScheduleExactAlarms).toHaveBeenCalled();
    });

    it('falls back to Notifee settings when AlarmManager module is unavailable', async () => {
      (isAlarmManagerAvailable as jest.Mock).mockReturnValue(false);
      (notifee.getNotificationSettings as jest.Mock).mockResolvedValueOnce({
        android: { alarm: AndroidNotificationSetting.ENABLED },
      });

      await expect(hasExactAlarmPermission()).resolves.toBe(true);

      (notifee.getNotificationSettings as jest.Mock).mockResolvedValueOnce({
        android: { alarm: AndroidNotificationSetting.DISABLED },
      });

      await expect(hasExactAlarmPermission()).resolves.toBe(false);
    });

    it('returns false when checking exact alarm permission throws', async () => {
      (isAlarmManagerAvailable as jest.Mock).mockReturnValue(true);
      (canScheduleExactAlarms as jest.Mock).mockRejectedValueOnce(new Error('Native error'));

      await expect(hasExactAlarmPermission()).resolves.toBe(false);
    });
  });

  describe('hasNotificationPermission', () => {
    it('returns true when authorizationStatus is AUTHORIZED', async () => {
      (notifee.getNotificationSettings as jest.Mock).mockResolvedValueOnce({
        authorizationStatus: AuthorizationStatus.AUTHORIZED,
      });

      await expect(hasNotificationPermission()).resolves.toBe(true);
    });

    it('returns false when authorizationStatus is DENIED', async () => {
      (notifee.getNotificationSettings as jest.Mock).mockResolvedValueOnce({
        authorizationStatus: AuthorizationStatus.DENIED,
      });

      await expect(hasNotificationPermission()).resolves.toBe(false);
    });
  });

  describe('hasBatteryExemption', () => {
    it('returns true when battery optimization is disabled (exempted)', async () => {
      (notifee.isBatteryOptimizationEnabled as jest.Mock).mockResolvedValueOnce(false);
      await expect(hasBatteryExemption()).resolves.toBe(true);
    });

    it('returns false when battery optimization is enabled (not exempted)', async () => {
      (notifee.isBatteryOptimizationEnabled as jest.Mock).mockResolvedValueOnce(true);
      await expect(hasBatteryExemption()).resolves.toBe(false);
    });
  });

  describe('checkAllPermissions', () => {
    it('aggregates all three permission checks and computes allGranted', async () => {
      (isAlarmManagerAvailable as jest.Mock).mockReturnValue(true);
      (canScheduleExactAlarms as jest.Mock).mockResolvedValueOnce(true);
      (notifee.getNotificationSettings as jest.Mock).mockResolvedValueOnce({
        authorizationStatus: AuthorizationStatus.AUTHORIZED,
      });
      (notifee.isBatteryOptimizationEnabled as jest.Mock).mockResolvedValueOnce(false);

      await expect(checkAllPermissions()).resolves.toEqual({
        exactAlarm: true,
        notification: true,
        batteryExemption: true,
        allGranted: true,
      });
    });

    it('sets allGranted to false if any permission is missing', async () => {
      (isAlarmManagerAvailable as jest.Mock).mockReturnValue(true);
      (canScheduleExactAlarms as jest.Mock).mockResolvedValueOnce(false);
      (notifee.getNotificationSettings as jest.Mock).mockResolvedValueOnce({
        authorizationStatus: AuthorizationStatus.AUTHORIZED,
      });
      (notifee.isBatteryOptimizationEnabled as jest.Mock).mockResolvedValueOnce(false);

      await expect(checkAllPermissions()).resolves.toEqual({
        exactAlarm: false,
        notification: true,
        batteryExemption: true,
        allGranted: false,
      });
    });
  });

  describe('request functions', () => {
    it('requestExactAlarmPermission opens alarm settings if not granted', async () => {
      (isAlarmManagerAvailable as jest.Mock).mockReturnValue(true);
      (canScheduleExactAlarms as jest.Mock)
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true);

      const granted = await requestExactAlarmPermission();

      expect(notifee.openAlarmPermissionSettings).toHaveBeenCalledTimes(1);
      expect(granted).toBe(true);
    });

    it('requestNotificationPermission delegates to NotificationService when not granted', async () => {
      (notifee.getNotificationSettings as jest.Mock).mockResolvedValueOnce({
        authorizationStatus: AuthorizationStatus.DENIED,
      });
      (requestNotifeeNotificationPermission as jest.Mock).mockResolvedValueOnce(true);

      const granted = await requestNotificationPermission();

      expect(requestNotifeeNotificationPermission).toHaveBeenCalledTimes(1);
      expect(granted).toBe(true);
    });

    it('requestBatteryExemption falls back to Notifee battery settings if sendIntent fails', async () => {
      (notifee.isBatteryOptimizationEnabled as jest.Mock)
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);
      const sendIntentSpy = jest
        .spyOn(Linking, 'sendIntent')
        .mockRejectedValueOnce(new Error('Intent unavailable'));

      const granted = await requestBatteryExemption();

      expect(sendIntentSpy).toHaveBeenCalledWith(
        'android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
        [{ key: 'package', value: 'com.hexis' }],
      );
      expect(notifee.openBatteryOptimizationSettings).toHaveBeenCalledTimes(1);
      expect(granted).toBe(true);

      sendIntentSpy.mockRestore();
    });

    it('requestAllPermissions returns combined PermissionStatus', async () => {
      (notifee.getNotificationSettings as jest.Mock)
        .mockResolvedValueOnce({ authorizationStatus: AuthorizationStatus.AUTHORIZED })
        .mockResolvedValueOnce({ authorizationStatus: AuthorizationStatus.AUTHORIZED });
      (isAlarmManagerAvailable as jest.Mock).mockReturnValue(true);
      (canScheduleExactAlarms as jest.Mock).mockResolvedValue(true);
      (notifee.isBatteryOptimizationEnabled as jest.Mock).mockResolvedValue(false);

      const status = await requestAllPermissions();

      expect(status.allGranted).toBe(true);
    });
  });

  describe('openPermissionSettings & showPermissionDeniedPrompt', () => {
    it('routes each permission type to the appropriate settings screen', async () => {
      const openSettingsSpy = jest
        .spyOn(Linking, 'openSettings')
        .mockResolvedValueOnce();

      await openPermissionSettings('exactAlarm');
      expect(notifee.openAlarmPermissionSettings).toHaveBeenCalledTimes(1);

      await openPermissionSettings('batteryExemption');
      expect(notifee.openBatteryOptimizationSettings).toHaveBeenCalledTimes(1);

      await openPermissionSettings('notification');
      expect(openSettingsSpy).toHaveBeenCalledTimes(1);

      openSettingsSpy.mockRestore();
    });

    it('shows Alert with exact alarm warning and Open Settings button', () => {
      const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      const onOpenSettings = jest.fn();

      showPermissionDeniedPrompt('exactAlarm', onOpenSettings);

      expect(alertSpy).toHaveBeenCalledTimes(1);
      const [title, message, buttons] = alertSpy.mock.calls[0];
      expect(title).toBe('Exact Alarm Permission Required');
      expect(message).toContain('Timer may be delayed. Grant exact alarm permission.');
      expect(buttons).toHaveLength(2);

      const openBtn = buttons?.[1];
      expect(openBtn?.text).toBe('Open Settings');
      openBtn?.onPress?.();

      expect(notifee.openAlarmPermissionSettings).toHaveBeenCalledTimes(1);
      expect(onOpenSettings).toHaveBeenCalledTimes(1);

      alertSpy.mockRestore();
    });
  });
});
