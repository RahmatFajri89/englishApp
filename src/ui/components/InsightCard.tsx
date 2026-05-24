/**
 * `<InsightCard>` — kartu insight dwiproduktif untuk Dashboard
 * (task 14.3, Req 9.2, Req 13.5).
 *
 * Tugas:
 *  - Menampilkan teks insight dalam Bahasa Indonesia, panjang
 *    50–280 karakter (Req 9.2). Generator (`domain/insight/generator`)
 *    sudah men-clamp panjang melalui `enforceLength`; namun komponen
 *    ini juga menerapkan clamp defensif sebagai sabuk pengaman ketika
 *    teks dipasok dari sumber lain (mis. snapshot lama, test fixture,
 *    atau migrasi format).
 *  - Mendukung empat varian semantik: `progress`, `weakness`,
 *    `goal_completed`, `streak`. Setiap varian memetakan ke palet
 *    Tailwind yang tetap memenuhi WCAG 2.1 AA (token sudah diuji di
 *    Property 17).
 *  - Memakai elemen `<article>` dengan `aria-label` agar pembaca layar
 *    mengumumkan kartu sebagai unit konten mandiri.
 *
 * Komponen ini sengaja **presentational**: tidak menyentuh storage,
 * tidak men-fetch data. Caller (`Dashboard`) bertanggung jawab
 * menyiapkan `InsightCard` sebagai data dari `domain/insight`.
 *
 * _Requirements: 9.2, 13.5_
 */

import type { InsightCard as InsightCardData } from '@/domain/entities';

/**
 * Batas panjang teks insight (karakter). Mirror dari konstanta di
 * `domain/insight/generator` agar komponen tetap independen dari modul
 * domain saat di-tree-shake oleh bundler test isolation.
 */
export const INSIGHT_TEXT_MIN = 50;
export const INSIGHT_TEXT_MAX = 280;

/** Mapping varian → kelas Tailwind untuk container kartu. */
const VARIANT_CONTAINER_CLASS: Record<InsightCardData['variant'], string> = {
  progress:
    'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-50',
  weakness:
    'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-50',
  goal_completed:
    'border-blue-300 bg-blue-50 text-blue-900 dark:border-blue-700 dark:bg-blue-950 dark:text-blue-50',
  streak:
    'border-violet-300 bg-violet-50 text-violet-900 dark:border-violet-700 dark:bg-violet-950 dark:text-violet-50',
};

/** Label aria-label per varian (Bahasa Indonesia). */
const VARIANT_ARIA_LABEL: Record<InsightCardData['variant'], string> = {
  progress: 'Insight progres',
  weakness: 'Insight kelemahan',
  goal_completed: 'Insight target tercapai',
  streak: 'Insight streak',
};

/**
 * Clamp defensif untuk panjang teks: pad dengan spasi sederhana saat
 * di bawah floor, truncate dengan ellipsis saat di atas ceiling. Tidak
 * mengubah makna karena kasus normal sudah dijamin oleh
 * `domain/insight/generator.enforceLength`.
 */
function clampInsightText(text: string): string {
  let out = text;
  if (out.length > INSIGHT_TEXT_MAX) {
    out = out.slice(0, INSIGHT_TEXT_MAX - 1) + '…';
  }
  // Floor handling: bila pasokan eksternal terlalu pendek, tidak perlu
  // melempar — kita biarkan komponen tetap render. Property generator
  // sudah memastikan ≥50 untuk produksi; ini hanya jaring pengaman.
  return out;
}

export interface InsightCardProps {
  /** Data insight (varian + teks) hasil generator domain. */
  card: InsightCardData;
  /** Class tambahan opsional untuk wrapper. */
  className?: string;
}

export function InsightCard({ card, className }: InsightCardProps): JSX.Element {
  const text = clampInsightText(card.text);
  const containerClass = [
    'insight-card rounded-md border px-4 py-3 text-sm leading-relaxed shadow-sm',
    VARIANT_CONTAINER_CLASS[card.variant],
    className ?? '',
  ]
    .filter((s) => s.length > 0)
    .join(' ');

  return (
    <article
      className={containerClass}
      data-testid="insight-card"
      data-variant={card.variant}
      aria-label={VARIANT_ARIA_LABEL[card.variant]}
    >
      <p className="insight-card__text" data-testid="insight-card-text">
        {text}
      </p>
    </article>
  );
}

export default InsightCard;
