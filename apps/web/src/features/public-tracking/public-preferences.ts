import { useEffect, useState } from 'react';
import type { JourneyLanguage } from '../journey/journey.types';
const read = (key: 'hr-lang' | 'hr-theme') => { try { return localStorage.getItem(key); } catch { return null; } };
const save = (key: 'hr-lang' | 'hr-theme', value: string) => { try { localStorage.setItem(key, value); } catch { /* preferences are optional */ } };
export function usePublicPreferences() {
  const [language, updateLanguage] = useState<JourneyLanguage>(() => read('hr-lang') === 'en' ? 'en' : 'vi');
  const [theme, updateTheme] = useState<'light' | 'dark'>(() => read('hr-theme') === 'dark' ? 'dark' : read('hr-theme') === 'light'
    ? 'light' : typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light');
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === 'hr-lang') updateLanguage(read('hr-lang') === 'en' ? 'en' : 'vi');
      if (event.key === 'hr-theme') updateTheme(read('hr-theme') === 'dark' ? 'dark' : 'light');
    };
    window.addEventListener('storage', sync); return () => window.removeEventListener('storage', sync);
  }, []);
  return { language, theme,
    setLanguage: (value: JourneyLanguage) => { updateLanguage(value); save('hr-lang', value); },
    toggleTheme: () => { const next = theme === 'dark' ? 'light' : 'dark'; updateTheme(next); save('hr-theme', next); } };
}
