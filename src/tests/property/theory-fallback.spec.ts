/**
 * Property test: Theory fallback resolver (Property 9, task 10.7).
 *
 * Validates Requirements 4.1, 4.2, 4.4, 4.5.
 *
 * Invariants yang diuji:
 *   1. **Coverage**: setiap dari 10 `ErrorCategory` punya template yang
 *      mengembalikan `TheoryExplanation` valid.
 *   2. **idText length**: 50..200 kata (Req 4.4).
 *   3. **examples**: 1..3 entri, tiap kalimat ≤ 25 kata (Req 4.2).
 *   4. **isFallback === true** untuk semua hasil resolver (Req 4.5).
 *   5. **Deterministic**: panggilan kedua dengan input identik mengembalikan
 *      data identik selain `generatedAt` (yang sengaja berubah).
 *   6. **`generatedAt` valid ISO**: parse berhasil (`Date.parse` finite).
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  FALLBACK_CATEGORIES,
  resolveTheoryFallback,
} from '@/ai/llm/theoryFallbackResolver';
import { ERROR_CATEGORIES } from '@/domain/types';
import { countWords } from '@/domain/validation/text';

import { CHEAP_NUM_RUNS } from './_arbitraries';

const MAX_EXAMPLE_WORDS = 25;

function arbCategory() {
  return fc.constantFrom(...ERROR_CATEGORIES);
}

describe('Property 9: Theory fallback resolver invariants', () => {
  it('FALLBACK_CATEGORIES mencakup seluruh ERROR_CATEGORIES', () => {
    expect(new Set(FALLBACK_CATEGORIES)).toEqual(new Set(ERROR_CATEGORIES));
  });

  it('idText panjang 50..200 kata untuk seluruh kategori', () => {
    for (const cat of ERROR_CATEGORIES) {
      const explanation = resolveTheoryFallback(cat);
      const words = countWords(explanation.idText);
      expect(words, `kategori ${cat}: ${words} kata`).toBeGreaterThanOrEqual(50);
      expect(words, `kategori ${cat}: ${words} kata`).toBeLessThanOrEqual(200);
    }
  });

  it('examples 1..3 entri, tiap kalimat ≤ 25 kata', () => {
    for (const cat of ERROR_CATEGORIES) {
      const explanation = resolveTheoryFallback(cat);
      expect(explanation.examples.length).toBeGreaterThanOrEqual(1);
      expect(explanation.examples.length).toBeLessThanOrEqual(3);
      for (const ex of explanation.examples) {
        expect(countWords(ex.en), `EN: ${ex.en}`).toBeLessThanOrEqual(MAX_EXAMPLE_WORDS);
        expect(countWords(ex.id), `ID: ${ex.id}`).toBeLessThanOrEqual(MAX_EXAMPLE_WORDS);
      }
    }
  });

  it('isFallback === true untuk semua hasil', () => {
    fc.assert(
      fc.property(arbCategory(), (cat) => {
        const explanation = resolveTheoryFallback(cat);
        expect(explanation.isFallback).toBe(true);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('category field di output sama dengan input', () => {
    fc.assert(
      fc.property(arbCategory(), (cat) => {
        const explanation = resolveTheoryFallback(cat);
        expect(explanation.category).toBe(cat);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('determinisme idText/examples lintas panggilan', () => {
    fc.assert(
      fc.property(arbCategory(), (cat) => {
        const a = resolveTheoryFallback(cat);
        const b = resolveTheoryFallback(cat);
        expect(a.idText).toBe(b.idText);
        expect(a.examples).toEqual(b.examples);
        expect(a.enText).toBe(b.enText);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('generatedAt parseable sebagai ISO date', () => {
    fc.assert(
      fc.property(arbCategory(), (cat) => {
        const explanation = resolveTheoryFallback(cat);
        const t = Date.parse(explanation.generatedAt);
        expect(Number.isFinite(t)).toBe(true);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('explicit `now` override → generatedAt sesuai input', () => {
    const fixed = new Date('2025-06-15T12:00:00.000Z');
    for (const cat of ERROR_CATEGORIES) {
      const explanation = resolveTheoryFallback(cat, { now: () => fixed });
      expect(explanation.generatedAt).toBe(fixed.toISOString());
    }
  });
});
