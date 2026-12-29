/**
 * SettingsService - Encrypted MMKV-backed configuration storage for Hexis Android.
 *
 * Requirements: FR-15, FR-18, NFR-Security, NFR-Usability
 * Design: Core UI Components §10.4 (Settings Screen)
 */

import { createMMKV } from 'react-native-mmkv';

export const MMKV_SETTINGS_ID = 'hexis-settings';
export const MMKV_HOST_URL_KEY = 'settings.hostUrl';
export const MMKV_HEXIS_TOKEN_KEY = 'settings.hexisToken';
const MMKV_SETTINGS_JSON_KEY = 'settings.preferences';

export interface HostConfig {
  hostUrl: string;
  hexisToken: string;
}

export interface AppSettings extends HostConfig {
  notificationsEnabled: boolean;
  alarmSound: string;
  vibrationEnabled: boolean;
  defaultFocusMin: number;
  breakRatio: string;
  graceWindowMin: number;
  onboardingComplete: boolean;
  autoStartFromSchedule: boolean;
  keepAlive: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  hostUrl: '',
  hexisToken: '',
  notificationsEnabled: true,
  alarmSound: 'alarm_chime',
  vibrationEnabled: true,
  defaultFocusMin: 23,
  breakRatio: '23/7',
  graceWindowMin: 15,
  onboardingComplete: false,
  autoStartFromSchedule: true,
  keepAlive: true,
};

const settingsStorage = createMMKV({
  id: MMKV_SETTINGS_ID,
  encryptionKey: 'hexis-settings-encryption-key-v1',
});

export function normalizeHostUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

export function getHostConfig(): HostConfig {
  const hostUrl = normalizeHostUrl(settingsStorage.getString(MMKV_HOST_URL_KEY) ?? '');
  const hexisToken = (settingsStorage.getString(MMKV_HEXIS_TOKEN_KEY) ?? '').trim();
  return { hostUrl, hexisToken };
}

export function saveHostConfig(config: Partial<HostConfig>): HostConfig {
  if (config.hostUrl !== undefined) {
    settingsStorage.set(MMKV_HOST_URL_KEY, normalizeHostUrl(config.hostUrl));
  }
  if (config.hexisToken !== undefined) {
    settingsStorage.set(MMKV_HEXIS_TOKEN_KEY, config.hexisToken.trim());
  }
  return getHostConfig();
}

export function isHostConfigured(config: HostConfig = getHostConfig()): boolean {
  return config.hostUrl.length > 0 && config.hexisToken.length > 0;
}

export function getSettings(): AppSettings {
  const host = getHostConfig();
  const rawJson = settingsStorage.getString(MMKV_SETTINGS_JSON_KEY);
  if (!rawJson) {
    return { ...DEFAULT_SETTINGS, ...host };
  }
  try {
    const parsed = JSON.parse(rawJson) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      hostUrl: host.hostUrl,
      hexisToken: host.hexisToken,
    };
  } catch {
    return { ...DEFAULT_SETTINGS, ...host };
  }
}

export function updateSettings(updates: Partial<AppSettings>): AppSettings {
  if (updates.hostUrl !== undefined || updates.hexisToken !== undefined) {
    saveHostConfig({
      hostUrl: updates.hostUrl,
      hexisToken: updates.hexisToken,
    });
  }

  const current = getSettings();
  const next: AppSettings = {
    ...current,
    ...updates,
    hostUrl: updates.hostUrl !== undefined ? normalizeHostUrl(updates.hostUrl) : current.hostUrl,
    hexisToken: updates.hexisToken !== undefined ? updates.hexisToken.trim() : current.hexisToken,
  };

  const { hostUrl: _h, hexisToken: _t, ...prefs } = next;
  settingsStorage.set(MMKV_SETTINGS_JSON_KEY, JSON.stringify(prefs));
  return next;
}

export function resetSettings(): AppSettings {
  settingsStorage.remove(MMKV_HOST_URL_KEY);
  settingsStorage.remove(MMKV_HEXIS_TOKEN_KEY);
  settingsStorage.remove(MMKV_SETTINGS_JSON_KEY);
  return { ...DEFAULT_SETTINGS };
}
