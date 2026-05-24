/**
 * Barrel export for the `domain/profile` module.
 *
 * Pure, framework-free helpers for evolving a Learner's `SkillProfile`
 * (Req 1.3, 5.1, 5.4). Safe to import from any layer.
 */

export { round1, updateDimension } from './updater';
export {
  VERIFICATION_THRESHOLD,
  evaluatedCount,
  isVerified,
} from './verification';
export type { AttemptSummary } from './verification';
export {
  applyExerciseScore,
  bumpEvaluatedCount,
  computeVerified,
} from './aggregate';
