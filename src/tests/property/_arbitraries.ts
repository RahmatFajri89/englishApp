/**
 * Property-based testing arbitraries untuk domain Personalized English Learning App.
 *
 * Modul ini menyediakan generator `fast-check` yang reusable untuk seluruh
 * property test (Property 1–17 di design.md). Generator dirancang untuk:
 *
 *   - Menghasilkan instance valid menurut data model di `src/domain/types.ts`
 *     dan `src/domain/entities.ts`, sehingga test memvalidasi properti
 *     fungsional, bukan hanya parsing.
 *   - Menggunakan ruang nilai yang relevan dengan acceptance criteria
 *     (mis. skor 0..100, durasi audio ≤30 000 ms, interval SRS 1..365 hari).
 *   - Stabil saat shrinking (rentang `Date` dibatasi agar tidak meledak).
 *
 * Konvensi penamaan: `arb*` mengembalikan `fc.Arbitrary<T>`, sesuai gaya
 * idiomatic fast-check. Helper internal yang tidak diekspor diberi prefiks
 * yang sama agar mudah diidentifikasi.
 *
 * Testing Strategy (lihat design.md):
 *   - Default `numRuns` = 100 untuk properti yang mengakses I/O ringan
 *     atau alokasi non-trivial.
 *   - `numRuns` ≥ 200 untuk properti murah (no async, komputasi ringan).
 *   - Wrapper `runProp` memasang default ini dengan satu titik perubahan.
 */

import fc from 'fast-check';

import {
  CEFR_LEVELS,
  DIMENSIONS,
  ERROR_CATEGORIES,
  LEARNING_GOALS,
  type CEFRLevel,
  type Dimension,
  type ErrorCategory,
  type ISODate,
  type LearningGoal,
} from '@/domain/types';

import type {
  Attempt,
  Correction,
  Lesson,
  SkillProfile,
  SRSItem,
} from '@/domain/entities';

/* ------------------------------------------------------------------ */
/* Defaults & runner                                                   */
/* ------------------------------------------------------------------ */

/**
 * Jumlah iterasi default untuk property test "biasa" — properti dengan
 * komputasi domain murni atau alokasi moderat.
 *
 * Sesuai Testing Strategy di `design.md`: minimum 100 untuk seluruh
 * property test agar coverage state space cukup tanpa membuat CI lambat.
 */
export const DEFAULT_NUM_RUNS = 100;

/**
 * Jumlah iterasi untuk properti murah (sinkron, alokasi kecil) di mana
 * iterasi tambahan memberi confidence lebih besar dengan biaya rendah.
 * Direkomendasikan oleh Testing Strategy untuk validator murni
 * (mis. word count, ratio, audio duration).
 */
export const CHEAP_NUM_RUNS = 200;

/**
 * Wrapper tipis di atas `fc.assert` yang memasang default `numRuns`.
 * Tetap mengembalikan tipe yang sama dengan `fc.assert` (void untuk
 * property sinkron, Promise<void> untuk property async).
 *
 * @example
 *   runProp(fc.property(arbScore(), (s) => 0 <= s && s <= 100));
 *   runProp(fc.property(arbScore(), (s) => 0 <= s && s <= 100), CHEAP_NUM_RUNS);
 */
export function runProp(
  property: Parameters<typeof fc.assert>[0],
  runs?: number,
): ReturnType<typeof fc.assert> {
  return fc.assert(property, { numRuns: runs ?? DEFAULT_NUM_RUNS });
}

/* ------------------------------------------------------------------ */
/* Internal helpers                                                    */
/* ------------------------------------------------------------------ */

const LESSON_TYPES = ['speaking', 'writing', 'mixed', 'srs_review'] as const;
const EXERCISE_TYPES = [
  'read_aloud',
  'shadowing',
  'monologue',
  'essay',
  'email',
  'journal',
  'sentence_rewrite',
  'grammar_drill',
  'vocab_drill',
] as const;
const ATTEMPT_STATUSES = [
  'in_progress',
  'completed',
  'pending_evaluation',
  'failed',
] as const;
const SEVERITIES = ['minor', 'major'] as const;
const SRS_ITEM_TYPES = ['vocab', 'pattern'] as const;

