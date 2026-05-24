/**
 * `<TheoryPanel>` — penjelasan teori dwibahasa untuk koreksi (task 14.3,
 * Req 4.1, 4.3, 4.6).
 *
 * Tugas:
 *  - Render `TheoryExplanation` dalam mode `'single'` (hanya Bahasa
 *    Indonesia) atau `'bilingual'` (dua kolom paralel ID dan EN).
 *  - Mode `'bilingual'` memakai grid dua kolom yang stabil pada
 *    container ≥360 px (Req 4.3) tanpa scroll horizontal — kolom
 *    diberi `min-w-0` dan `overflow-wrap-anywhere` agar teks panjang
 *    tidak meluap. Pada lebar di bawah 360 px (mis. perangkat lama),
 *    grid otomatis kolaps menjadi dua baris vertikal melalui kelas
 *    Tailwind `grid-cols-1 sm:grid-cols-2`.
 *  - Bila `enText` kosong saat mode `'bilingual'` (Req 4.6), kolom
 *    kanan menampilkan indikator "Versi Bahasa Inggris belum tersedia";
 *    `data-en-missing="true"` dipasang untuk pengujian.
 *  - Bila `isFallback=true`, tampilkan badge "Penjelasan template
 *    offline" untuk membedakan template lokal dari hasil LLM live
 *    (sinergi dengan Req 4.5).
 *  - Contoh dirender sebagai daftar pasangan EN/ID; minimum 1, maksimum
 *    3 (kontrak generator).
 *
 * Komponen ini sengaja stateless: tidak memanggil Theory_Explainer
 * sendiri. Caller (`<WritingPage>`/`<CorrectionList>` flow) yang
 * me-fetch atau memilih dari cache dan kemudian melewatkan data ke
 * komponen ini. Pendekatan ini menjaga waktu render ≤2 detik (Req 3.4)
 * karena hanya ada DOM commit tanpa I/O.
 *
 * _Requirements: 4.1, 4.3, 4.6_
 */

import { useTranslation } from 'react-i18next';

import type { TheoryExplanation } from '@/domain/entities';

export type TheoryPanelMode = 'single' | 'bilingual';

export interface TheoryPanelProps {
  /** Data penjelasan teori (ID + opsional EN + contoh). */
  explanation: TheoryExplanation;
  /**
   * Mode tampilan:
   *  - `'single'`: hanya kolom Bahasa Indonesia.
   *  - `'bilingual'`: dua kolom paralel; kolom kanan menampilkan
   *    indikator saat `enText` kosong (Req 4.6).
   */
  mode?: TheoryPanelMode;
  /** Class tambahan untuk wrapper terluar. */
  className?: string;
}

export function TheoryPanel({
  explanation,
  mode = 'single',
  className,
}: TheoryPanelProps): JSX.Element {
  const { t } = useTranslation();
  const enMissing = !explanation.enText || explanation.enText.trim().length === 0;

  const wrapperClass = [
    'theory-panel rounded-md border border-slate-200 bg-white p-4 text-sm leading-relaxed text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
    className ?? '',
  ]
    .filter((s) => s.length > 0)
    .join(' ');

  const isBilingual = mode === 'bilingual';

  return (
    <section
      className={wrapperClass}
      data-testid="theory-panel"
      data-mode={mode}
      data-en-missing={isBilingual && enMissing ? 'true' : 'false'}
      aria-label={`Penjelasan teori: ${explanation.category}`}
    >
      {explanation.isFallback ? (
        <p
          className="theory-panel__fallback mb-2 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-100"
          data-testid="theory-panel-fallback"
          role="status"
        >
          {t('theory.fallbackBadge')}
        </p>
      ) : null}

      <div
        className={
          isBilingual
            ? // `grid-cols-1 sm:grid-cols-2` membuat dua kolom mulai dari
              // breakpoint Tailwind `sm` (640 px) ke atas. Untuk container
              // 360..640 px kolom tetap dua menggunakan utility custom di
              // bawah; `min-w-0` mencegah overflow.
              'grid gap-4 grid-cols-1 sm:grid-cols-2 [@media(min-width:360px)]:grid-cols-2'
            : 'flex flex-col gap-4'
        }
      >
        <div className="theory-panel__column theory-panel__column--id min-w-0 break-words">
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            {t('theory.indonesianHeading')}
          </h4>
          <p
            className="theory-panel__id-text"
            data-testid="theory-panel-id-text"
            // `overflow-wrap: anywhere` melalui inline style menghindari
            // scroll horizontal pada kata panjang/URL — komplemen
            // `min-w-0` di parent grid.
            style={{ overflowWrap: 'anywhere' }}
          >
            {explanation.idText}
          </p>
        </div>

        {isBilingual ? (
          <div className="theory-panel__column theory-panel__column--en min-w-0 break-words">
            <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              {t('theory.englishHeading')}
            </h4>
            {enMissing ? (
              <p
                className="theory-panel__en-missing text-slate-500 italic dark:text-slate-400"
                data-testid="theory-panel-en-missing"
                role="status"
              >
                {t('theory.englishUnavailable')}
              </p>
            ) : (
              <p
                className="theory-panel__en-text"
                data-testid="theory-panel-en-text"
                style={{ overflowWrap: 'anywhere' }}
              >
                {explanation.enText}
              </p>
            )}
          </div>
        ) : null}
      </div>

      {explanation.examples.length > 0 ? (
        <div className="theory-panel__examples mt-3">
          <h5 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
            {t('theory.examplesHeading')}
          </h5>
          <ul
            className="flex flex-col gap-1.5"
            role="list"
            data-testid="theory-panel-examples"
          >
            {explanation.examples.map((ex, idx) => (
              <li
                key={`${ex.en}-${idx}`}
                className="rounded bg-slate-50 px-2 py-1 dark:bg-slate-800"
                data-testid="theory-panel-example"
              >
                <span className="block">
                  <span className="font-medium">EN:</span> {ex.en}
                </span>
                <span className="block">
                  <span className="font-medium">ID:</span> {ex.id}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

export default TheoryPanel;
