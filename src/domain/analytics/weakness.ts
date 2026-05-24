/**
 * Weakness analyzer (pure, domain).
 *
 * Mengidentifikasi 3 dimensi terlemah dari Skill_Profile dan
 * menghasilkan **rekomendasi konkret** dalam Bahasa Indonesia
 * — bukan saran generik, tapi spesifik per dimensi dengan
 * activity type yang relevan.
 *
 * Pure: tidak menyentuh DOM, fetch, IndexedDB, atau Date.now().
 * Cocok untuk property-based testing.
 *
 * Output dipakai `<WeaknessAnalysis>` component di Dashboard.
 */

import type { Dimension, ISODate } from '../types';
import { DIMENSIONS } from '../types';
import type { SkillProfile } from '../entities';

/**
 * Subset SkillProfileHistoryRecord yang dibutuhkan analyzer.
 * Disengaja TIDAK import dari `storage/db` agar domain tetap pure
 * (lapisan domain tidak boleh tahu tentang Dexie). Storage layer
 * structurally compatible — caller pass object yang punya field
 * `recordedAt` + `scores` saja.
 */
export interface ProfileHistoryEntry {
  recordedAt: ISODate;
  scores: Record<Dimension, number>;
}

/** Satu rekomendasi konkret untuk satu dimensi lemah. */
export interface WeaknessRecommendation {
  dimension: Dimension;
  /** Skor saat ini 0-100. */
  currentScore: number;
  /** Trend delta vs minggu lalu (positif = membaik). `null` bila tidak ada baseline. */
  trendDelta: number | null;
  /** Label Bahasa Indonesia untuk dimensi. */
  dimensionLabel: string;
  /** Diagnosis singkat (apa yang dimaksud dimensi ini). */
  diagnosis: string;
  /** Rekomendasi aksi konkret (apa yang sebaiknya dilakukan). */
  actionPlan: string[];
  /** Tipe lesson yang paling efektif untuk dimensi ini. */
  recommendedLessonTypes: ('speaking' | 'writing' | 'mixed')[];
  /** Severity level untuk visual coloring. */
  severity: 'critical' | 'warning' | 'info';
}

export interface WeaknessAnalysisResult {
  /** 3 dimensi terlemah, terurut dari paling lemah ke kurang lemah. */
  weakest: WeaknessRecommendation[];
  /** Saran umum bila profile masih sangat awal (≤5 evaluasi total). */
  earlyStageNote: string | null;
}

/* ------------------------------------------------------------------ */
/* Static knowledge base — diagnosis + action per dimensi              */
/* ------------------------------------------------------------------ */

/** Bahasa Indonesia label per dimensi. */
const DIM_LABEL: Record<Dimension, string> = {
  pronunciation: 'Pelafalan',
  grammar: 'Tata bahasa',
  vocabulary: 'Kosakata',
  fluency: 'Kelancaran',
  writing_coherence: 'Koherensi tulisan',
  writing_mechanics: 'Mekanika tulisan',
};

/** Diagnosis: apa arti dimensi ini secara konkret. */
const DIM_DIAGNOSIS: Record<Dimension, string> = {
  pronunciation:
    'Cara mengucapkan kata individu — bunyi vokal, konsonan, dan penekanan suku kata.',
  grammar:
    'Struktur kalimat: tense, subject-verb agreement, artikel, preposisi, urutan kata.',
  vocabulary:
    'Pilihan kata yang tepat untuk konteks — termasuk collocation dan idiom umum.',
  fluency:
    'Kelancaran berbicara: kecepatan natural, sedikit jeda/repetisi, intonasi yang tepat.',
  writing_coherence:
    'Alur ide tulisan: paragraf yang terhubung, transisi logis, fokus pada topik.',
  writing_mechanics:
    'Mekanik tulis: kapitalisasi, tanda baca, spelling, struktur paragraf.',
};

