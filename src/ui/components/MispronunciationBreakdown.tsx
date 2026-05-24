/**
 * `<MispronunciationBreakdown>` — visualisasi detail pelafalan per
 * kata dari sebuah Speaking attempt.
 *
 * Tugas:
 *  - Hero stats: total words, accuracy %, average score
 *  - Distribusi band (excellent/good/fair/poor) sebagai progress bars
 *  - Highlight kata-kata "poor" untuk fokus latihan ulang
 *  - Word cloud: semua kata di-render dengan warna sesuai band
 *
 * Presentational — analyzer logic ada di
 * `@/domain/analytics/mispronunciation`.
 */

import {
  AlertCircle,
  CheckCircle2,
  Mic,
  TrendingUp,
} from 'lucide-react';

import type {
  BandedWord,
  MispronunciationBreakdown as Breakdown,
  PronunciationBand,
} from '@/domain/analytics/mispronunciation';

export interface MispronunciationBreakdownProps {
  breakdown: Breakdown;
  testId?: string;
}

const BAND_BAR_COLOR: Record<PronunciationBand, string> = {
  excellent: 'bg-write-500',
  good: 'bg-brand-500',
  fair: 'bg-streak-500',
  poor: 'bg-speak-500',
};

const BAND_TEXT_COLOR: Record<PronunciationBand, string> = {
  excellent: 'text-write-700 dark:text-write-400',
  good: 'text-brand-700 dark:text-brand-400',
  fair: 'text-streak-700 dark:text-streak-400',
  poor: 'text-speak-700 dark:text-speak-400',
};

const BAND_CHIP_BG: Record<PronunciationBand, string> = {
  excellent: 'bg-write-100 text-write-900 dark:bg-write-950/60 dark:text-write-200',
  good: 'bg-brand-100 text-brand-900 dark:bg-brand-950/60 dark:text-brand-200',
  fair: 'bg-streak-100 text-streak-900 dark:bg-streak-950/60 dark:text-streak-200',
  poor: 'bg-speak-100 text-speak-900 dark:bg-speak-950/60 dark:text-speak-200',
};

export function MispronunciationBreakdown({
  breakdown,
  testId = 'mispronunciation-breakdown',
}: MispronunciationBreakdownProps): JSX.Element {
  if (breakdown.totalWords === 0) {
    return (
      <div
        className="surface flex flex-col items-center gap-2 p-6 text-center"
        data-testid={`${testId}-empty`}
      >
        <p className="label-eyebrow">Belum ada data per-kata</p>
        <p className="text-sm text-stone-600 dark:text-surface-300">
          Selesaikan latihan Speaking dengan ASR aktif untuk melihat
          breakdown detail.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid={testId}>
      {/* HERO STATS — 3 metric cards */}
      <div className="grid grid-cols-3 gap-2">
        <StatCard
          icon={<Mic className="h-3.5 w-3.5" />}
          label="Total kata"
          value={breakdown.totalWords}
          tone="brand"
        />
        <StatCard
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          label="Akurasi"
          value={`${breakdown.accuracyPercentage}%`}
          tone="write"
        />
        <StatCard
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          label="Rata-rata"
          value={breakdown.averageScore}
          tone="chat"
        />
      </div>

      {/* DISTRIBUTION BARS */}
      <section className="surface p-4">
        <p className="label-eyebrow mb-3">Distribusi pelafalan</p>
        <ul className="space-y-2.5" role="list">
          {breakdown.stats.map((s) => (
            <li key={s.band} className="flex items-center gap-3">
              <span
                className={`w-28 shrink-0 text-xs font-semibold ${BAND_TEXT_COLOR[s.band]}`}
              >
                {s.label}
              </span>
              <div className="flex-1">
                <div className="h-2 overflow-hidden rounded-full bg-surface-100 dark:bg-surface-800">
                  <div
                    className={`h-full rounded-full transition-all ${BAND_BAR_COLOR[s.band]}`}
                    style={{ width: `${Math.max(2, s.percentage)}%` }}
                  />
                </div>
              </div>
              <span className="w-20 shrink-0 text-right text-xs font-semibold text-stone-700 dark:text-surface-100">
                {s.count} <span className="opacity-60">({s.percentage}%)</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {/* POOR WORDS HIGHLIGHT — focus area */}
      {breakdown.poorWords.length > 0 ? (
        <section className="surface-speak p-4">
          <div className="mb-2 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-speak-600 dark:text-speak-400" />
            <p className="label-eyebrow text-speak-700 dark:text-speak-400">
              Fokus latihan ({breakdown.poorWords.length} kata)
            </p>
          </div>
          <ul className="flex flex-wrap gap-1.5" role="list">
            {breakdown.poorWords.map((w, i) => (
              <li
                key={`${w.word}-${i}`}
                className={`badge ${BAND_CHIP_BG.poor}`}
                data-word={w.word}
              >
                {w.word}
                <span className="ml-1 opacity-60">({w.score})</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs italic text-speak-900 dark:text-speak-300">
            Tap "Rekam ulang" untuk berlatih lagi, atau dengarkan kata-kata ini di kamus.
          </p>
        </section>
      ) : (
        <section className="surface-write p-4">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-write-600 dark:text-write-400" />
            <p className="text-sm font-semibold text-write-900 dark:text-write-200">
              Tidak ada kata yang perlu perbaikan — pelafalan rapi!
            </p>
          </div>
        </section>
      )}

      {/* ALL WORDS GRID */}
      <section className="surface p-4">
        <p className="label-eyebrow mb-2">Semua kata</p>
        <ul className="flex flex-wrap gap-1.5" role="list">
          {breakdown.bandedWords.map((w, i) => (
            <WordChip key={`${w.word}-${i}`} word={w} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  tone: 'brand' | 'write' | 'chat';
}): JSX.Element {
  const surfaceClass =
    tone === 'brand'
      ? 'surface-brand'
      : tone === 'write'
      ? 'surface-write'
      : 'surface-chat';
  const textClass =
    tone === 'brand'
      ? 'text-brand-700 dark:text-brand-400'
      : tone === 'write'
      ? 'text-write-700 dark:text-write-400'
      : 'text-chat-700 dark:text-chat-400';
  return (
    <div className={`${surfaceClass} p-3`}>
      <div className={`flex items-center gap-1 ${textClass}`}>
        {icon}
        <span className="text-[10px] font-semibold uppercase tracking-wider opacity-70">
          {label}
        </span>
      </div>
      <p className={`text-display mt-1 text-xl font-extrabold ${textClass}`}>
        {value}
      </p>
    </div>
  );
}

function WordChip({ word }: { word: BandedWord }): JSX.Element {
  return (
    <li
      className={`badge ${BAND_CHIP_BG[word.band]}`}
      data-word={word.word}
      data-band={word.band}
      title={`Skor: ${word.score}`}
    >
      {word.word}
    </li>
  );
}

export default MispronunciationBreakdown;
