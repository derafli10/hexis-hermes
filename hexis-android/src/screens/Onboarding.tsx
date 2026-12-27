/**
 * Onboarding Screen - 4-step first-launch setup wizard.
 *
 * Requirements: FR-25 (Initial Onboarding Flow), NFR-Security, NFR-Usability
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { BlockType, dbService } from '../database';
import {
  checkAllPermissions,
  getSettings,
  normalizeHostUrl,
  PermissionStatus,
  requestBatteryExemption,
  requestExactAlarmPermission,
  requestNotificationPermission,
  updateSettings,
} from '../services';
import { useTheme } from '../theme';
import { calculateLogicalDay } from '../utils/logicalDay';

export interface OnboardingProps {
  onComplete: () => void;
}

interface HealthCheckResult {
  status?: string;
  ollama_connected?: boolean;
  telegram_connected?: boolean;
  whisper_ready?: boolean;
}

interface StarterBlockSpec {
  slotIndex: number;
  title: string;
  blockType: BlockType;
  durationMs: number;
}

const STARTER_PLAN_BLOCKS: StarterBlockSpec[] = [
  // 10 Life blocks (sleep, meals, break, wind-down)
  { slotIndex: 0, title: 'Sleep / Rest', blockType: 'LIFE', durationMs: 30 * 60_000 },
  { slotIndex: 1, title: 'Sleep / Rest', blockType: 'LIFE', durationMs: 30 * 60_000 },
  { slotIndex: 2, title: 'Sleep / Rest', blockType: 'LIFE', durationMs: 30 * 60_000 },
  { slotIndex: 3, title: 'Sleep / Rest', blockType: 'LIFE', durationMs: 30 * 60_000 },
  { slotIndex: 8, title: 'Morning Routine & Breakfast', blockType: 'LIFE', durationMs: 30 * 60_000 },
  // 2 Lock-In blocks
  { slotIndex: 10, title: 'Lock-In: Priority Sprint 1', blockType: 'LOCK_IN', durationMs: 30 * 60_000 },
  { slotIndex: 11, title: 'Lock-In: Priority Sprint 2', blockType: 'LOCK_IN', durationMs: 30 * 60_000 },
  // 1 Deep-Lab block (60m = 2 slots: 12-13)
  { slotIndex: 12, title: 'Deep-Lab: Core Build', blockType: 'DEEP_LAB', durationMs: 60 * 60_000 },
  // Remaining 5 Life blocks
  { slotIndex: 18, title: 'Lunch & Recharge', blockType: 'LIFE', durationMs: 30 * 60_000 },
  { slotIndex: 24, title: 'Walk / Stretch', blockType: 'LIFE', durationMs: 30 * 60_000 },
  { slotIndex: 30, title: 'Dinner', blockType: 'LIFE', durationMs: 30 * 60_000 },
  { slotIndex: 34, title: 'Personal Admin', blockType: 'LIFE', durationMs: 30 * 60_000 },
  { slotIndex: 38, title: 'Evening Wind-down', blockType: 'LIFE', durationMs: 30 * 60_000 },
];

export async function generateStarterDayPlan(logicalDay?: string): Promise<number> {
  const targetDay = logicalDay ?? calculateLogicalDay();
  const existing = await dbService.getBlocksByDay(targetDay);
  const occupiedSlots = new Set<number>(existing.map((b) => b.slot_index));

  let createdCount = 0;
  for (const spec of STARTER_PLAN_BLOCKS) {
    if (occupiedSlots.has(spec.slotIndex)) continue;
    const task = await dbService.createTask(spec.title, 'PENDING');
    await dbService.createBlock({
      task_id: task.id,
      block_type: spec.blockType,
      logical_day: targetDay,
      slot_index: spec.slotIndex,
      duration_ms: spec.durationMs,
    });
    createdCount += 1;
  }
  return createdCount;
}

export function Onboarding({ onComplete }: OnboardingProps) {
  const { tokens } = useTheme();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [permStatus, setPermStatus] = useState<PermissionStatus | null>(null);

  const initial = getSettings();
  const [hostUrl, setHostUrl] = useState(initial.hostUrl);
  const [hexisToken, setHexisToken] = useState(initial.hexisToken);
  const [showToken, setShowToken] = useState(false);
  const [testing, setTesting] = useState(false);
  const [healthResult, setHealthResult] = useState<HealthCheckResult | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [generatingPlan, setGeneratingPlan] = useState(false);

  const refreshPermissions = useCallback(async () => {
    try {
      const status = await checkAllPermissions();
      setPermStatus(status);
    } catch {
      // Safe fallback in test/non-native environments
    }
  }, []);

  useEffect(() => {
    if (step === 2) {
      void refreshPermissions();
    }
  }, [step, refreshPermissions]);

  const handleTestConnection = useCallback(async () => {
    const normalized = normalizeHostUrl(hostUrl);
    const trimmedToken = hexisToken.trim();
    updateSettings({ hostUrl: normalized, hexisToken: trimmedToken });

    if (!normalized) {
      setHealthError('Masukkan Host URL Tailscale terlebih dahulu.');
      setHealthResult(null);
      return;
    }

    setTesting(true);
    setHealthError(null);
    try {
      const resp = await fetch(`${normalized}/api/health`);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as HealthCheckResult;
      setHealthResult(data);
    } catch (err) {
      setHealthResult(null);
      setHealthError(
        err instanceof Error ? err.message : 'Gagal menghubungi Hermes Bridge.'
      );
    } finally {
      setTesting(false);
    }
  }, [hostUrl, hexisToken]);

  const finishOnboarding = useCallback(
    async (withStarterPlan: boolean) => {
      setGeneratingPlan(true);
      try {
        if (withStarterPlan && dbService.isInitialized()) {
          await generateStarterDayPlan();
        }
        updateSettings({
          hostUrl: normalizeHostUrl(hostUrl),
          hexisToken: hexisToken.trim(),
          onboardingComplete: true,
        });
        onComplete();
      } catch (err) {
        Alert.alert(
          'Error',
          err instanceof Error ? err.message : 'Gagal menyelesaikan onboarding.'
        );
      } finally {
        setGeneratingPlan(false);
      }
    },
    [hostUrl, hexisToken, onComplete]
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: tokens.colors.background }]}>
      <View style={styles.progressHeader}>
        <Text style={{ color: tokens.colors.textTertiary, fontSize: 12, fontWeight: '700' }}>
          STEP {step} OF 4
        </Text>
        <View style={[styles.progressTrack, { backgroundColor: tokens.colors.borderDefault }]}>
          <View
            style={[
              styles.progressFill,
              {
                backgroundColor: tokens.colors.accentFocus,
                width: `${(step / 4) * 100}%`,
              },
            ]}
          />
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {step === 1 && (
          <View style={styles.stepBox}>
            <Text style={[styles.heading, { color: tokens.colors.textPrimary }]}>
              Selamat Datang di Hexis × Hermes
            </Text>
            <Text style={[styles.body, { color: tokens.colors.textSecondary }]}>
              Rencanakan harimu dalam 48 slot (30 menit per slot), jalankan timer fokus tahan-reboot,
              dan laporkan progresmu lewat Telegram + AI coach lokal.
            </Text>

            <View
              style={[
                styles.infoCard,
                { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.borderDefault },
              ]}
            >
              <Text style={[styles.cardTitle, { color: tokens.colors.textPrimary }]}>
                Konsep Logical Day (03:00 – 02:59 WIB)
              </Text>
              <Text style={[styles.cardBody, { color: tokens.colors.textSecondary }]}>
                Hari logis dimulai pukul 03:00 WIB dan berakhir pukul 02:59 WIB keesokan harinya.
                Aktivitas larut malam sebelum jam 03:00 WIB tetap tercatat di hari yang sama.
              </Text>
            </View>
          </View>
        )}

        {step === 2 && (
          <View style={styles.stepBox}>
            <Text style={[styles.heading, { color: tokens.colors.textPrimary }]}>
              Izin & Keandalan Alarm
            </Text>
            <Text style={[styles.body, { color: tokens.colors.textSecondary }]}>
              Agar alarm timer tetap berbunyi tepat waktu saat layar mati atau mode DND:
            </Text>

            <View
              style={[
                styles.infoCard,
                { backgroundColor: tokens.colors.surface, borderColor: tokens.colors.borderDefault },
              ]}
            >
              <View style={styles.permRow}>
                <Text style={{ color: tokens.colors.textPrimary, fontWeight: '600' }}>
                  Notifications: {permStatus?.notification ? '✓ Granted' : 'Pending'}
                </Text>
                <Pressable
                  onPress={() => {
                    void requestNotificationPermission().then(refreshPermissions);
                  }}
                  style={[styles.smallBtn, { borderColor: tokens.colors.accentFocus }]}
                >
                  <Text style={{ color: tokens.colors.accentFocus, fontSize: 12, fontWeight: '600' }}>
                    Request
                  </Text>
                </Pressable>
              </View>

              <View style={styles.permRow}>
                <Text style={{ color: tokens.colors.textPrimary, fontWeight: '600' }}>
                  Exact Alarms: {permStatus?.exactAlarm ? '✓ Granted' : 'Pending'}
                </Text>
                <Pressable
                  onPress={() => {
                    void requestExactAlarmPermission().then(refreshPermissions);
                  }}
                  style={[styles.smallBtn, { borderColor: tokens.colors.accentFocus }]}
                >
                  <Text style={{ color: tokens.colors.accentFocus, fontSize: 12, fontWeight: '600' }}>
                    Configure
                  </Text>
                </Pressable>
              </View>

              <View style={styles.permRow}>
                <Text style={{ color: tokens.colors.textPrimary, fontWeight: '600' }}>
                  Battery Unrestricted: {permStatus?.batteryExemption ? '✓ Granted' : 'Pending'}
                </Text>
                <Pressable
                  onPress={() => {
                    void requestBatteryExemption().then(refreshPermissions);
                  }}
                  style={[styles.smallBtn, { borderColor: tokens.colors.accentFocus }]}
                >
                  <Text style={{ color: tokens.colors.accentFocus, fontSize: 12, fontWeight: '600' }}>
                    Allow
                  </Text>
                </Pressable>
              </View>
            </View>

            <View
              style={[
                styles.infoCard,
                { backgroundColor: tokens.colors.surfaceElevated, borderColor: tokens.colors.borderDefault },
              ]}
            >
              <Text style={[styles.cardTitle, { color: tokens.colors.textPrimary }]}>
                Panduan Khusus XOS / Infinix
              </Text>
              <Text style={[styles.cardBody, { color: tokens.colors.textSecondary }]}>
                Aktifkan Auto-start dan Display over other apps di Pengaturan Aplikasi agar timer
                dan alarm tidak dihentikan oleh sistem.
              </Text>
              <Pressable
                onPress={() => {
                  void Linking.openSettings();
                }}
                style={[styles.outlineBtn, { borderColor: tokens.colors.borderFocus, marginTop: 10 }]}
              >
                <Text style={{ color: tokens.colors.textPrimary, fontWeight: '600', fontSize: 13 }}>
                  Buka App Settings
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        {step === 3 && (
          <View style={styles.stepBox}>
            <Text style={[styles.heading, { color: tokens.colors.textPrimary }]}>
              Hubungkan Hermes Bridge
            </Text>
            <Text style={[styles.body, { color: tokens.colors.textSecondary }]}>
              Masukkan URL Tailscale PC Windows dan HEXIS_TOKEN Anda. (TELEGRAM_BOT_TOKEN tetap
              aman di file .env Windows saja.)
            </Text>

            <Text style={[styles.label, { color: tokens.colors.textSecondary }]}>
              Host Service URL
            </Text>
            <TextInput
              value={hostUrl}
              onChangeText={setHostUrl}
              placeholder="http://100.x.x.x:8765"
              placeholderTextColor={tokens.colors.textTertiary}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                {
                  borderColor: tokens.colors.borderDefault,
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.surface,
                },
              ]}
            />

            <Text style={[styles.label, { color: tokens.colors.textSecondary }]}>HEXIS_TOKEN</Text>
            <View style={styles.tokenRow}>
              <TextInput
                value={hexisToken}
                onChangeText={setHexisToken}
                placeholder="Shared secret token"
                placeholderTextColor={tokens.colors.textTertiary}
                secureTextEntry={!showToken}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.input,
                  { flex: 1 },
                  {
                    borderColor: tokens.colors.borderDefault,
                    color: tokens.colors.textPrimary,
                    backgroundColor: tokens.colors.surface,
                  },
                ]}
              />
              <Pressable
                onPress={() => setShowToken((v) => !v)}
                style={[styles.eyeBtn, { borderColor: tokens.colors.borderDefault }]}
              >
                <Text style={{ color: tokens.colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                  {showToken ? 'Hide' : 'Show'}
                </Text>
              </Pressable>
            </View>

            <Pressable
              testID="onboarding-test-connection"
              onPress={() => {
                void handleTestConnection();
              }}
              disabled={testing}
              style={[styles.primaryBtn, { backgroundColor: tokens.colors.accentFocus }]}
            >
              {testing ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>Test Connection</Text>
              )}
            </Pressable>

            {healthResult && (
              <View
                style={[
                  styles.infoCard,
                  { backgroundColor: `${tokens.colors.accentSuccess}18`, borderColor: tokens.colors.accentSuccess },
                ]}
              >
                <Text style={{ color: tokens.colors.textPrimary, fontWeight: '700' }}>
                  ✓ FastAPI Bridge Terhubung
                </Text>
                <Text style={{ color: tokens.colors.textSecondary, fontSize: 13, marginTop: 4 }}>
                  Ollama: {healthResult.ollama_connected ? 'Ready' : 'Offline'} • Telegram Bot:{' '}
                  {healthResult.telegram_connected ? 'Ready' : 'Offline'} • Whisper:{' '}
                  {healthResult.whisper_ready ? 'Ready' : 'Lazy'}
                </Text>
              </View>
            )}

            {healthError && (
              <Text style={{ color: tokens.colors.accentError, fontSize: 13, marginTop: 8 }}>
                {healthError} (Anda tetap bisa lanjut dalam mode offline.)
              </Text>
            )}
          </View>
        )}

        {step === 4 && (
          <View style={styles.stepBox}>
            <Text style={[styles.heading, { color: tokens.colors.textPrimary }]}>
              Starter Day Plan
            </Text>
            <Text style={[styles.body, { color: tokens.colors.textSecondary }]}>
              Pilih apakah Anda ingin langsung membuat contoh jadwal hari ini (2 Lock-In, 1
              Deep-Lab, 10 Life blocks) atau mulai dari timeline kosong.
            </Text>

            <Pressable
              testID="onboarding-generate-starter"
              onPress={() => {
                void finishOnboarding(true);
              }}
              disabled={generatingPlan}
              style={[styles.primaryBtn, { backgroundColor: tokens.colors.accentFocus }]}
            >
              {generatingPlan ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>Generate Starter Day Plan</Text>
              )}
            </Pressable>

            <Pressable
              testID="onboarding-start-blank"
              onPress={() => {
                void finishOnboarding(false);
              }}
              disabled={generatingPlan}
              style={[styles.outlineBtn, { borderColor: tokens.colors.borderFocus, marginTop: 12 }]}
            >
              <Text style={{ color: tokens.colors.textPrimary, fontWeight: '600' }}>
                Start Blank
              </Text>
            </Pressable>
          </View>
        )}
      </ScrollView>

      {step < 4 && (
        <View style={[styles.footer, { borderTopColor: tokens.colors.borderDefault }]}>
          {step > 1 ? (
            <Pressable onPress={() => setStep((s) => (s - 1) as 1 | 2 | 3 | 4)}>
              <Text style={{ color: tokens.colors.textSecondary, fontWeight: '600', fontSize: 15 }}>
                Back
              </Text>
            </Pressable>
          ) : (
            <View />
          )}

          <Pressable
            testID="onboarding-next-button"
            onPress={() => setStep((s) => (s + 1) as 1 | 2 | 3 | 4)}
            style={[styles.nextBtn, { backgroundColor: tokens.colors.accentFocus }]}
          >
            <Text style={styles.primaryBtnText}>Next</Text>
          </Pressable>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  progressHeader: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 10,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    marginTop: 6,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  stepBox: {
    gap: 12,
  },
  heading: {
    fontSize: 24,
    fontWeight: '700',
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
  },
  infoCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginTop: 6,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  cardBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  permRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  smallBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 8,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  tokenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  eyeBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  primaryBtn: {
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 8,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  outlineBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderTopWidth: 1,
  },
  nextBtn: {
    borderRadius: 10,
    paddingHorizontal: 24,
    paddingVertical: 11,
  },
});
