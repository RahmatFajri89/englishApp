/**
 * Pronunciation alignment & scoring (design.md > 3.6).
 *
 * Memetakan teks target dan hipotesis ASR ke daftar skor per kata target,
 * lalu mengagregat ke skor keseluruhan. Pure (tanpa DOM/fetch/Date).
 *
 * Algoritma ringkas:
 *   1. Tokenisasi target via {@link tokenize} (lower-case, strip punctuation).
 *   2. Jalankan Needleman-Wunsch terhadap hipotesis (`align`).
 *   3. Iterasi pasangan alignment:
 *        - **Insertion** (`hyp` tanpa `target`) → diabaikan (tidak menambah
 *          entri perWord) sehingga `perWord.length === targetTokens.length`.
 *        - **Deletion** (`target` tanpa `hyp`) → entri `score = 0`.
 *        - **Match/mismatch** → score =
 *            `(1 - normalizedLevenshtein(target, hyp.text)) * 70 + asrConf * 30`
 *          dengan `asrConf = hyp.asrConfidence ?? 0`. Hasil dibulatkan ke
 *          integer dan di-clamp ke [0, 100].
 *   4. `mispronounced = score < 60` (Req 2.5).
 *   5. `overall` = rata-rata `perWord[i].score`, dibulatkan ke integer,
 *      di-clamp [0, 100]. Bila `perWord` kosong (target kosong setelah
 *      tokenisasi), `overall = 0`.
 *
 * Validates Requirements 2.4, 2.5.
 */
import { align } from './align';
import { normalizedLevenshtein } from './levenshtein';
import { tokenize } from './tokenize';
import type { WordToken } from './types';

/** Satu entri skor untuk satu token target. */
export interface PerWordScore {
  word: string;
  /** Integer 0..100. */
  score: number;
  /** `true` ⇔ `score < 60` (Req 2.5). */
  mispronounced: boolean;
}

/** Hasil agregat dari `alignAndScore`. */
export interface AlignAndScoreResult {
  /** Integer 0..100. */
  overall: number;
  perWord: PerWordScore[];
}

const MISPRONOUNCED_THRESHOLD = 60;

function clamp(n: number, lo: number, hi: number): number {
  if (Number.isNaN(n)) return lo;
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

/** Hitung skor kata berpasangan. Tidak meng-clamp asrConfidence input
 * agar formula menghormati nilai sebagaimana adanya, namun hasil akhir
 * tetap di-clamp [0, 100] sebagai safety net. */
function matchScore(target: string, hyp: WordToken): number {
  const sim = 1 - normalizedLevenshtein(target, hyp.text);
  const conf = hyp.asrConfidence ?? 0;
  const raw = sim * 70 + conf * 30;
  return clamp(Math.round(raw), 0, 100);
}

export function alignAndScore(
  target: string,
  hypothesis: WordToken[],
): AlignAndScoreResult {
  const targetTokens = tokenize(target);

  // Tidak ada token target → tidak ada perWord, overall 0.
  if (targetTokens.length === 0) {
    return { overall: 0, perWord: [] };
  }

  const aligned = align(targetTokens, hypothesis);

  const perWord: PerWordScore[] = [];
  for (const pair of aligned) {
    if (pair.target === undefined) {
      // Insertion: hyp ekstra tanpa target → tidak menyumbang perWord.
      continue;
    }
    let score: number;
    if (pair.hyp === undefined) {
      // Deletion: target tidak diucapkan → 0.
      score = 0;
    } else {
      score = matchScore(pair.target, pair.hyp);
    }
    perWord.push({
      word: pair.target,
      score,
      mispronounced: score < MISPRONOUNCED_THRESHOLD,
    });
  }

  // Invariant: alignment NW menjamin setiap target token muncul tepat
  // satu kali di urutan asli, jadi panjang harus cocok.
  // (Tidak melempar di runtime: invariant divalidasi via property test.)

  let sum = 0;
  for (const w of perWord) sum += w.score;
  const overall = clamp(Math.round(sum / perWord.length), 0, 100);

  return { overall, perWord };
}
