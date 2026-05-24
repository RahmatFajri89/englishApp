/**
 * Insight_Card generator (pure).
 *
 * Sumber kebenaran: design.md > 3.4 `domain/insight` and Req 9.2, 9.7,
 * 13.5. The generator turns the Learner's recent activity (last 7 days)
 * plus the current and previous Skill_Profile snapshots into a small
 * deck of human-readable Bahasa Indonesia insights surfaced on the
 * Dashboard.
 *
 * This module is part of `domain/` and MUST stay pure: no DOM, no
 * fetch, no IndexedDB, no `Date.now()`. Any "today" context is supplied
 * via the `opts` parameter; i18n keys are wired at the UI layer (task
 * 12.4) — the strings produced here are deliberately inline Bahasa
 * Indonesia so the domain layer can stay free of i18n coupling.
 *
 * Output contract (Req 9.2, 13.5):
 *   - 1..3 cards per call (always at least one).
 *   - Each `text` is exactly in `[50, 280]` characters after the
 *     length enforcer runs.
 *   - Variants: `'progress' | 'weakness' | 'goal_completed' | 'streak'`.
 *   - Sorted by priority `goal_completed > streak > weakness > progress`
 *     (most relevant first).
 */

import type { Attempt, InsightCard, SkillProfile } from '../entities';
import type { Dimension } from '../types';
import { DIMENSIONS } from '../types';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/** Length floor enforced on every `InsightCard.text` (Req 9.2). */
export const INSIGHT_TEXT_MIN = 50;

/** Length ceiling enforced on every `InsightCard.text` (Req 9.2). */
export const INSIGHT_TEXT_MAX = 280;

/**
 * Absolute delta on a single dimension score (current minus previous)
 * at or above which we treat the change as "significant" and emit a
 * trend card. A 3-point swing on the 0–100 scale is the minimum
 * Learner-visible jump per design.
 */
export const SIGNIFICANT_DELTA = 3;

/**
 * Minimum consecutive active-day streak that triggers a `'streak'`
 * card. Mirrors the threshold called out in the task description.
 */
export const STREAK_THRESHOLD = 3;

/** Maximum number of cards returned per call (Req 9.2). */
export const MAX_CARDS = 3;

/**
 * Bahasa Indonesia label per Skill_Profile dimension, used inline in
 * card copy. Inline (not i18n keys) because the domain layer must stay
 * pure; the UI layer can override at render time if it ever needs to.
 */
const DIM_LABEL_ID: Record<Dimension, string> = {
  pronunciation: 'pengucapan',
  grammar: 'tata bahasa',
  vocabulary: 'kosakata',
  fluency: 'kelancaran',
  writing_coherence: 'koherensi tulisan',
  writing_mechanics: 'mekanika tulisan',
};

/**
 * Motivational filler appended (with a leading space) when a naive
 * template falls below `INSIGHT_TEXT_MIN`. Kept short enough that one
 * append almost always lands inside `[50, 280]` for any reasonable
 * template, but the enforcer also handles the case where padding
 * overshoots and a subsequent truncation is needed.
 */
const FILLER_ID =
  ' Tetap konsisten berlatih setiap hari agar progres belajar Bahasa Inggrismu terus terlihat.';

/**
 * Priority assigned to each variant for the final sort. Lower number =
 * higher priority. Mirrors the order requested in the task spec:
 * goal_completed > streak > weakness > progress.
 */
const VARIANT_PRIORITY: Record<InsightCard['variant'], number> = {
  goal_completed: 0,
  streak: 1,
  weakness: 2,
  progress: 3,
};

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Optional context flags supplied by the caller (typically the
 * dashboard hook) to surface time-sensitive cards that cannot be
 * derived from `profile` alone.
 *
 * - `goalCompleted`: `true` when the Learner has met their daily goal
 *   for "today" on the device clock (Req 13.5). Determined upstream so
 *   the generator stays free of `Date.now()`.
 * - `activeDayStreak`: number of consecutive past days (including
 *   today) on which the Learner completed at least one Exercise. Cards
 *   only fire at or above {@link STREAK_THRESHOLD}.
 */
export interface InsightOpts {
  goalCompleted?: boolean;
  activeDayStreak?: number;
}

