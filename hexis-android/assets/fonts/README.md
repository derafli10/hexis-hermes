# Custom Fonts for Hexis × Hermes

This directory contains the custom fonts used in the Hexis Android application.

## Required Fonts

### 1. Newsreader (Headings)
- **Source**: [Google Fonts - Newsreader](https://fonts.google.com/specimen/Newsreader)
- **Weights needed**:
  - Newsreader-Regular.ttf (400)
  - Newsreader-SemiBold.ttf (600)
  - Newsreader-Bold.ttf (700)
- **License**: SIL Open Font License

### 2. Inter (Body Text)
- **Source**: [Google Fonts - Inter](https://fonts.google.com/specimen/Inter)
- **Weights needed**:
  - Inter-Regular.ttf (400)
  - Inter-Medium.ttf (500)
  - Inter-SemiBold.ttf (600)
- **License**: SIL Open Font License

### 3. JetBrains Mono (Time/Numeric)
- **Source**: [Google Fonts - JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono)
- **Weights needed**:
  - JetBrainsMono-Regular.ttf (400)
  - JetBrainsMono-Medium.ttf (500)
  - JetBrainsMono-SemiBold.ttf (600)
- **License**: SIL Open Font License

## Installation Instructions

1. Download each font family from Google Fonts
2. Extract the .ttf files for the specific weights listed above
3. Rename the files to match the naming convention above
4. Place all .ttf files in this directory (`assets/fonts/`)

## Font Usage

Fonts are loaded in `App.tsx` using `expo-font` and referenced via the design tokens in `src/theme/tokens.ts`:

- **Headings** (h1, h2, h3): Newsreader
- **Body text** (body, bodySmall, caption, button): Inter
- **Time/numeric displays** (time, timeSmall, timeLarge): JetBrains Mono

## Fallback

If custom fonts fail to load, the app will fall back to the system default font.
