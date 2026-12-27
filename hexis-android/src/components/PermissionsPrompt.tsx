/**
 * PermissionsPrompt Component
 *
 * Displays a non-blocking warning card guiding the user to Android Settings
 * when any timer-critical permission is denied (exact alarms, notifications,
 * or battery optimization exemption).
 *
 * Requirements: FR-5 (Timer Hardening), FR-25 (Onboarding), NFR-Usability
 * Design: Native Integration §11.4, Error Scenario 7
 */

import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../theme';
import {
  openPermissionSettings,
  PermissionStatus,
  PermissionType,
} from '../services/PermissionsService';

export interface PermissionsPromptProps {
  status: PermissionStatus;
  onRefresh?: () => void;
  onDismiss?: () => void;
}

interface MissingPermissionItem {
  type: PermissionType;
  label: string;
  description: string;
}

export function PermissionsPrompt({
  status,
  onRefresh,
  onDismiss,
}: PermissionsPromptProps): React.ReactElement | null {
  const { tokens } = useTheme();

  if (status.allGranted) {
    return null;
  }

  const missing: MissingPermissionItem[] = [];

  if (!status.exactAlarm) {
    missing.push({
      type: 'exactAlarm',
      label: 'Exact Alarms',
      description: 'Timer may be delayed. Grant exact alarm permission.',
    });
  }

  if (!status.notification) {
    missing.push({
      type: 'notification',
      label: 'Notifications',
      description: 'Allow notifications for focus and break cycle alerts.',
    });
  }

  if (!status.batteryExemption) {
    missing.push({
      type: 'batteryExemption',
      label: 'Battery Optimization',
      description: 'Exempt Hexis from battery optimization to survive Doze mode.',
    });
  }

  return (
    <View
      testID="permissions-prompt"
      style={[
        styles.container,
        {
          backgroundColor: tokens.colors.surface,
          borderColor: tokens.colors.accentWarning,
          borderRadius: tokens.borderRadius.md,
          padding: tokens.spacing.md,
          marginTop: tokens.spacing.md,
        },
      ]}
    >
      <Text
        style={[
          styles.title,
          {
            color: tokens.colors.textPrimary,
            fontFamily: tokens.typography.body.fontFamily,
            marginBottom: tokens.spacing.xs,
          },
        ]}
      >
        Permissions Needed for Reliable Timers
      </Text>

      {missing.map((item) => (
        <View
          key={item.type}
          style={[
            styles.row,
            {
              borderTopColor: tokens.colors.borderDefault,
              paddingVertical: tokens.spacing.sm,
            },
          ]}
        >
          <View style={styles.rowText}>
            <Text
              style={[
                styles.itemLabel,
                {
                  color: tokens.colors.textPrimary,
                  fontFamily: tokens.typography.body.fontFamily,
                },
              ]}
            >
              {item.label}
            </Text>
            <Text
              style={[
                styles.itemDescription,
                {
                  color: tokens.colors.textSecondary,
                  fontFamily: tokens.typography.body.fontFamily,
                },
              ]}
            >
              {item.description}
            </Text>
          </View>

          <TouchableOpacity
            testID={`open-settings-${item.type}`}
            onPress={() => {
              void openPermissionSettings(item.type);
            }}
            style={[
              styles.settingsButton,
              {
                backgroundColor: tokens.colors.accentFocus,
                borderRadius: tokens.borderRadius.sm,
                paddingHorizontal: tokens.spacing.sm,
                paddingVertical: tokens.spacing.xs,
              },
            ]}
          >
            <Text
              style={[
                styles.settingsButtonText,
                {
                  color: tokens.colors.surface,
                  fontFamily: tokens.typography.body.fontFamily,
                },
              ]}
            >
              Open Settings
            </Text>
          </TouchableOpacity>
        </View>
      ))}

      {(onRefresh || onDismiss) && (
        <View style={[styles.footer, { marginTop: tokens.spacing.sm }]}>
          {onRefresh && (
            <TouchableOpacity
              testID="permissions-refresh"
              onPress={onRefresh}
              style={{ marginRight: tokens.spacing.md }}
            >
              <Text
                style={{
                  color: tokens.colors.accentFocus,
                  fontFamily: tokens.typography.body.fontFamily,
                  fontWeight: '600',
                }}
              >
                Re-check
              </Text>
            </TouchableOpacity>
          )}
          {onDismiss && (
            <TouchableOpacity testID="permissions-dismiss" onPress={onDismiss}>
              <Text
                style={{
                  color: tokens.colors.textTertiary,
                  fontFamily: tokens.typography.body.fontFamily,
                }}
              >
                Dismiss
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '90%',
    borderWidth: 1.5,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
  },
  rowText: {
    flex: 1,
    paddingRight: 12,
  },
  itemLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  itemDescription: {
    fontSize: 12,
    marginTop: 2,
  },
  settingsButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsButtonText: {
    fontSize: 12,
    fontWeight: '600',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
});
