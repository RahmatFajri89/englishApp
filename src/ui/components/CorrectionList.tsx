/**
 * `<CorrectionList>` — daftar koreksi grammar/style hasil
 * Grammar_Evaluator (task 14.3, Req 3.4).
 *
 * Tugas:
 *  - Render setiap `Correction` sebagai item klikabel; saat di-tap,
 *    callback `onCorrectionTap(correction)` dipanggil sehingga halaman
 *    Writing dapat membuka `<TheoryPanel>` dengan penjelasan teori
 *    (Req 3.4 mensyaratkan render ≤2 detik). Komponen ini hanya
 *    presentational; latensi render didorong oleh kesederhanaan markup
 *    (tanpa fetch, tanpa animasi mahal).
 *  - Jika daftar kosong, render pesan konfirmasi Bahasa Indonesia
 *    (Req 3.3 dan Req 4.5 menginginkan pesan empty state yang jelas).
 *  - Memakai `<ul role="list">` agar pembaca layar mengumumkan jumlah
 *    item; setiap item adalah `<button>` di dalam `<li>` agar mendukung
 *    keyboard activation (`Enter`/`Space`).
 *
 * _Requirements: 3.4, 4.6_
 */

import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import type { Correction } from '@/domain/entities';

export interface CorrectionListProps {
  /** Daftar koreksi (boleh kosong → render pesan konfirmasi). */
  corrections: readonly Correction[];
  /** Callback ketika satu item ditekan. */
  onCorrectionTap: (correction: Correction) => void;
  /** Class tambahan untuk wrapper `<ul>`. */
  className?: string;
}

export function CorrectionList({
  corrections,
  onCorrectionTap,
  className,
}: CorrectionListProps): JSX.Element {
  const { t } = useTranslation();

  const handleTap = useCallback(
    (correction: Correction) => () => {
      onCorrectionTap(correction);
    },
    [onCorrectionTap],
  );

  if (corrections.length === 0) {
    return (
      <p
        className="correction-list__empty text-sm text-slate-700 dark:text-slate-300"
        data-testid="correction-list-empty"
        role="status"
      >
        {t('corrections.empty')}
      </p>
    );
  }

  const listClass = [
    'correction-list flex flex-col gap-2',
    className ?? '',
  ]
    .filter((s) => s.length > 0)
    .join(' ');

  return (
    <ul
      className={listClass}
      role="list"
      aria-label={t('corrections.listLabel')}
      data-testid="correction-list"
    >
      {corrections.map((correction, index) => {
        const key = `${correction.span.start}-${correction.span.end}-${index}`;
        const severityLabel =
          correction.severity === 'major'
            ? t('corrections.severity.major')
            : t('corrections.severity.minor');
        const tapHint = t('corrections.tapHint');
        const ariaLabel = `${correction.original} → ${correction.suggestion}. ${severityLabel}. ${tapHint}`;
        return (
          <li key={key} className="correction-list__item">
            <button
              type="button"
              onClick={handleTap(correction)}
              data-testid="correction-list-item"
              data-category={correction.category}
              data-severity={correction.severity}
              aria-label={ariaLabel}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-left text-sm shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700"
            >
              <div className="flex flex-wrap items-baseline gap-1">
                <span className="correction-list__original line-through decoration-red-500/70">
                  {correction.original}
                </span>
                <span aria-hidden="true">→</span>
                <span className="correction-list__suggestion font-medium text-emerald-700 dark:text-emerald-300">
                  {correction.suggestion}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <span data-testid="correction-list-item-category">
                  {t('corrections.categoryLabel')}: {correction.category}
                </span>
                <span
                  data-testid="correction-list-item-severity"
                  className={
                    correction.severity === 'major'
                      ? 'rounded bg-red-100 px-1.5 text-red-700 dark:bg-red-900/40 dark:text-red-200'
                      : 'rounded bg-slate-100 px-1.5 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                  }
                >
                  {severityLabel}
                </span>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default CorrectionList;
