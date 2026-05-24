/**
 * Property 1: Skill_Profile updater invariants.
 *
 * **Validates: Requirements 1.3, 5.1, 5.4**
 *
 * Validates the pure helpers in `@/domain/profile`:
 *   - `updateDimension(prev, score)` (Req 5.1):
 *     1. Always lies in [0, 100] for inputs in [0, 100].
 *     2. Equals `round1(0.7 * prev + 0.3 * score)`.
 *     3. Monotonic non-decreasing in `score` for fixed `prev`.
 *     4. Boundary fixed-points: `(0, 0) → 0`, `(100, 100) → 100`.
 *     5. Result has at most one decimal place.
 *   - `applyExerciseScore(profile, dim, score, now?)` (Req 1.3, 5.1, 5.4):
 *     6. Immutability — input profile and its nested records are not
 *        mutated; result is a fresh object with fresh nested records.
 *     7. Field updates — only `scores[dim]` and `evaluatedCount[dim]`
 *        change; other dimensions are byte-identical; `version`
 *        increments by 1; when `now` is supplied, `updatedAt` becomes
 *        `now.toISOString()`.
 *     8. `evaluatedCount[dim]` increments by exactly 1.
 *   - `computeVerified(ec)` (Req 5.4):
 *     9. Returns `true` iff every dimension reaches the verification
 *        threshold (≥ 5).
 *   - `isVerified(count)` (Req 5.4):
 *    10. Returns `true` iff `count >= 5`.
 *
 * Generators come from `_arbitraries.ts`; `runProp` keeps the default
 * 100 iterations mandated by the Testing Strategy.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  applyExerciseScore,
  computeVerified,
  isVerified,
  round1,
  updateDimension,
  VERIFICATION_THRESHOLD,
} from '@/domain/profile';
import { DIMENSIONS, type Dimension } from '@/domain/types';

import {
  arbDimension,
  arbScore,
  arbSkillProfile,
  runProp,
} from './_arbitraries';

/* ------------------------------------------------------------------ */
/* Property 1.A — updateDimension                                      */
/* ------------------------------------------------------------------ */

describe('Property 1: Skill_Profile updater invariants — updateDimension', () => {
  it('always stays in [0, 100] for prev, score ∈ [0, 100]', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDimension(), arbScore(), (profile, dim, score) => {
        const prev = profile.scores[dim];
        const next = updateDimension(prev, score);
        expect(next).toBeGreaterThanOrEqual(0);
        expect(next).toBeLessThanOrEqual(100);
      }),
    );
  });

  it('equals round1(0.7 * prev + 0.3 * score)', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDimension(), arbScore(), (profile, dim, score) => {
        const prev = profile.scores[dim];
        const expected = round1(0.7 * prev + 0.3 * score);
        expect(updateDimension(prev, score)).toBe(expected);
      }),
    );
  });

  it('is monotonic non-decreasing in score for fixed prev', () => {
    // Generate two scores then sort so score1 ≤ score2.
    runProp(
      fc.property(
        arbSkillProfile(),
        arbDimension(),
        arbScore(),
        arbScore(),
        (profile, dim, a, b) => {
          const prev = profile.scores[dim];
          const score1 = Math.min(a, b);
          const score2 = Math.max(a, b);
          const r1 = updateDimension(prev, score1);
          const r2 = updateDimension(prev, score2);
          expect(r1).toBeLessThanOrEqual(r2);
        },
      ),
    );
  });

  it('has boundary fixed-points at (0, 0) and (100, 100)', () => {
    expect(updateDimension(0, 0)).toBe(0);
    expect(updateDimension(100, 100)).toBe(100);
  });

  it('returns a value with at most one decimal place', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDimension(), arbScore(), (profile, dim, score) => {
        const result = updateDimension(profile.scores[dim], score);
        // Per task spec: assert Number.isInteger(Math.round(result * 10)).
        // Acts as a sanity check that result is finite and *10 yields a
        // value whose nearest integer is well-defined.
        expect(Number.isInteger(Math.round(result * 10))).toBe(true);
        // Stronger check: the FP gap to the nearest 1-decimal grid point
        // must be negligible. Catches a hypothetical regression where
        // round1 is removed and raw 0.7*prev+0.3*score leaks through.
        expect(Math.abs(result * 10 - Math.round(result * 10))).toBeLessThan(1e-9);
      }),
    );
  });
});

/* ------------------------------------------------------------------ */
/* Property 1.B — applyExerciseScore                                   */
/* ------------------------------------------------------------------ */

