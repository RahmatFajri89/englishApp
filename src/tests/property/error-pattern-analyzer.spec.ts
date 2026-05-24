/**
 * Property tests: Error pattern analyzer (`domain/analytics/errorPattern`).
 *
 * Validates invariants untuk P1.3 (Error Pattern Analysis).
 *
 * Invariants yang diuji:
 *   1. **totalCurrent = sum of all rows.count**.
 *   2. **totalPrevious = sum of all rows.previousCount**.
 *   3. **Sorted DESC by count** dengan tiebreaker canonical category order.
 *   4. **Filtering**: hanya rows dengan count > 0 OR previousCount > 0.
 *   5. **Percentage bounded** [0, 100].
 *   6. **Sum of percentages ≈ 100** (allow rounding error) ketika totalCurrent > 0.
 *   7. **delta = count - previousCount** (exact).
 *   8. **Severity classification**:
 *        - percentage ≥ 25 → 'high'
 *        - 10 ≤ percentage < 25 → 'medium'
 *        - percentage < 10 → 'low'
 *   9. **topThree.length ≤ 3**.
 *  10. **All category values ∈ ERROR_CATEGORIES**.
 *  11. **Empty input → totalCurrent = 0, rows = []**.
 *  12. **Determinisme**: panggilan kedua identik.
 *  13. **No throw** untuk input apa pun.
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  analyzeErrorPatterns,
  type ErrorPatternInput,
} from '@/domain/analytics/errorPattern';
import {
  ERROR_CATEGORIES,
  type ErrorCategory,
} from '@/domain/types';
import type { Attempt, Correction } from '@/domain/entities';

import {
  CHEAP_NUM_RUNS,
  arbErrorCategory,
  runProp,
} from './_arbitraries';

/* ---------------------------------------------------------------- */
/* Lokal arbitraries — minimal Attempt yang punya corrections        */
/* ---------------------------------------------------------------- */

/** Correction minimal valid (span 0..n, original/suggestion non-empty). */
function arbMinCorrection(): fc.Arbitrary<Correction> {
  return fc
    .record({
      start: fc.integer({ min: 0, max: 100 }),
      len: fc.integer({ min: 1, max: 20 }),
      original: fc.string({ minLength: 1, maxLength: 20 }),
      suggestion: fc.string({ minLength: 1, maxLength: 20 }),
      category: arbErrorCategory(),
      severity: fc.constantFrom('minor' as const, 'major' as const),
    })
    .map<Correction>((r) => ({
      span: { start: r.start, end: r.start + r.len },
      original: r.original,
      suggestion: r.suggestion,
      category: r.category,
      severity: r.severity,
    }));
}

/** Attempt minimal — corrections-focused. */
function arbAttemptWithCorrections(): fc.Arbitrary<Attempt> {
  return fc
    .record({
      id: fc.uuid(),
      exerciseId: fc.uuid(),
      corrections: fc.array(arbMinCorrection(), { minLength: 0, maxLength: 8 }),
    })
    .map<Attempt>((r) => ({
      id: r.id,
      exerciseId: r.exerciseId,
      status: 'completed',
      startedAt: '2025-06-15T10:00:00.000Z',
      completedAt: '2025-06-15T10:10:00.000Z',
      corrections: r.corrections,
      scores: {},
      hasAudio: false,
    }));
}

function arbAttempts(maxLen = 8): fc.Arbitrary<Attempt[]> {
  return fc.array(arbAttemptWithCorrections(), { minLength: 0, maxLength: maxLen });
}

/* ---------------------------------------------------------------- */
/* Helper: count corrections per category from raw attempts          */
/* ---------------------------------------------------------------- */

function countByCategoryFromAttempts(
  attempts: readonly Attempt[],
): Record<ErrorCategory, number> {
  const out = {} as Record<ErrorCategory, number>;
  for (const cat of ERROR_CATEGORIES) out[cat] = 0;
  for (const a of attempts) {
    if (!a.corrections) continue;
    for (const c of a.corrections) {
      out[c.category] += 1;
    }
  }
  return out;
}

function sumCorrections(attempts: readonly Attempt[]): number {
  let sum = 0;
  for (const a of attempts) {
    if (a.corrections) sum += a.corrections.length;
  }
  return sum;
}

/* ---------------------------------------------------------------- */
/* Tests                                                              */
/* ---------------------------------------------------------------- */

