/**
 * i18n bootstrap untuk Personalized English Learning App.
 *
 * Menyediakan factory `createI18n()` yang membangun instance i18next
 * isolate (per-aplikasi atau per-test) dengan resources `id`/`en`.
 *
 * Default bahasa adalah `id` (Bahasa Indonesia) sesuai Req 10.3 dan
 * design Section 1.3. Set keys awal di sini sengaja minimal — task
 * 12.4 akan memperluas resources untuk seluruh string UI inti.
 *
 * Catatan implementasi:
 * - Memakai `i18n.createInstance()` agar tiap pemanggil (terutama test)
 *   dapat membuat instance independen tanpa membocorkan state global.
 * - Plugin `initReactI18next` di-attach per-instance agar `useTranslation`
 *   bekerja saat instance di-pasang via `<I18nextProvider>` (di
 *   `LanguageProvider`).
 * - `react.useSuspense: false` agar render synchronous; resources di-bundle
 *   statik sehingga tidak perlu loading state.
 */

import i18nDefault, { type i18n as I18nInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';

import enResources from './en.json';
import idResources from './id.json';

/**
 * Bahasa UI yang didukung saat ini. Sumber kebenaran tunggal untuk
 * validasi nilai `UIPrefs.lang` di lapisan UI (selain tipe TS).
 */
export const SUPPORTED_LANGUAGES = ['id', 'en'] as const;

/** Tipe literal salah satu bahasa yang didukung. */
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

/**
 * Bahasa default pada peluncuran pertama (Req 10.3).
 */
export const DEFAULT_LANGUAGE: SupportedLanguage = 'id';

/**
 * Bundle resources statis untuk kedua bahasa. Dipisahkan agar test
 * dapat melakukan assertion tanpa harus me-mock fetcher i18next.
 */
export const RESOURCES = {
  id: { translation: idResources },
  en: { translation: enResources },
} as const;

/**
 * Bangun instance i18next baru yang siap dipasang via `<I18nextProvider>`.
 *
 * @param initialLang Bahasa awal; default `'id'`.
 * @returns Instance i18next yang sudah `init()` selesai (synchronous,
 *   karena `initImmediate: false`).
 */
export function createI18n(
  initialLang: SupportedLanguage = DEFAULT_LANGUAGE,
): I18nInstance {
  const instance = i18nDefault.createInstance();

  // `init()` di i18next mengembalikan Promise, namun dengan resources
  // yang sudah di-bundle (tanpa backend), inisialisasi efektif sinkron.
  // Kita tidak `await` di sini karena pemanggil (LanguageProvider) hanya
  // butuh instance siap-render; `useTranslation` akan re-render saat
  // resource selesai dimuat (kasus ini langsung available).
  void instance.use(initReactI18next).init({
    lng: initialLang,
    fallbackLng: DEFAULT_LANGUAGE,
    supportedLngs: [...SUPPORTED_LANGUAGES],
    resources: RESOURCES,
    interpolation: { escapeValue: false },
    initImmediate: false,
    react: { useSuspense: false },
  });

  return instance;
}

/**
 * Cek runtime apakah string `lng` adalah salah satu bahasa yang didukung.
 * Berguna untuk memvalidasi nilai dari storage/URL.
 */
export function isSupportedLanguage(lng: string): lng is SupportedLanguage {
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(lng);
}
