# Hexis Theme System

This directory contains the design tokens and theming system for the Hexis × Hermes MVP Android client.

## Overview

The theme system provides:
- **Design Tokens**: Centralized color, spacing, typography, and shadow definitions
- **ThemeProvider**: React Context for accessing tokens throughout the app
- **Typography Helpers**: Utility functions for consistent text styling
- **Custom Font Loading**: Integration with expo-font for Newsreader, Inter, and JetBrains Mono

## Architecture

```
src/theme/
├── tokens.ts           # Design token definitions
├── ThemeProvider.tsx   # React Context provider and useTheme hook
├── typography.ts       # Typography helper functions
├── fonts.ts           # Font loading utilities
├── index.ts           # Barrel exports
└── README.md          # This file
```

## Usage

### 1. Wrap App with ThemeProvider

```tsx
import { ThemeProvider } from './src/theme';

export default function App() {
  return (
    <ThemeProvider>
      <YourApp />
    </ThemeProvider>
  );
}
```

### 2. Access Tokens in Components

```tsx
import { useTheme } from './src/theme';

function MyComponent() {
  const { tokens } = useTheme();

  return (
    <View style={{ 
      backgroundColor: tokens.colors.background,
      padding: tokens.spacing.md,
      borderRadius: tokens.borderRadius.lg,
    }}>
      <Text style={{ 
        color: tokens.colors.textPrimary,
        fontSize: tokens.typography.h1.fontSize,
        fontFamily: tokens.typography.h1.fontFamily,
      }}>
        Hello World
      </Text>
    </View>
  );
}
```

### 3. Use Typography Helpers

```tsx
import { typography } from './src/theme';

function MyComponent() {
  return (
    <>
      <Text style={typography.heading('h1')}>Heading</Text>
      <Text style={typography.body('body')}>Body text</Text>
      <Text style={typography.time('timeLarge')}>12:34</Text>
    </>
  );
}
```

### 4. Apply Color Variants

```tsx
import { typography } from './src/theme';

<Text style={typography.withColor(
  typography.body('body'), 
  'textSecondary'
)}>
  Secondary text
</Text>
```

## Design Tokens

### Colors

#### Primary Colors
- `background` (#FAF8F5): Warm Alabaster background
- `surface` (#FFFFFF): Pure white for cards
- `surfaceElevated` (#FFFDF9): Slightly warm white

#### Text Colors
- `textPrimary` (#2C2419): Dark brown for primary text
- `textSecondary` (#5C5248): Medium brown for secondary text
- `textTertiary` (#8A7F73): Light brown for tertiary text
- `textDisabled` (#B8AFA3): Very light brown for disabled

#### Accent Colors
- `accentFocus` (#E8A87C): Warm terracotta for focus state
- `accentBreak` (#A8C5A8): Soft sage for break state
- `accentSuccess` (#7CAE7A): Muted green for success
- `accentWarning` (#E8C07C): Warm amber for warnings
- `accentError` (#D88C8C): Soft red for errors

### Spacing

Scale: `xs` (4), `sm` (8), `md` (16), `lg` (24), `xl` (32), `xxl` (48)

### Typography

#### Font Families
- **Newsreader**: Headings (h1, h2, h3)
- **Inter**: Body text (body, bodySmall, caption, button)
- **JetBrains Mono**: Time/numeric displays (time, timeSmall, timeLarge)

#### Type Scale
- `h1`: 32px / 40px line-height / 700 weight
- `h2`: 24px / 32px / 600
- `h3`: 20px / 28px / 600
- `body`: 16px / 24px / 400
- `bodySmall`: 14px / 20px / 400
- `caption`: 12px / 16px / 400
- `button`: 16px / 24px / 600
- `time`: 16px / 24px / 500
- `timeSmall`: 14px / 20px / 500
- `timeLarge`: 48px / 56px / 600

### Border Radius

- `sm`: 4
- `md`: 8
- `lg`: 12
- `xl`: 16
- `full`: 9999

### Shadows

Each shadow has `shadowColor`, `shadowOffset`, `shadowOpacity`, `shadowRadius`, and `elevation`:
- `sm`: Subtle elevation
- `md`: Medium elevation
- `lg`: High elevation

## Custom Fonts

### Installation

1. Download fonts from Google Fonts:
   - [Newsreader](https://fonts.google.com/specimen/Newsreader)
   - [Inter](https://fonts.google.com/specimen/Inter)
   - [JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono)

2. Place .ttf files in `assets/fonts/` with these names:
   - Newsreader-Regular.ttf
   - Newsreader-SemiBold.ttf
   - Newsreader-Bold.ttf
   - Inter-Regular.ttf
   - Inter-Medium.ttf
   - Inter-SemiBold.ttf
   - JetBrainsMono-Regular.ttf
   - JetBrainsMono-Medium.ttf
   - JetBrainsMono-SemiBold.ttf

3. Fonts load automatically in `App.tsx`

### Fallback Behavior

If font files are missing, the app gracefully falls back to system fonts without crashing.

## TypeScript Types

```typescript
import { Tokens, Spacing, BorderRadius, Shadow, Typography } from './src/theme';

// All token types are exported for type safety
const spacing: Spacing = 'md';  // ✅ Type-safe
const radius: BorderRadius = 'lg';  // ✅ Type-safe
```

## Best Practices

1. **Always use tokens** instead of hardcoded values
2. **Use typography helpers** for consistent text styling
3. **Access tokens via useTheme** in functional components
4. **Don't modify tokens directly** - they are immutable
5. **Test without custom fonts** to ensure fallbacks work

## Design Reference

Based on:
- **Requirements**: FR-21 (UI Visual Design)
- **Design Document**: §10 (Design Tokens & UI Architecture)
- **NFR**: Usability requirements

## Related Files

- `App.tsx`: ThemeProvider integration and font loading
- `assets/fonts/README.md`: Font download instructions
