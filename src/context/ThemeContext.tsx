import React, { createContext, useContext } from 'react';
import type { VelocityTheme } from '../components/TopNavbar';

const ThemeContext = createContext<VelocityTheme>('paper');

export const ThemeProvider: React.FC<{ theme: VelocityTheme; children: React.ReactNode }> = ({
  theme,
  children,
}) => <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;

export function useVelocityTheme(): VelocityTheme {
  return useContext(ThemeContext);
}
