/**
 * Typography Helper Functions
 * Provides styled text utilities for custom fonts
 */

import { TextStyle } from 'react-native';
import { tokens } from './tokens';

/**
 * Get heading text style
 * Uses Newsreader font family
 */
export const heading = (level: 'h1' | 'h2' | 'h3'): TextStyle => {
  const style = tokens.typography[level];
  return {
    fontSize: style.fontSize,
    lineHeight: style.lineHeight,
    fontWeight: style.fontWeight,
    fontFamily: style.fontFamily,
    color: tokens.colors.textPrimary,
  };
};

/**
 * Get body text style
 * Uses Inter font family
 */
export const body = (size: 'body' | 'bodySmall' | 'caption' = 'body'): TextStyle => {
  const style = tokens.typography[size];
  return {
    fontSize: style.fontSize,
    lineHeight: style.lineHeight,
    fontWeight: style.fontWeight,
    fontFamily: style.fontFamily,
    color: tokens.colors.textPrimary,
  };
};

/**
 * Get button text style
 * Uses Inter font family
 */
export const button = (): TextStyle => {
  const style = tokens.typography.button;
  return {
    fontSize: style.fontSize,
    lineHeight: style.lineHeight,
    fontWeight: style.fontWeight,
    fontFamily: style.fontFamily,
    color: tokens.colors.textPrimary,
  };
};

/**
 * Get time/numeric text style
 * Uses JetBrains Mono font family
 */
export const time = (size: 'timeSmall' | 'time' | 'timeLarge' = 'time'): TextStyle => {
  const style = tokens.typography[size];
  return {
    fontSize: style.fontSize,
    lineHeight: style.lineHeight,
    fontWeight: style.fontWeight,
    fontFamily: style.fontFamily,
    color: tokens.colors.textPrimary,
  };
};

/**
 * Apply color variant to text style
 */
export const withColor = (style: TextStyle, color: keyof typeof tokens.colors): TextStyle => {
  return {
    ...style,
    color: tokens.colors[color],
  };
};

/**
 * Apply font weight to text style
 */
export const withWeight = (
  style: TextStyle, 
  weight: '400' | '500' | '600' | '700'
): TextStyle => {
  return {
    ...style,
    fontWeight: weight,
  };
};

export const typography = {
  heading,
  body,
  button,
  time,
  withColor,
  withWeight,
};
