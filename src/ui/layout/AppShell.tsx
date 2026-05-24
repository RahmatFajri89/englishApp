/**
 * `AppShell` — kerangka aplikasi dengan design system v2.
 *
 * Premium minimalist:
 * - Sticky top bar (white surface + subtle border) — clear identity, no glassmorphism.
 * - Bottom nav dengan section color indicators on active state.
 * - Generous spacing untuk konten utama.
 * - Tetap mempertahankan seluruh `data-testid`.
 */

import { type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Library,
  LayoutDashboard,
  MessagesSquare,
  History,
  Settings,
  Moon,
  Sun,
} from 'lucide-react';

import { useTheme } from '@/ui/providers/ThemeProvider';
import { useLanguage } from '@/ui/providers/LanguageProvider';
import { usePreferencesPersistence } from '@/ui/providers/PreferencesPersistenceProvider';

interface NavLinkSpec {
  to: string;
  key: string;
  i18nKey: string;
  /** Fallback label kalau i18n key belum ada. */
  fallbackLabel: string;
  Icon: typeof LayoutDashboard;
  /** Section color identity untuk active state. */
  accent: 'brand' | 'chat' | 'write' | 'neutral';
}

const NAV_LINKS: readonly NavLinkSpec[] = [
  { to: '/', key: 'dashboard', i18nKey: 'nav.dashboard', fallbackLabel: 'Dasbor', Icon: LayoutDashboard, accent: 'brand' },
  { to: '/theory', key: 'theory', i18nKey: 'nav.theory', fallbackLabel: 'Teori', Icon: Library, accent: 'write' },
  { to: '/conversation', key: 'conversation', i18nKey: 'nav.conversation', fallbackLabel: 'Percakapan', Icon: MessagesSquare, accent: 'chat' },
  { to: '/history', key: 'history', i18nKey: 'nav.history', fallbackLabel: 'Riwayat', Icon: History, accent: 'neutral' },
  { to: '/settings', key: 'settings', i18nKey: 'nav.settings', fallbackLabel: 'Pengaturan', Icon: Settings, accent: 'neutral' },
];

const ACCENT_ACTIVE_CLASS: Record<NavLinkSpec['accent'], string> = {
  brand: 'bg-brand-600 text-white shadow-glow',
  chat: 'bg-chat-600 text-white shadow-glow-chat',
  write: 'bg-write-600 text-white shadow-glow-write',
  neutral: 'bg-stone-900 text-white shadow-elevated dark:bg-white dark:text-stone-900',
};

export interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps): JSX.Element {
  const { t } = useTranslation();
  const { theme, toggle: toggleTheme } = useTheme();
  const { language, setLanguage } = useLanguage();
  const persistence = usePreferencesPersistence();

  const themeLabel =
    theme === 'light'
      ? t('shell.themeToDark', { defaultValue: 'Tema gelap' })
      : t('shell.themeToLight', { defaultValue: 'Tema terang' });

  const langButtonLabel = language === 'id' ? 'EN' : 'ID';
  const langAriaLabel =
    language === 'id'
      ? t('shell.switchToEnglish', { defaultValue: 'Ganti bahasa ke English' })
      : t('shell.switchToIndonesian', {
          defaultValue: 'Ganti bahasa ke Bahasa Indonesia',
        });

  return (
    <div
      className="app-shell flex min-h-screen flex-col bg-surface-50 dark:bg-surface-950"
      data-testid="app-shell"
    >
      {/* TOP BAR — sticky, clean, with subtle border */}
      <header
        className="app-shell__header sticky top-0 z-30 border-b border-surface-200 bg-white/80 backdrop-blur-md dark:border-surface-800 dark:bg-surface-900/80"
        role="banner"
      >
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="icon-tile-brand h-9 w-9">
              <span className="text-display text-base">E</span>
            </div>
            <div className="flex flex-col leading-tight">
              <span className="text-display text-[15px] font-extrabold tracking-tighter text-stone-900 dark:text-white">
                EngLearn
              </span>
              <span className="label-eyebrow text-[9px]">Personalized</span>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={themeLabel}
              data-testid="shell-theme-toggle"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-surface-200 bg-white text-stone-600 transition-all hover:scale-105 hover:bg-surface-50 dark:border-surface-800 dark:bg-surface-900 dark:text-surface-300 dark:hover:bg-surface-800"
            >
              {theme === 'light' ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setLanguage(language === 'id' ? 'en' : 'id')}
              aria-label={langAriaLabel}
              data-testid="shell-lang-toggle"
              className="flex h-9 items-center rounded-xl border border-surface-200 bg-white px-3 text-xs font-bold tracking-wider text-stone-600 transition-all hover:scale-105 hover:bg-surface-50 dark:border-surface-800 dark:bg-surface-900 dark:text-surface-300 dark:hover:bg-surface-800"
            >
              {langButtonLabel}
            </button>
          </div>
        </div>
      </header>

      {/* BANNER */}
      {persistence.saveFailed ? (
        <div
          role="alert"
          data-testid="shell-prefs-banner"
          className="mx-auto mt-3 w-full max-w-5xl px-4 sm:px-6"
        >
          <div className="rounded-xl border border-streak-200 bg-streak-50 px-4 py-2 text-sm text-streak-900 shadow-soft dark:border-streak-900 dark:bg-streak-950/40 dark:text-streak-100">
            {t('preferences.unsavedBanner')}
          </div>
        </div>
      ) : null}

      {/* MAIN */}
      <main
        className="app-shell__main mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-6 sm:px-6"
        role="main"
        id="main-content"
      >
        <div className="animate-fade-up">{children}</div>
      </main>

      {/* BOTTOM NAV — refined pill nav (5 items) */}
      <nav
        className="app-shell__nav fixed inset-x-0 bottom-3 z-30 mx-auto flex w-[min(32rem,calc(100%-1.5rem))] items-stretch gap-1 rounded-2xl border border-surface-200 bg-white p-1.5 shadow-floating dark:border-surface-800 dark:bg-surface-900"
        aria-label={t('nav.primary', { defaultValue: 'Navigasi utama' })}
      >
        {NAV_LINKS.map((item) => (
          <NavLink
            key={item.key}
            to={item.to}
            end={item.to === '/'}
            data-testid={`nav-${item.key}`}
            className={({ isActive }) =>
              [
                'app-shell__nav-link flex flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-2 text-[10px] font-semibold transition-all',
                isActive
                  ? ACCENT_ACTIVE_CLASS[item.accent]
                  : 'text-stone-500 hover:bg-surface-100 hover:text-stone-900 dark:text-surface-300 dark:hover:bg-surface-800 dark:hover:text-white',
              ].join(' ')
            }
          >
            <item.Icon className="h-[18px] w-[18px]" strokeWidth={2.2} />
            <span>{t(item.i18nKey, { defaultValue: item.fallbackLabel })}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
