/**
 * Design Tokens for Hexis × Hermes MVP
 * 100% Warm Alabaster Light Mode
 * 
 * Based on Design Document §10 - Design Tokens & UI Architecture
 */

export const tokens = {
  colors: {
    // Primary: Warm Alabaster (Off-White)
    background: '#FAF8F5',         // Alabaster background
    surface: '#FFFFFF',            // Pure white for cards
    surfaceElevated: '#FFFDF9',    // Slightly warm white

    // Text
    textPrimary: '#2C2419',        // Dark brown for primary text
    textSecondary: '#5C5248',      // Medium brown for secondary text
    textTertiary: '#8A7F73',       // Light brown for tertiary text
    textDisabled: '#B8AFA3',       // Very light brown for disabled

    // Accents
    accentFocus: '#D95D2B',        // Warm terracotta for focus state
    accentBreak: '#3D7A5A',        // Soft sage for break state
    accentSuccess: '#2E7D32',      // Muted green for success
    accentWarning: '#D97706',      // Warm amber for warnings
    accentError: '#C62828',        // Soft red for errors

    // Borders
    borderDefault: '#E5DFD6',      // Subtle warm gray border
    borderFocus: '#D4C4B0',        // Darker border for focus

    // States
    hoverOverlay: 'rgba(44, 36, 25, 0.04)',   // 4% dark brown
    pressedOverlay: 'rgba(44, 36, 25, 0.08)',  // 8% dark brown
    focusRing: 'rgba(232, 168, 124, 0.3)',    // 30% terracotta
  },

  spacing: {
    xs: 4,
    sm: 8,
    md: 16,
    lg: 24,
    xl: 32,
    xxl: 48,
  },

  typography: {
    // Font families (with system fallbacks)
    fontFamilyHeading: 'Newsreader',      // Headings (fallback: System)
    fontFamilyBody: 'Inter',              // Body text (fallback: System)
    fontFamilyMono: 'JetBrainsMono',      // Time/numeric displays (fallback: monospace)
    fontFamilySystem: 'System',           // System fallback

    // Font sizes and line heights
    h1: {
      fontSize: 32,
      lineHeight: 40,
      fontWeight: '700' as const,
      fontFamily: 'Newsreader',  // Falls back to System if not loaded
    },
    h2: {
      fontSize: 24,
      lineHeight: 32,
      fontWeight: '600' as const,
      fontFamily: 'Newsreader',
    },
    h3: {
      fontSize: 20,
      lineHeight: 28,
      fontWeight: '600' as const,
      fontFamily: 'Newsreader',
    },
    body: {
      fontSize: 16,
      lineHeight: 24,
      fontWeight: '400' as const,
      fontFamily: 'Inter',  // Falls back to System if not loaded
    },
    bodySmall: {
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '400' as const,
      fontFamily: 'Inter',
    },
    caption: {
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '400' as const,
      fontFamily: 'Inter',
    },
    button: {
      fontSize: 16,
      lineHeight: 24,
      fontWeight: '600' as const,
      fontFamily: 'Inter',
    },
    time: {
      fontSize: 16,
      lineHeight: 24,
      fontWeight: '500' as const,
      fontFamily: 'JetBrainsMono',  // Falls back to monospace if not loaded
    },
    timeSmall: {
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500' as const,
      fontFamily: 'JetBrainsMono',
    },
    timeLarge: {
      fontSize: 48,
      lineHeight: 56,
      fontWeight: '600' as const,
      fontFamily: 'JetBrainsMono',
    },
  },

  borderRadius: {
    sm: 4,
    md: 8,
    lg: 12,
    xl: 16,
    full: 9999,
  },

  shadows: {
    sm: {
      shadowColor: '#2C2419',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 2,
      elevation: 1,
    },
    md: {
      shadowColor: '#2C2419',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.08,
      shadowRadius: 4,
      elevation: 3,
    },
    lg: {
      shadowColor: '#2C2419',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.12,
      shadowRadius: 8,
      elevation: 5,
    },
  },
} as const;

export type Tokens = typeof tokens;
export type Spacing = keyof typeof tokens.spacing;
export type BorderRadius = keyof typeof tokens.borderRadius;
export type Shadow = keyof typeof tokens.shadows;
export type Typography = keyof typeof tokens.typography;