/**
 * Generate 1–3 Insight_Cards for the Dashboard.
 *
 * Rules applied (in this order; final order in the result is
 * determined by `VARIANT_PRIORITY`, not insertion order):
 *
 * 1. **Goal completed**: when `opts.goalCompleted === true`, emit one
 *    `'goal_completed'` card (Req 13.5).
 * 2. **Streak**: when `opts.activeDayStreak >= STREAK_THRESHOLD`, emit
 *    one `'streak'` card celebrating consistency.
 * 3. **Dimension trend**: for every dimension where
 *    `profile.scores[dim] - prevProfile.scores[dim]` is `>= +3`, emit
 *    a `'progress'` card; for every dimension where the delta is
 *    `<= -3`, emit a `'weakness'` card warning of the decline.
 * 4. **Lowest dimension(s)**: take the lowest score across the six
 *    dimensions and emit a single `'weakness'` card recommending focus
 *    on it. If two dimensions tie for the minimum, both are mentioned
 *    in the same card (capped at 2 even when 3+ tie, to keep the copy
 *    inside the 280-char ceiling).
 * 5. **Generic fallback**: if no rule fires, emit a single
 *    `'progress'` card encouraging continued practice. When
 *    `history7d` is empty the copy is tailored to "periode kosong"
 *    (Req 9.7); otherwise it is a softer "no notable change" message.
 *
 * After collection, cards are sorted ascending by
 * `VARIANT_PRIORITY` (goal_completed → streak → weakness → progress),
 * truncated to {@link MAX_CARDS}, and each `text` is normalised into
 * `[INSIGHT_TEXT_MIN, INSIGHT_TEXT_MAX]` by {@link enforceLength}.
 *
 * @param history7d  Attempts completed in the last 7 days. Currently
 *                   used only to detect the "periode kosong" case (Req
 *                   9.7); the actual rule logic operates on the
 *                   profile snapshots and `opts`.
 * @param profile    Current Skill_Profile.
 * @param prevProfile Skill_Profile at the start of the comparison
 *                   window (e.g. one week ago).
 * @param opts       Optional time-sensitive flags; see {@link InsightOpts}.
 * @returns A non-empty, length-validated array of 1..3 InsightCards.
 */
export function generateInsights(
  history7d: readonly Attempt[],
  profile: SkillProfile,
  prevProfile: SkillProfile,
  opts?: InsightOpts,
): InsightCard[] {
  const cards: InsightCard[] = [];

  // 1. Goal completed (Req 13.5).
  if (opts?.goalCompleted === true) {
    cards.push({
      variant: 'goal_completed',
      text: buildGoalCompletedText(),
    });
  }

  // 2. Streak.
  const streak = opts?.activeDayStreak ?? 0;
  if (streak >= STREAK_THRESHOLD) {
    cards.push({
      variant: 'streak',
      text: buildStreakText(streak),
    });
  }

  // 3. Dimension trends (delta >= +3 progress, <= -3 weakness).
  for (const dim of DIMENSIONS) {
    const delta = profile.scores[dim] - prevProfile.scores[dim];
    if (delta >= SIGNIFICANT_DELTA) {
      cards.push({
        variant: 'progress',
        text: buildTrendUpText(dim, delta),
      });
    } else if (delta <= -SIGNIFICANT_DELTA) {
      cards.push({
        variant: 'weakness',
        text: buildTrendDownText(dim, delta),
      });
    }
  }

  // 4. Lowest dimension(s) — informative recommendation grounded in
  // the *current* Skill_Profile. Skipped only when there has been no
  // recent activity at all, in which case the generic empty-period
  // card in step 5 is more relevant (Req 9.7).
  if (history7d.length > 0) {
    const lowest = findLowestDims(profile.scores);
    cards.push({
      variant: 'weakness',
      text: buildLowestText(lowest),
    });
  }

  // 5. Generic fallback (Req 9.7) — guarantees at least one card.
  // Reached when no other rule fired, which in practice is the
  // "periode kosong" state (no activity in the last 7 days).
  if (cards.length === 0) {
    cards.push({
      variant: 'progress',
      text:
        history7d.length === 0
          ? buildEmptyPeriodText()
          : buildSteadyText(),
    });
  }

  // Sort by priority and cap at MAX_CARDS. Use a stable sort key so
  // identical-priority cards keep their insertion order (which itself
  // walks DIMENSIONS deterministically).
  cards.sort((a, b) => VARIANT_PRIORITY[a.variant] - VARIANT_PRIORITY[b.variant]);
  const trimmed = cards.slice(0, MAX_CARDS);

  // Final length normalisation. Every text in [50, 280] (Req 9.2).
  return trimmed.map((c) => ({
    variant: c.variant,
    text: enforceLength(c.text),
  }));
}

/* ------------------------------------------------------------------ */
/* Length enforcer                                                     */
/* ------------------------------------------------------------------ */

/**
 * Normalise an insight string into `[INSIGHT_TEXT_MIN, INSIGHT_TEXT_MAX]`
 * characters.
 *
 * Algorithm:
 *   1. While the string is shorter than `INSIGHT_TEXT_MIN`, append the
 *      Bahasa Indonesia motivational filler. The loop guarantees
 *      termination because `FILLER_ID` is non-empty.
 *   2. If the string exceeds `INSIGHT_TEXT_MAX`, truncate at the last
 *      word boundary (space) inside the `[0, INSIGHT_TEXT_MAX)` window
 *      and append `'…'` (single code unit, U+2026).
 *      - The cut is gated on `lastSpace >= INSIGHT_TEXT_MIN - 1` so the
 *        truncated prefix plus the ellipsis stays at or above
 *        `INSIGHT_TEXT_MIN`.
 *      - When no usable word boundary exists in that window (extremely
 *        long single token), we hard-cut at `INSIGHT_TEXT_MAX - 1`
 *        which still yields a legal length of `INSIGHT_TEXT_MAX`.
 *
 * The two clauses cannot fight each other: padding only happens before
 * truncation, and truncation only happens once. Output length is
 * always in `[INSIGHT_TEXT_MIN, INSIGHT_TEXT_MAX]` for any non-empty
 * input.
 *
 * @internal Exported for property tests.
 */
