/**
 * ThemeProvider Component
 * Provides design tokens to all child components via React Context
 */

import React, { createContext, useContext, ReactNode } from 'react';
import { tokens, Tokens } from './tokens';

interface ThemeContextValue {
  tokens: Tokens;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

interface ThemeProviderProps {
  children: ReactNode;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({ children }) => {
  const value: ThemeContextValue = {
    tokens,
  };

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};

/**
 * Hook to access design tokens in components
 * 
 * @example
 * const { tokens } = useTheme();
 * <View style={{ backgroundColor: tokens.colors.background }} />
 */
export const useTheme = (): ThemeContextValue => {
  const context = useContext(ThemeContext);
  
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  
  return context;
};