/** Action plan konkret per dimensi (2-4 langkah). */
const DIM_ACTION_PLAN: Record<Dimension, string[]> = {
  pronunciation: [
    'Lakukan latihan read-aloud minimal 5 menit per hari, fokus pada bunyi yang dianggap sulit (mis. "th", "v" vs "w").',
    'Gunakan tombol "Dengarkan model" di latihan Speaking untuk membandingkan pelafalanmu dengan native.',
    'Catat kata yang berulang skor rendah ke SRS untuk drill terstruktur.',
  ],
  grammar: [
    'Selesaikan minimal 3 latihan Writing per minggu dengan prompt yang membutuhkan tense kompleks (past perfect, conditional).',
    'Pelajari pola error utamamu di halaman Theory — fokus 1 kategori per minggu.',
    'Setelah tiap koreksi, tulis ulang kalimat dengan struktur yang benar 2-3 kali.',
  ],
  vocabulary: [
    'Tulis essay/journal 80-150 kata per hari dengan tema variatif (travel, business, opinion).',
    'Saat conversation, minta hint untuk synonyms — perluas alternatif daripada pakai kata yang sama.',
    'Bookmark vocab baru dari hasil latihan ke SRS dan review setiap pagi.',
  ],
  fluency: [
    'Lakukan monolog 30-60 detik per hari tanpa menulis dulu — biarkan natural meski ada jeda.',
    'Praktik Conversation dengan tutor AI minimal 2x seminggu, pilih skenario business/interview untuk variety.',
    'Rekam ulang kalau ada banyak "uhm/eh" — target turunkan jumlah filler 30% per minggu.',
  ],
  writing_coherence: [
    'Tulis essay terstruktur (intro-body-conclusion) minimal sekali per minggu — gunakan template B2.',
    'Pelajari connector phrase: however, furthermore, in contrast, as a result.',
    'Setelah tulis, baca ulang dan tanyakan: apakah tiap paragraf punya satu ide utama?',
  ],
  writing_mechanics: [
    'Fokus pada koreksi kategori spelling + punctuation di halaman Theory.',
    'Sebelum submit, baca ulang tulisan dan periksa: kapital di awal kalimat, koma sebelum konjungsi, periode di akhir.',
    'Pakai writing exercise tipe email/journal yang formal untuk biasakan mechanics.',
  ],
};

/** Lesson type paling efektif per dimensi (untuk recommendation). */
const DIM_RECOMMENDED_TYPES: Record<Dimension, ('speaking' | 'writing' | 'mixed')[]> = {
  pronunciation: ['speaking'],
  fluency: ['speaking', 'mixed'],
  grammar: ['writing', 'mixed'],
  vocabulary: ['writing', 'mixed'],
  writing_coherence: ['writing'],
  writing_mechanics: ['writing'],
};

/* ------------------------------------------------------------------ */
/* Severity helper                                                     */
/* ------------------------------------------------------------------ */

function severityFor(score: number): WeaknessRecommendation['severity'] {
  if (score < 40) return 'critical';
  if (score < 60) return 'warning';
  return 'info';
}

/* ------------------------------------------------------------------ */
/* Main analyzer                                                       */
/* ------------------------------------------------------------------ */

export interface WeaknessAnalysisInput {
  profile: SkillProfile;
  /**
   * History snapshots untuk hitung trend delta vs baseline ~7 hari lalu.
   * Bisa kosong; trendDelta akan `null`.
   */
  recentHistory?: readonly ProfileHistoryEntry[];
  /** Now untuk hitung baseline 7 hari lalu (pure — tidak baca Date.now). */
  now: Date;
}

/**
 * Analyze profile dan kembalikan 3 weakness terlemah dengan
 * rekomendasi konkret per dimensi.
 *
 * Tiebreaker (skor sama): urutan canonical `DIMENSIONS` (pronunciation,
 * grammar, vocabulary, fluency, writing_coherence, writing_mechanics).
 */
export function analyzeWeaknesses(
  input: WeaknessAnalysisInput,
): WeaknessAnalysisResult {
  const { profile, recentHistory = [], now } = input;

  // Baseline 7 hari lalu — snapshot terdekat sebelum cutoff.
  const sevenDaysAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const baselineEntry = [...recentHistory]
    .filter((r) => Date.parse(r.recordedAt) <= sevenDaysAgo)
    .sort((a, b) => (a.recordedAt > b.recordedAt ? -1 : 1))[0];

  // Identifikasi 3 dimensi dengan skor terendah; tiebreaker by canonical order.
  const ranked = DIMENSIONS
    .map((dim) => ({
      dim,
      score: profile.scores[dim],
      orderIndex: DIMENSIONS.indexOf(dim),
    }))
    .sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score;
      return a.orderIndex - b.orderIndex;
    })
    .slice(0, 3);

  const weakest: WeaknessRecommendation[] = ranked.map(({ dim, score }) => {
    // Display rounding: currentScore + severity dihitung dari nilai yang
    // sama supaya UI tidak inkonsisten (score 59.6 → tampil 60 +
    // severity 'info', bukan 60 + 'warning').
    const roundedScore = Math.round(score);
    const trendDelta = baselineEntry
      ? Math.round((score - baselineEntry.scores[dim]) * 10) / 10
      : null;

    return {
      dimension: dim,
      currentScore: roundedScore,
      trendDelta,
      dimensionLabel: DIM_LABEL[dim],
      diagnosis: DIM_DIAGNOSIS[dim],
      actionPlan: DIM_ACTION_PLAN[dim],
      recommendedLessonTypes: DIM_RECOMMENDED_TYPES[dim],
      severity: severityFor(roundedScore),
    };
  });

  // Early stage warning: total evaluatedCount < 5 → profile masih estimasi.
  const totalEvaluated = DIMENSIONS.reduce(
    (acc, d) => acc + (profile.evaluatedCount[d] ?? 0),
    0,
  );
  const earlyStageNote =
    totalEvaluated < 5
      ? 'Profil kamu masih estimasi — selesaikan lebih banyak latihan untuk hasil analisa yang lebih akurat.'
      : null;

  return { weakest, earlyStageNote };
}
