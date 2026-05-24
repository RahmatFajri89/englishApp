/**
 * Unit test helper kontras WCAG dan validator palet (task 12.2).
 *
 * Memvalidasi:
 *   1. Wrapper `getContrastRatio` mengembalikan nilai yang sama dengan
 *      `wcag-contrast` (kasus referensi: hitam vs putih = 21).
 *   2. `isWCAG_AA_NormalText` / `isWCAG_AA_LargeText` benar di sekitar
 *      threshold 4.5 dan 3.0 (boundary dan luar boundary).
 *   3. `validatePalettePair` melaporkan rasio + threshold yang konsisten.
 *   4. SETIAP pasangan di `designPairs` lulus pada KEDUA tema (light dan
 *      dark) — ini adalah jaminan eksplisit Req 10.6 dalam bentuk unit
 *      test yang fail-fast, melengkapi Property 17 di task 12.3.
 */

import { describe, it, expect } from 'vitest';
import { hex as wcagHex } from 'wcag-contrast';

import {
  COLOR_TOKENS,
  THEMES,
  designPairs,
  palettes,
  type ColorToken,
} from './tokens';
import {
  getContrastRatio,
  isWCAG_AA_LargeText,
  isWCAG_AA_NormalText,
  validatePalettePair,
  WCAG_AA_LARGE_THRESHOLD,
  WCAG_AA_NORMAL_THRESHOLD,
} from './contrast';

describe('contrast helpers', () => {
  it('getContrastRatio — black vs white returns 21', () => {
    // Referensi WCAG (kontras maksimum).
    expect(getContrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
  });

  it('getContrastRatio — same color returns 1', () => {
    // Kontras minimum.
    expect(getContrastRatio('#777777', '#777777')).toBeCloseTo(1, 5);
  });

  it('getContrastRatio — mengikuti library wcag-contrast', () => {
    // Sanity: wrapper tidak menambahkan transformasi.
    const fg = '#1d4ed8';
    const bg = '#ffffff';
    expect(getContrastRatio(fg, bg)).toBe(wcagHex(fg, bg));
  });

  it('isWCAG_AA_NormalText — true untuk pasangan jelas (#000/#fff), false untuk pasangan kontras rendah', () => {
    expect(isWCAG_AA_NormalText('#000000', '#ffffff')).toBe(true);
    // dua abu-abu yang dekat → rasio < 4.5.
    expect(isWCAG_AA_NormalText('#777777', '#888888')).toBe(false);
  });

  it('isWCAG_AA_LargeText — threshold 3:1', () => {
    // Pasangan yang lulus 4.5 otomatis lulus 3.
    expect(isWCAG_AA_LargeText('#000000', '#ffffff')).toBe(true);
    // Konstanta threshold konsisten.
    expect(WCAG_AA_LARGE_THRESHOLD).toBeLessThan(WCAG_AA_NORMAL_THRESHOLD);
  });
});

describe('validatePalettePair', () => {
  it('mengembalikan ratio dan threshold yang sesuai usage normal', () => {
    const r = validatePalettePair('light', 'textPrimary', 'background', 'normal');
    expect(r.threshold).toBe(WCAG_AA_NORMAL_THRESHOLD);
    expect(r.ratio).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_THRESHOLD);
    expect(r.ok).toBe(true);
    expect(r.fg).toBe(palettes.light.textPrimary);
    expect(r.bg).toBe(palettes.light.background);
  });

  it('mengembalikan threshold large saat usage="large"', () => {
    const r = validatePalettePair('light', 'focusRing', 'background', 'large');
    expect(r.threshold).toBe(WCAG_AA_LARGE_THRESHOLD);
    expect(r.ok).toBe(true);
  });

  it('default usage adalah normal saat parameter dihilangkan', () => {
    const r = validatePalettePair('light', 'textPrimary', 'background');
    expect(r.threshold).toBe(WCAG_AA_NORMAL_THRESHOLD);
  });

  it('throw untuk token yang tidak ada di palet (defensive guard)', () => {
    expect(() =>
      validatePalettePair('light', 'doesNotExist' as unknown as ColorToken, 'background'),
    ).toThrow();
  });
});

describe('palette structural integrity', () => {
  it('semua tema mendefinisikan setiap COLOR_TOKEN sebagai hex string', () => {
    // Hex 6 char (#RRGGBB) — kita konsisten di tokens.ts.
    const hex6 = /^#[0-9a-fA-F]{6}$/;
    for (const theme of THEMES) {
      const palette = palettes[theme];
      for (const token of COLOR_TOKENS) {
        expect(palette[token], `${theme}.${token}`).toMatch(hex6);
      }
    }
  });
});

describe('every design pair passes WCAG AA in both themes (Req 10.6)', () => {
  // Generator nama test dinamis; setiap pasangan di kedua tema mendapat
  // satu kasus eksplisit supaya output mudah di-debug saat ada palette
  // change yang merusak kontras.
  for (const theme of THEMES) {
    for (const pair of designPairs) {
      const expectedThreshold =
        pair.usage === 'normal'
          ? WCAG_AA_NORMAL_THRESHOLD
          : WCAG_AA_LARGE_THRESHOLD;
      const label = `[${theme}] ${pair.fg} on ${pair.bg} (${pair.usage}) ≥ ${expectedThreshold}:1`;
      it(label, () => {
        const result = validatePalettePair(theme, pair.fg, pair.bg, pair.usage);
        if (!result.ok) {
          // Pesan kaya supaya regresi mudah didiagnose.
          throw new Error(
            `WCAG AA fail in theme "${theme}": ${pair.fg} (${result.fg}) on ` +
              `${pair.bg} (${result.bg}) — ratio=${result.ratio.toFixed(2)} ` +
              `< ${expectedThreshold}`,
          );
        }
        expect(result.ok).toBe(true);
        expect(result.threshold).toBe(expectedThreshold);
      });
    }
  }
});
