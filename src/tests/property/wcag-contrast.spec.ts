/**
 * @file Property 17: WCAG contrast in palette.
 *
 * Feature: personalized-english-learning-app, Property 17: WCAG contrast in palette
 *
 * **Validates: Requirements 10.6**
 *
 * Memvalidasi properti universal palet warna di `@/ui/theme`:
 *
 *   For any pasangan token `(fg, bg)` yang dideklarasikan dalam
 *   `designPairs` dan tema `t ∈ THEMES`, rasio kontras WCAG 2.1 AA pada
 *   palet `palettes[t]` SHALL ≥ 4.5 untuk teks normal (`usage: 'normal'`)
 *   dan ≥ 3.0 untuk teks besar / komponen non-teks (`usage: 'large'`).
 *
 * Strategi test:
 *
 *   1. Gunakan `fc.constantFrom` di atas dua sumber yang sudah finite
 *      (THEMES dan designPairs). Walaupun ruang sampelnya kecil
 *      (≈ 2 × 22), penggunaan fast-check berperan sebagai dokumentasi
 *      Property 17 yang dapat dijalankan dengan default 100 iterasi
 *      (lihat `_arbitraries.ts > DEFAULT_NUM_RUNS`) sesuai mandat
 *      Testing Strategy di design.md.
 *   2. Tambahan pengecekan eksaustif via `it.each` agar setiap pasangan
 *      pasti diuji minimal sekali pada setiap tema — penting karena
 *      sampling acak fast-check dengan domain kecil masih bisa miss.
 *   3. Pengecekan struktural (palet meliputi seluruh `COLOR_TOKENS`,
 *      threshold konstan tepat, fg ≠ bg pada semua designPairs) untuk
 *      menangkap kesalahan deklarasi token sebelum menjalankan rasio.
 *
 * Hubungan ke modul lain:
 *
 *   - `palettes`, `designPairs`, `THEMES`, `COLOR_TOKENS` berasal dari
 *     `@/ui/theme/tokens` (task 12.2).
 *   - `validatePalettePair`, `WCAG_AA_NORMAL_THRESHOLD`,
 *     `WCAG_AA_LARGE_THRESHOLD` berasal dari `@/ui/theme/contrast`
 *     (task 12.2). Helper `validatePalettePair` adalah single source
 *     of truth untuk lookup `(theme, token) → hex` plus rasio.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  COLOR_TOKENS,
  THEMES,
  WCAG_AA_LARGE_THRESHOLD,
  WCAG_AA_NORMAL_THRESHOLD,
  designPairs,
  getContrastRatio,
  palettes,
  validatePalettePair,
  type ContrastUsage,
  type DesignPair,
  type ThemeName,
} from '@/ui/theme';

import { runProp } from './_arbitraries';

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

/** Ambil threshold WCAG sesuai usage. */
function thresholdFor(usage: ContrastUsage): number {
  return usage === 'normal'
    ? WCAG_AA_NORMAL_THRESHOLD
    : WCAG_AA_LARGE_THRESHOLD;
}

/** Format human-readable untuk pesan kegagalan property test. */
function formatPair(theme: ThemeName, p: DesignPair): string {
  return `[${theme}] ${p.fg} on ${p.bg} (${p.usage})`;
}

/* ------------------------------------------------------------------ */
/* Sanity checks atas konstanta palet                                 */
/* ------------------------------------------------------------------ */

describe('Property 17 setup: palette metadata invariants', () => {
  it('threshold konstan sesuai WCAG 2.1 AA', () => {
    // Documented thresholds (Req 10.6, design Section 1.3 + Property 17).
    expect(WCAG_AA_NORMAL_THRESHOLD).toBe(4.5);
    expect(WCAG_AA_LARGE_THRESHOLD).toBe(3.0);
  });

  it('THEMES tidak kosong dan tidak duplikat', () => {
    expect(THEMES.length).toBeGreaterThan(0);
    expect(new Set(THEMES).size).toBe(THEMES.length);
  });

  it('designPairs tidak kosong, fg ≠ bg, dan token-nya valid', () => {
    expect(designPairs.length).toBeGreaterThan(0);
    for (const p of designPairs) {
      expect(p.fg, `designPair fg "${p.fg}" must differ from bg`).not.toBe(p.bg);
      expect(COLOR_TOKENS, `unknown fg token "${p.fg}"`).toContain(p.fg);
      expect(COLOR_TOKENS, `unknown bg token "${p.bg}"`).toContain(p.bg);
      expect(['normal', 'large']).toContain(p.usage);
    }
  });

  it('setiap tema mendeklarasikan semua COLOR_TOKENS sebagai hex', () => {
    for (const theme of THEMES) {
      const palette = palettes[theme];
      for (const tok of COLOR_TOKENS) {
        const v = palette[tok];
        expect(typeof v, `[${theme}] token "${tok}" must be a string`).toBe(
          'string',
        );
        // Sangat longgar — hanya memastikan terlihat seperti hex agar
        // wcag-contrast tidak mengeluarkan NaN. Format penuh diuji oleh
        // unit test `contrast.test.ts` (task 12.2).
        expect(v, `[${theme}] token "${tok}" must look like hex`).toMatch(
          /^#?[0-9a-fA-F]{3,8}$/,
        );
      }
    }
  });
});

