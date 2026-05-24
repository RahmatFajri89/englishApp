/**
 * `<ErrorPatternAnalysis>` — visualisasi pola error dari writing
 * attempts dalam tabel + progress bar.
 *
 * Tugas:
 *  - Render hero: "Pola error tulisanmu"
 *  - Total errors di periode + comparison vs periode sebelumnya
 *  - Tabel kategori dengan: label + count + bar percentage + trend
 *  - Klik baris → expand untuk lihat description + CTA ke Theory
 *
 * Empty state: bila belum ada error data, tampilkan pesan informatif.
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronRight,
  FileSearch,
  Minus,
} from 'lucide-react';

import type {
  ErrorPatternResult,
  ErrorPatternRow,
} from '@/domain/analytics/errorPattern';

export interface ErrorPatternAnalysisProps {
  result: ErrorPatternResult;
  /** Range hari periode utama (default 30). */
  rangeDays?: 7 | 30 | 90;
  testId?: string;
}

const SEVERITY_BAR_COLOR: Record<ErrorPatternRow['severity'], string> = {
  high: 'bg-speak-500',
  medium: 'bg-streak-500',
  low: 'bg-brand-400',
};

const SEVERITY_LABEL: Record<ErrorPatternRow['severity'], string> = {
  high: 'Tinggi',
  medium: 'Sedang',
  low: 'Rendah',
};

const SEVERITY_BADGE: Record<ErrorPatternRow['severity'], string> = {
  high: 'badge bg-speak-100 text-speak-800 dark:bg-speak-950/60 dark:text-speak-300',
  medium:
    'badge bg-streak-100 text-streak-800 dark:bg-streak-950/60 dark:text-streak-300',
  low: 'badge bg-brand-100 text-brand-800 dark:bg-brand-950/60 dark:text-brand-300',
};

export function ErrorPatternAnalysis({
  result,
  rangeDays = 30,
  testId = 'error-pattern-analysis',
}: ErrorPatternAnalysisProps): JSX.Element {
  const [expanded, setExpanded] = useState<string | null>(null);

  if (result.totalCurrent === 0) {
    return (
      <section className="space-y-3" data-testid={testId}>
        <div className="flex items-center gap-2 px-1">
          <FileSearch className="h-4 w-4 text-brand-600 dark:text-brand-400" />
          <h2 className="text-sm font-bold">Pola error tulisan</h2>
        </div>
        <div className="surface flex flex-col items-center gap-2 p-6 text-center">
          <p className="label-eyebrow">Belum ada data</p>
          <p className="text-sm text-stone-600 dark:text-surface-300">
            Selesaikan minimal 1 latihan writing dengan AI provider aktif
            untuk melihat pola error.
          </p>
        </div>
      </section>
    );
  }

  const totalDelta = result.totalCurrent - result.totalPrevious;
  const totalDeltaPercent =
    result.totalPrevious > 0
      ? Math.round(((totalDelta / result.totalPrevious) * 100) * 10) / 10
      : null;

  return (
    <section className="space-y-3" data-testid={testId}>
      <div className="flex items-center gap-2 px-1">
        <FileSearch className="h-4 w-4 text-brand-600 dark:text-brand-400" />
        <h2 className="text-sm font-bold">Pola error tulisan</h2>
      </div>

      {/* Summary hero */}
      <div className="surface-elevated p-5">
        <div className="flex items-end gap-4">
          <div>
            <p className="label-eyebrow">{rangeDays} hari terakhir</p>
            <p className="text-display text-display-lg font-extrabold text-stone-900 dark:text-white">
              {result.totalCurrent}
            </p>
            <p className="text-xs text-stone-500 dark:text-surface-300">
              total error
            </p>
          </div>
          {totalDeltaPercent !== null ? (
            <div className="mb-2 inline-flex items-center gap-1.5 text-sm">
              {totalDelta < 0 ? (
                <>
                  <ArrowDown className="h-4 w-4 text-write-600 dark:text-write-400" />
                  <span className="font-semibold text-write-700 dark:text-write-400">
                    {totalDelta} ({totalDeltaPercent}%)
                  </span>
                  <span className="text-stone-500">vs periode lalu — bagus!</span>
                </>
              ) : totalDelta > 0 ? (
                <>
                  <ArrowUp className="h-4 w-4 text-speak-600 dark:text-speak-400" />
                  <span className="font-semibold text-speak-700 dark:text-speak-400">
                    +{totalDelta} (+{totalDeltaPercent}%)
                  </span>
                  <span className="text-stone-500">vs periode lalu</span>
                </>
              ) : (
                <>
                  <Minus className="h-4 w-4 text-stone-500" />
                  <span className="text-stone-500">Stabil vs periode lalu</span>
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {/* Detail rows */}
      <div className="surface divide-y divide-surface-200 dark:divide-surface-800">
        {result.rows.map((row) => {
          const isOpen = expanded === row.category;
          return (
            <div key={row.category} data-testid={`error-row-${row.category}`}>
              <button
                type="button"
                className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-surface-50 dark:hover:bg-surface-800/60"
                onClick={() => setExpanded(isOpen ? null : row.category)}
                aria-expanded={isOpen}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-bold text-stone-900 dark:text-white">
                      {row.label}
                    </p>
                    <span className={SEVERITY_BADGE[row.severity]}>
                      {SEVERITY_LABEL[row.severity]}
                    </span>
                  </div>
                  {/* Progress bar */}
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-100 dark:bg-surface-800">
                      <div
                        className={`h-full rounded-full transition-all ${SEVERITY_BAR_COLOR[row.severity]}`}
                        style={{ width: `${Math.min(100, row.percentage)}%` }}
                      />
                    </div>
                    <span className="text-display text-xs font-bold text-stone-700 dark:text-surface-100">
                      {row.percentage}%
                    </span>
                  </div>
                </div>

                <div className="text-right">
                  <p className="text-display text-xl font-extrabold text-stone-900 dark:text-white">
                    {row.count}
                  </p>
                  {row.delta !== 0 ? (
                    <p
                      className={`text-[10px] font-semibold ${
                        row.delta < 0
                          ? 'text-write-700 dark:text-write-400'
                          : 'text-speak-700 dark:text-speak-400'
                      }`}
                    >
                      {row.delta > 0 ? '+' : ''}
                      {row.delta}
                    </p>
                  ) : (
                    <p className="text-[10px] text-stone-400">—</p>
                  )}
                </div>

                {isOpen ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />
                )}
              </button>

              {isOpen ? (
                <div className="border-t border-surface-200 bg-surface-50 px-4 py-3 dark:border-surface-800 dark:bg-surface-900/50">
                  <p className="text-sm leading-relaxed text-stone-700 dark:text-surface-100">
                    {row.description}
                  </p>
                  <Link
                    to="/theory"
                    className="btn-ghost mt-3 text-xs"
                    data-testid={`error-row-${row.category}-theory`}
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    Pelajari teori {row.label}
                  </Link>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default ErrorPatternAnalysis;
