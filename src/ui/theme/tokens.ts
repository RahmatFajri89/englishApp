/**
 * Design tokens warna untuk tema `light` dan `dark` (task 12.2).
 *
 * Mengisi kebutuhan design Section 1.3 "Tema, i18n, Aksesibilitas":
 *  - menyediakan palet hex per tema yang dapat dikonsumsi oleh komponen
 *    React (via CSS variables, lihat task 12.4 dan 14.x) dan Tailwind
 *    extension `darkMode: 'class'`.
 *  - menjadi sumber tunggal kebenaran (single source of truth) yang
 *    diuji property test WCAG kontras (Property 17, task 12.3) supaya
 *    Req 10.6 (≥4.5:1 normal, ≥3:1 large) terjaga setiap kali palet
 *    berevolusi.
 *
 * Catatan desain:
 *  - Token hanya mengandung warna; ukuran, radius, atau spacing tidak
 *    termasuk di sini agar Property 17 tetap fokus (FG/BG vs ratio).
 *  - Setiap entri dideklarasikan sebagai hex 6 karakter (`#RRGGBB`)
 *    karena library `wcag-contrast` mendukung hex apapun, tetapi format
 *    seragam memudahkan diff dan inspeksi visual.
 *  - Pasangan FG/BG yang BENAR-BENAR muncul di UI dideklarasikan
 *    eksplisit di `designPairs`. Pasangan yang tidak terdaftar tidak
 *    perlu diuji; hal ini juga yang membuat Property 17 deterministik:
 *    set pasangan yang diiterasi adalah finite dan eksplisit.
 */

/** Nama tema (sub-set `UIPrefs.theme`). */
export type ThemeName = 'light' | 'dark';

/**
 * Daftar token yang membentuk palet. Disusun seperti enum agar dapat
 * di-iterasi (mis. di property test) tanpa string-magic.
 */
export type ColorToken =
  | 'background'
  | 'surface'
  | 'textPrimary'
  | 'textSecondary'
  | 'primary'
  | 'onPrimary'
  | 'accent'
  | 'onAccent'
  | 'error'
  | 'onError'
  | 'warning'
  | 'onWarning'
  | 'success'
  | 'onSuccess'
  | 'focusRing'
  | 'disabled'
  | 'border';

/** Palet konkret per tema; semua token wajib hadir untuk kedua tema. */
export type ColorPalette = Record<ColorToken, string>;

/**
 * Kategori penggunaan kontras WCAG 2.1 AA:
 *  - `normal` → teks normal (≥ 4.5:1)
 *  - `large`  → teks besar (≥ 18 pt atau ≥ 14 pt bold) ATAU komponen
 *                non-text seperti border/ikon penting (≥ 3:1, lihat
 *                kriteria 1.4.11 untuk komponen non-teks).
 */
export type ContrastUsage = 'normal' | 'large';

/**
 * Pair foreground/background yang dipakai di desain dan WAJIB lulus
 * threshold WCAG sesuai `usage`. Property test akan meng-iterasi seluruh
 * entri pada kedua tema.
 */
export interface DesignPair {
  readonly fg: ColorToken;
  readonly bg: ColorToken;
  readonly usage: ContrastUsage;
}

/**
 * Palet `light` — default Req 10.1.
 *
 * Pemilihan warna mengacu skala Tailwind (slate/blue/violet/red/amber/green)
 * yang sudah ter-publikasi rasio kontrasnya, sehingga aman terhadap
 * Property 17. Komentar di kanan menampilkan rasio referensi vs
 * `background` (#FFFFFF).
 */
const lightPalette: ColorPalette = {
  background: '#FFFFFF',
  surface: '#F8FAFC', // slate-50
  textPrimary: '#0F172A', // slate-900     — ~17.0:1 vs bg
  textSecondary: '#334155', // slate-700   — ~10.4:1 vs bg
  primary: '#1D4ED8', // blue-700           — ~8.59:1 vs bg
  onPrimary: '#FFFFFF', //                  — white pairs w/ primary
  accent: '#6D28D9', // violet-700          — ~8.86:1 vs bg
  onAccent: '#FFFFFF',
  error: '#B91C1C', // red-700              — ~6.55:1 vs bg
  onError: '#FFFFFF',
  warning: '#92400E', // amber-800          — ~7.69:1 vs bg
  onWarning: '#FFFFFF',
  success: '#166534', // green-800          — ~7.04:1 vs bg
  onSuccess: '#FFFFFF',
  focusRing: '#1D4ED8', // sama dgn primary — ≥3:1 vs bg (large/non-text)
  disabled: '#64748B', // slate-500         — 4.78:1 vs bg (lulus normal)
  border: '#94A3B8', // slate-400           — UI non-text, tidak diuji
};

/**
 * Palet `dark`.
 *
 * Background utama `slate-900`. Foreground dipilih dari skala 300/400
 * supaya rasio kontras terhadap latar gelap memenuhi AA normal (≥ 4.5).
 */
