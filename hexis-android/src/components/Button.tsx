/**
 * Button Component
 *
 * Reusable button supporting primary, secondary, and danger variants
 * with Warm Alabaster theme tokens, press overlay, and disabled state.
 *
 * Requirements: FR-21 (UI Visual Design), NFR-Usability
 */

import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../theme';

export type ButtonVariant = 'primary' | 'secondary' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  testID?: string;
  accessibilityLabel?: string;
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  style,
  textStyle,
  testID,
  accessibilityLabel,
}: ButtonProps): React.ReactElement {
  const { tokens } = useTheme();
  const isDisabled = disabled || loading;

  const variantStyles: Record<
    ButtonVariant,
    { backgroundColor: string; borderColor: string; textColor: string; borderWidth: number }
  > = {
    primary: {
      backgroundColor: '#D96B27',
      borderColor: '#C05616',
      textColor: '#FFFFFF',
      borderWidth: 1,
    },
    secondary: {
      backgroundColor: tokens.colors.surface,
      borderColor: tokens.colors.borderFocus,
      textColor: tokens.colors.textPrimary,
      borderWidth: 1,
    },
    danger: {
      backgroundColor: '#C62828',
      borderColor: '#B71C1C',
      textColor: '#FFFFFF',
      borderWidth: 1,
    },
  };

  const sizeStyles: Record<
    ButtonSize,
    { paddingVertical: number; paddingHorizontal: number; fontSize: number }
  > = {
    sm: {
      paddingVertical: tokens.spacing.xs,
      paddingHorizontal: tokens.spacing.sm,
      fontSize: tokens.typography.bodySmall.fontSize,
    },
    md: {
      paddingVertical: tokens.spacing.sm + 4,
      paddingHorizontal: tokens.spacing.md,
      fontSize: tokens.typography.button.fontSize,
    },
    lg: {
      paddingVertical: tokens.spacing.md,
      paddingHorizontal: tokens.spacing.lg,
      fontSize: tokens.typography.button.fontSize,
    },
  };

  const activeVariant = variantStyles[variant];
  const activeSize = sizeStyles[size];

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: isDisabled }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor: activeVariant.backgroundColor,
          borderColor: activeVariant.borderColor,
          borderWidth: activeVariant.borderWidth,
          borderRadius: tokens.borderRadius.md,
          paddingVertical: activeSize.paddingVertical,
          paddingHorizontal: activeSize.paddingHorizontal,
          opacity: isDisabled ? 0.5 : 1,
        },
        style,
      ]}
    >
      {({ pressed }) => (
        <>
          {pressed && !isDisabled && (
            <View
              testID={testID ? `${testID}-pressed-overlay` : undefined}
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: tokens.colors.pressedOverlay,
                  borderRadius: tokens.borderRadius.md,
                },
              ]}
            />
          )}
          {loading ? (
            <ActivityIndicator size="small" color={activeVariant.textColor} />
          ) : (
            <Text
              style={[
                styles.label,
                {
                  color: activeVariant.textColor,
                  fontFamily: tokens.typography.button.fontFamily,
                  fontWeight: tokens.typography.button.fontWeight,
                  fontSize: activeSize.fontSize,
                },
                textStyle,
              ]}
            >
              {title}
            </Text>
          )}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  label: {
    textAlign: 'center',
  },
});