const DEFAULT_DATE_MIN = new Date('2020-01-01T00:00:00.000Z');
const DEFAULT_DATE_MAX = new Date('2030-12-31T23:59:59.999Z');

/** Tanggal serialisasi RFC3339 UTC, sesuai `ISODate`. */
function arbISODate(min?: Date, max?: Date): fc.Arbitrary<ISODate> {
  return arbDate(min, max).map((d) => d.toISOString());
}

/** Skor float satu desimal pada [0.0, 100.0] — bentuk yang sama dengan
 * `SkillProfile.scores[d]` setelah `updateDimension` (Req 5.1). */
function arbScore1Decimal(): fc.Arbitrary<number> {
  return fc.integer({ min: 0, max: 1000 }).map((n) => n / 10);
}

/** Kata bersih (huruf kecil, tanpa whitespace/punktuasi) — cocok dengan
 * tokenizer di `domain/scoring/tokenize` (task 5.1). */
function arbCleanWord(maxLen = 12): fc.Arbitrary<string> {
  const letters = 'abcdefghijklmnopqrstuvwxyz'.split('');
  return fc
    .array(fc.constantFrom(...letters), { minLength: 1, maxLength: maxLen })
    .map((chars) => chars.join(''));
}

/** Teks bilingual { id, en } untuk title/description Lesson. */
function arbBilingualText(): fc.Arbitrary<{ id: string; en: string }> {
  return fc.record({
    id: fc.string({ minLength: 3, maxLength: 60 }),
    en: fc.string({ minLength: 3, maxLength: 60 }),
  });
}

/** Skor map per-dimensi `Record<Dimension, number>`, scores 0..100 integer.
 * Dipakai oleh SkillProfile.scores (versi entity) dan input updater. */
function arbDimensionScoreMap(
  scoreArb: fc.Arbitrary<number> = arbScore(),
): fc.Arbitrary<Record<Dimension, number>> {
  const model = Object.fromEntries(
    DIMENSIONS.map((d) => [d, scoreArb] as const),
  ) as Record<Dimension, fc.Arbitrary<number>>;
  return fc.record(model);
}

/** `Partial<Record<Dimension, number>>` — subset skor untuk Attempt.scores. */
function arbPartialScoresMap(): fc.Arbitrary<Partial<Record<Dimension, number>>> {
  const model = Object.fromEntries(
    DIMENSIONS.map((d) => [d, arbScore()] as const),
  ) as Record<Dimension, fc.Arbitrary<number>>;
  return fc.record(model, { requiredKeys: [] }) as fc.Arbitrary<
    Partial<Record<Dimension, number>>
  >;
}

/* ------------------------------------------------------------------ */
/* Primitive enum arbitraries                                          */
/* ------------------------------------------------------------------ */

/** Salah satu dari 6 `Dimension`. */
export function arbDimension(): fc.Arbitrary<Dimension> {
  return fc.constantFrom(...DIMENSIONS);
}

/** Salah satu dari 6 `CEFRLevel` (A1..C2). */
export function arbCEFRLevel(): fc.Arbitrary<CEFRLevel> {
  return fc.constantFrom(...CEFR_LEVELS);
}

/** Salah satu dari 6 `LearningGoal`. */
export function arbLearningGoal(): fc.Arbitrary<LearningGoal> {
  return fc.constantFrom(...LEARNING_GOALS);
}

/** Salah satu dari 10 `ErrorCategory`. */
export function arbErrorCategory(): fc.Arbitrary<ErrorCategory> {
  return fc.constantFrom(...ERROR_CATEGORIES);
}

/* ------------------------------------------------------------------ */
/* Score & date                                                        */
/* ------------------------------------------------------------------ */

/**
 * Skor integer 0..100 inklusif. Dipakai oleh Property 1 (Skill_Profile
 * updater), Property 2 (SM-2 scheduler), Property 5 (pronunciation),
 * Property 8 (grammar parser), dan banyak validator skor lainnya.
 */
export function arbScore(): fc.Arbitrary<number> {
  return fc.integer({ min: 0, max: 100 });
}

/**
 * Tanggal pada rentang [min, max]. Default rentang ~10 tahun di sekitar
 * 2025 untuk menghindari overflow `Date` saat shrinking.
 */
