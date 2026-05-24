/**
 * `ThemeProvider` — mengelola tema light/dark sesuai Req 10.1, 10.2, 10.9
 * dan design Section 1.3.
 *
 * Tanggung jawab:
 * 1. Membaca tema awal dari `preferencesRepo` saat mount; jika belum ada
 *    record atau pembacaan gagal, gunakan default `'light'` (Req 10.1).
 * 2. Toggle class `light` / `dark` di elemen `<html>` sehingga seluruh
 *    rule Tailwind `dark:*` (`darkMode: 'class'` di `tailwind.config.ts`)
 *    aktif. Transisi visual diatur via CSS pada elemen ber-`color`/`bg`,
 *    dengan durasi ≤1 detik (Req 10.2).
 * 3. Persist setiap perubahan ke `preferencesRepo.mergePartial`. Bila
 *    gagal, panggil `markSaveResult(false)` dari context persistensi
 *    agar banner "preferensi belum tersimpan" tampil (Req 10.9).
 *
 * Catatan implementasi:
 * - Provider tidak meng-await `mergePartial` saat hadir di event handler
 *   sinkron; perubahan UI diterapkan optimistically supaya transisi
 *   terasa instan (≤1 detik), lalu hasil simpan diketahui setelahnya.
 * - DOM access di-guard `typeof document !== 'undefined'` agar provider
 *   aman di SSR/test environment yang tidak punya DOM (meski default
 *   Vitest config kita memakai jsdom).
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import * as preferencesRepo from '@/storage/repos/preferencesRepo';

import { usePreferencesPersistence } from './PreferencesPersistenceProvider';

/** Nilai tema yang valid (alias literal sesuai `UIPrefs.theme`). */
export type Theme = 'light' | 'dark';

/** Tema default pada peluncuran pertama (Req 10.1). */
export const DEFAULT_THEME: Theme = 'light';

/** Nilai context yang dipublikasi ke konsumen. */
export interface ThemeContextValue {
  theme: Theme;
  setTheme: (next: Theme) => void;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
ThemeContext.displayName = 'ThemeContext';

export interface ThemeProviderProps {
  children: ReactNode;
  /** Override tema awal (mis. untuk Storybook/test); melewati IndexedDB. */
  initialTheme?: Theme;
}

/**
 * Terapkan class tema ke `<html>`. Memastikan hanya ada tepat satu dari
 * `'light'`/`'dark'` agar selectors Tailwind deterministik.
 */
function applyThemeClass(theme: Theme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  // Hindari double-class jika seseorang menulis kedua-duanya manual.
  root.classList.remove('light', 'dark');
  root.classList.add(theme);
}

export function ThemeProvider({
  children,
  initialTheme,
}: ThemeProviderProps): JSX.Element {
  const persistence = usePreferencesPersistence();

  // Saat `initialTheme` diberikan, kita lewati hidrasi async dari
  // IndexedDB (case test). Jika tidak, mulai dengan default lalu hidrasi.
  const [theme, setThemeState] = useState<Theme>(initialTheme ?? DEFAULT_THEME);

  /**
   * Penanda apakah hidrasi dari `preferencesRepo` selesai. Sebelum selesai,
   * kita tidak akan mempersist nilai (mencegah race: hidrasi membaca
   * nilai stale dan menulisnya kembali sebagai update).
   */
  const hydratedRef = useRef<boolean>(initialTheme !== undefined);

  // Terapkan ke DOM untuk nilai awal (sebelum effect hidrasi async),
  // sehingga FOUC tema diminimalkan.
  useEffect(() => {
    applyThemeClass(theme);
  }, [theme]);

  // Hidrasi awal dari preferencesRepo. Tidak boleh menimpa `initialTheme`
  // saat override diberikan oleh pemanggil (mis. unit test).
  useEffect(() => {
    if (initialTheme !== undefined) {
      hydratedRef.current = true;
      return;
    }
    let cancelled = false;
    void preferencesRepo.get().then((res) => {
      if (cancelled) return;
      if (res.ok && res.value) {
        setThemeState(res.value.theme);
      }
      // Selesai hidrasi terlepas dari hasilnya (gagal ⇒ tetap default).
      hydratedRef.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, [initialTheme]);

  const setTheme = useCallback(
    (next: Theme): void => {
      // Optimistic update untuk transisi UI ≤1 detik (Req 10.2).
      setThemeState(next);

      // Persistensi async; flag banner di-update setelah Promise selesai.
      // Sebelum hidrasi selesai, kita tetap mempersist (mis. perubahan
      // user terjadi sebelum `get()` resolve), karena `mergePartial`
      // bekerja pada baseline default yang sama dengan state kita.
      void preferencesRepo
        .mergePartial({ theme: next })
        .then((res) => {
          persistence.markSaveResult(res.ok);
        })
        .catch(() => {
          // Defensive: `mergePartial` membungkus error ke Result, jadi
          // ini hanya tercapai bila ada bug; tetap tandai sebagai gagal.
          persistence.markSaveResult(false);
        });
    },
    [persistence],
  );

  const toggle = useCallback((): void => {
    setTheme(theme === 'light' ? 'dark' : 'light');
  }, [theme, setTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, setTheme, toggle }),
    [theme, setTheme, toggle],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/**
 * Hook akses tema saat ini. Wajib dipanggil di dalam `<ThemeProvider>`.
 *
 * @throws Error bila dipanggil di luar provider (early signal saat dev).
 */
export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a <ThemeProvider>');
  }
  return ctx;
}
