/**
 * Validator rasio fokus speaking:writing.
 *
 * Lihat Req 13.3, 13.4: pasangan bilangan bulat 0–100% dengan langkah 5%,
 * jumlah keduanya harus 100%.
 */

/**
 * Pasangan rasio fokus belajar antara speaking dan writing dalam persen.
 */
export interface FocusRatio {
  speaking: number;
  writing: number;
}

/**
 * Cek apakah `ratio` memenuhi syarat penyimpanan:
 * - Kedua nilai bilangan bulat non-negatif (≥0).
 * - Kedua nilai kelipatan 5.
 * - Penjumlahan tepat 100.
 * - Kedua nilai berada pada rentang [0, 100] (konsekuensi dari syarat
 *   non-negatif dan jumlah 100, divalidasi eksplisit untuk defensif).
 *
 * Nilai `NaN` atau non-integer menghasilkan `false`.
 *
 * Lihat Req 13.3, 13.4.
 */
export function isValidRatio(ratio: FocusRatio): boolean {
  const { speaking, writing } = ratio;
  if (!Number.isInteger(speaking) || !Number.isInteger(writing)) return false;
  if (speaking < 0 || speaking > 100) return false;
  if (writing < 0 || writing > 100) return false;
  if (speaking % 5 !== 0 || writing % 5 !== 0) return false;
  return speaking + writing === 100;
}
