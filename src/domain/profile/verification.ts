/**
 * Skill_Profile dimension verification helpers (pure).
 *
 * Req 5.4: a dimension is considered "unverified" while fewer than 5
 * evaluated Exercises contribute to it; once `evaluatedCount >= 5` the
 * dimension is verified and the radar drops the "estimasi sementara"
 * label.
 *
 * This module is part of `domain/` and MUST stay pure.
 */

import type { Attempt } from '../entities';
import type { Dimension } from '../types';

/**
 * Threshold of evaluated attempts at which a dimension becomes verified
 * (Req 5.4).
 */
export const VERIFICATION_THRESHOLD = 5;

/**
 * Minimal shape required to count attempts per dimension. Anything
 * structurally compatible with `Pick<Attempt, 'scores'>` is accepted, so
 * callers can pass full `Attempt` records, lightweight projections, or
 * test fixtures.
 */
export type AttemptSummary = Pick<Attempt, 'scores'>;

/**
 * Count how many attempts in `history` produced a score for `dim`.
 *
 * An attempt contributes when `attempt.scores?.[dim]` is defined (i.e.
 * not `undefined`). A score of `0` is a real evaluation and counts.
 * Attempts without any `scores` object (e.g. failed evaluations) do not
 * count.
 *
 * @param history Iterable of attempt summaries; safe to pass `[]` or
 *                arrays containing entries without `scores`.
 * @param dim     Dimension to count.
 * @returns A non-negative integer.
 */
export function evaluatedCount(
  history: readonly AttemptSummary[],
  dim: Dimension,
): number {
  let count = 0;
  for (const attempt of history) {
    if (attempt.scores && attempt.scores[dim] !== undefined) {
      count += 1;
    }
  }
  return count;
}

/**
 * Whether a dimension is verified given how many evaluated attempts it
 * has accumulated.
 *
 * @param count Non-negative integer count of evaluated attempts.
 * @returns `true` iff `count >= VERIFICATION_THRESHOLD` (5).
 */
export function isVerified(count: number): boolean {
  return count >= VERIFICATION_THRESHOLD;
}
