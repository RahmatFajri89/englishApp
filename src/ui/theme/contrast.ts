/**
 * Helper rasio kontras WCAG 2.1 (task 12.2).
 *
 * Mendelegasikan perhitungan ke library `wcag-contrast` (sudah ada di
 * devDependencies). Threshold (Req 10.6 / Property 17):
 *  - Teks normal:  ≥ 4.5
 *  - Teks besar /
 *    komponen non-teks: ≥ 3.0
 *
 * Modul ini sengaja tidak mengetahui tema atau token tertentu —
 * konversi `(theme, token) → hex` ditangani via lookup ke `palettes`
 * sehingga validator dapat dipakai juga untuk pasangan ad-hoc (mis.
 * preview di Storybook).
 */

import { hex as wcagHex } from 'wcag-contrast';

import type { ColorToken, ThemeName } from './tokens';
import { palettes } from './tokens';

/** Threshold WCAG 2.1 AA untuk teks normal (≥ 4.5:1). */
export const WCAG_AA_NORMAL_THRESHOLD = 4.5;

/**
 * Threshold WCAG 2.1 AA untuk teks besar (≥ 18 pt atau ≥ 14 pt bold)
 * dan komponen non-teks (kriteria 1.4.11), keduanya ≥ 3.0:1.
 */
export const WCAG_AA_LARGE_THRESHOLD = 3.0;

/**
 * Hitung rasio kontras WCAG 2.1 antara dua warna hex.
 *
 * Wrapper tipis di sekitar `wcag-contrast`'s `hex()`; tujuan utamanya
 * adalah menyederhanakan import bagi konsumen dan memberi titik lokal
 * untuk swap library di masa depan tanpa men-touch call-site.
 *
 * @param fg Foreground (hex 3/4/6/8 karakter, dengan/atau tanpa `#`)
 * @param bg Background (hex 3/4/6/8 karakter)
 * @returns Rasio kontras dalam rentang `[1, 21]`.
 */
export function getContrastRatio(fg: string, bg: string): number {
  return wcagHex(fg, bg);
}

/**
 * `true` bila pasangan warna memenuhi WCAG AA untuk teks normal
 * (≥ 4.5:1). Setara dengan `getContrastRatio(fg, bg) >= 4.5`.
 */
export function isWCAG_AA_NormalText(fg: string, bg: string): boolean {
  return getContrastRatio(fg, bg) >= WCAG_AA_NORMAL_THRESHOLD;
}

/**
 * `true` bila pasangan warna memenuhi WCAG AA untuk teks besar atau
 * komponen non-teks (≥ 3:1). Setara dengan `>= 3`.
 */
export function isWCAG_AA_LargeText(fg: string, bg: string): boolean {
  return getContrastRatio(fg, bg) >= WCAG_AA_LARGE_THRESHOLD;
}

/** Hasil validasi sepasang token; menjelaskan rasio dan threshold dipakai. */
export interface ContrastValidation {
  /** `true` bila `ratio ≥ threshold`. */
  ok: boolean;
  /** Rasio terhitung (1..21). */
  ratio: number;
  /** Threshold yang dipakai (4.5 untuk normal, 3.0 untuk large). */
  threshold: number;
  /** Hex foreground konkret yang divalidasi (untuk pesan kesalahan). */
  fg: string;
  /** Hex background konkret. */
  bg: string;
}

/**
 * Validasi pasangan token pada tema tertentu terhadap threshold WCAG
 * yang sesuai `usage`.
 *
 * @param theme  Tema (`light` | `dark`).
 * @param fgTok  Token foreground (mis. `'textPrimary'`).
 * @param bgTok  Token background (mis. `'surface'`).
 * @param usage  `'normal'` (default, ≥4.5) atau `'large'` (≥3.0).
 *
 * @throws Error bila token tidak terdaftar di palet tema (defensive,
 *         seharusnya tidak pernah tercapai di TypeScript tetapi melindungi
 *         dari penggunaan dari JS murni / tes).
 */
export function validatePalettePair(
  theme: ThemeName,
  fgTok: ColorToken,
  bgTok: ColorToken,
  usage: 'normal' | 'large' = 'normal',
): ContrastValidation {
  const palette = palettes[theme];
  const fg = palette[fgTok];
  const bg = palette[bgTok];
  if (typeof fg !== 'string' || typeof bg !== 'string') {
    throw new Error(
      `Unknown token in theme "${theme}": fg="${String(fgTok)}", bg="${String(bgTok)}"`,
    );
  }
  const ratio = getContrastRatio(fg, bg);
  const threshold =
    usage === 'normal' ? WCAG_AA_NORMAL_THRESHOLD : WCAG_AA_LARGE_THRESHOLD;
  return {
    ok: ratio >= threshold,
    ratio,
    threshold,
    fg,
    bg,
  };
}