export function arbDate(min?: Date, max?: Date): fc.Arbitrary<Date> {
  return fc.date({
    min: min ?? DEFAULT_DATE_MIN,
    max: max ?? DEFAULT_DATE_MAX,
    noInvalidDate: true,
  });
}

/* ------------------------------------------------------------------ */
/* SkillProfile                                                        */
/* ------------------------------------------------------------------ */

/**
 * SkillProfile lengkap (entity di `domain/entities.ts`):
 *   - `scores`: Record<Dimension, number> dengan skor 0.0..100.0 (1 desimal).
 *   - `evaluatedCount`: jumlah Exercise yang sudah dievaluasi per dimensi.
 *   - `cefr`, `verified`, `updatedAt`, `version`, `id: 'current'`.
 *
 * Untuk Property 1 (updater), test biasanya hanya memakai `scores[d]` —
 * field lain tetap konsisten sehingga arbitrary aman juga untuk
 * Property 4 (curriculum ranker) dan Property 13 (dashboard).
 */
export function arbSkillProfile(): fc.Arbitrary<SkillProfile> {
  return fc
    .record({
      scores: arbDimensionScoreMap(arbScore1Decimal()),
      evaluatedCount: arbDimensionScoreMap(fc.integer({ min: 0, max: 50 })),
      cefr: arbCEFRLevel(),
      verified: fc.boolean(),
      updatedAt: arbISODate(),
      version: fc.integer({ min: 1, max: 1_000 }),
    })
    .map((r) => ({
      id: 'current' as const,
      scores: r.scores,
      evaluatedCount: r.evaluatedCount,
      cefr: r.cefr,
      verified: r.verified,
      updatedAt: r.updatedAt,
      version: r.version,
    }));
}

/* ------------------------------------------------------------------ */
/* WordToken                                                           */
/* ------------------------------------------------------------------ */

/**
 * Token kata target/hipotesis untuk Property 5 (`alignAndScore`).
 * Bentuk sesuai `WordToken` di design.md > Domain > scoring (3.6):
 *
 *   { text: string; startMs?: number; endMs?: number; asrConfidence?: number }
 *
 * Properti yang dijaga generator:
 *   - `text` selalu non-empty, lowercase ASCII (cocok dengan tokenizer
 *     yang strip punctuation + lowercase).
 *   - `asrConfidence`, bila hadir, ∈ [0, 1] (Whisper memberi probability).
 *   - Bila keduanya `startMs` dan `endMs` hadir, dijamin `endMs ≥ startMs`.
 *   - Rentang waktu ≤30 000 ms sesuai durasi rekaman valid (Req 2.7).
 */
export function arbWordToken(): fc.Arbitrary<{
  text: string;
  startMs?: number;
  endMs?: number;
  asrConfidence?: number;
}> {
  return fc
    .record(
      {
        text: arbCleanWord(12),
        startMs: fc.integer({ min: 0, max: 29_500 }),
        endMs: fc.integer({ min: 0, max: 30_000 }),
        asrConfidence: fc.double({
          min: 0,
          max: 1,
          noNaN: true,
          noDefaultInfinity: true,
        }),
      },
      { requiredKeys: ['text'] },
    )
    .map((tok) => {
      // Pastikan `endMs ≥ startMs` saat keduanya hadir.
      if (
        tok.startMs !== undefined &&
        tok.endMs !== undefined &&
        tok.endMs < tok.startMs
      ) {
        const swapped = {
          ...tok,
          startMs: tok.endMs,
          endMs: tok.startMs,
        };
        return swapped;
      }
      return tok;
    });
}

/* ------------------------------------------------------------------ */
/* Lesson catalog                                                      */
/* ------------------------------------------------------------------ */

