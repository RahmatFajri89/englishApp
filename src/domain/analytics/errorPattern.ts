/**
 * Error pattern analyzer (pure, domain).
 *
 * Aggregate `Attempt.corrections` per `ErrorCategory` dari history
 * Learner. Hasilnya menampilkan kategori error yang paling sering
 * muncul + trend (this period vs previous period).
 *
 * Pure: tidak menyentuh DOM/fetch/IndexedDB/Date.now.
 *
 * Output dipakai `<ErrorPatternAnalysis>` di Dashboard.
 */

import type { Attempt } from '../entities';
import { ERROR_CATEGORIES, type ErrorCategory } from '../types';

/** Satu baris di tabel pola error. */
export interface ErrorPatternRow {
  category: ErrorCategory;
  /** Bahasa Indonesia label. */
  label: string;
  /** Penjelasan singkat kategori. */
  description: string;
  /** Frekuensi pada periode utama (mis. 30 hari). */
  count: number;
  /** Frekuensi pada periode pembanding (mis. 30 hari sebelumnya). */
  previousCount: number;
  /** Persentase dari total error di periode utama (0-100). */
  percentage: number;
  /** Delta (count - previousCount). */
  delta: number;
  /** Severity warna untuk UI. */
  severity: 'high' | 'medium' | 'low';
}

export interface ErrorPatternResult {
  /** Total error di periode utama. */
  totalCurrent: number;
  /** Total error di periode pembanding. */
  totalPrevious: number;
  /** Baris terurut count DESC (paling sering dulu). */
  rows: ErrorPatternRow[];
  /** Top 3 untuk highlight. */
  topThree: ErrorPatternRow[];
}

/* ---------------------------------------------------------------- */
/* Static labels & descriptions per ErrorCategory                    */
/* ---------------------------------------------------------------- */

const CAT_LABEL: Record<ErrorCategory, string> = {
  tense: 'Tense',
  subject_verb_agreement: 'Subject-Verb Agreement',
  article: 'Artikel (a/an/the)',
  preposition: 'Preposisi',
  word_choice: 'Pilihan Kata',
  spelling: 'Ejaan',
  punctuation: 'Tanda Baca',
  sentence_structure: 'Struktur Kalimat',
  coherence: 'Koherensi',
  register: 'Register/Formalitas',
};

const CAT_DESCRIPTION: Record<ErrorCategory, string> = {
  tense:
    'Penggunaan bentuk kata kerja yang salah untuk waktu (past, present, future, perfect).',
  subject_verb_agreement:
    'Kesesuaian antara subjek dan kata kerja (mis. "she go" → "she goes").',
  article:
    'Penggunaan a/an/the yang tidak tepat atau dilewatkan.',
  preposition:
    'Pilihan preposisi yang salah (mis. "depend on" bukan "depend of").',
  word_choice:
    'Kata yang dipakai tidak cocok dengan konteks (mis. "say" vs "tell").',
  spelling: 'Kesalahan eja (mis. "recieve" → "receive").',
  punctuation:
    'Tanda baca yang hilang/salah (koma, titik, apostrof, tanda tanya).',
  sentence_structure:
    'Susunan kalimat tidak natural — run-on sentence, fragmen, urutan kata salah.',
  coherence:
    'Alur ide kurang jelas — paragraf tidak terhubung, transisi lemah.',
  register:
    'Tingkat formalitas tidak tepat untuk konteks (mis. "gonna" di email formal).',
};

/* ---------------------------------------------------------------- */
/* Severity & helpers                                                */
/* ---------------------------------------------------------------- */

/**
 * Severity berdasarkan percentage dari total errors di periode utama.
 *   - high   : ≥25% — fokus utama
 *   - medium : 10-24% — perlu perhatian
 *   - low    : <10% — minor
 */
function severityFor(percentage: number): ErrorPatternRow['severity'] {
  if (percentage >= 25) return 'high';
  if (percentage >= 10) return 'medium';
  return 'low';
}

/* ---------------------------------------------------------------- */
/* Main analyzer                                                     */
/* ---------------------------------------------------------------- */

export interface ErrorPatternInput {
  /** Attempts completed dalam periode utama (mis. 30 hari terakhir). */
  current: readonly Attempt[];
  /** Attempts completed dalam periode pembanding (mis. 30 hari sebelumnya). */
  previous?: readonly Attempt[];
}

/**
 * Aggregate corrections dari attempts dan hasilkan tabel pola error.
 *
 * Hanya menghitung Attempt dengan `corrections.length > 0` (writing
 * yang sudah dievaluasi). Speaking attempts diabaikan karena
 * `corrections` tidak digunakan untuk pelafalan.
 */
export function analyzeErrorPatterns(
  input: ErrorPatternInput,
): ErrorPatternResult {
  const { current, previous = [] } = input;

  // Count per category — current.
  const currentCounts: Record<ErrorCategory, number> = createEmptyCounter();
  for (const attempt of current) {
    if (!attempt.corrections) continue;
    for (const c of attempt.corrections) {
      currentCounts[c.category] += 1;
    }
  }

  // Count per category — previous.
  const previousCounts: Record<ErrorCategory, number> = createEmptyCounter();
  for (const attempt of previous) {
    if (!attempt.corrections) continue;
    for (const c of attempt.corrections) {
      previousCounts[c.category] += 1;
    }
  }

  const totalCurrent = sumValues(currentCounts);
  const totalPrevious = sumValues(previousCounts);

  // Build rows.
  const rows: ErrorPatternRow[] = ERROR_CATEGORIES
    .map<ErrorPatternRow>((cat) => {
      const count = currentCounts[cat];
      const previousCount = previousCounts[cat];
      const percentage =
        totalCurrent > 0 ? Math.round((count / totalCurrent) * 1000) / 10 : 0;
      return {
        category: cat,
        label: CAT_LABEL[cat],
        description: CAT_DESCRIPTION[cat],
        count,
        previousCount,
        percentage,
        delta: count - previousCount,
        severity: severityFor(percentage),
      };
    })
    .filter((r) => r.count > 0 || r.previousCount > 0)
    .sort((a, b) => {
      // Primary sort: count DESC.
      if (a.count !== b.count) return b.count - a.count;
      // Tiebreaker: canonical category order.
      return (
        ERROR_CATEGORIES.indexOf(a.category) -
        ERROR_CATEGORIES.indexOf(b.category)
      );
    });

  const topThree = rows.slice(0, 3);

  return {
    totalCurrent,
    totalPrevious,
    rows,
    topThree,
  };
}

/* ---------------------------------------------------------------- */
/* Internal helpers                                                  */
/* ---------------------------------------------------------------- */

function createEmptyCounter(): Record<ErrorCategory, number> {
  const out = {} as Record<ErrorCategory, number>;
  for (const cat of ERROR_CATEGORIES) {
    out[cat] = 0;
  }
  return out;
}

function sumValues(counter: Record<ErrorCategory, number>): number {
  let sum = 0;
  for (const cat of ERROR_CATEGORIES) sum += counter[cat];
  return sum;
}
