/**
 * Tokenizer murni untuk teks target pronunciation.
 *
 * Sesuai design.md > 3.6 (Pronunciation Alignment), implementasi:
 *
 *   1. Lower-case seluruh karakter.
 *   2. Hilangkan punctuation. Implementasi memakai regex Unicode-aware
 *      `/[^\p{L}\p{N}\s']/gu` agar:
 *        - Huruf (kategori `L`) dipertahankan, termasuk huruf non-ASCII.
 *        - Digit (kategori `N`) dipertahankan, mis. `"3pm"` tetap utuh.
 *        - Whitespace dipertahankan agar `split` di langkah berikut bekerja.
 *        - Apostrof lurus `'` dipertahankan agar kontraksi seperti
 *          `don't`, `it's` tidak terbelah menjadi dua token.
 *      Kelas karakter di task brief (`. , ! ? ; : ' " ( ) [ ] { } < > / \ | - _ * \``)
 *      adalah subset dari `[^\p{L}\p{N}\s']` — apostrof tetap dipertahankan
 *      sebagai pengecualian eksplisit.
 *   3. Split pada whitespace (`/\s+/`) lalu buang token kosong.
 *
 * Hasil: array `string` token yang siap dipakai sebagai input alignment.
 * Pure (tidak pakai DOM, fetch, atau Date).
 *
 * @example
 *   tokenize("Hello, world!");                 // ['hello', 'world']
 *   tokenize("Don't stop — believing.");      // ["don't", 'stop', 'believing']
 *   tokenize("   "); tokenize("");            // []
 */
export function tokenize(text: string): string[] {
  if (typeof text !== 'string' || text.length === 0) return [];

  // Strip punctuation; pertahankan huruf, angka, whitespace, dan apostrof.
  const stripped = text.replace(/[^\p{L}\p{N}\s']/gu, ' ');

  // Lower-case dengan locale-independent toLowerCase agar deterministik
  // pada lingkungan dengan locale berbeda (Vitest jsdom vs Node).
  const lowered = stripped.toLowerCase();

  // Split pada whitespace dan buang token kosong.
  return lowered.split(/\s+/).filter((tok) => tok.length > 0);
}
