/**
 * Daily curriculum ranker.
 *
 * Pure domain function (no DOM, no fetch, no IndexedDB, no `Date.now()`):
 * memilih 3..5 Lesson dari katalog yang menargetkan kelemahan Skill_Profile
 * Learner sambil menghormati tujuan belajar, target durasi harian, dan rasio
 * speaking-vs-writing.
 *
 * Algoritma ringkas (selaras dengan design.md §3.3 dan Property 4):
 *
 * 1. Skor setiap Lesson:
 *      `score(lesson) = Σ (100 - profile.scores[dim]) * w(dim, lesson)`
 *    di mana `w(dim, lesson) = 1 / lesson.targetDimensions.length`
 *    (uniform per lesson sehingga total bobot = 1).
 *
 * 2. Identifikasi tiga dimensi terendah pada `profile.scores` (tiebreaker:
 *    urutan canonical pada `DIMENSIONS`).
 *
 * 3. Bangun pool kandidat (top-25 berdasar score DESC, id ASC, ditambah
 *    "must-have boosters" untuk setiap dimensi terendah dan setiap tema
 *    yang dibutuhkan oleh `goals`) — menjamin enumerasi subset tetap
 *    tractable untuk katalog besar tanpa kehilangan kandidat must-have.
 *
 * 4. Enumerasi seluruh subset berukuran 3..5 dari pool dan pilih yang
 *    memaksimalkan total skor sambil memenuhi seluruh kendala:
 *      - 3 ≤ |R| ≤ 5 (Req 6.1).
 *      - Setiap dari 3 dimensi terendah ditargetkan ≥ 1 lesson (Req 6.2).
 *      - Goal `exam_prep_IELTS` → ≥1 lesson `themeTag === 'exam_prep_IELTS'`
 *        (Req 6.4); idem untuk `exam_prep_TOEFL`.
 *      - Goal `daily_conversation` → ≥50% lesson dengan `themeTag` ∈
 *        {'daily_conversation', 'daily_vocab'} (Req 6.5).
 *      - `|Σ estimatedMinutes − dailyMinutes| ≤ 0.20 * dailyMinutes`
 *        (Req 13.2).
 *      - Distribusi speaking/writing dalam ±15 percentage points dari
 *        `speakingWritingRatio.speaking` (Req 13.3). Lesson `speaking`
 *        kontribusi penuh ke speaking; `writing` ke writing; `mixed` 50/50;
 *        `srs_review` tidak dihitung.
 *
 * 5. **Graceful degradation** (Req 6.7): bila tidak ada subset yang
 *    memenuhi seluruh kendala lunak (durasi/rasio/goal-theme), kembalikan
 *    subset terbaik yang **tetap memenuhi Req 6.2** (3 dimensi terendah
 *    tertutup) dengan |R| ∈ [3,5]. Bila katalog tidak dapat memenuhi
 *    Req 6.2 sama sekali, kembalikan top-3 berdasar skor sebagai
 *    upaya terbaik. Bila katalog memiliki <3 lesson, kembalikan `[]`.
 *
 * 6. **Determinisme** (Req 6.6 / Property 4.6): seluruh tiebreaker stabil:
 *    - Lesson identik skornya → urut naik berdasar `id` (lexicographic).
 *    - Subset identik total skornya → menang tuple sorted-id terkecil.
 *    Output akhir diurutkan score DESC, id ASC. `today` diterima namun
 *    tidak dipakai sebagai sumber non-determinisme; parameter
 *    dipertahankan agar pemanggil dapat menyuntikkan day-of-year sebagai
 *    seed pada implementasi masa depan tanpa breaking change.
 *
 * @param catalog                 Daftar Lesson kandidat (boleh kosong).
 * @param profile                 Skill_Profile Learner saat ini.
 * @param goals                   Daftar tujuan belajar Learner (1..6 entri).
 * @param dailyMinutes            Target menit harian (∈ {5,10,15,30}).
 * @param speakingWritingRatio    Persentase target speaking & writing,
 *                                masing-masing kelipatan 5 dengan total 100.
 * @param today                   Tanggal evaluasi (zona waktu Learner);
 *                                tidak dipakai sebagai sumber acak.
 * @returns                       Array Lesson dengan panjang 3..5 (atau
 *                                `[]` bila katalog terlalu kecil), urut
 *                                berdasar score DESC lalu id ASC.
 */

