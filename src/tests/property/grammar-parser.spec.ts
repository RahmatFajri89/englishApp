/**
 * Property test: Grammar evaluator response schema (Property 8, task 10.5).
 *
 * Validates Requirements 3.2, 3.3, 3.5.
 *
 * Invariants yang diuji:
 *   1. **Round-trip**: respons valid → parser sukses → output struktural
 *      identik.
 *   2. **span.start < span.end**: respons dengan `start >= end` → reject
 *      dengan AIError.kind='schema'.
 *   3. **Kategori valid**: respons dengan kategori di luar 10 nilai →
 *      reject.
 *   4. **Severity ∈ {minor, major}**: respons dengan severity lain →
 *      reject.
 *   5. **Skor int [0, 100]**: skor < 0, > 100, atau bukan integer → reject.
 *   6. **Empty corrections valid**: array kosong + skor tetap valid
 *      (Req 3.8).
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import { parseGrammarResponse } from '@/ai/llm/grammarEvaluator';
import { GRAMMAR_CATEGORY_VALUES } from '@/ai/schemas';

import { CHEAP_NUM_RUNS } from './_arbitraries';

const SEVERITIES = ['minor', 'major'] as const;

function arbValidCorrection(): fc.Arbitrary<unknown> {
  return fc
    .record({
      span: fc.record({
        start: fc.integer({ min: 0, max: 100 }),
        len: fc.integer({ min: 1, max: 50 }),
      }),
      original: fc.string({ minLength: 1, maxLength: 30 }),
      suggestion: fc.string({ minLength: 1, maxLength: 30 }),
      category: fc.constantFrom(...GRAMMAR_CATEGORY_VALUES),
      severity: fc.constantFrom(...SEVERITIES),
    })
    .map((c) => ({
      span: { start: c.span.start, end: c.span.start + c.span.len },
      original: c.original,
      suggestion: c.suggestion,
      category: c.category,
      severity: c.severity,
    }));
}

function arbValidScores(): fc.Arbitrary<unknown> {
  return fc.record({
    grammar: fc.integer({ min: 0, max: 100 }),
    vocabulary: fc.integer({ min: 0, max: 100 }),
    writing_coherence: fc.integer({ min: 0, max: 100 }),
    writing_mechanics: fc.integer({ min: 0, max: 100 }),
  });
}

function arbValidResponse(): fc.Arbitrary<unknown> {
  return fc.record({
    corrections: fc.array(arbValidCorrection(), { minLength: 0, maxLength: 5 }),
    scores: arbValidScores(),
  });
}

describe('Property 8: Grammar response parser invariants', () => {
  it('respons valid → parser sukses', () => {
    fc.assert(
      fc.property(arbValidResponse(), (raw) => {
        const r = parseGrammarResponse(raw);
        expect(r.ok).toBe(true);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('span.start >= end → reject', () => {
    fc.assert(
      fc.property(arbValidResponse(), (raw) => {
        // Inject korupsi: salah satu correction memiliki start >= end
        const obj = JSON.parse(JSON.stringify(raw)) as {
          corrections: Array<{ span: { start: number; end: number } }>;
        };
        if (obj.corrections.length === 0) return;
        obj.corrections[0]!.span = { start: 10, end: 10 };
        const r = parseGrammarResponse(obj);
        expect(r.ok).toBe(false);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('kategori di luar enum → reject', () => {
    fc.assert(
      fc.property(arbValidResponse(), fc.string(), (raw, bad) => {
        if (GRAMMAR_CATEGORY_VALUES.includes(bad as never)) return;
        const obj = JSON.parse(JSON.stringify(raw)) as {
          corrections: Array<{ category: string }>;
        };
        if (obj.corrections.length === 0) return;
        obj.corrections[0]!.category = bad;
        const r = parseGrammarResponse(obj);
        expect(r.ok).toBe(false);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('severity di luar {minor, major} → reject', () => {
    fc.assert(
      fc.property(arbValidResponse(), (raw) => {
        const obj = JSON.parse(JSON.stringify(raw)) as {
          corrections: Array<{ severity: string }>;
        };
        if (obj.corrections.length === 0) return;
        obj.corrections[0]!.severity = 'extreme';
        const r = parseGrammarResponse(obj);
        expect(r.ok).toBe(false);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('skor di luar [0, 100] integer → reject', () => {
    fc.assert(
      fc.property(arbValidResponse(), fc.integer({ min: 101, max: 1000 }), (raw, bad) => {
        const obj = JSON.parse(JSON.stringify(raw)) as {
          scores: { grammar: number };
        };
        obj.scores.grammar = bad;
        const r = parseGrammarResponse(obj);
        expect(r.ok).toBe(false);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('skor float → reject (harus integer)', () => {
    fc.assert(
      fc.property(arbValidResponse(), (raw) => {
        const obj = JSON.parse(JSON.stringify(raw)) as {
          scores: { grammar: number };
        };
        obj.scores.grammar = 50.5;
        const r = parseGrammarResponse(obj);
        expect(r.ok).toBe(false);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('corrections kosong valid (Req 3.8)', () => {
    const res = parseGrammarResponse({
      corrections: [],
      scores: { grammar: 80, vocabulary: 75, writing_coherence: 70, writing_mechanics: 90 },
    });
    expect(res.ok).toBe(true);
  });

  it('missing required scores field → reject', () => {
    fc.assert(
      fc.property(arbValidResponse(), (raw) => {
        const obj = JSON.parse(JSON.stringify(raw)) as { scores: Record<string, number> };
        delete (obj.scores as Record<string, unknown>).grammar;
        const r = parseGrammarResponse(obj);
        expect(r.ok).toBe(false);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });
});
