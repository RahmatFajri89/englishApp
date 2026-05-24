/**
 * Needleman-Wunsch global alignment antara token target (string) dan token
 * hipotesis ASR (`WordToken`).
 *
 * Sumber kebenaran: design.md > 3.6 (Pronunciation Alignment).
 *
 * Skema scoring:
 *   - match / mismatch (i, j) = `1 - normalizedLevenshtein(target[i], hyp[j].text)`
 *     → kecocokan persis = +1; kata sangat berbeda mendekati 0.
 *   - gap (insertion/deletion) = `-1`.
 *
 * Output: array pasangan `{ target?: string; hyp?: WordToken }` yang
 * dibaca dari kiri ke kanan dalam urutan input. Sebuah elemen tanpa
 * `target` berarti **insertion** (kata hipotesis tanpa pasangan target);
 * tanpa `hyp` berarti **deletion** (kata target tidak diucapkan).
 *
 * Implementasi murni (no DOM, no Date) dan deterministik: dalam kasus
 * skor seri pada DP, prioritas traceback adalah diagonal (match) →
 * naik (deletion) → kiri (insertion). Pemilihan ini stabil dan
 * sejalan dengan praktik standar Needleman-Wunsch.
 */
import { normalizedLevenshtein } from './levenshtein';
import type { WordToken } from './types';

/** Satu elemen hasil alignment NW. */
export type AlignedPair = {
  /** Hadir bila ada token target pada posisi ini. */
  target?: string;
  /** Hadir bila ada token hipotesis pada posisi ini. */
  hyp?: WordToken;
};

const GAP_PENALTY = -1;
const MATCH_BASE = 1;

/** Skor match/mismatch untuk sepasang token. */
function pairScore(target: string, hyp: WordToken): number {
  return MATCH_BASE - normalizedLevenshtein(target, hyp.text);
}

/**
 * Jalankan Needleman-Wunsch antara `targetTokens` dan `hypothesis`.
 *
 * Kompleksitas waktu O(n·m), memori O(n·m) untuk tabel traceback.
 * Untuk panjang target ≤ a few hundred kata (read-aloud) ini cukup.
 */
export function align(
  targetTokens: readonly string[],
  hypothesis: readonly WordToken[],
): AlignedPair[] {
  const n = targetTokens.length;
  const m = hypothesis.length;

  // Edge cases: salah satu sisi kosong → seluruhnya gap.
  if (n === 0 && m === 0) return [];
  if (n === 0) {
    return hypothesis.map((h) => ({ hyp: h }));
  }
  if (m === 0) {
    return targetTokens.map((t) => ({ target: t }));
  }

  // Tabel DP skor: (n+1) x (m+1).
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  // Tabel traceback: 'D' diagonal, 'U' up (gap di hyp = deletion),
  // 'L' left (gap di target = insertion), '0' sentinel di [0][0].
  const tb: string[][] = Array.from({ length: n + 1 }, () =>
    new Array<string>(m + 1).fill('0'),
  );

  for (let i = 1; i <= n; i++) {
    (dp[i] as number[])[0] = i * GAP_PENALTY;
    (tb[i] as string[])[0] = 'U';
  }
  for (let j = 1; j <= m; j++) {
    (dp[0] as number[])[j] = j * GAP_PENALTY;
    (tb[0] as string[])[j] = 'L';
  }

  for (let i = 1; i <= n; i++) {
    const target = targetTokens[i - 1] as string;
    const dpRow = dp[i] as number[];
    const tbRow = tb[i] as string[];
    const dpPrev = dp[i - 1] as number[];
    for (let j = 1; j <= m; j++) {
      const hyp = hypothesis[j - 1] as WordToken;
      const diag = (dpPrev[j - 1] as number) + pairScore(target, hyp);
      const up = (dpPrev[j] as number) + GAP_PENALTY;
      const left = (dpRow[j - 1] as number) + GAP_PENALTY;

      // Prioritas: diagonal ≥ up ≥ left untuk traceback deterministik.
      let best = diag;
      let move = 'D';
      if (up > best) {
        best = up;
        move = 'U';
      }
      if (left > best) {
        best = left;
        move = 'L';
      }
      dpRow[j] = best;
      tbRow[j] = move;
    }
  }

  // Traceback dari (n, m) ke (0, 0). Bangun array lalu reverse.
  const reversed: AlignedPair[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const move = (tb[i] as string[])[j];
    if (move === 'D') {
      reversed.push({
        target: targetTokens[i - 1] as string,
        hyp: hypothesis[j - 1] as WordToken,
      });
      i--;
      j--;
    } else if (move === 'U') {
      reversed.push({ target: targetTokens[i - 1] as string });
      i--;
    } else {
      // 'L'
      reversed.push({ hyp: hypothesis[j - 1] as WordToken });
      j--;
    }
  }
  reversed.reverse();
  return reversed;
}
