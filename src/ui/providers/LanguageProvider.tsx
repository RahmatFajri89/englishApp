/**
 * `LanguageProvider` — mengelola bahasa UI (id/en) sesuai Req 10.3, 10.4,
 * 10.9 dan design Section 1.3.
 *
 * Tanggung jawab:
 * 1. Membaca bahasa awal dari `preferencesRepo`; default `'id'` (Req 10.3).
 * 2. Membungkus children dengan `<I18nextProvider>` agar `useTranslation`
 *    di seluruh tree dapat me-resolve key dari resources `id`/`en`
 *    (lihat `src/ui/i18n/index.ts`).
 * 3. Hot-swap tanpa reload: panggil `i18n.changeLanguage(lng)` (Req 10.4)
 *    serta sinkronkan atribut `<html lang="…">` agar screen reader dan
 *    accessibility tooling membaca bahasa yang benar.
 * 4. Persist setiap perubahan ke `preferencesRepo.mergePartial`. Jika
 *    gagal, panggil `markSaveResult(false)` agar banner muncul (Req 10.9).
 *
 * Catatan implementasi:
 * - Provider menerima/instansiasi `i18n` melalui `createI18n()` agar
 *   instance bersifat per-aplikasi (test-friendly, tidak mencemari
 *   modul global). Pemanggil di production cukup melewatkan instance
 *   tunggal yang dibuat di `main.tsx`.
 * - `changeLanguage` di-call sinkron untuk merespons interaksi user
 *   (≤1 detik per Req 10.4); persistensi async di belakang layar.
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
import type { i18n as I18nInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';

import * as preferencesRepo from '@/storage/repos/preferencesRepo';

import {
  createI18n,
  DEFAULT_LANGUAGE,
  isSupportedLanguage,
  type SupportedLanguage,
} from '@/ui/i18n';
import { usePreferencesPersistence } from './PreferencesPersistenceProvider';

/** Nilai context yang dipublikasi. */
export interface LanguageContextValue {
  language: SupportedLanguage;
  setLanguage: (next: SupportedLanguage) => void;
  /** Daftar bahasa yang didukung (untuk render selector). */
  available: readonly SupportedLanguage[];
}

const LanguageContext = createContext<LanguageContextValue | null>(null);
LanguageContext.displayName = 'LanguageContext';

export interface LanguageProviderProps {
  children: ReactNode;
  /** Override bahasa awal (untuk test/Storybook); melewati IndexedDB. */
  initialLanguage?: SupportedLanguage;
  /**
   * Instance i18next pre-built. Bila tidak diberikan, provider akan
   * membuat instance baru via `createI18n(initialLanguage ?? 'id')`.
   * Memberikan instance memungkinkan beberapa provider (atau test)
   * memakai i18n yang sama.
   */
  i18n?: I18nInstance;
}

/** Update atribut `<html lang>` agar AT membaca bahasa yang benar. */
function applyHtmlLang(lang: SupportedLanguage): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('lang', lang);
}

export function LanguageProvider({
  children,
  initialLanguage,
  i18n: providedI18n,
}: LanguageProviderProps): JSX.Element {
  const persistence = usePreferencesPersistence();

  /**
   * Instance i18next per-provider. `useState` initializer dijalankan
   * sekali (idempoten lintas re-render React 18 strict mode tidak
   * memanggil ulang factory selain saat re-mount), sehingga kita tidak
   * membuat instance baru tiap render.
   */
  const [i18n] = useState<I18nInstance>(
    () => providedI18n ?? createI18n(initialLanguage ?? DEFAULT_LANGUAGE),
  );

  const [language, setLanguageState] = useState<SupportedLanguage>(
    initialLanguage ?? (i18n.language as SupportedLanguage) ?? DEFAULT_LANGUAGE,
  );

  /** Sama seperti ThemeProvider: lihat catatan hidrasi di sana. */
  const hydratedRef = useRef<boolean>(initialLanguage !== undefined);

  // Sinkronkan i18n + DOM untuk nilai awal/perubahan.
  useEffect(() => {
    applyHtmlLang(language);
    if (i18n.language !== language) {
      void i18n.changeLanguage(language);
    }
  }, [i18n, language]);

  // Hidrasi dari preferencesRepo.
  useEffect(() => {
    if (initialLanguage !== undefined) {
      hydratedRef.current = true;
      return;
    }
    let cancelled = false;
    void preferencesRepo.get().then((res) => {
      if (cancelled) return;
      if (res.ok && res.value && isSupportedLanguage(res.value.lang)) {
        setLanguageState(res.value.lang);
      }
      hydratedRef.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, [initialLanguage]);

  const setLanguage = useCallback(
    (next: SupportedLanguage): void => {
      // Optimistic switch untuk hot-swap tanpa reload (Req 10.4).
      setLanguageState(next);

      void preferencesRepo
        .mergePartial({ lang: next })
        .then((res) => {
          persistence.markSaveResult(res.ok);
        })
        .catch(() => {
          persistence.markSaveResult(false);
        });
    },
    [persistence],
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      setLanguage,
      available: ['id', 'en'] as const,
    }),
    [language, setLanguage],
  );

  return (
    <I18nextProvider i18n={i18n}>
      <LanguageContext.Provider value={value}>
        {children}
      </LanguageContext.Provider>
    </I18nextProvider>
  );
}

/**
 * Hook akses bahasa UI. Wajib di dalam `<LanguageProvider>`.
 *
 * @throws Error bila dipanggil di luar provider.
 */
export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a <LanguageProvider>');
  }
  return ctx;
}
