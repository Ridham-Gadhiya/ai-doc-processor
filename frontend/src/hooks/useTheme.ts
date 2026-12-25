import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'dark';

export function useTheme() {
  const [theme] = useState<ThemeMode>('dark');

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', 'dark');
    }
  }, []);

  const setTheme = useCallback(() => {}, []);
  const toggleTheme = useCallback(() => {}, []);

  return {
    theme,
    isDark: true,
    setTheme,
    toggleTheme,
  };
}
