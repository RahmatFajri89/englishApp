/**
 * Barrel export untuk seluruh provider UI fondasi (task 12.1).
 *
 * Memudahkan import di `main.tsx`/`AppShell` tanpa hardcode path file
 * dan menjaga API publik provider di satu tempat.
 */

export {
  PreferencesPersistenceProvider,
  usePreferencesPersistence,
  type PreferencesPersistenceValue,
} from './PreferencesPersistenceProvider';

export {
  ThemeProvider,
  useTheme,
  DEFAULT_THEME,
  type Theme,
  type ThemeContextValue,
} from './ThemeProvider';

export {
  LanguageProvider,
  useLanguage,
  type LanguageContextValue,
} from './LanguageProvider';

export {
  FontScaleProvider,
  useFontScale,
  DEFAULT_FONT_SCALE,
  FONT_SCALES,
  type FontScale,
  type FontScaleContextValue,
} from './FontScaleProvider';
