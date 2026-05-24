/**
 * Skill_Profile aggregate operations (pure, immutable).
 *
 * These helpers compose `updateDimension` (Req 5.1) and the verification
 * threshold (Req 5.4) into whole-profile transitions. They never mutate
 * the input profile; callers receive a fresh `SkillProfile` object with
 * fresh nested `scores` and `evaluatedCount` records.
 *
 * Purity rules:
 * - No DOM, no fetch, no IndexedDB, no `Date.now()`.
 * - Time is supplied via the optional `now` parameter on
 *   `applyExerciseScore`. When omitted, `updatedAt` is left unchanged so
 *   the caller (typically a Zustand store) can decide when to stamp.
 */

import type { SkillProfile } from '../entities';
import type { Dimension } from '../types';
import { DIMENSIONS } from '../types';
import { updateDimension } from './updater';
import { VERIFICATION_THRESHOLD } from './verification';

/**
 * Compute the `verified` flag for a profile.
 *
 * Per design (Req 1.3, 5.4) a Skill_Profile as a whole is considered
 * verified only when ALL six dimensions have reached the per-dimension
 * verification threshold (≥5 evaluated attempts). Equivalently: the
 * minimum `evaluatedCount` across dimensions is `≥ VERIFICATION_THRESHOLD`.
 *
 * Rationale: individual radar axes are labelled "estimasi sementara"
 * until they cross the threshold, but the top-level `verified` boolean
 * (used to drop the "unverified" badge from the entire onboarding
 * estimation) only flips once every dimension has enough data.
 *
 * @internal Exported for property tests.
 */
export function computeVerified(
  evaluatedCount: Record<Dimension, number>,
): boolean {
  for (const dim of DIMENSIONS) {
    if ((evaluatedCount[dim] ?? 0) < VERIFICATION_THRESHOLD) {
      return false;
    }
  }
  return true;
}

/**
 * Apply a fresh Exercise score for `dim` to `profile`, immutably.
 *
 * Behaviour:
 * 1. `scores[dim]` is updated via {@link updateDimension} (weighted
 *    average 0.7 * prev + 0.3 * score, rounded to 1 decimal, clamped
 *    `[0, 100]`).
 * 2. `evaluatedCount[dim]` is incremented by 1.
 * 3. `verified` is recomputed via {@link computeVerified}: a profile is
 *    verified only when ALL six dimensions reach `evaluatedCount >= 5`.
 * 4. `version` is incremented by 1 (for optimistic concurrency / history
 *    snapshots in `skillProfileHistory`).
 * 5. `updatedAt` is set to `now.toISOString()` when `now` is provided;
 *    otherwise it is left as-is so the function stays pure.
 *
 * Other fields (`id`, `cefr`) are copied unchanged.
 *
 * @param profile Existing profile (not mutated).
 * @param dim     Dimension whose score and count should be updated.
 * @param score   Latest Exercise score in `[0, 100]`.
 * @param now     Optional timestamp source; pass a `Date` to refresh
 *                `updatedAt` without breaking purity.
 * @returns A new `SkillProfile` instance.
 */
export function applyExerciseScore(
  profile: SkillProfile,
  dim: Dimension,
  score: number,
  now?: Date,
): SkillProfile {
  const nextScores: Record<Dimension, number> = {
    ...profile.scores,
    [dim]: updateDimension(profile.scores[dim], score),
  };
  const nextEvaluatedCount: Record<Dimension, number> = {
    ...profile.evaluatedCount,
    [dim]: (profile.evaluatedCount[dim] ?? 0) + 1,
  };

  return {
    id: profile.id,
    scores: nextScores,
    evaluatedCount: nextEvaluatedCount,
    cefr: profile.cefr,
    verified: computeVerified(nextEvaluatedCount),
    updatedAt: now ? now.toISOString() : profile.updatedAt,
    version: profile.version + 1,
  };
}

/**
 * Increment `evaluatedCount[dim]` by 1, immutably, without touching the
 * score for that dimension.
 *
 * Useful when the caller needs to record that an attempt contributed to
 * a dimension without rerunning the score-blending math (e.g. when
 * importing legacy data, or when score is integrated separately).
 *
 * The `verified` flag is recomputed using the same
 * "ALL dimensions ≥ threshold" rule as {@link applyExerciseScore}.
 * `version` is incremented by 1; `updatedAt` is left unchanged so the
 * function stays pure.
 *
 * @param profile Existing profile (not mutated).
 * @param dim     Dimension whose count should be incremented.
 * @returns A new `SkillProfile` instance.
 */
export function bumpEvaluatedCount(
  profile: SkillProfile,
  dim: Dimension,
): SkillProfile {
  const nextEvaluatedCount: Record<Dimension, number> = {
    ...profile.evaluatedCount,
    [dim]: (profile.evaluatedCount[dim] ?? 0) + 1,
  };

  return {
    id: profile.id,
    scores: { ...profile.scores },
    evaluatedCount: nextEvaluatedCount,
    cefr: profile.cefr,
    verified: computeVerified(nextEvaluatedCount),
    updatedAt: profile.updatedAt,
    version: profile.version + 1,
  };
}