/** Generator untuk satu Lesson. Internal — surface publik adalah `arbLessonCatalog`. */
function arbLesson(): fc.Arbitrary<Lesson> {
  // Tema mencakup tujuan + 'daily_vocab' agar Property 4 dapat menguji
  // filter daily_conversation (≥50% conversation/daily_vocab).
  const themeTags = [...LEARNING_GOALS, 'daily_vocab'] as const;
  return fc.record({
    id: fc.uuid(),
    title: arbBilingualText(),
    description: arbBilingualText(),
    type: fc.constantFrom(...LESSON_TYPES),
    themeTag: fc.constantFrom(...themeTags),
    estimatedMinutes: fc.integer({ min: 5, max: 15 }),
    targetDimensions: fc.uniqueArray(arbDimension(), {
      minLength: 1,
      maxLength: 3,
    }),
    exerciseIds: fc.array(fc.uuid(), { minLength: 1, maxLength: 5 }),
    cefrLevel: arbCEFRLevel(),
    contentVersion: fc.integer({ min: 1, max: 100 }),
    isOfflineReady: fc.boolean(),
  });
}

/**
 * Katalog Lesson untuk uji Property 4 (curriculum ranker). Default ukuran
 * 12 cukup untuk ranker memilih subset 3..5 lesson.
 *
 * @param size - jumlah lesson dalam katalog (≥3 supaya ranker dapat memilih
 *   subset minimum 3); default 12.
 */
export function arbLessonCatalog(size = 12): fc.Arbitrary<Lesson[]> {
  const target = Math.max(3, size);
  return fc.uniqueArray(arbLesson(), {
    minLength: 3,
    maxLength: target,
    selector: (l) => l.id,
  });
}

/* ------------------------------------------------------------------ */
/* Attempt history                                                     */
/* ------------------------------------------------------------------ */

/** Span koreksi `[start, end)` dengan `start < end`. */
function arbCorrectionSpan(): fc.Arbitrary<{ start: number; end: number }> {
  return fc
    .tuple(
      fc.integer({ min: 0, max: 1900 }),
      fc.integer({ min: 1, max: 100 }),
    )
    .map(([start, len]) => ({ start, end: start + len }));
}

/** Generator untuk satu `Correction` (Property 8 + History detail). */
function arbCorrection(): fc.Arbitrary<Correction> {
  return fc.record({
    span: arbCorrectionSpan(),
    original: fc.string({ minLength: 1, maxLength: 30 }),
    suggestion: fc.string({ minLength: 1, maxLength: 30 }),
    category: arbErrorCategory(),
    severity: fc.constantFrom(...SEVERITIES),
  });
}

/** Generator perWordScores untuk Attempt speaking. */
function arbPerWordScores(): fc.Arbitrary<
  { word: string; score: number; mispronounced: boolean }[]
> {
  return fc.array(
    fc
      .record({
        word: arbCleanWord(10),
        score: arbScore(),
      })
      .map((r) => ({
        word: r.word,
        score: r.score,
        mispronounced: r.score < 60, // Req 2.5
      })),
    { minLength: 0, maxLength: 30 },
  );
}

/** Generator satu `Attempt` di rentang waktu `[lo, now]`. Internal. */
function arbAttempt(lo: Date, now: Date): fc.Arbitrary<Attempt> {
  return fc
    .record(
      {
        id: fc.uuid(),
        exerciseId: fc.uuid(),
        status: fc.constantFrom(...ATTEMPT_STATUSES),
        startedAt: arbDate(lo, now),
        completedAt: arbDate(lo, now),
        transcription: fc.string({ minLength: 0, maxLength: 200 }),
        perWordScores: arbPerWordScores(),
        pronunciationOverall: arbScore(),
        text: fc.string({ minLength: 0, maxLength: 500 }),
        corrections: fc.array(arbCorrection(), { minLength: 0, maxLength: 5 }),
        scores: arbPartialScoresMap(),
        hasAudio: fc.boolean(),
        fallbackFlags: fc.record(
          {
            asrOnDevice: fc.boolean(),
            theoryFallback: fc.boolean(),
          },
          { requiredKeys: [] },
        ),
      },
      {
        requiredKeys: [
          'id',
          'exerciseId',
          'status',
          'startedAt',
          'scores',
          'hasAudio',
        ],
      },
    )
    .map((a) => {
      // `startedAt` ≤ `completedAt` ketika keduanya hadir; serialisasi ke ISODate.
      const startedAt = a.startedAt;
      const completedAt = a.completedAt;
      const out: Attempt = {
        id: a.id,
        exerciseId: a.exerciseId,
        status: a.status,
        startedAt: startedAt.toISOString(),
        scores: a.scores,
        hasAudio: a.hasAudio,
      };
      if (completedAt !== undefined) {
        const ordered =
          completedAt.getTime() < startedAt.getTime() ? startedAt : completedAt;
        out.completedAt = ordered.toISOString();
      }
      if (a.transcription !== undefined) out.transcription = a.transcription;
      if (a.perWordScores !== undefined) out.perWordScores = a.perWordScores;
      if (a.pronunciationOverall !== undefined)
        out.pronunciationOverall = a.pronunciationOverall;
      if (a.text !== undefined) out.text = a.text;
      if (a.corrections !== undefined) out.corrections = a.corrections;
      if (a.fallbackFlags !== undefined) out.fallbackFlags = a.fallbackFlags;
      return out;
    });
}