/* ------------------------------------------------------------------ */
/* Property 17 — fast-check                                           */
/* ------------------------------------------------------------------ */

describe('Property 17: WCAG contrast in palette', () => {
  it('untuk semua (theme, designPair), rasio ≥ threshold sesuai usage', () => {
    runProp(
      fc.property(
        fc.constantFrom(...THEMES),
        fc.constantFrom(...designPairs),
        (theme, pair) => {
          const v = validatePalettePair(theme, pair.fg, pair.bg, pair.usage);
          // Pesan kegagalan menyertakan konteks (tema, token, rasio,
          // threshold) sehingga regression palet langsung dapat dilacak.
          expect(
            v.ok,
            `WCAG ${pair.usage} threshold not met for ${formatPair(
              theme,
              pair,
            )}: ratio=${v.ratio.toFixed(3)} < ${v.threshold} ` +
              `(fg=${v.fg}, bg=${v.bg})`,
          ).toBe(true);
          // Sanity: ratio finite di rentang valid [1, 21].
          expect(Number.isFinite(v.ratio)).toBe(true);
          expect(v.ratio).toBeGreaterThanOrEqual(1);
          expect(v.ratio).toBeLessThanOrEqual(21);
          // Threshold pada hasil sesuai usage yang diminta.
          expect(v.threshold).toBe(thresholdFor(pair.usage));
        },
      ),
    );
  });

  it('rasio kontras simetris terhadap pertukaran fg/bg', () => {
    // Sifat WCAG 2.1: rasio kontras simetris (max+0.05 / min+0.05). Ini
    // lemah tetapi penting untuk memastikan helper konsisten dan tidak
    // tergantung urutan argumen — dipakai banyak komponen UI yang
    // menukar peran fg/bg (mis. ikon vs latar tombol).
    runProp(
      fc.property(
        fc.constantFrom(...THEMES),
        fc.constantFrom(...designPairs),
        (theme, pair) => {
          const palette = palettes[theme];
          const a = getContrastRatio(palette[pair.fg], palette[pair.bg]);
          const b = getContrastRatio(palette[pair.bg], palette[pair.fg]);
          // Toleransi numerik kecil (library mengembalikan double).
          expect(Math.abs(a - b)).toBeLessThan(1e-9);
        },
      ),
    );
  });
});

/* ------------------------------------------------------------------ */
/* Eksaustif lewat it.each (komplemen fast-check)                     */
/* ------------------------------------------------------------------ */

// Ruang sampel `THEMES × designPairs` finite kecil; iterasi penuh
// menjamin tiap pasangan diuji minimal sekali pada tiap tema, sekaligus
// memberi nama test yang informatif di reporter (gagal langsung
// menunjukkan tema+token tanpa perlu shrinking fast-check).
const exhaustiveCases = THEMES.flatMap((theme) =>
  designPairs.map((p) => ({ theme, pair: p })),
);

describe('Property 17 (exhaustive): every (theme, pair) meets threshold', () => {
  it.each(exhaustiveCases)(
    '$theme — $pair.fg on $pair.bg ($pair.usage) ≥ threshold',
    ({ theme, pair }) => {
      const v = validatePalettePair(theme, pair.fg, pair.bg, pair.usage);
      expect(v.ok, `${formatPair(theme, pair)}: ratio=${v.ratio.toFixed(3)}`)
        .toBe(true);
      expect(v.ratio).toBeGreaterThanOrEqual(thresholdFor(pair.usage));
    },
  );
});