describe('analyzeErrorPatterns — invariants', () => {
  it('totalCurrent = jumlah seluruh corrections di attempts current', () => {
    runProp(
      fc.property(arbAttempts(), (current) => {
        const result = analyzeErrorPatterns({ current });
        expect(result.totalCurrent).toBe(sumCorrections(current));
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('totalPrevious = jumlah seluruh corrections di attempts previous', () => {
    runProp(
      fc.property(arbAttempts(), arbAttempts(), (current, previous) => {
        const result = analyzeErrorPatterns({ current, previous });
        expect(result.totalPrevious).toBe(sumCorrections(previous));
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('rows terurut DESC by count; tie → canonical ERROR_CATEGORIES order', () => {
    runProp(
      fc.property(arbAttempts(), arbAttempts(), (current, previous) => {
        const result = analyzeErrorPatterns({ current, previous });
        for (let i = 1; i < result.rows.length; i++) {
          const prev = result.rows[i - 1]!;
          const cur = result.rows[i]!;
          if (prev.count === cur.count) {
            // Tiebreaker: canonical index lebih kecil dulu.
            expect(
              ERROR_CATEGORIES.indexOf(prev.category),
            ).toBeLessThan(ERROR_CATEGORIES.indexOf(cur.category));
          } else {
            expect(prev.count).toBeGreaterThanOrEqual(cur.count);
          }
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('filtering: hanya rows dengan count > 0 atau previousCount > 0', () => {
    runProp(
      fc.property(arbAttempts(), arbAttempts(), (current, previous) => {
        const result = analyzeErrorPatterns({ current, previous });
        for (const row of result.rows) {
          expect(row.count + row.previousCount).toBeGreaterThan(0);
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('percentage tiap row ∈ [0, 100]', () => {
    runProp(
      fc.property(arbAttempts(), (current) => {
        const result = analyzeErrorPatterns({ current });
        for (const row of result.rows) {
          expect(row.percentage).toBeGreaterThanOrEqual(0);
          expect(row.percentage).toBeLessThanOrEqual(100);
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('sum of percentage ≈ 100 ketika totalCurrent > 0 (toleransi rounding)', () => {
    runProp(
      fc.property(arbAttempts(), (current) => {
        const result = analyzeErrorPatterns({ current });
        if (result.totalCurrent === 0) {
          // All percentages should be 0.
          for (const r of result.rows) expect(r.percentage).toBe(0);
          return;
        }
        const sum = result.rows.reduce((acc, r) => acc + r.percentage, 0);
        // Rounding error toleransi ±0.5 (10 kategori × max 0.05 rounding).
        expect(sum).toBeGreaterThan(99);
        expect(sum).toBeLessThan(101);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('delta = count - previousCount (exact)', () => {
    runProp(
      fc.property(arbAttempts(), arbAttempts(), (current, previous) => {
        const result = analyzeErrorPatterns({ current, previous });
        for (const row of result.rows) {
          expect(row.delta).toBe(row.count - row.previousCount);
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('count per kategori cocok dengan re-aggregation manual', () => {
    runProp(
      fc.property(arbAttempts(), arbAttempts(), (current, previous) => {
        const result = analyzeErrorPatterns({ current, previous });
        const expectedCurrent = countByCategoryFromAttempts(current);
        const expectedPrevious = countByCategoryFromAttempts(previous);
        for (const row of result.rows) {
          expect(row.count).toBe(expectedCurrent[row.category]);
          expect(row.previousCount).toBe(expectedPrevious[row.category]);
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('severity classification konsisten dengan percentage', () => {
    runProp(
      fc.property(arbAttempts(), (current) => {
        const result = analyzeErrorPatterns({ current });
        for (const row of result.rows) {
          if (row.percentage >= 25) {
            expect(row.severity).toBe('high');
          } else if (row.percentage >= 10) {
            expect(row.severity).toBe('medium');
          } else {
            expect(row.severity).toBe('low');
          }
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('topThree.length = min(3, rows.length)', () => {
    runProp(
      fc.property(arbAttempts(), arbAttempts(), (current, previous) => {
        const result = analyzeErrorPatterns({ current, previous });
        expect(result.topThree.length).toBe(Math.min(3, result.rows.length));
        // topThree adalah 3 baris pertama.
        expect(result.topThree).toEqual(result.rows.slice(0, 3));
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('semua category values ∈ ERROR_CATEGORIES', () => {
    runProp(
      fc.property(arbAttempts(), arbAttempts(), (current, previous) => {
        const result = analyzeErrorPatterns({ current, previous });
        for (const row of result.rows) {
          expect(ERROR_CATEGORIES).toContain(row.category);
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('empty current → totalCurrent=0 dan tidak ada percentage > 0', () => {
    runProp(
      fc.property(arbAttempts(), (previous) => {
        const result = analyzeErrorPatterns({ current: [], previous });
        expect(result.totalCurrent).toBe(0);
        for (const row of result.rows) {
          expect(row.count).toBe(0);
          expect(row.percentage).toBe(0);
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('empty input dua-duanya → rows kosong, topThree kosong', () => {
    const result = analyzeErrorPatterns({ current: [], previous: [] });
    expect(result.totalCurrent).toBe(0);
    expect(result.totalPrevious).toBe(0);
    expect(result.rows).toEqual([]);
    expect(result.topThree).toEqual([]);
  });

  it('label & description non-empty per row', () => {
    runProp(
      fc.property(arbAttempts(), (current) => {
        const result = analyzeErrorPatterns({ current });
        for (const row of result.rows) {
          expect(row.label.length).toBeGreaterThan(0);
          expect(row.description.length).toBeGreaterThan(0);
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('deterministik: panggilan kedua identik untuk input sama', () => {
    runProp(
      fc.property(arbAttempts(), arbAttempts(), (current, previous) => {
        const input: ErrorPatternInput = { current, previous };
        const a = analyzeErrorPatterns(input);
        const b = analyzeErrorPatterns(input);
        expect(a).toEqual(b);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('attempts tanpa corrections diabaikan (speaking attempts)', () => {
    const speakingAttempt: Attempt = {
      id: 'a1',
      exerciseId: 'ex1',
      status: 'completed',
      startedAt: '2025-06-15T00:00:00.000Z',
      completedAt: '2025-06-15T00:05:00.000Z',
      hasAudio: false,
      transcription: 'hello world',
      // corrections sengaja undefined (bukan writing).
    };
    const result = analyzeErrorPatterns({ current: [speakingAttempt] });
    expect(result.totalCurrent).toBe(0);
    expect(result.rows).toEqual([]);
  });

  it('tidak melempar untuk semua input', () => {
    runProp(
      fc.property(arbAttempts(20), arbAttempts(20), (current, previous) => {
        expect(() => analyzeErrorPatterns({ current, previous })).not.toThrow();
      }),
      CHEAP_NUM_RUNS,
    );
  });
});
