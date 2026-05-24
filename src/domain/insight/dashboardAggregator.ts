/**
 * Dashboard aggregator (pure).
 *
 * Computes the three numeric metrics shown on the Dashboard top bar
 * (Req 9.1):
 *   - `lessonCount7d`   — Lessons completed in the last 7 days
 *   - `totalMinutes7d`  — Total study time in the last 7 days (minutes)
 *   - `dueCount`        — SRS items currently due
 *
 * The function is fully pure: no DOM, no fetch, no IndexedDB, no
 * `Date.now()`. The caller passes the current instant explicitly via
 * `now` so the function is deterministic and trivially testable
 * (including with property-based tests under controlled time).
 *
 * Source of truth: design.md > Section 3.4 (Insight Generator) and
 * tasks.md > 6.4. Acceptance criteria: requirements.md Req 9.1.
 */

import type { Attempt, SRSItem } from '../entities';

/** Number of milliseconds in 7 days, used for the rolling window. */
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/** Number of milliseconds in one minute, for duration conversion. */
const ONE_MINUTE_MS = 60_000;

/**
 * Resolve the parent Lesson id for a given Exercise id.
 *
 * `Attempt` only references `exerciseId` (see `entities.ts`), but the
 * Dashboard needs to count distinct Lessons rather than distinct
 * Exercises. Callers that have a Lesson catalog in scope can supply
 * this resolver so we can count true Lesson completions; callers
 * without a catalog (e.g. early dashboard renders before catalog load)
 * may omit it, in which case we fall back to counting unique
 * `exerciseId`s as a proxy.
 *
 * The resolver is allowed to return `undefined` for an unknown
 * Exercise id; in that case we fall back to using the `exerciseId`
 * itself as the grouping key for that single attempt, so metrics
 * remain monotonically meaningful even with partial catalogs.
 */
export type LessonResolver = (exerciseId: string) => string | undefined;

/**
 * Aggregated dashboard metrics returned by {@link aggregate}.
 *
 * All fields are non-negative integers.
 */
export interface DashboardAggregates {
  /**
   * Number of distinct Lessons whose Exercises were completed within
   * the last 7 days. When no `lessonOf` resolver is supplied, this is
   * the number of distinct `exerciseId`s instead — a coarser proxy.
   */
  lessonCount7d: number;
  /**
   * Total study time across all completed attempts in the last 7
   * days, in whole minutes. Each attempt's duration is rounded to the
   * nearest integer minute before summation, matching the per-attempt
   * granularity shown elsewhere in the UI.
   */
  totalMinutes7d: number;
  /**
   * Number of SRS items whose `dueAt` is at or before `now`. Items
   * with an unparseable `dueAt` are excluded.
   */
  dueCount: number;
}

/**
 * Whether `value` is a finite number — used to guard against the
 * `NaN` returned by `Date.parse` for malformed timestamps.
 */
function isFiniteNumber(value: number): boolean {
  return Number.isFinite(value);
}

/**
 * Aggregate dashboard metrics over the trailing 7-day window ending
 * at `now`.
 *
 * Window semantics: an attempt belongs to the window iff its
 * `completedAt` is defined, parses to a finite timestamp, and falls
 * in the inclusive interval `[now - 7d, now]`. Attempts still
 * `in_progress` (no `completedAt`) are excluded by definition.
 *
 * Duration semantics: for each attempt that survived the window
 * filter, the duration is `(completedAt - startedAt) / 60_000`,
 * computed only when both timestamps parse to finite values, rounded
 * to the nearest integer minute. Attempts whose `startedAt` cannot be
 * parsed contribute 0 minutes (we still count them toward
 * `lessonCount7d` because the completion itself is the user-facing
 * event).
 *
 * SRS semantics: an SRS item is due iff `Date.parse(dueAt) <=
 * now.getTime()`. Items with an unparseable `dueAt` are skipped.
 *
 * @param history  All attempts known to the caller. The function
 *                 filters internally; callers do not need to pre-slice.
 * @param srsItems All SRS items known to the caller.
 * @param now      The current instant. Required parameter — never read
 *                 from `Date.now()` so the function stays pure.
 * @param lessonOf Optional resolver mapping `exerciseId` to its parent
 *                 `lessonId`. When omitted, distinct `exerciseId`s are
 *                 counted as a Lesson-count proxy; see {@link LessonResolver}.
 * @returns The three aggregate metrics, all non-negative integers.
 */
export function aggregate(
  history: readonly Attempt[],
  srsItems: readonly SRSItem[],
  now: Date,
  lessonOf?: LessonResolver,
): DashboardAggregates {
  const nowMs = now.getTime();
  const windowStartMs = nowMs - SEVEN_DAYS_MS;

  const lessonKeys = new Set<string>();
  let totalMinutes7d = 0;

  for (const attempt of history) {
    if (attempt.completedAt === undefined) continue;

    const completedMs = Date.parse(attempt.completedAt);
    if (!isFiniteNumber(completedMs)) continue;
    if (completedMs < windowStartMs || completedMs > nowMs) continue;

    // Lesson dedupe key: parent lesson id when available, otherwise
    // the exerciseId itself (proxy fallback documented above).
    const resolvedLessonId = lessonOf?.(attempt.exerciseId);
    lessonKeys.add(resolvedLessonId ?? attempt.exerciseId);

    // Duration only if both endpoints parse cleanly.
    const startedMs = Date.parse(attempt.startedAt);
    if (isFiniteNumber(startedMs)) {
      const minutes = Math.round((completedMs - startedMs) / ONE_MINUTE_MS);
      totalMinutes7d += minutes;
    }
  }

  let dueCount = 0;
  for (const item of srsItems) {
    const dueMs = Date.parse(item.dueAt);
    if (!isFiniteNumber(dueMs)) continue;
    if (dueMs <= nowMs) dueCount += 1;
  }

  return {
    lessonCount7d: lessonKeys.size,
    totalMinutes7d,
    dueCount,
  };
}
