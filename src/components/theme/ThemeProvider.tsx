'use client';

import { useEffect } from 'react';
import { applyTheme, DEFAULT_ACCENT } from '@/lib/theme';

export default function ThemeProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const accent = localStorage.getItem('accent') ?? DEFAULT_ACCENT;
    applyTheme(document.documentElement, accent, false);
  }, []);

  return <>{children}</>;
}
