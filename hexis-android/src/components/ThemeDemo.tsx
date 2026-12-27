/**
 * ThemeDemo Component
 * Demonstrates the design token and theming system
 * This component can be used to verify the theme is working correctly
 */

import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useTheme, typography } from '../theme';

export const ThemeDemo: React.FC = () => {
  const { tokens } = useTheme();

  return (
    <ScrollView style={[styles.container, { backgroundColor: tokens.colors.background }]}>
      {/* Typography Demo */}
      <View style={[styles.section, { padding: tokens.spacing.lg }]}>
        <Text style={typography.heading('h1')}>Heading 1 - Newsreader</Text>
        <Text style={typography.heading('h2')}>Heading 2 - Newsreader</Text>
        <Text style={typography.heading('h3')}>Heading 3 - Newsreader</Text>
        <Text style={[typography.body('body'), { marginTop: tokens.spacing.md }]}>
          Body text - Inter. The quick brown fox jumps over the lazy dog.
        </Text>
        <Text style={typography.body('bodySmall')}>
          Body small - Inter. The quick brown fox jumps over the lazy dog.
        </Text>
        <Text style={typography.body('caption')}>
          Caption - Inter. The quick brown fox jumps over the lazy dog.
        </Text>
        <Text style={[typography.time('timeLarge'), { marginTop: tokens.spacing.md }]}>
          12:34:56
        </Text>
        <Text style={typography.time('time')}>
          23:45 WIB - JetBrains Mono
        </Text>
      </View>

      {/* Colors Demo */}
      <View style={[styles.section, { padding: tokens.spacing.lg }]}>
        <Text style={typography.heading('h3')}>Color Palette</Text>
        
        <View style={{ marginTop: tokens.spacing.md }}>
          <View style={[styles.colorBlock, { backgroundColor: tokens.colors.accentFocus }]}>
            <Text style={[typography.body('bodySmall'), { color: '#FFFFFF' }]}>
              Focus Accent
            </Text>
          </View>
          
          <View style={[styles.colorBlock, { backgroundColor: tokens.colors.accentBreak }]}>
            <Text style={[typography.body('bodySmall'), { color: '#FFFFFF' }]}>
              Break Accent
            </Text>
          </View>
          
          <View style={[styles.colorBlock, { backgroundColor: tokens.colors.accentSuccess }]}>
            <Text style={[typography.body('bodySmall'), { color: '#FFFFFF' }]}>
              Success
            </Text>
          </View>
          
          <View style={[styles.colorBlock, { backgroundColor: tokens.colors.accentWarning }]}>
            <Text style={[typography.body('bodySmall'), { color: '#2C2419' }]}>
              Warning
            </Text>
          </View>
          
          <View style={[styles.colorBlock, { backgroundColor: tokens.colors.accentError }]}>
            <Text style={[typography.body('bodySmall'), { color: '#FFFFFF' }]}>
              Error
            </Text>
          </View>
        </View>
      </View>

      {/* Spacing Demo */}
      <View style={[styles.section, { padding: tokens.spacing.lg }]}>
        <Text style={typography.heading('h3')}>Spacing Scale</Text>
        
        <View style={{ marginTop: tokens.spacing.md }}>
          {(['xs', 'sm', 'md', 'lg', 'xl', 'xxl'] as const).map((size) => (
            <View key={size} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: tokens.spacing.sm }}>
              <Text style={[typography.body('bodySmall'), { width: 60 }]}>
                {size}:
              </Text>
              <View 
                style={{ 
                  width: tokens.spacing[size], 
                  height: tokens.spacing.md,
                  backgroundColor: tokens.colors.accentFocus,
                  borderRadius: tokens.borderRadius.sm,
                }} 
              />
              <Text style={[typography.body('caption'), { marginLeft: tokens.spacing.sm }]}>
                {tokens.spacing[size]}px
              </Text>
            </View>
          ))}
        </View>
      </View>

      {/* Border Radius Demo */}
      <View style={[styles.section, { padding: tokens.spacing.lg }]}>
        <Text style={typography.heading('h3')}>Border Radius</Text>
        
        <View style={{ marginTop: tokens.spacing.md, flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.md }}>
          {(['sm', 'md', 'lg', 'xl'] as const).map((size) => (
            <View key={size} style={{ alignItems: 'center' }}>
              <View 
                style={{ 
                  width: 60,
                  height: 60,
                  backgroundColor: tokens.colors.accentBreak,
                  borderRadius: tokens.borderRadius[size],
                }} 
              />
              <Text style={[typography.body('caption'), { marginTop: tokens.spacing.xs }]}>
                {size}
              </Text>
            </View>
          ))}
        </View>
      </View>

      {/* Shadow Demo */}
      <View style={[styles.section, { padding: tokens.spacing.lg }]}>
        <Text style={typography.heading('h3')}>Shadows</Text>
        
        <View style={{ marginTop: tokens.spacing.md }}>
          {(['sm', 'md', 'lg'] as const).map((size) => (
            <View 
              key={size}
              style={[
                styles.shadowCard,
                { 
                  backgroundColor: tokens.colors.surface,
                  borderRadius: tokens.borderRadius.md,
                  padding: tokens.spacing.md,
                  marginBottom: tokens.spacing.md,
                },
                tokens.shadows[size],
              ]}
            >
              <Text style={typography.body('body')}>
                Shadow {size}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  section: {
    marginBottom: 16,
  },
  colorBlock: {
    padding: 16,
    marginBottom: 8,
    borderRadius: 8,
  },
  shadowCard: {
    minHeight: 60,
    justifyContent: 'center',
  },
});