describe('Property 1: Skill_Profile updater invariants — applyExerciseScore', () => {
  it('does not mutate the input profile or its nested records', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDimension(), arbScore(), (profile, dim, score) => {
        // Snapshot references and contents BEFORE the call.
        const scoresRef = profile.scores;
        const ecRef = profile.evaluatedCount;
        const scoresBefore = { ...profile.scores };
        const ecBefore = { ...profile.evaluatedCount };
        const versionBefore = profile.version;
        const updatedAtBefore = profile.updatedAt;
        const verifiedBefore = profile.verified;

        const result = applyExerciseScore(profile, dim, score);

        // Result is a fresh top-level object with fresh nested records.
        expect(result).not.toBe(profile);
        expect(result.scores).not.toBe(scoresRef);
        expect(result.evaluatedCount).not.toBe(ecRef);

        // Original nested records are untouched (deep equality on contents).
        expect(profile.scores).toEqual(scoresBefore);
        expect(profile.evaluatedCount).toEqual(ecBefore);
        expect(profile.version).toBe(versionBefore);
        expect(profile.updatedAt).toBe(updatedAtBefore);
        expect(profile.verified).toBe(verifiedBefore);

        // Same references survived — no in-place reassignment either.
        expect(profile.scores).toBe(scoresRef);
        expect(profile.evaluatedCount).toBe(ecRef);
      }),
    );
  });

  it('only changes scores[dim] and evaluatedCount[dim]; bumps version; stamps updatedAt when now provided', () => {
    const arbNow = fc.date({
      min: new Date('2020-01-01T00:00:00.000Z'),
      max: new Date('2030-12-31T23:59:59.999Z'),
      noInvalidDate: true,
    });

    runProp(
      fc.property(
        arbSkillProfile(),
        arbDimension(),
        arbScore(),
        // `now` is sometimes undefined to cover both branches.
        fc.option(arbNow, { nil: undefined, freq: 2 }),
        (profile, dim, score, now) => {
          const result = applyExerciseScore(profile, dim, score, now);

          // Other dimensions are byte-identical.
          for (const d of DIMENSIONS) {
            if (d === dim) continue;
            expect(result.scores[d]).toBe(profile.scores[d]);
            expect(result.evaluatedCount[d]).toBe(profile.evaluatedCount[d]);
          }

          // Updated dimension follows the weighted-average rule.
          expect(result.scores[dim]).toBe(updateDimension(profile.scores[dim], score));

          // Version bumps by exactly 1.
          expect(result.version).toBe(profile.version + 1);

          // `updatedAt` semantics: stamped when `now` provided, untouched otherwise.
          if (now !== undefined) {
            expect(result.updatedAt).toBe(now.toISOString());
          } else {
            expect(result.updatedAt).toBe(profile.updatedAt);
          }

          // `id` and `cefr` are copied unchanged.
          expect(result.id).toBe(profile.id);
          expect(result.cefr).toBe(profile.cefr);
        },
      ),
    );
  });

  it('increments evaluatedCount[dim] by exactly 1', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDimension(), arbScore(), (profile, dim, score) => {
        const result = applyExerciseScore(profile, dim, score);
        expect(result.evaluatedCount[dim]).toBe(profile.evaluatedCount[dim] + 1);
      }),
    );
  });
});

/* ------------------------------------------------------------------ */
/* Property 1.C — computeVerified & isVerified                         */
/* ------------------------------------------------------------------ */

describe('Property 1: Skill_Profile updater invariants — verification predicates', () => {
  it('computeVerified(ec) is true iff every dimension reaches the threshold', () => {
    // Generator for an evaluatedCount map with a wide range that brackets
    // VERIFICATION_THRESHOLD on both sides.
    const arbEvaluatedCount: fc.Arbitrary<Record<Dimension, number>> = fc.record(
      Object.fromEntries(
        DIMENSIONS.map((d) => [d, fc.integer({ min: 0, max: 20 })] as const),
      ) as Record<Dimension, fc.Arbitrary<number>>,
    );

    runProp(
      fc.property(arbEvaluatedCount, (ec) => {
        const expected = DIMENSIONS.every((d) => ec[d] >= VERIFICATION_THRESHOLD);
        expect(computeVerified(ec)).toBe(expected);
      }),
    );
  });

  it('isVerified(c) is true iff c >= VERIFICATION_THRESHOLD', () => {
    runProp(
      fc.property(fc.integer({ min: 0, max: 50 }), (c) => {
        expect(isVerified(c)).toBe(c >= VERIFICATION_THRESHOLD);
      }),
    );
    // Sanity: threshold is the documented value 5.
    expect(VERIFICATION_THRESHOLD).toBe(5);
  });
});
