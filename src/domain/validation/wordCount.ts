/**
 * Validator jumlah kata untuk submission writing.
 *
 * Lihat Req 3.6: System harus menahan pengiriman ke Grammar_Evaluator bila
 * tulisan kurang dari 20 kata atau lebih dari 2000 kata, dan menampilkan
 * pesan dalam Bahasa Indonesia yang menyebutkan batas minimum/maksimum
 * beserta jumlah kata saat ini. Validator ini menyediakan informasi
 * `words` agar UI dapat membentuk pesan tersebut.
 */

import { countWords } from './text';

/**
 * Batas minimum jumlah kata sebuah submission writing.
 * Lihat Req 3.6.
 */
export const WRITING_WORD_MIN = 20;

/**
 * Batas maksimum jumlah kata sebuah submission writing.
 * Lihat Req 3.6.
 */
export const WRITING_WORD_MAX = 2000;

/**
 * Hasil validasi `isValidWordCount`.
 *
 * - `ok` `true` ketika jumlah kata `text` berada pada rentang
 *   [{@link WRITING_WORD_MIN}, {@link WRITING_WORD_MAX}] inklusif.
 * - `words` selalu memuat jumlah kata aktual.
 * - `reason` hanya hadir ketika `ok=false` dan menjelaskan sisi pelanggaran:
 *   `'too_short'` bila kurang dari minimum, `'too_long'` bila lebih dari
 *   maksimum.
 */
export type WordCountResult =
  | { ok: true; words: number }
  | { ok: false; words: number; reason: 'too_short' | 'too_long' };

/**
 * Periksa apakah jumlah kata pada `text` memenuhi rentang submission writing
 * (20–2000 kata, inklusif).
 *
 * Lihat Req 3.6.
 */
export function isValidWordCount(text: string): WordCountResult {
  const words = countWords(text);
  if (words < WRITING_WORD_MIN) {
    return { ok: false, words, reason: 'too_short' };
  }
  if (words > WRITING_WORD_MAX) {
    return { ok: false, words, reason: 'too_long' };
  }
  return { ok: true, words };
}