import type { Lesson, SkillProfile } from '../entities';
import type { Dimension, LearningGoal } from '../types';
import { DIMENSIONS } from '../types';

/* ------------------------------------------------------------------ */
/* Konstanta kendala                                                   */
/* ------------------------------------------------------------------ */

/** Tema yang dianggap "percakapan / vocabulary kontekstual sehari-hari". */
const DAILY_CONVERSATION_THEMES: ReadonlySet<string> = new Set([
  'daily_conversation',
  'daily_vocab',
]);

/** Toleransi durasi harian: ±20% dari `dailyMinutes`. */
const DURATION_TOLERANCE = 0.2;

/** Toleransi rasio speaking-vs-writing dalam percentage points. */
const RATIO_TOLERANCE_PP = 15;

/** Ukuran maksimum pool kandidat sebelum enumerasi subset. */
const POOL_CAP = 25;

/** Maksimum lesson booster yang ditambahkan per kategori must-have. */
const BOOSTERS_PER_CATEGORY = 5;

/** Minimum dan maksimum panjang subset hasil. */
const MIN_SUBSET = 3;
const MAX_SUBSET = 5;

/** Toleransi numerik kecil untuk perbandingan floating-point. */
const EPS = 1e-9;

/* ------------------------------------------------------------------ */
/* Helper murni                                                        */
/* ------------------------------------------------------------------ */

/**
 * Skor sebuah Lesson terhadap Skill_Profile Learner. Bobot per dimensi
 * uniform = `1 / targetDimensions.length` agar total bobot setiap lesson
 * ternormalisasi ke 1, sehingga lesson yang menargetkan banyak dimensi
 * tidak otomatis lebih tinggi skornya.
 */
function lessonScore(lesson: Lesson, profile: SkillProfile): number {
  const dims = lesson.targetDimensions;
  if (dims.length === 0) return 0;
  const w = 1 / dims.length;
  let acc = 0;
  for (const d of dims) {
    acc += (100 - profile.scores[d]) * w;
  }
  return acc;
}

/**
 * Komparator stabil untuk Lesson: skor DESC, id ASC.
 */
