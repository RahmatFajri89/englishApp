/**
 * Property tests: Weakness analyzer (`domain/analytics/weakness`).
 *
 * Validates invariants untuk P1.2 (Weakness Analysis).
 *
 * Invariants yang diuji:
 *   1. **Shape**: `weakest.length === 3` selalu (karena DIMENSIONS = 6).
 *   2. **Sorted ASC by score**: weakest[i].currentScore ≤ weakest[i+1].
 *   3. **Unique dimensions**: tidak ada duplikat dim di hasil.
 *   4. **Valid dimensions**: setiap dim ∈ DIMENSIONS.
 *   5. **Score bounded**: currentScore ∈ [0, 100].
 *   6. **Severity classification**:
 *        - score < 40 → 'critical'
 *        - 40 ≤ score < 60 → 'warning'
 *        - score ≥ 60 → 'info'
 *   7. **trendDelta=null bila tidak ada baseline** ≥7 hari lalu.
 *   8. **trendDelta correctness** bila baseline ada (1 desimal rounding).
 *   9. **earlyStageNote** ada iff sum(evaluatedCount) < 5.
 *  10. **actionPlan length ≥ 2** untuk setiap weakness.
 *  11. **diagnosis & dimensionLabel non-empty**.
 *  12. **recommendedLessonTypes non-empty**.
 *  13. **Determinisme**: panggilan kedua dengan input identik = identik.
 *  14. **No throw** untuk input apapun.
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  analyzeWeaknesses,
  type ProfileHistoryEntry,
  type WeaknessAnalysisInput,
} from '@/domain/analytics/weakness';
import { DIMENSIONS, type Dimension } from '@/domain/types';
import type { SkillProfile } from '@/domain/entities';

import {
  CHEAP_NUM_RUNS,
  arbDate,
  arbSkillProfile,
  runProp,
} from './_arbitraries';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Generator entry profile history sederhana untuk uji baseline. */
function arbProfileHistoryEntry(
  centerDate: Date,
  rangeDays = 30,
): fc.Arbitrary<ProfileHistoryEntry> {
  const lo = new Date(centerDate.getTime() - rangeDays * MS_PER_DAY);
  const hi = new Date(centerDate.getTime() + rangeDays * MS_PER_DAY);
  return fc.record({
    recordedAt: arbDate(lo, hi).map((d) => d.toISOString()),
    scores: fc.record({
      pronunciation: fc.integer({ min: 0, max: 100 }),
      grammar: fc.integer({ min: 0, max: 100 }),
      vocabulary: fc.integer({ min: 0, max: 100 }),
      fluency: fc.integer({ min: 0, max: 100 }),
      writing_coherence: fc.integer({ min: 0, max: 100 }),
      writing_mechanics: fc.integer({ min: 0, max: 100 }),
    }),
  });
}

