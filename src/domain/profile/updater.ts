/**
 * Skill_Profile dimension score updater (pure).
 *
 * Implements the weighted-average update rule mandated by Req 5.1:
 * `next = round1(0.7 * prev + 0.3 * score)` clamped to `[0, 100]`.
 *
 * This module is part of `domain/` and MUST stay pure: no DOM, no fetch,
 * no IndexedDB, no `Date.now()`. Inputs and outputs are plain numbers.
 */

/**
 * Round a finite number to 1 decimal place using half-away-from-zero
 * rounding (the default of `Math.round`).
 *
 * Implementation: `Math.round(x * 10) / 10`. Using `Math.round` avoids
 * surprises with `toFixed` that returns a string and can introduce
 * floating-point artefacts on display.
 *
 * Examples:
 *   round1(50)        // 50
 *   round1(72.34)     // 72.3
 *   round1(72.35)     // 72.4 (half rounds up to +∞ via Math.round)
 *   round1(0.05)      // 0.1
 *
 * @internal Exported for property tests. Not part of the public surface.
 */
export function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

/**
 * Clamp a number to the inclusive range `[min, max]`.
 *
 * @internal
 */
function clamp(x: number, min: number, max: number): number {
  if (x < min) return min;
  if (x > max) return max;
  return x;
}

/**
 * Update a single dimension's score given the previous score and a new
 * Exercise score, both expected to lie in `[0, 100]`.
 *
 * Formula (Req 5.1): weighted average with weight 0.7 on the previous
 * value and 0.3 on the new evaluation, rounded to 1 decimal and clamped
 * into `[0, 100]`.
 *
 * The clamp guards against:
 * - tiny floating-point overshoots such as `100.0000000001`
 * - callers passing slightly out-of-range inputs (which the function
 *   tolerates and normalises rather than throwing)
 *
 * @param prev  Previous dimension score in `[0, 100]`.
 * @param score Latest Exercise score in `[0, 100]`.
 * @returns Updated dimension score in `[0, 100]`, rounded to 1 decimal.
 */
export function updateDimension(prev: number, score: number): number {
  const weighted = 0.7 * prev + 0.3 * score;
  return clamp(round1(weighted), 0, 100);
}
