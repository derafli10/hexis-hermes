/**
 * Shows that data on the phone is not reaching the bridge, since when, and
 * what to check. Hidden while sync works.
 */

import { format, isToday } from 'date-fns';
import { id } from 'date-fns/locale/id';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { SyncProblem, SyncService } from '../services/SyncService';
import { useTheme } from '../theme';

export interface SyncStatusBannerProps {
  service: Pick<SyncService, 'subscribe' | 'syncNow'>;
}

const ADVICE: Record<SyncProblem['kind'], string> = {
  unreachable: 'Laptop tidak terjangkau. Cek Tailscale di HP dan pastikan laptop menyala.',
  unauthorized: 'Token ditolak bridge. Cek HEXIS_TOKEN di Settings.',
  server: 'Bridge sedang bermasalah. Cek FastAPI di laptop.',
};

export function SyncStatusBanner({
  service,
}: SyncStatusBannerProps): React.ReactElement | null {
  const { tokens } = useTheme();
  const [problem, setProblem] = useState<SyncProblem | null>(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => service.subscribe(setProblem), [service]);

  if (!problem) {
    return null;
  }

  const retry = async () => {
    setRetrying(true);
    try {
      await service.syncNow();
    } finally {
      setRetrying(false);
    }
  };

  const font = { fontFamily: tokens.typography.body.fontFamily };
  const since = format(problem.oldestMs, isToday(problem.oldestMs) ? 'HH:mm' : 'd MMM HH:mm', {
    locale: id,
  });

  return (
    <View
      testID="sync-status-banner"
      accessibilityLiveRegion="polite"
      style={[
        styles.container,
        {
          backgroundColor: tokens.colors.surface,
          borderColor: tokens.colors.accentWarning,
        },
      ]}
    >
      <View style={styles.text}>
        <Text style={[styles.title, font, { color: tokens.colors.textPrimary }]}>
          {`${problem.pending} data belum terkirim sejak ${since}`}
        </Text>
        <Text style={[styles.advice, font, { color: tokens.colors.textSecondary }]}>
          {ADVICE[problem.kind]}
        </Text>
      </View>
      <Pressable
        testID="sync-retry-button"
        accessibilityRole="button"
        disabled={retrying}
        hitSlop={8}
        onPress={() => {
          void retry();
        }}
        style={({ pressed }) => [
          styles.button,
          { opacity: pressed || retrying ? 0.6 : 1 },
        ]}
      >
        <Text style={[styles.buttonLabel, font, { color: tokens.colors.accentFocus }]}>
          {retrying ? 'Mengirim…' : 'Coba lagi'}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  text: {
    flex: 1,
  },
  title: {
    fontSize: 14,
    fontWeight: '600',
  },
  advice: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  button: {
    minHeight: 40,
    justifyContent: 'center',
    marginLeft: 12,
  },
  buttonLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
});