describe('analyzeWeaknesses — invariants', () => {
  it('weakest selalu berisi 3 dimensi', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDate(), (profile, now) => {
        const result = analyzeWeaknesses({ profile, now });
        expect(result.weakest).toHaveLength(3);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('weakest terurut ASC by currentScore (paling lemah dulu)', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDate(), (profile, now) => {
        const result = analyzeWeaknesses({ profile, now });
        for (let i = 1; i < result.weakest.length; i++) {
          expect(result.weakest[i]!.currentScore).toBeGreaterThanOrEqual(
            result.weakest[i - 1]!.currentScore,
          );
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('weakest dimensions unik (tidak ada duplikat)', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDate(), (profile, now) => {
        const result = analyzeWeaknesses({ profile, now });
        const dims = result.weakest.map((w) => w.dimension);
        expect(new Set(dims).size).toBe(dims.length);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('weakest dimensions semuanya ∈ DIMENSIONS', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDate(), (profile, now) => {
        const result = analyzeWeaknesses({ profile, now });
        for (const w of result.weakest) {
          expect(DIMENSIONS).toContain(w.dimension);
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('currentScore ∈ [0, 100]', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDate(), (profile, now) => {
        const result = analyzeWeaknesses({ profile, now });
        for (const w of result.weakest) {
          expect(w.currentScore).toBeGreaterThanOrEqual(0);
          expect(w.currentScore).toBeLessThanOrEqual(100);
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('severity classification konsisten dengan score', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDate(), (profile, now) => {
        const result = analyzeWeaknesses({ profile, now });
        for (const w of result.weakest) {
          if (w.currentScore < 40) {
            expect(w.severity).toBe('critical');
          } else if (w.currentScore < 60) {
            expect(w.severity).toBe('warning');
          } else {
            expect(w.severity).toBe('info');
          }
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('trendDelta = null bila recentHistory kosong', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDate(), (profile, now) => {
        const result = analyzeWeaknesses({ profile, recentHistory: [], now });
        for (const w of result.weakest) {
          expect(w.trendDelta).toBeNull();
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('trendDelta = null bila tidak ada history ≥ 7 hari lalu', () => {
    runProp(
      fc.property(
        arbSkillProfile(),
        arbDate(new Date('2025-01-15'), new Date('2025-12-31')),
        fc.integer({ min: 0, max: 6 }),
        (profile, now, daysAgo) => {
          // Snapshot DI BAWAH 7 hari lalu → tidak qualify sebagai baseline.
          const recent: ProfileHistoryEntry = {
            recordedAt: new Date(now.getTime() - daysAgo * MS_PER_DAY).toISOString(),
            scores: profile.scores,
          };
          const result = analyzeWeaknesses({
            profile,
            recentHistory: [recent],
            now,
          });
          for (const w of result.weakest) {
            expect(w.trendDelta).toBeNull();
          }
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('trendDelta dihitung benar bila baseline ≥ 7 hari lalu ada', () => {
    runProp(
      fc.property(
        arbSkillProfile(),
        arbDate(new Date('2025-01-15'), new Date('2025-12-31')),
        fc.integer({ min: 7, max: 90 }),
        (profile, now, daysAgo) => {
          // Baseline: skor semua dimensi 50.
          const baseline: ProfileHistoryEntry = {
            recordedAt: new Date(now.getTime() - daysAgo * MS_PER_DAY).toISOString(),
            scores: {
              pronunciation: 50,
              grammar: 50,
              vocabulary: 50,
              fluency: 50,
              writing_coherence: 50,
              writing_mechanics: 50,
            },
          };
          const result = analyzeWeaknesses({
            profile,
            recentHistory: [baseline],
            now,
          });
          for (const w of result.weakest) {
            expect(w.trendDelta).not.toBeNull();
            // delta dihitung dari raw score (1 desimal), bukan dari
            // currentScore yang sudah di-round. Pakai profile.scores
            // langsung sebagai source of truth.
            const rawScore = profile.scores[w.dimension];
            const expected = Math.round((rawScore - 50) * 10) / 10;
            expect(w.trendDelta).toBe(expected);
          }
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('earlyStageNote ada iff sum(evaluatedCount) < 5', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDate(), (profile, now) => {
        const total = DIMENSIONS.reduce(
          (acc, d) => acc + (profile.evaluatedCount[d] ?? 0),
          0,
        );
        const result = analyzeWeaknesses({ profile, now });
        if (total < 5) {
          expect(result.earlyStageNote).not.toBeNull();
          expect(result.earlyStageNote!.length).toBeGreaterThan(0);
        } else {
          expect(result.earlyStageNote).toBeNull();
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('setiap weakness punya actionPlan ≥ 2 langkah', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDate(), (profile, now) => {
        const result = analyzeWeaknesses({ profile, now });
        for (const w of result.weakest) {
          expect(w.actionPlan.length).toBeGreaterThanOrEqual(2);
          for (const step of w.actionPlan) {
            expect(typeof step).toBe('string');
            expect(step.length).toBeGreaterThan(0);
          }
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('dimensionLabel + diagnosis non-empty', () => {
    runProp(
      fc.property(arbSkillProfile(), arbDate(), (profile, now) => {
        const result = analyzeWeaknesses({ profile, now });
        for (const w of result.weakest) {
          expect(w.dimensionLabel.length).toBeGreaterThan(0);
          expect(w.diagnosis.length).toBeGreaterThan(0);
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('recommendedLessonTypes non-empty dan valid', () => {
    const validTypes = new Set(['speaking', 'writing', 'mixed']);
    runProp(
      fc.property(arbSkillProfile(), arbDate(), (profile, now) => {
        const result = analyzeWeaknesses({ profile, now });
        for (const w of result.weakest) {
          expect(w.recommendedLessonTypes.length).toBeGreaterThan(0);
          for (const type of w.recommendedLessonTypes) {
            expect(validTypes.has(type)).toBe(true);
          }
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('deterministik: panggilan kedua identik untuk input sama', () => {
    runProp(
      fc.property(
        arbSkillProfile(),
        arbDate(),
        fc.array(arbProfileHistoryEntry(new Date('2025-06-15')), {
          minLength: 0,
          maxLength: 10,
        }),
        (profile, now, recent) => {
          const input: WeaknessAnalysisInput = { profile, recentHistory: recent, now };
          const a = analyzeWeaknesses(input);
          const b = analyzeWeaknesses(input);
          expect(a).toEqual(b);
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('tiebreaker stabil: dim dengan skor sama → urutan DIMENSIONS canonical', () => {
    // Profile dengan semua skor sama 50 — order harus DIMENSIONS[0..2].
    const flatProfile: SkillProfile = {
      id: 'current',
      cefr: 'B1',
      verified: false,
      version: 1,
      updatedAt: '2025-06-15T00:00:00.000Z',
      scores: {
        pronunciation: 50,
        grammar: 50,
        vocabulary: 50,
        fluency: 50,
        writing_coherence: 50,
        writing_mechanics: 50,
      },
      evaluatedCount: {
        pronunciation: 1,
        grammar: 1,
        vocabulary: 1,
        fluency: 1,
        writing_coherence: 1,
        writing_mechanics: 1,
      },
    };
    const result = analyzeWeaknesses({
      profile: flatProfile,
      now: new Date('2025-06-15'),
    });
    const expectedOrder: Dimension[] = DIMENSIONS.slice(0, 3);
    expect(result.weakest.map((w) => w.dimension)).toEqual(expectedOrder);
  });

  it('tidak melempar untuk semua kombinasi input', () => {
    runProp(
      fc.property(
        arbSkillProfile(),
        arbDate(),
        fc.array(arbProfileHistoryEntry(new Date('2025-06-15')), {
          minLength: 0,
          maxLength: 15,
        }),
        (profile, now, recent) => {
          expect(() =>
            analyzeWeaknesses({ profile, recentHistory: recent, now }),
          ).not.toThrow();
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });
});
