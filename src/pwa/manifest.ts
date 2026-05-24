/**
 * Web App Manifest definition (task 13.1).
 *
 * Sumber kebenaran:
 *   - design.md > 1.3 "Tema, i18n, Aksesibilitas" — manifest +
 *     service worker memenuhi kriteria install PWA (Req 10.8).
 *   - design.md > Section 6 "Service Worker (PWA)" — start_url,
 *     scope, dan navigation fallback `index.html`.
 *   - tasks.md > 13.1 — daftar field wajib: name, ikon,
 *     theme_color, display `standalone`, start_url.
 *
 * Validates Requirements 10.8, 11.1, 12.4.
 *
 * Modul ini sengaja tidak mengimpor apa pun supaya:
 *   - dapat dipakai dari `vite.config.ts` (lingkungan Node) tanpa
 *     menyeret bundling React;
 *   - dapat di-import oleh test smoke-PWA di lingkungan Vitest
 *     (jsdom) untuk validasi struktur manifest (lihat
 *     `manifest.test.ts`);
 *   - tetap kompatibel `exactOptionalPropertyTypes: true`
 *     (`tsconfig.app.json`).
 *
 * Catatan placeholder ikon:
 *   - File `public/favicon.svg` adalah brand mark sementara berbasis
 *     token `primary` (#1D4ED8) — final brand assets PNG akan
 *     menggantikan kemudian. SVG tunggal cukup memenuhi kriteria
 *     install PWA modern (Chromium, Safari) dengan `sizes: "any"`.
 */

/**
 * Subset `Display` PWA yang relevan; `standalone` adalah default
 * sesuai task 13.1.
 */
export type ManifestDisplay = 'fullscreen' | 'standalone' | 'minimal-ui' | 'browser';

/** Format ikon manifest yang dipakai aplikasi (subset W3C). */
export interface ManifestIcon {
  readonly src: string;
  readonly sizes: string;
  readonly type: string;
  readonly purpose?: 'any' | 'maskable' | 'monochrome' | 'any maskable';
}

/**
 * Bentuk Web App Manifest yang konsisten dengan `Partial<ManifestOptions>`
 * milik `vite-plugin-pwa`. Field disusun eksplisit (bukan `Partial<...>`)
 * supaya test struktur manifest dapat memverifikasi keberadaan atribut
 * wajib.
 */
export interface AppManifest {
  readonly name: string;
  readonly short_name: string;
  readonly description: string;
  readonly lang: 'id' | 'en';
  readonly dir: 'ltr' | 'rtl';
  readonly theme_color: string;
  readonly background_color: string;
  readonly display: ManifestDisplay;
  readonly orientation?: 'portrait' | 'landscape' | 'any';
  readonly start_url: string;
  readonly scope: string;
  readonly icons: readonly ManifestIcon[];
}

/**
 * Manifest tunggal aplikasi.
 *
 * Pemilihan warna:
 *   - `theme_color` `#1D4ED8` = `palettes.light.primary` di
 *     `src/ui/theme/tokens.ts` (Tailwind blue-700) — sudah
 *     teruji oleh Property 17 untuk pasangan teks `onPrimary`.
 *   - `background_color` `#FFFFFF` = `palettes.light.background`
 *     supaya splash screen seragam dengan default tema light
 *     (Req 10.1).
 *
 * Locale & arah teks:
 *   - `lang: 'id'` mengikuti default i18n Req 10.4 (Bahasa Indonesia
 *     sebagai bahasa pertama). Pengguna bisa mengganti UI ke Inggris
 *     di runtime, tetapi default install screen tetap ID.
 */
export const APP_MANIFEST: AppManifest = Object.freeze({
  name: 'EngLearn — Personalized English Learning',
  short_name: 'EngLearn',
  description:
    'Aplikasi pembelajaran Bahasa Inggris personal untuk speaking dan writing.',
  lang: 'id',
  dir: 'ltr',
  theme_color: '#1D4ED8',
  background_color: '#FFFFFF',
  display: 'standalone',
  orientation: 'portrait',
  start_url: '/',
  scope: '/',
  icons: Object.freeze([
    Object.freeze({
      src: '/favicon.svg',
      sizes: 'any',
      type: 'image/svg+xml',
      purpose: 'any maskable',
    }),
    Object.freeze({
      src: '/pwa-192x192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    }),
    Object.freeze({
      src: '/pwa-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any maskable',
    }),
  ]),
});
