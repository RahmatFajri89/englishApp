/**
 * Unit tests untuk Theory Fallback Resolver (task 10.6).
 *
 * Validates Requirements 4.5, 4.7.
 *
 * Cakupan (mengikuti Property 9 dari design.md > Section 7):
 *   1. Untuk setiap dari 10 `ErrorCategory`, resolver mengembalikan
 *      `TheoryExplanation` dengan:
 *        - `category` sama persis dengan input.
 *        - `idText` panjang kata ∈ [50, 200].
 *        - `examples.length` ∈ [1, 3].
 *        - Setiap kalimat `en` dan `id` ≤ 25 kata.
 *        - `isFallback === true`.
 *        - `generatedAt` valid ISODate.
 *   2. Stempel waktu deterministik via `now` injection.
 *   3. Hasil bersifat snapshot-stabil — pemanggilan berulang
 *      menghasilkan teks yang sama (selain `generatedAt`).
 */

import { describe, expect, it } from 'vitest';

import {
  FALLBACK_CATEGORIES,
  resolveTheoryFallback,
} from './theoryFallbackResolver';
import { ERROR_CATEGORIES } from '@/domain/types';
import { countWords } from '@/domain/validation/text';

/* ------------------------------------------------------------------ */
/* Property 9 coverage                                                 */
/* ------------------------------------------------------------------ */

describe('resolveTheoryFallback (Property 9)', () => {
  it('covers all 10 ErrorCategory values', () => {
    expect(new Set(FALLBACK_CATEGORIES)).toEqual(new Set(ERROR_CATEGORIES));
    expect(FALLBACK_CATEGORIES).toHaveLength(10);
  });

  it.each(ERROR_CATEGORIES)(
    'returns a valid fallback TheoryExplanation for category=%s',
    (category) => {
      const explanation = resolveTheoryFallback(category);

      expect(explanation.category).toBe(category);
      expect(explanation.isFallback).toBe(true);

      // idText: 50..200 kata (Req 4.4).
      const idWords = countWords(explanation.idText);
      expect(idWords).toBeGreaterThanOrEqual(50);
      expect(idWords).toBeLessThanOrEqual(200);

      // examples: 1..3 entri, tiap kalimat ≤25 kata (Req 4.2).
      expect(explanation.examples.length).toBeGreaterThanOrEqual(1);
      expect(explanation.examples.length).toBeLessThanOrEqual(3);
      for (const ex of explanation.examples) {
        expect(typeof ex.en).toBe('string');
        expect(typeof ex.id).toBe('string');
        expect(ex.en.length).toBeGreaterThan(0);
        expect(ex.id.length).toBeGreaterThan(0);
        expect(countWords(ex.en)).toBeLessThanOrEqual(25);
        expect(countWords(ex.id)).toBeLessThanOrEqual(25);
      }

      // generatedAt: ISO 8601.
      expect(typeof explanation.generatedAt).toBe('string');
      expect(Number.isFinite(Date.parse(explanation.generatedAt))).toBe(true);
    },
  );
});

/* ------------------------------------------------------------------ */
/* Determinism + injection                                             */
/* ------------------------------------------------------------------ */

describe('resolveTheoryFallback determinism', () => {
  it('uses injected `now` for generatedAt', () => {
    const fixed = new Date('2025-03-15T10:00:00.000Z');
    const explanation = resolveTheoryFallback('tense', { now: () => fixed });
    expect(explanation.generatedAt).toBe('2025-03-15T10:00:00.000Z');
  });

  it('produces stable text across repeated calls (idText + examples)', () => {
    const a = resolveTheoryFallback('article', {
      now: () => new Date('2025-01-01T00:00:00.000Z'),
    });
    const b = resolveTheoryFallback('article', {
      now: () => new Date('2025-06-01T00:00:00.000Z'),
    });

    expect(b.idText).toBe(a.idText);
    expect(b.examples).toEqual(a.examples);
    expect(b.category).toBe(a.category);
    expect(b.isFallback).toBe(true);
    // generatedAt boleh berbeda karena injeksi waktu berbeda.
    expect(b.generatedAt).not.toBe(a.generatedAt);
  });

  it('returns a defensive copy of examples (mutating result does not leak)', () => {
    const first = resolveTheoryFallback('preposition');
    const original = first.examples[0]!.en;

    first.examples[0]!.en = 'mutated';
    const second = resolveTheoryFallback('preposition');

    expect(second.examples[0]!.en).toBe(original);
  });
});
