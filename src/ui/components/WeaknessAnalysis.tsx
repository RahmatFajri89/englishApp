/**
 * `<WeaknessAnalysis>` — visualisasi 3 dimensi terlemah dengan
 * rekomendasi konkret untuk improvement.
 *
 * Tugas:
 *  - Render hero: "Fokus belajarmu minggu ini"
 *  - 3 card weakness, sorted lowest first
 *  - Per card: dimensi label + skor + trend arrow + diagnosis +
 *    action plan numbered list + CTA link ke Theory.
 *  - Severity color: critical (red), warning (amber), info (slate).
 *
 * Presentational — analyzer logic ada di
 * `@/domain/analytics/weakness`.
 */

import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Minus,
  TrendingDown,
} from 'lucide-react';

import type {
  WeaknessAnalysisResult,
  WeaknessRecommendation,
} from '@/domain/analytics/weakness';

export interface WeaknessAnalysisProps {
  result: WeaknessAnalysisResult;
  testId?: string;
}

const SEVERITY_STYLES: Record<
  WeaknessRecommendation['severity'],
  { container: string; scoreClass: string; badgeClass: string; label: string }
> = {
  critical: {
    container: 'border-red-200 bg-red-50/60 dark:border-red-900 dark:bg-red-950/30',
    scoreClass: 'text-red-700 dark:text-red-300',
    badgeClass: 'bg-red-100 text-red-800 dark:bg-red-900/60 dark:text-red-200',
    label: 'Kritis',
  },
  warning: {
    container:
      'border-streak-200 bg-streak-50/60 dark:border-streak-900 dark:bg-streak-950/30',
    scoreClass: 'text-streak-700 dark:text-streak-300',
    badgeClass:
      'bg-streak-100 text-streak-800 dark:bg-streak-900/60 dark:text-streak-200',
    label: 'Perlu perhatian',
  },
  info: {
    container: 'border-surface-200 bg-white dark:border-surface-800 dark:bg-surface-900',
    scoreClass: 'text-stone-700 dark:text-stone-200',
    badgeClass: 'bg-surface-100 text-stone-700 dark:bg-surface-800 dark:text-surface-100',
    label: 'Cukup',
  },
};

export function WeaknessAnalysis({
  result,
  testId = 'weakness-analysis',
}: WeaknessAnalysisProps): JSX.Element {
  return (
    <section className="space-y-3" data-testid={testId}>
      <div className="flex items-center gap-2 px-1">
        <TrendingDown className="h-4 w-4 text-streak-600 dark:text-streak-400" />
        <h2 className="text-sm font-bold">Fokus belajarmu</h2>
      </div>

      {result.earlyStageNote ? (
        <p className="rounded-xl border border-surface-200 bg-surface-50 px-3.5 py-2.5 text-xs text-stone-600 dark:border-surface-800 dark:bg-surface-900 dark:text-surface-300">
          ℹ {result.earlyStageNote}
        </p>
      ) : null}

      <ul className="space-y-3" role="list">
        {result.weakest.map((w, i) => (
          <WeaknessCard key={w.dimension} weakness={w} rank={i + 1} />
        ))}
      </ul>
    </section>
  );
}

function WeaknessCard({
  weakness,
  rank,
}: {
  weakness: WeaknessRecommendation;
  rank: number;
}): JSX.Element {
  const styles = SEVERITY_STYLES[weakness.severity];

  return (
    <li
      className={[
        'rounded-2xl border p-5 shadow-soft transition-all hover:shadow-elevated',
        styles.container,
      ].join(' ')}
      data-testid={`weakness-${weakness.dimension}`}
      data-severity={weakness.severity}
    >
      {/* Header: rank + dim label + score + trend */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-xl font-bold ${styles.badgeClass}`}
          >
            #{rank}
          </div>
          <div>
            <p className="text-display text-base font-extrabold text-stone-900 dark:text-white">
              {weakness.dimensionLabel}
            </p>
            <p
              className={`badge ${styles.badgeClass} mt-0.5 inline-flex`}
            >
              {styles.label}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p
            className={`text-display text-3xl font-extrabold ${styles.scoreClass}`}
          >
            {weakness.currentScore}
          </p>
          <p className="text-[10px] uppercase tracking-wider text-stone-500 dark:text-surface-300">
            dari 100
          </p>
        </div>
      </div>

      {/* Trend indicator */}
      {weakness.trendDelta !== null ? (
        <div className="mt-3 flex items-center gap-1.5 text-xs">
          {weakness.trendDelta > 0 ? (
            <>
              <ArrowUp className="h-3.5 w-3.5 text-write-600 dark:text-write-400" />
              <span className="font-semibold text-write-700 dark:text-write-400">
                +{weakness.trendDelta}
              </span>
            </>
          ) : weakness.trendDelta < 0 ? (
            <>
              <ArrowDown className="h-3.5 w-3.5 text-speak-600 dark:text-speak-400" />
              <span className="font-semibold text-speak-700 dark:text-speak-400">
                {weakness.trendDelta}
              </span>
            </>
          ) : (
            <>
              <Minus className="h-3.5 w-3.5 text-stone-500" />
              <span className="font-semibold text-stone-600 dark:text-stone-300">
                Stabil
              </span>
            </>
          )}
          <span className="text-stone-500 dark:text-surface-300">vs 7 hari lalu</span>
        </div>
      ) : null}

      {/* Diagnosis */}
      <p className="mt-3 text-sm leading-relaxed text-stone-700 dark:text-surface-100">
        {weakness.diagnosis}
      </p>

      {/* Action plan */}
      <div className="mt-4">
        <p className="label-eyebrow mb-2">Rencana aksi</p>
        <ol className="space-y-2 text-sm" role="list">
          {weakness.actionPlan.map((step, idx) => (
            <li key={idx} className="flex gap-2.5">
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${styles.badgeClass}`}
              >
                {idx + 1}
              </span>
              <span className="text-stone-700 dark:text-surface-100">{step}</span>
            </li>
          ))}
        </ol>
      </div>

      {/* CTA */}
      <div className="mt-4 flex flex-wrap gap-2 border-t border-surface-200/60 pt-3 dark:border-surface-800/60">
        <Link
          to="/theory"
          className="btn-ghost text-xs"
          data-testid={`weakness-${weakness.dimension}-theory`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          Pelajari teori
        </Link>
        <Link
          to="/"
          className="btn-primary text-xs"
          data-testid={`weakness-${weakness.dimension}-practice`}
        >
          Latih sekarang
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </li>
  );
}

export default WeaknessAnalysis;