/**
 * Daftar Attempt untuk uji Property 13 (dashboard aggregator), Property 14
 * (history selector), dan generator Insight.
 *
 * @param opts.count - jumlah attempt (default 8). Minimal 1 supaya array
 *   tidak pernah kosong saat tes asumsi "ada riwayat".
 * @param opts.now - titik referensi "sekarang"; rentang waktu generator
 *   adalah `[now - rangeDays, now]`. Default 2025-06-15 UTC.
 * @param opts.rangeDays - rentang historis dalam hari (default 30 — cukup
 *   untuk uji selektor 7d dashboard sekaligus 30d Skill_Radar).
 */
export function arbAttemptHistory(
  opts: { count?: number; now?: Date; rangeDays?: number } = {},
): fc.Arbitrary<Attempt[]> {
  const count = opts.count ?? 8;
  const now = opts.now ?? new Date('2025-06-15T12:00:00.000Z');
  const rangeDays = opts.rangeDays ?? 30;
  const lo = new Date(now.getTime() - rangeDays * 24 * 60 * 60 * 1000);
  const minLength = Math.max(1, Math.min(count, 1));
  return fc.uniqueArray(arbAttempt(lo, now), {
    minLength,
    maxLength: Math.max(minLength, count),
    selector: (a) => a.id,
  });
}

/* ------------------------------------------------------------------ */
/* SRS item                                                            */
/* ------------------------------------------------------------------ */

/**
 * SRSItem dengan invariants Req 7.1, 7.2, 7.4:
 *   - `intervalDays` ∈ [1, 365]
 *   - `easeFactor` ≥ 1.3
 *   - `repetition` ≥ 0
 *   - `dueAt` & `createdAt` valid `ISODate` (RFC3339 UTC)
 *
 * Payload (`{ en, id?, example? }`) selalu memiliki `en` non-empty.
 */
export function arbSRSItem(): fc.Arbitrary<SRSItem> {
  return fc.record({
    id: fc.uuid(),
    itemType: fc.constantFrom(...SRS_ITEM_TYPES),
    payload: fc.record(
      {
        en: fc.string({ minLength: 1, maxLength: 30 }),
        id: fc.string({ minLength: 1, maxLength: 30 }),
        example: fc.string({ minLength: 1, maxLength: 60 }),
      },
      { requiredKeys: ['en'] },
    ),
    intervalDays: fc.integer({ min: 1, max: 365 }),
    easeFactor: fc.double({
      min: 1.3,
      max: 5.0,
      noNaN: true,
      noDefaultInfinity: true,
    }),
    repetition: fc.integer({ min: 0, max: 50 }),
    dueAt: arbISODate(),
    createdAt: arbISODate(),
  });
}

/* ------------------------------------------------------------------ */
/* Internal-only re-exports for typing convenience                     */
/* ------------------------------------------------------------------ */

// Hindari "noUnusedLocals" / "import unused" dengan menjaga import yang
// memang dipakai sebagai annotation di JSDoc. Tidak ada nilai runtime di sini.
// (Vite/ts strip type-only imports otomatis.)
export type { Attempt, Correction, Lesson, SkillProfile, SRSItem } from '@/domain/entities';
export type { Dimension, ErrorCategory, ISODate } from '@/domain/types';

// Bantuan tipe internal yang menggunakan EXERCISE_TYPES — disimpan agar
// import const yang tidak diakses runtime tetap punya konsumen statis.
export type ExerciseType = (typeof EXERCISE_TYPES)[number];
