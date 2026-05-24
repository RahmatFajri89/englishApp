/**
 * Property 15: Configuration value validators.
 *
 * Memvalidasi properti universal pada validator konfigurasi di
 * `@/domain/validation/config`:
 *
 *   - `isValidApiKey`  → Req 14.1 (panjang 20–512, tanpa whitespace)
 *   - `isValidDailyTarget` → Req 13.1 (∈ {5,10,15,30})
 *   - `snapFontScale`  → Req 10.5 (snap ke {0.75,1,1.25,1.5,1.75,2}, NaN/∞ → 1)
 *
 * Lihat `design.md > Property 15: Configuration value validators`.
 *
 * **Validates: Requirements 10.5, 13.1, 14.1**
 */

import { describe, it, expect } from 'vitest';
import fc from 'fast-check';

import { CHEAP_NUM_RUNS, runProp } from './_arbitraries';
import {
  API_KEY_MAX_LEN,
  API_KEY_MIN_LEN,
  DAILY_TARGETS,
  FONT_SCALES,
  isValidApiKey,
  isValidDailyTarget,
  snapFontScale,
} from '@/domain/validation/config';

/* ------------------------------------------------------------------ */
/* Local arbitraries                                                  */
/* ------------------------------------------------------------------ */

/**
 * Karakter ASCII printable yang BUKAN whitespace (kode 33–126).
 * Cukup untuk uji domain API key — `\s` regex pada validator
 * mencakup spasi, tab, newline, CR, FF, dan whitespace Unicode.
 */
const NON_WHITESPACE_CHARS = (() => {
  const out: string[] = [];
  for (let code = 33; code <= 126; code++) out.push(String.fromCharCode(code));
  return out;
})();

/** Karakter whitespace eksplisit (subset yang dijamin di-match `\s`). */
const WHITESPACE_CHARS = [' ', '\t', '\n', '\r', '\f', '\v'] as const;

/** String dengan panjang `[min, max]` tanpa whitespace. */
function arbNonWhitespaceString(min: number, max: number): fc.Arbitrary<string> {
  return fc
    .array(fc.constantFrom(...NON_WHITESPACE_CHARS), {
      minLength: min,
      maxLength: max,
    })
    .map((chars) => chars.join(''));
}

/** Number yang dijamin BUKAN anggota `DAILY_TARGETS`. */
function arbNonDailyTarget(): fc.Arbitrary<number> {
  // Mix integer di luar set, non-integer, dan NaN/Infinity.
  return fc.oneof(
    fc.integer().filter((n) => !(DAILY_TARGETS as readonly number[]).includes(n)),
    fc
      .double({ noNaN: true, noDefaultInfinity: true })
      .filter((n) => !(DAILY_TARGETS as readonly number[]).includes(n)),
    fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
  );
}

/* ------------------------------------------------------------------ */
/* isValidApiKey                                                      */
/* ------------------------------------------------------------------ */