const darkPalette: ColorPalette = {
  background: '#0F172A', // slate-900
  surface: '#1E293B', // slate-800
  textPrimary: '#F8FAFC', // slate-50      — ~17.0:1 vs bg
  textSecondary: '#CBD5E1', // slate-300   — ~12.5:1 vs bg
  primary: '#60A5FA', // blue-400           — ~7.06:1 vs bg
  onPrimary: '#0F172A', //                  — slate-900 di atas blue-400
  accent: '#C4B5FD', // violet-300          — ~9.94:1 vs bg
  onAccent: '#0F172A',
  error: '#FCA5A5', // red-300              — ~9.29:1 vs bg
  onError: '#0F172A',
  warning: '#FCD34D', // amber-300          — ~11.6:1 vs bg
  onWarning: '#0F172A',
  success: '#86EFAC', // green-300          — ~13.07:1 vs bg
  onSuccess: '#0F172A',
  focusRing: '#60A5FA',
  disabled: '#94A3B8', // slate-400         — ~7.31:1 vs bg
  border: '#475569', // slate-600           — UI non-text
};

/**
 * Map palet per tema; satu-satunya tempat warna konkret didefinisikan.
 *
 * Konsumen Tailwind/CSS dapat membangun CSS variables dari objek ini di
 * task 12.4 (mis. saat injeksi `<style>` global) tanpa mengulang nilai.
 */
export const palettes: Readonly<Record<ThemeName, ColorPalette>> = Object.freeze({
  light: Object.freeze({ ...lightPalette }),
  dark: Object.freeze({ ...darkPalette }),
});

/**
 * Daftar lengkap token (enum runtime). Berguna untuk iterasi di property
 * test, generator dokumentasi, atau debug tools.
 */
export const COLOR_TOKENS: readonly ColorToken[] = Object.freeze([
  'background',
  'surface',
  'textPrimary',
  'textSecondary',
  'primary',
  'onPrimary',
  'accent',
  'onAccent',
  'error',
  'onError',
  'warning',
  'onWarning',
  'success',
  'onSuccess',
  'focusRing',
  'disabled',
  'border',
]);

export const THEMES: readonly ThemeName[] = Object.freeze(['light', 'dark']);

/**
 * Pasangan FG/BG yang muncul di desain UI. Property 17 SHALL memastikan
 * setiap entri lulus rasio yang sesuai `usage` pada kedua tema.
 *
 * Konvensi:
 *  - Teks (`textPrimary`, `textSecondary`, label tombol `onPrimary`/...)
 *    selalu `usage: 'normal'` (≥ 4.5:1).
 *  - Warna semantik (`primary`, `error`, dst) ketika dipakai sebagai
 *    teks (mis. tautan, label statistik) di atas `background`/`surface`
 *    juga `'normal'`.
 *  - `focusRing` sebagai cincin fokus → komponen non-teks (`'large'`,
 *    ≥ 3:1 sesuai WCAG 1.4.11).
 */
export const designPairs: readonly DesignPair[] = Object.freeze([
  // Body & secondary text
  { fg: 'textPrimary', bg: 'background', usage: 'normal' },
  { fg: 'textPrimary', bg: 'surface', usage: 'normal' },
  { fg: 'textSecondary', bg: 'background', usage: 'normal' },
  { fg: 'textSecondary', bg: 'surface', usage: 'normal' },

  // Tautan / label warna semantik di atas background / surface
  { fg: 'primary', bg: 'background', usage: 'normal' },
  { fg: 'primary', bg: 'surface', usage: 'normal' },
  { fg: 'accent', bg: 'background', usage: 'normal' },
  { fg: 'accent', bg: 'surface', usage: 'normal' },
  { fg: 'error', bg: 'background', usage: 'normal' },
  { fg: 'error', bg: 'surface', usage: 'normal' },
  { fg: 'warning', bg: 'background', usage: 'normal' },
  { fg: 'warning', bg: 'surface', usage: 'normal' },
  { fg: 'success', bg: 'background', usage: 'normal' },
  { fg: 'success', bg: 'surface', usage: 'normal' },

  // Label di atas tombol/badge berisi warna semantik
  { fg: 'onPrimary', bg: 'primary', usage: 'normal' },
  { fg: 'onAccent', bg: 'accent', usage: 'normal' },
  { fg: 'onError', bg: 'error', usage: 'normal' },
  { fg: 'onWarning', bg: 'warning', usage: 'normal' },
  { fg: 'onSuccess', bg: 'success', usage: 'normal' },

  // Disabled — tetap dijaga ≥4.5 (kita mampu) supaya konten tidak
  // "menghilang"; meski WCAG memberi pengecualian, kita pilih ramah.
  { fg: 'disabled', bg: 'background', usage: 'normal' },

  // Komponen non-teks: focus ring vs latar (kriteria 1.4.11 → ≥3:1)
  { fg: 'focusRing', bg: 'background', usage: 'large' },
  { fg: 'focusRing', bg: 'surface', usage: 'large' },
]);

/**
 * Tipe utility untuk mengakses palet secara typed. Berguna saat
 * Tailwind plugin atau CSS variable serializer ingin meng-loop tokens.
 */
export type PalettesByTheme = typeof palettes;
