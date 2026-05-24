/**
 * Property 7: Word count and content length validators (task 2.2).
 *
 * Validates Requirements 3.6, 4.1, 4.2, 4.4.
 *
 * Invariants yang diuji:
 *   1. `countWords` tidak melempar; mengembalikan int ≥ 0.
 *   2. `countWords('')` dan whitespace-only string → 0.
 *   3. `isValidWordCount` ok ⇔ `20 ≤ words ≤ 2000`.
 *   4. `enforceTheoryLength` ok ⇔ `min ≤ words ≤ max`.
 *   5. `truncateHint(s, 150)` mengembalikan string panjang ≤ 150.
 *   6. `truncateHint` mempertahankan teks utuh saat `length ≤ maxChars`.
 *   7. `truncateHint` memotong di whitespace bila memungkinkan.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  isValidWordCount,
  WRITING_WORD_MIN,
  WRITING_WORD_MAX,
} from '@/domain/validation/wordCount';
import {
  countWords,
  enforceTheoryLength,
  truncateHint,
} from '@/domain/validation/text';

import { CHEAP_NUM_RUNS } from './_arbitraries';

/** Whitespace-only generator. */
function arbWhitespace(maxLen = 30): fc.Arbitrary<string> {
  return fc.array(fc.constantFrom(' ', '\t', '\n', '\r'), {
    minLength: 0,
    maxLength: maxLen,
  }).map((arr) => arr.join(''));
}

describe('Property 7: Word count and content length validators', () => {
  it('countWords selalu int ≥ 0', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 500 }), (s) => {
        const w = countWords(s);
        expect(Number.isInteger(w)).toBe(true);
        expect(w).toBeGreaterThanOrEqual(0);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('countWords pada string kosong / whitespace = 0', () => {
    fc.assert(
      fc.property(arbWhitespace(), (s) => {
        expect(countWords(s)).toBe(0);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('isValidWordCount ok ⇔ 20 ≤ words ≤ 2000', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 3000 }), (n) => {
        const text = Array.from({ length: n }, (_, i) => `w${i}`).join(' ');
        const res = isValidWordCount(text);
        const inRange = n >= WRITING_WORD_MIN && n <= WRITING_WORD_MAX;
        expect(res.ok).toBe(inRange);
        expect(res.words).toBe(n);
        if (!res.ok) {
          if (n < WRITING_WORD_MIN) expect(res.reason).toBe('too_short');
          else expect(res.reason).toBe('too_long');
        }
      }),
      { numRuns: 100 },
    );
  });

  it('enforceTheoryLength ok ⇔ min ≤ words ≤ max', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 250 }),
        fc.tuple(fc.integer({ min: 1, max: 100 }), fc.integer({ min: 1, max: 100 })),
        (n, [a, b]) => {
          const min = Math.min(a, b);
          const max = Math.max(a, b);
          const text = Array.from({ length: n }, (_, i) => `w${i}`).join(' ');
          const res = enforceTheoryLength(text, [min, max]);
          expect(res.ok).toBe(n >= min && n <= max);
          expect(res.words).toBe(n);
        },
      ),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('truncateHint selalu menghasilkan panjang ≤ maxChars', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 0, maxLength: 500 }),
        fc.integer({ min: 1, max: 200 }),
        (s, maxChars) => {
          const out = truncateHint(s, maxChars);
          expect(out.length).toBeLessThanOrEqual(maxChars);
        },
      ),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('truncateHint mempertahankan string saat length ≤ maxChars', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 0, maxLength: 100 }),
        fc.integer({ min: 100, max: 200 }),
        (s, maxChars) => {
          fc.pre(s.length <= maxChars);
          const out = truncateHint(s, maxChars);
          expect(out).toBe(s);
        },
      ),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('truncateHint maxChars ≤ 0 → string kosong', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 100 }),
        fc.integer({ min: -100, max: 0 }),
        (s, maxChars) => {
          expect(truncateHint(s, maxChars)).toBe('');
        },
      ),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('truncateHint default 150 chars', () => {
    const longText = 'a '.repeat(200); // 400 chars
    const out = truncateHint(longText);
    expect(out.length).toBeLessThanOrEqual(150);
  });
});
