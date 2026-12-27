/**
 * Font Loading Configuration
 * Handles loading of custom fonts using expo-font
 */

import * as Font from 'expo-font';

/**
 * Font files mapping
 * Maps font family names to their file paths
 * 
 * NOTE: Font files must be manually downloaded and placed in assets/fonts/
 * See assets/fonts/README.md for download instructions
 */
const getFontMap = () => {
  try {
    return {
      // Newsreader (Headings)
      'Newsreader': require('../../assets/fonts/Newsreader-Regular.ttf'),
      'Newsreader-SemiBold': require('../../assets/fonts/Newsreader-SemiBold.ttf'),
      'Newsreader-Bold': require('../../assets/fonts/Newsreader-Bold.ttf'),
      
      // Inter (Body)
      'Inter': require('../../assets/fonts/Inter-Regular.ttf'),
      'Inter-Medium': require('../../assets/fonts/Inter-Medium.ttf'),
      'Inter-SemiBold': require('../../assets/fonts/Inter-SemiBold.ttf'),
      
      // JetBrains Mono (Time/Numeric)
      'JetBrainsMono': require('../../assets/fonts/JetBrainsMono-Regular.ttf'),
      'JetBrainsMono-Medium': require('../../assets/fonts/JetBrainsMono-Medium.ttf'),
      'JetBrainsMono-SemiBold': require('../../assets/fonts/JetBrainsMono-SemiBold.ttf'),
    };
  } catch (error) {
    console.warn('Font files not found. App will use system fonts. See assets/fonts/README.md');
    return {};
  }
};

export const customFonts = getFontMap();

/**
 * Load custom fonts
 * Returns a promise that resolves when all fonts are loaded
 * Falls back gracefully if fonts are not available
 * 
 * @example
 * await loadFonts();
 */
export const loadFonts = async (): Promise<void> => {
  try {
    if (Object.keys(customFonts).length > 0) {
      await Font.loadAsync(customFonts);
      console.log('Custom fonts loaded successfully');
    } else {
      console.log('No custom fonts to load, using system fonts');
    }
  } catch (error) {
    console.error('Failed to load custom fonts:', error);
    console.log('Falling back to system fonts');
    // Font loading failure is non-fatal, app will fall back to system fonts
  }
};

/**
 * Check if fonts are loaded
 */
export const areFontsLoaded = (): boolean => {
  if (Object.keys(customFonts).length === 0) {
    return true; // No fonts to load, consider them "loaded"
  }
  
  return Font.isLoaded('Newsreader') && 
         Font.isLoaded('Inter') && 
         Font.isLoaded('JetBrainsMono');
};