function compareLessonByScore(
  a: Lesson,
  b: Lesson,
  profile: SkillProfile,
): number {
  const sa = lessonScore(a, profile);
  const sb = lessonScore(b, profile);
  if (sa !== sb) return sb - sa;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

/**
 * Tiga dimensi terendah pada `profile.scores`. Tiebreaker: urutan
 * canonical pada `DIMENSIONS` (deterministik).
 */
function getThreeLowestDimensions(profile: SkillProfile): Dimension[] {
  const ranked = DIMENSIONS.map((d, idx) => ({
    d,
    score: profile.scores[d],
    idx,
  }));
  ranked.sort((a, b) => a.score - b.score || a.idx - b.idx);
  return ranked.slice(0, 3).map((x) => x.d);
}

/**
 * Akumulasi menit speaking dan writing untuk evaluasi rasio.
 * `mixed` dibagi 50/50; `srs_review` tidak dihitung.
 */
function speakingWritingMinutes(lessons: readonly Lesson[]): {
  speakingMin: number;
  writingMin: number;
} {
  let speakingMin = 0;
  let writingMin = 0;
  for (const l of lessons) {
    switch (l.type) {
      case 'speaking':
        speakingMin += l.estimatedMinutes;
        break;
      case 'writing':
        writingMin += l.estimatedMinutes;
        break;
      case 'mixed':
        speakingMin += l.estimatedMinutes / 2;
        writingMin += l.estimatedMinutes / 2;
        break;
      case 'srs_review':
        // tidak berkontribusi ke rasio speaking/writing.
        break;
    }
  }
  return { speakingMin, writingMin };
}

/**
 * Generator kombinasi lex (subset stabil): yield indices subset berukuran k
 * dari `arr` dalam urutan kombinasi naik.
 */
function* combinations<T>(arr: readonly T[], k: number): Generator<T[]> {
  const n = arr.length;
  if (k > n || k <= 0) return;
  const idx = new Array<number>(k);
  for (let i = 0; i < k; i++) idx[i] = i;
  while (true) {
    const subset = new Array<T>(k);
    for (let i = 0; i < k; i++) subset[i] = arr[idx[i]!]!;
    yield subset;
    let j = k - 1;
    while (j >= 0 && idx[j] === n - k + j) j--;
    if (j < 0) return;
    idx[j]!++;
    for (let m = j + 1; m < k; m++) idx[m] = idx[m - 1]! + 1;
  }
}

/**
 * Hasil pengecekan kendala: `hardOk` = ukuran 3..5 + 3 dimensi terendah
 * tertutup (Req 6.2 yang tidak boleh dilanggar saat graceful degradation);
 * `fullyValid` = seluruh kendala (termasuk goal-theme, durasi, rasio).
 */
interface ConstraintCheck {
  hardOk: boolean;
  fullyValid: boolean;
}

function checkConstraints(
  subset: readonly Lesson[],
  threeLowest: readonly Dimension[],
  goals: readonly LearningGoal[],
  dailyMinutes: number,
  ratio: { speaking: number; writing: number },
): ConstraintCheck {
  // Hard: ukuran subset.
  if (subset.length < MIN_SUBSET || subset.length > MAX_SUBSET) {
    return { hardOk: false, fullyValid: false };
  }

  // Hard: 3 dimensi terendah tertutup (Req 6.2).
  for (const dim of threeLowest) {
    if (!subset.some((l) => l.targetDimensions.includes(dim))) {
      return { hardOk: false, fullyValid: false };
    }
  }

  // Soft: goal-based theme filters (Req 6.4 & 6.5).
  if (
    goals.includes('exam_prep_IELTS') &&
    !subset.some((l) => l.themeTag === 'exam_prep_IELTS')
  ) {
    return { hardOk: true, fullyValid: false };
  }
  if (
    goals.includes('exam_prep_TOEFL') &&
    !subset.some((l) => l.themeTag === 'exam_prep_TOEFL')
  ) {
    return { hardOk: true, fullyValid: false };
  }
  if (goals.includes('daily_conversation')) {
    const matching = subset.filter((l) =>
      DAILY_CONVERSATION_THEMES.has(l.themeTag),
    ).length;
    // ≥50% → matching * 2 ≥ subset.length.
    if (matching * 2 < subset.length) {
      return { hardOk: true, fullyValid: false };
    }
  }

  // Soft: durasi total ±20% (Req 13.2).
  const totalMinutes = subset.reduce((s, l) => s + l.estimatedMinutes, 0);
  const allowedDelta = dailyMinutes * DURATION_TOLERANCE + EPS;
  if (Math.abs(totalMinutes - dailyMinutes) > allowedDelta) {
    return { hardOk: true, fullyValid: false };
  }

  // Soft: rasio speaking/writing ±15 pp (Req 13.3).
  const { speakingMin, writingMin } = speakingWritingMinutes(subset);
  const totalSW = speakingMin + writingMin;
  if (totalSW <= 0) {
    // Seluruh subset hanya `srs_review` → rasio tidak terdefinisi → tolak.
    return { hardOk: true, fullyValid: false };
  }
  const actualSpeakingPct = (speakingMin / totalSW) * 100;
  if (Math.abs(actualSpeakingPct - ratio.speaking) > RATIO_TOLERANCE_PP + EPS) {
    return { hardOk: true, fullyValid: false };
  }

  return { hardOk: true, fullyValid: true };
}

/**
 * Komparator subset kandidat: skor lebih tinggi menang; jika seri, tuple
 * sorted-id lex terkecil menang. Mengembalikan negatif jika `a` lebih
 * baik daripada `b`.
 */
function compareCandidate(
  a: { score: number; sortedIds: readonly string[] },
  b: { score: number; sortedIds: readonly string[] },
): number {
  if (a.score !== b.score) return b.score - a.score;
  const len = Math.max(a.sortedIds.length, b.sortedIds.length);
  for (let i = 0; i < len; i++) {
    const ai = a.sortedIds[i] ?? '';
    const bi = b.sortedIds[i] ?? '';
    if (ai < bi) return -1;
    if (ai > bi) return 1;
  }
  return 0;
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

export function rankDailyLessons(
  catalog: Lesson[],
  profile: SkillProfile,
  goals: LearningGoal[],
  dailyMinutes: number,
  speakingWritingRatio: { speaking: number; writing: number },
  today: Date,
): Lesson[] {
  // `today` diterima untuk kestabilan signature dan kemungkinan
  // penambahan seed di masa depan; saat ini tidak dibutuhkan karena
  // determinisme dijamin oleh tiebreaker id-lexicographic.
  void today;

  if (catalog.length < MIN_SUBSET) return [];

  // 1. Sort katalog deterministik (score DESC, id ASC).
  const sortedCatalog = [...catalog].sort((a, b) =>
    compareLessonByScore(a, b, profile),
  );

  // 2. Bangun pool kandidat: top-25 + must-have boosters.
  const pool = new Map<string, Lesson>();
  for (let i = 0; i < Math.min(sortedCatalog.length, POOL_CAP); i++) {
    const lesson = sortedCatalog[i]!;
    pool.set(lesson.id, lesson);
  }

  const threeLowest = getThreeLowestDimensions(profile);

  /** Tambahkan hingga `BOOSTERS_PER_CATEGORY` lesson terbaik yang lolos predicate. */
  const boost = (predicate: (l: Lesson) => boolean): void => {
    let added = 0;
    for (const lesson of sortedCatalog) {
      if (added >= BOOSTERS_PER_CATEGORY) break;
      if (predicate(lesson) && !pool.has(lesson.id)) {
        pool.set(lesson.id, lesson);
        added++;
      }
    }
  };

  for (const dim of threeLowest) {
    boost((l) => l.targetDimensions.includes(dim));
  }
  if (goals.includes('exam_prep_IELTS')) {
    boost((l) => l.themeTag === 'exam_prep_IELTS');
  }
  if (goals.includes('exam_prep_TOEFL')) {
    boost((l) => l.themeTag === 'exam_prep_TOEFL');
  }
  if (goals.includes('daily_conversation')) {
    boost((l) => DAILY_CONVERSATION_THEMES.has(l.themeTag));
  }

  const poolArr = [...pool.values()].sort((a, b) =>
    compareLessonByScore(a, b, profile),
  );

  if (poolArr.length < MIN_SUBSET) {
    // Katalog terlalu kecil untuk memenuhi |R| ≥ 3.
    return poolArr;
  }

  // 3. Enumerasi subset 3..5; lacak best-full dan best-hard untuk fallback.
  type Candidate = {
    subset: Lesson[];
    score: number;
    sortedIds: string[];
  };

  let bestFull: Candidate | null = null;
  let bestHard: Candidate | null = null;

  for (let k = MIN_SUBSET; k <= MAX_SUBSET; k++) {
    if (poolArr.length < k) break;
    for (const combo of combinations(poolArr, k)) {
      const check = checkConstraints(
        combo,
        threeLowest,
        goals,
        dailyMinutes,
        speakingWritingRatio,
      );
      if (!check.hardOk) continue;

      const subsetScore = combo.reduce((s, l) => s + lessonScore(l, profile), 0);
      const sortedIds = combo.map((l) => l.id).sort();
      const candidate: Candidate = { subset: combo, score: subsetScore, sortedIds };

      if (!bestHard || compareCandidate(candidate, bestHard) < 0) {
        bestHard = candidate;
      }
      if (check.fullyValid) {
        if (!bestFull || compareCandidate(candidate, bestFull) < 0) {
          bestFull = candidate;
        }
      }
    }
  }

  // 4. Pilih subset terbaik (full > hard > fallback minimal).
  let chosen: Lesson[] | null = null;
  if (bestFull) {
    chosen = bestFull.subset;
  } else if (bestHard) {
    chosen = bestHard.subset;
  } else {
    // Tidak ada subset yang menutupi 3 dimensi terendah; ambil top-3 sebagai
    // upaya terbaik agar UI tetap dapat menampilkan rekomendasi.
    chosen = poolArr.slice(0, MIN_SUBSET);
  }

  // 5. Output diurutkan deterministik (score DESC, id ASC).
  return [...chosen].sort((a, b) => compareLessonByScore(a, b, profile));
}
