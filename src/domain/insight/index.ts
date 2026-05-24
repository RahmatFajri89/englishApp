/**
 * Barrel export for the `domain/insight` module.
 *
 * Pure, framework-free generator for Dashboard `InsightCard`s
 * (Req 9.2, 9.7, 13.5). Safe to import from any layer.
 *
 * Note: task 6.4 will extend this barrel with `dashboardAggregator`.
 */

export {
  INSIGHT_TEXT_MIN,
  INSIGHT_TEXT_MAX,
  MAX_CARDS,
  SIGNIFICANT_DELTA,
  STREAK_THRESHOLD,
  enforceLength,
  findLowestDims,
  generateInsights,
} from './generator';
export type { InsightOpts } from './generator';

export { aggregate } from './dashboardAggregator';
export type {
  DashboardAggregates,
  LessonResolver,
} from './dashboardAggregator';