export function enforceLength(text: string): string {
  let out = text;
  while (out.length < INSIGHT_TEXT_MIN) {
    out = out + FILLER_ID;
  }
  if (out.length > INSIGHT_TEXT_MAX) {
    const window = out.slice(0, INSIGHT_TEXT_MAX);
    const lastSpace = window.lastIndexOf(' ');
    const prefix =
      lastSpace >= INSIGHT_TEXT_MIN - 1
        ? out.slice(0, lastSpace)
        : out.slice(0, INSIGHT_TEXT_MAX - 1);
    out = prefix + '…';
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Builders (text templates)                                           */
/* ------------------------------------------------------------------ */

/**
 * Format a delta as a signed, single-decimal Bahasa Indonesia string
 * using a comma as the decimal separator (mirrors local convention).
 * Always operates on the absolute value because the sign is conveyed
 * by the surrounding copy ("naik" vs "turun").
 */
function formatPoints(delta: number): string {
  const abs = Math.abs(delta);
  // One decimal so the message is precise without becoming noisy.
  return abs.toFixed(1).replace('.', ',');
}

function buildGoalCompletedText(): string {
  return (
    'Selamat, target belajar harianmu sudah tercapai hari ini. ' +
    'Pertahankan ritme ini agar progres mingguanmu tetap stabil dan terus terlihat di dashboard.'
  );
}

function buildStreakText(streak: number): string {
  return (
    `Kamu sudah aktif berlatih ${streak} hari berturut-turut. ` +
    'Konsistensi seperti ini adalah kunci progres jangka panjang dalam belajar Bahasa Inggris.'
  );
}

function buildTrendUpText(dim: Dimension, delta: number): string {
  const label = DIM_LABEL_ID[dim];
  return (
    `Skor ${label} naik ${formatPoints(delta)} poin dibanding pekan lalu. ` +
    'Pertahankan pola latihanmu agar tren positif ini terus berlanjut.'
  );
}

function buildTrendDownText(dim: Dimension, delta: number): string {
  const label = DIM_LABEL_ID[dim];
  return (
    `Skor ${label} turun ${formatPoints(delta)} poin pekan ini. ` +
    'Coba alokasikan latihan tambahan pada area tersebut agar bisa pulih kembali pekan depan.'
  );
}

function buildLowestText(lowest: readonly Dimension[]): string {
  if (lowest.length >= 2) {
    const a = DIM_LABEL_ID[lowest[0]];
    const b = DIM_LABEL_ID[lowest[1]];
    return (
      `Dua dimensi terlemah saat ini adalah ${a} dan ${b}. ` +
      'Fokuskan latihan pada kedua area ini agar profil kemampuanmu menjadi lebih seimbang.'
    );
  }
  const label = DIM_LABEL_ID[lowest[0]];
  return (
    `Dimensi terlemah saat ini adalah ${label}. ` +
    'Fokuskan latihan pada area ini agar profil kemampuanmu menjadi lebih seimbang dari pekan ke pekan.'
  );
}

function buildEmptyPeriodText(): string {
  return (
    'Belum ada aktivitas yang tercatat dalam 7 hari terakhir. ' +
    'Mulai sesi singkat hari ini untuk menjaga ritme belajar Bahasa Inggrismu agar progresnya kembali terlihat di dashboard.'
  );
}

function buildSteadyText(): string {
  return (
    'Belum ada perubahan signifikan pada profil kemampuanmu pekan ini. ' +
    'Tetap konsisten berlatih sedikit setiap hari agar progres mingguanmu tumbuh stabil dari waktu ke waktu.'
  );
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/**
 * Return the dimension(s) with the lowest score in `scores`. The walk
 * follows the canonical `DIMENSIONS` order so ties are resolved
 * deterministically (helpful for property tests). When 3+ dimensions
 * tie at the minimum we cap the result at 2 to keep downstream copy
 * compact.
 *
 * @internal Exported for property tests.
 */
export function findLowestDims(
  scores: Record<Dimension, number>,
): Dimension[] {
  let min = Number.POSITIVE_INFINITY;
  for (const dim of DIMENSIONS) {
    if (scores[dim] < min) min = scores[dim];
  }
  const tied = DIMENSIONS.filter((d) => scores[d] === min);
  return tied.slice(0, 2);
}
