/**
 * Settings Screen - Connection, Notifications/Alarm, Timer, Data & Sync, About.
 *
 * Requirements: FR-15, FR-18, NFR-Security, NFR-Usability
 * Design: Core UI Components §10.4 (Settings Screen)
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native';
import { dbService } from '../database';
import {
  AppSettings,
  ConnectionStatus,
  connectivityService,
  getSettings,
  normalizeHostUrl,
  previewAlarmSound,
  resetSettings,
  syncService,
  updateSettings,
} from '../services';
import { applyKeepAlive, syncScheduledFocus } from '../services/scheduledFocus';
import { useTheme } from '../theme';

export interface SettingsProps {
  onClose?: () => void;
  onDataCleared?: () => void;
}

interface HealthDetails {
  ollama_connected?: boolean;
  telegram_connected?: boolean;
  whisper_ready?: boolean;
}

export function Settings({ onClose, onDataCleared }: SettingsProps) {
  const { tokens } = useTheme();
  const [form, setForm] = useState<AppSettings>(() => getSettings());
  const [focusMinText, setFocusMinText] = useState(() => String(getSettings().defaultFocusMin));
  const [graceMinText, setGraceMinText] = useState(() => String(getSettings().graceWindowMin));
  const [showToken, setShowToken] = useState(false);
  const [status, setStatus] = useState<ConnectionStatus>(() =>
    connectivityService.getStatus()
  );
  const [healthDetails, setHealthDetails] = useState<HealthDetails | null>(null);
  const [testingConn, setTestingConn] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);

  const refreshPendingCount = useCallback(async () => {
    try {
      if (!dbService.isInitialized()) {
        setPendingOutboxCount(0);
        return;
      }
      const pending = await dbService.getUnsyncedOutboxEvents(1000);
      setPendingOutboxCount(pending.length);
    } catch {
      setPendingOutboxCount(0);
    }
  }, []);

  useEffect(() => {
    void refreshPendingCount();
    const unsubscribe = connectivityService.subscribe(setStatus);
    return unsubscribe;
  }, [refreshPendingCount]);

  const persistField = useCallback((updates: Partial<AppSettings>) => {
    const next = updateSettings(updates);
    setForm(next);

    if ('autoStartFromSchedule' in updates || 'defaultFocusMin' in updates) {
      void syncScheduledFocus().catch((error) => {
        console.error('[Settings] Failed to update the schedule:', error);
      });
    }

    if ('keepAlive' in updates) {
      void applyKeepAlive().catch((error) => {
        console.error('[Settings] Failed to change background mode:', error);
      });
    }
  }, []);

  const handleSaveConnection = useCallback(() => {
    const normalized = normalizeHostUrl(form.hostUrl);
    persistField({
      hostUrl: normalized,
      hexisToken: form.hexisToken.trim(),
    });
  }, [form.hostUrl, form.hexisToken, persistField]);

  const handleTestConnection = useCallback(async () => {
    handleSaveConnection();
    const targetUrl = normalizeHostUrl(form.hostUrl);
    if (!targetUrl) {
      setStatus('unconfigured');
      Alert.alert('Host Belum Diisi', 'Masukkan Host Service URL terlebih dahulu.');
      return;
    }

    setTestingConn(true);
    try {
      const nextStatus = await connectivityService.checkHealth();
      setStatus(nextStatus);
      if (nextStatus === 'online') {
        const resp = await fetch(`${targetUrl}/api/health`);
        if (resp.ok) {
          const json = (await resp.json()) as HealthDetails;
          setHealthDetails(json);
        }
        Alert.alert('Terhubung', 'Hermes Bridge aktif dan dapat dijangkau.');
      } else {
        setHealthDetails(null);
        Alert.alert(
          'Offline',
          'Tidak dapat menjangkau Hermes Bridge. Pastikan Tailscale & uvicorn berjalan.'
        );
      }
    } catch {
      setHealthDetails(null);
      setStatus('offline');
      Alert.alert('Offline', 'Gagal menghubungi /api/health.');
    } finally {
      setTestingConn(false);
    }
  }, [form.hostUrl, handleSaveConnection]);

  const handleSyncNow = useCallback(async () => {
    handleSaveConnection();
    setSyncingNow(true);
    try {
      const result = await syncService.syncNow({ retryRejected: true });
      await refreshPendingCount();
      if (result.busy) {
        Alert.alert('Sync Sedang Berjalan', 'Sinkronisasi otomatis sedang mengirim data. Coba lagi sebentar.');
      } else if (result.skipped) {
        Alert.alert('Sync Dilewati', 'Lengkapi Host URL & HEXIS_TOKEN terlebih dahulu.');
      } else if (result.failed) {
        Alert.alert('Sync Gagal', result.error ?? 'Host tidak dapat dijangkau.');
      } else if (result.rejected > 0) {
        Alert.alert(
          'Sebagian Ditolak',
          `${result.synced} event terkirim, ${result.rejected} ditolak oleh bridge dan tetap tersimpan di HP.`
        );
      } else {
        Alert.alert('Sync Selesai', `${result.synced} event berhasil dikirim.`);
      }
    } finally {
      setSyncingNow(false);
    }
  }, [handleSaveConnection, refreshPendingCount]);

  const handlePreviewAlarm = useCallback(async () => {
    try {
      if (form.vibrationEnabled) {
        Vibration.vibrate([0, 250, 120, 250]);
      }
      await previewAlarmSound();
    } catch (err) {
      Alert.alert('Gagal Preview Alarm', String(err));
    }
  }, [form.vibrationEnabled]);

  const handleExportDatabase = useCallback(async () => {
    try {
      if (!dbService.isInitialized()) {
        Alert.alert('Database Belum Siap', 'Tidak ada data untuk diekspor.');
        return;
      }
      const db = dbService.getConnection();
      const [tasks, blocks, outbox] = await Promise.all([
        db.getAllAsync('SELECT * FROM tasks'),
        db.getAllAsync('SELECT * FROM schedule_blocks'),
        db.getAllAsync('SELECT * FROM outbox_events'),
      ]);
      const payload = JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          version: '1.0.0',
          tasks,
          schedule_blocks: blocks,
          outbox_events: outbox,
        },
        null,
        2
      );
      await Share.share({
        title: 'Hexis Database Export',
        message: payload,
      });
    } catch (err) {
      Alert.alert(
        'Gagal Ekspor',
        err instanceof Error ? err.message : 'Tidak dapat mengekspor database.'
      );
    }
  }, []);

  const handleClearAllData = useCallback(() => {
    Alert.alert(
      'Hapus Semua Data?',
      'Semua jadwal, tugas, outbox, dan konfigurasi koneksi akan dihapus permanen.',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus Semua',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                if (dbService.isInitialized()) {
                  const db = dbService.getConnection();
                  await db.withTransactionAsync(async () => {
                    await db.runAsync('DELETE FROM schedule_blocks');
                    await db.runAsync('DELETE FROM tasks');
                    await db.runAsync('DELETE FROM outbox_events');
                  });
                }
                const next = resetSettings();
                dbService.notifyScheduleChanged();
                await applyKeepAlive();
                setForm(next);
                setFocusMinText(String(next.defaultFocusMin));
                setGraceMinText(String(next.graceWindowMin));
                setHealthDetails(null);
                setStatus('unconfigured');
                await refreshPendingCount();
                onDataCleared?.();
                Alert.alert('Data Dihapus', 'Seluruh data lokal berhasil direset.');
              } catch (err) {
                Alert.alert(
                  'Error',
                  err instanceof Error ? err.message : 'Gagal menghapus data.'
                );
              }
            })();
          },
        },
      ]
    );
  }, [onDataCleared, refreshPendingCount]);

  const badgeColor =
    status === 'online'
      ? tokens.colors.accentSuccess
      : status === 'offline'
        ? tokens.colors.accentError
        : tokens.colors.textTertiary;

  const statusLabel =
    status === 'online' ? 'Online' : status === 'offline' ? 'Offline' : 'Unconfigured';

  return (
    <SafeAreaView
      style={[
        styles.container,
        {
          backgroundColor: tokens.colors.background,
          paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) + 12 : 0,
          paddingBottom: Platform.OS === 'android' ? 24 : 0,
        },
      ]}
    >
      <View style={[styles.header, { borderBottomColor: tokens.colors.borderDefault }]}>
        <Text style={[styles.headerTitle, { color: tokens.colors.textPrimary }]}>
          Settings
        </Text>
        {onClose && (
          <Pressable
            onPress={onClose}
            testID="settings-close-button"
            android_ripple={{ color: 'rgba(255,255,255,0.25)' }}
            style={({ pressed }) => ({
              backgroundColor: tokens.colors.accentFocus,
              paddingHorizontal: 16,
              paddingVertical: 8,
              borderRadius: 20,
              elevation: 2,
              opacity: pressed ? 0.82 : 1,
              transform: [{ scale: pressed ? 0.96 : 1 }],
            })}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '700' }}>
              Done
            </Text>
          </Pressable>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Connection */}
        <View
          style={[
            styles.card,
            { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.borderDefault },
          ]}
        >
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: tokens.colors.textPrimary }]}>
              Connection
            </Text>
            <View style={[styles.statusBadge, { backgroundColor: `${badgeColor}22` }]}>
              <View style={[styles.statusDot, { backgroundColor: badgeColor }]} />
              <Text style={{ color: badgeColor, fontSize: 12, fontWeight: '700' }}>
                {statusLabel}
              </Text>
            </View>
          </View>

          <Text style={[styles.label, { color: tokens.colors.textSecondary }]}>
            Host Service URL (Tailscale)
          </Text>
          <TextInput
            value={form.hostUrl}
            onChangeText={(val) => setForm((prev) => ({ ...prev, hostUrl: val }))}
            onBlur={handleSaveConnection}
            placeholder="http://100.x.x.x:8765"
            placeholderTextColor={tokens.colors.textTertiary}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              styles.input,
              {
                borderColor: tokens.colors.borderDefault,
                color: tokens.colors.textPrimary,
                backgroundColor: tokens.colors.background,
              },
            ]}
          />

          <Text style={[styles.label, { color: tokens.colors.textSecondary }]}>HEXIS_TOKEN</Text>
          <View style={styles.tokenRow}>
            <TextInput
              value={form.hexisToken}
              onChangeText={(val) => setForm((prev) => ({ ...prev, hexisToken: val }))}
              onBlur={handleSaveConnection}
              placeholder="Shared secret token"
              placeholderTextColor={tokens.colors.textTertiary}
              secureTextEntry={!showToken}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                styles.tokenInput,
                {
                  borderColor: tokens.colors.borderDefault,
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.background,
                },
              ]}
            />
            <Pressable
              onPress={() => setShowToken((v) => !v)}
              android_ripple={{ color: 'rgba(0,0,0,0.08)' }}
              style={({ pressed }) => [
                styles.eyeBtn,
                {
                  borderColor: tokens.colors.borderFocus,
                  backgroundColor: tokens.colors.background,
                  opacity: pressed ? 0.75 : 1,
                },
              ]}
            >
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 12, fontWeight: '600' }}>
                {showToken ? 'Hide' : 'Show'}
              </Text>
            </Pressable>
          </View>

          <Pressable
            testID="test-connection-button"
            onPress={() => {
              void handleTestConnection();
            }}
            disabled={testingConn}
            android_ripple={{ color: 'rgba(255,255,255,0.22)' }}
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: tokens.colors.accentFocus,
                elevation: 2,
                opacity: testingConn ? 0.7 : pressed ? 0.84 : 1,
                transform: [{ scale: pressed ? 0.98 : 1 }],
              },
            ]}
          >
            {testingConn ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryBtnText}>Test Connection</Text>
            )}
          </Pressable>

          {healthDetails && (
            <Text style={{ color: tokens.colors.textSecondary, fontSize: 12, marginTop: 8 }}>
              Ollama: {healthDetails.ollama_connected ? 'OK' : 'Off'} • Telegram:{' '}
              {healthDetails.telegram_connected ? 'OK' : 'Off'} • Whisper:{' '}
              {healthDetails.whisper_ready ? 'Ready' : 'Lazy'}
            </Text>
          )}
        </View>

        {/* Notifications & Alarm */}
        <View
          style={[
            styles.card,
            { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.borderDefault },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: tokens.colors.textPrimary }]}>
            Notifications & Alarm
          </Text>

          <View style={styles.switchRow}>
            <Text style={{ color: tokens.colors.textPrimary, fontSize: 15 }}>
              Notifications Enabled
            </Text>
            <Switch
              value={form.notificationsEnabled}
              onValueChange={(v) => persistField({ notificationsEnabled: v })}
            />
          </View>

          <View style={styles.switchRow}>
            <View style={{ flex: 1, marginRight: 12 }}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 15 }}>
                Mulai fokus dari jadwal
              </Text>
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 13, marginTop: 2 }}>
                Saat jam blok tiba, kamu ditanya dulu. Tanpa jawaban, fokus mulai
                setelah 1 menit.
              </Text>
            </View>
            <Switch
              testID="auto-start-switch"
              value={form.autoStartFromSchedule}
              onValueChange={(v) => persistField({ autoStartFromSchedule: v })}
            />
          </View>

          <View style={styles.switchRow}>
            <View style={{ flex: 1, marginRight: 12 }}>
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 15 }}>
                Selalu aktif di background
              </Text>
              <Text style={{ color: tokens.colors.textSecondary, fontSize: 13, marginTop: 2 }}>
                Menampilkan notifikasi tetap berisi sesi yang berjalan atau blok
                berikutnya.
              </Text>
            </View>
            <Switch
              testID="keep-alive-switch"
              value={form.keepAlive}
              onValueChange={(v) => persistField({ keepAlive: v })}
            />
          </View>

          <View style={styles.switchRow}>
            <Text style={{ color: tokens.colors.textPrimary, fontSize: 15 }}>Vibration</Text>
            <Switch
              value={form.vibrationEnabled}
              onValueChange={(v) => persistField({ vibrationEnabled: v })}
            />
          </View>

          <Pressable
            onPress={() => {
              void handlePreviewAlarm();
            }}
            android_ripple={{ color: 'rgba(0,0,0,0.08)' }}
            style={({ pressed }) => [
              styles.outlineBtn,
              {
                borderColor: tokens.colors.borderFocus,
                backgroundColor: tokens.colors.background,
                opacity: pressed ? 0.78 : 1,
                transform: [{ scale: pressed ? 0.98 : 1 }],
              },
            ]}
          >
            <Text style={{ color: tokens.colors.textPrimary, fontWeight: '600' }}>
              Preview Alarm Sound ({form.alarmSound})
            </Text>
          </Pressable>
        </View>

        {/* Timer */}
        <View
          style={[
            styles.card,
            { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.borderDefault },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: tokens.colors.textPrimary }]}>Timer</Text>

          <View style={styles.timerGrid}>
            <View style={styles.timerField}>
              <Text style={[styles.label, { color: tokens.colors.textSecondary }]}>
                Focus (min)
              </Text>
              <TextInput
                value={focusMinText}
                keyboardType="numeric"
                onChangeText={(t) => {
                  const cleaned = t.replace(/[^0-9]/g, '');
                  setFocusMinText(cleaned);
                  const num = parseInt(cleaned, 10);
                  if (!Number.isNaN(num) && num >= 1) {
                    persistField({ defaultFocusMin: num });
                  }
                }}
                onBlur={() => {
                  const num = parseInt(focusMinText, 10);
                  const valid = !Number.isNaN(num) && num >= 1 ? num : 23;
                  setFocusMinText(String(valid));
                  persistField({ defaultFocusMin: valid });
                }}
                style={[
                  styles.input,
                  {
                    borderColor: tokens.colors.borderDefault,
                    color: tokens.colors.textPrimary,
                    backgroundColor: tokens.colors.background,
                  },
                ]}
              />
            </View>

            <View style={styles.timerField}>
              <Text style={[styles.label, { color: tokens.colors.textSecondary }]}>Break Ratio</Text>
              <TextInput
                value={form.breakRatio}
                onChangeText={(t) => persistField({ breakRatio: t })}
                style={[
                  styles.input,
                  {
                    borderColor: tokens.colors.borderDefault,
                    color: tokens.colors.textPrimary,
                    backgroundColor: tokens.colors.background,
                  },
                ]}
              />
            </View>

            <View style={styles.timerField}>
              <Text style={[styles.label, { color: tokens.colors.textSecondary }]}>
                Grace (min)
              </Text>
              <TextInput
                value={graceMinText}
                keyboardType="numeric"
                onChangeText={(t) => {
                  const cleaned = t.replace(/[^0-9]/g, '');
                  setGraceMinText(cleaned);
                  const num = parseInt(cleaned, 10);
                  if (!Number.isNaN(num) && num >= 1) {
                    persistField({ graceWindowMin: num });
                  }
                }}
                onBlur={() => {
                  const num = parseInt(graceMinText, 10);
                  const valid = !Number.isNaN(num) && num >= 1 ? num : 15;
                  setGraceMinText(String(valid));
                  persistField({ graceWindowMin: valid });
                }}
                style={[
                  styles.input,
                  {
                    borderColor: tokens.colors.borderDefault,
                    color: tokens.colors.textPrimary,
                    backgroundColor: tokens.colors.background,
                  },
                ]}
              />
            </View>
          </View>
        </View>

        {/* Data & Sync */}
        <View
          style={[
            styles.card,
            { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.borderDefault },
          ]}
        >
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: tokens.colors.textPrimary }]}>
              Data & Sync
            </Text>
            <View
              style={{
                backgroundColor:
                  pendingOutboxCount > 0
                    ? `${tokens.colors.accentWarning}22`
                    : tokens.colors.background,
                borderColor:
                  pendingOutboxCount > 0
                    ? tokens.colors.accentWarning
                    : tokens.colors.borderDefault,
                borderWidth: 1,
                borderRadius: 12,
                paddingHorizontal: 10,
                paddingVertical: 4,
              }}
            >
              <Text style={{ color: tokens.colors.textPrimary, fontSize: 12, fontWeight: '700' }}>
                Pending: {pendingOutboxCount}
              </Text>
            </View>
          </View>

          <Pressable
            testID="sync-now-button"
            onPress={() => {
              void handleSyncNow();
            }}
            disabled={syncingNow}
            android_ripple={{ color: 'rgba(255,255,255,0.22)' }}
            style={({ pressed }) => [
              styles.primaryBtn,
              {
                backgroundColor: tokens.colors.accentBreak,
                elevation: 2,
                opacity: syncingNow ? 0.7 : pressed ? 0.84 : 1,
                transform: [{ scale: pressed ? 0.98 : 1 }],
              },
            ]}
          >
            {syncingNow ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryBtnText}>Sync Now</Text>
            )}
          </Pressable>

          <Pressable
            onPress={() => {
              void handleExportDatabase();
            }}
            android_ripple={{ color: 'rgba(0,0,0,0.08)' }}
            style={({ pressed }) => [
              styles.outlineBtn,
              {
                borderColor: tokens.colors.borderFocus,
                backgroundColor: tokens.colors.background,
                marginTop: 10,
                opacity: pressed ? 0.78 : 1,
                transform: [{ scale: pressed ? 0.98 : 1 }],
              },
            ]}
          >
            <Text style={{ color: tokens.colors.textPrimary, fontWeight: '600' }}>
              Export Database (JSON)
            </Text>
          </Pressable>

          <Pressable
            onPress={handleClearAllData}
            android_ripple={{ color: 'rgba(198,40,40,0.16)' }}
            style={({ pressed }) => [
              styles.outlineBtn,
              {
                borderColor: tokens.colors.accentError,
                backgroundColor: '#FEECEC',
                marginTop: 10,
                opacity: pressed ? 0.78 : 1,
                transform: [{ scale: pressed ? 0.98 : 1 }],
              },
            ]}
          >
            <Text style={{ color: tokens.colors.accentError, fontWeight: '700' }}>
              Clear All Data
            </Text>
          </Pressable>
        </View>

        {/* About */}
        <View
          style={[
            styles.card,
            { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.borderDefault },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: tokens.colors.textPrimary }]}>About</Text>
          <Text style={{ color: tokens.colors.textSecondary, fontSize: 14, marginTop: 6 }}>
            Hexis × Hermes MVP • Version 1.0.0
          </Text>
          <Text style={{ color: tokens.colors.textTertiary, fontSize: 12, marginTop: 2 }}>
            Offline-first 48-Slot Timeline & Telegram/Ollama Accountability Bridge
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '700',
  },
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 48,
  },
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 6,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 10,
    marginBottom: 4,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  tokenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tokenInput: {
    flex: 1,
  },
  eyeBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  primaryBtn: {
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 12,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  outlineBtn: {
    borderWidth: 1.5,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 8,
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  timerGrid: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  timerField: {
    flex: 1,
  },
});