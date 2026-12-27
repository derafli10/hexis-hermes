/**
 * SettingsStorage - Re-exports encrypted MMKV host configuration from SettingsService.
 */

export {
  MMKV_HOST_URL_KEY,
  MMKV_HEXIS_TOKEN_KEY,
  type HostConfig,
  normalizeHostUrl,
  getHostConfig,
  saveHostConfig,
  isHostConfigured,
} from './SettingsService';