describe('isValidApiKey (Property 15 / Req 14.1)', () => {
  it('menerima string panjang 20..512 tanpa whitespace', () => {
    runProp(
      fc.property(
        arbNonWhitespaceString(API_KEY_MIN_LEN, API_KEY_MAX_LEN),
        (s) => isValidApiKey(s) === true,
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('menolak string lebih pendek dari batas minimum', () => {
    runProp(
      fc.property(
        // panjang 0..(MIN-1), karakter bebas (termasuk whitespace) — tetap invalid
        fc.string({ minLength: 0, maxLength: API_KEY_MIN_LEN - 1 }),
        (s) => isValidApiKey(s) === false,
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('menolak string lebih panjang dari batas maksimum', () => {
    runProp(
      fc.property(
        // panjang (MAX+1)..(MAX+50), tanpa whitespace agar satu-satunya
        // alasan penolakan adalah pelanggaran panjang.
        arbNonWhitespaceString(API_KEY_MAX_LEN + 1, API_KEY_MAX_LEN + 50),
        (s) => isValidApiKey(s) === false,
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('menolak string panjang valid yang mengandung whitespace', () => {
    // Bangun string panjang valid (20..512) yang setidaknya mengandung
    // satu karakter whitespace pada posisi acak.
    const arb = fc
      .tuple(
        fc.integer({ min: API_KEY_MIN_LEN, max: API_KEY_MAX_LEN }),
        fc.constantFrom(...WHITESPACE_CHARS),
      )
      .chain(([totalLen, ws]) =>
        fc
          .integer({ min: 0, max: totalLen - 1 })
          .chain((insertAt) =>
            fc
              .tuple(
                arbNonWhitespaceString(insertAt, insertAt),
                arbNonWhitespaceString(totalLen - insertAt - 1, totalLen - insertAt - 1),
              )
              .map(([prefix, suffix]) => prefix + ws + suffix),
          ),
      );

    runProp(
      fc.property(arb, (s) => {
        // Sanity: panjang masih dalam rentang valid sehingga penolakan murni
        // dipicu oleh whitespace, bukan panjang.
        expect(s.length).toBeGreaterThanOrEqual(API_KEY_MIN_LEN);
        expect(s.length).toBeLessThanOrEqual(API_KEY_MAX_LEN);
        return isValidApiKey(s) === false;
      }),
      CHEAP_NUM_RUNS,
    );
  });
});

/* ------------------------------------------------------------------ */
/* isValidDailyTarget                                                 */
/* ------------------------------------------------------------------ */

describe('isValidDailyTarget (Property 15 / Req 13.1)', () => {
  it('menerima setiap nilai pada DAILY_TARGETS', () => {
    for (const n of DAILY_TARGETS) {
      expect(isValidDailyTarget(n)).toBe(true);
    }
  });

  it('menolak number apa pun di luar DAILY_TARGETS (termasuk non-integer & NaN)', () => {
    runProp(
      fc.property(arbNonDailyTarget(), (n) => isValidDailyTarget(n) === false),
      CHEAP_NUM_RUNS,
    );
  });
});

/* ------------------------------------------------------------------ */
/* snapFontScale                                                      */
/* ------------------------------------------------------------------ */

describe('snapFontScale (Property 15 / Req 10.5)', () => {
  it('hasil selalu anggota FONT_SCALES untuk f finite', () => {
    runProp(
      fc.property(
        // Rentang lebar tetapi finite — uji ekstrapolasi jauh dari domain UI.
        fc.double({ min: -1_000, max: 1_000, noNaN: true, noDefaultInfinity: true }),
        (f) => (FONT_SCALES as readonly number[]).includes(snapFontScale(f)),
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('untuk f tepat sama dengan anggota FONT_SCALES, mengembalikan nilai itu', () => {
    for (const v of FONT_SCALES) {
      expect(snapFontScale(v)).toBe(v);
    }
  });

  it('meminimalkan jarak |f - candidate| dengan tie-break ke nilai lebih kecil', () => {
    runProp(
      fc.property(
        fc.double({ min: -1_000, max: 1_000, noNaN: true, noDefaultInfinity: true }),
        (f) => {
          const snapped = snapFontScale(f);
          const minDist = Math.min(
            ...FONT_SCALES.map((c) => Math.abs(f - c)),
          );
          // Hitung kandidat ekuidistan terkecil sebagai expected (tie-break
          // deterministik ke nilai paling kecil pada jarak minimum).
          const expected = FONT_SCALES.find(
            (c) => Math.abs(f - c) === minDist,
          )!;
          return snapped === expected;
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('NaN dan ±Infinity di-fallback ke 1', () => {
    expect(snapFontScale(Number.NaN)).toBe(1);
    expect(snapFontScale(Number.POSITIVE_INFINITY)).toBe(1);
    expect(snapFontScale(Number.NEGATIVE_INFINITY)).toBe(1);
  });
});
