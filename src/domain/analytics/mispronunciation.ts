/**
 * Mispronunciation breakdown analyzer (pure, domain).
 *
 * Klasifikasi per-word score hasil Pronunciation_Scorer ke dalam
 * band kualitas (excellent/good/fair/poor) untuk visualisasi
 * detail di History → Detail view.
 *
 * Tidak menyentuh DOM/fetch/IndexedDB/Date.now. Cocok untuk PBT.
 */

import type { PerWordScore } from '@/domain/scoring';

/** Band kualitas pelafalan. */
export type PronunciationBand = 'excellent' | 'good' | 'fair' | 'poor';

/** Threshold per band — sejalan dengan domain MISPRONOUNCED_THRESHOLD=60. */
export const BAND_THRESHOLDS: Record<PronunciationBand, { min: number; max: number }> = {
  excellent: { min: 85, max: 100 },
  good: { min: 70, max: 84 },
  fair: { min: 60, max: 69 },
  poor: { min: 0, max: 59 },
};

/** Bahasa Indonesia label untuk UI. */
export const BAND_LABEL: Record<PronunciationBand, string> = {
  excellent: 'Sangat baik',
  good: 'Baik',
  fair: 'Cukup',
  poor: 'Perlu latihan',
};

/** Helper: cari band untuk satu skor. */
export function classifyScore(score: number): PronunciationBand {
  if (score >= BAND_THRESHOLDS.excellent.min) return 'excellent';
  if (score >= BAND_THRESHOLDS.good.min) return 'good';
  if (score >= BAND_THRESHOLDS.fair.min) return 'fair';
  return 'poor';
}

/** Detail per kata setelah klasifikasi. */
export interface BandedWord {
  word: string;
  score: number;
  band: PronunciationBand;
  mispronounced: boolean;
}

/** Statistik agregat per band. */
export interface BandStats {
  band: PronunciationBand;
  label: string;
  count: number;
  percentage: number; // 0-100
}

/** Hasil utuh breakdown. */
export interface MispronunciationBreakdown {
  /** Jumlah kata di transkrip. */
  totalWords: number;
  /** Jumlah kata mispronounced (score < 60). */
  poorCount: number;
  /** Persentase akurasi: words dengan score ≥ 60 / total × 100. */
  accuracyPercentage: number;
  /** Rata-rata skor (integer, 0-100). */
  averageScore: number;
  /** Statistik per band (4 entries selalu, urut: excellent → poor). */
  stats: BandStats[];
  /** Kata-kata mispronounced (poor) untuk fokus latihan. */
  poorWords: BandedWord[];
  /** Semua kata dengan band info untuk render visual. */
  bandedWords: BandedWord[];
}

const BAND_ORDER: PronunciationBand[] = ['excellent', 'good', 'fair', 'poor'];

/**
 * Analyze perWordScores → breakdown lengkap dengan statistik.
 *
 * Empty input → semua zero, accuracy 0 (defensive default).
 */
export function analyzeMispronunciation(
  perWordScores: readonly PerWordScore[],
): MispronunciationBreakdown {
  const totalWords = perWordScores.length;

  if (totalWords === 0) {
    return {
      totalWords: 0,
      poorCount: 0,
      accuracyPercentage: 0,
      averageScore: 0,
      stats: BAND_ORDER.map((band) => ({
        band,
        label: BAND_LABEL[band],
        count: 0,
        percentage: 0,
      })),
      poorWords: [],
      bandedWords: [],
    };
  }

  // Klasifikasi tiap kata.
  const bandedWords: BandedWord[] = perWordScores.map((w) => ({
    word: w.word,
    score: w.score,
    band: classifyScore(w.score),
    mispronounced: w.mispronounced,
  }));

  // Count per band.
  const counts: Record<PronunciationBand, number> = {
    excellent: 0,
    good: 0,
    fair: 0,
    poor: 0,
  };
  let totalScore = 0;
  for (const bw of bandedWords) {
    counts[bw.band] += 1;
    totalScore += bw.score;
  }

  // Stats array urut canonical.
  const stats: BandStats[] = BAND_ORDER.map((band) => ({
    band,
    label: BAND_LABEL[band],
    count: counts[band],
    percentage: Math.round((counts[band] / totalWords) * 1000) / 10,
  }));

  // Akurasi = non-poor / total × 100.
  const nonPoor = counts.excellent + counts.good + counts.fair;
  const accuracyPercentage = Math.round((nonPoor / totalWords) * 1000) / 10;

  const averageScore = Math.round(totalScore / totalWords);

  const poorWords = bandedWords.filter((w) => w.band === 'poor');

  return {
    totalWords,
    poorCount: counts.poor,
    accuracyPercentage,
    averageScore,
    stats,
    poorWords,
    bandedWords,
  };
}
