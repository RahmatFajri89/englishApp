/**
 * Validator dan utilitas teks murni untuk Personalized English Learning App.
 *
 * Modul ini menyediakan helper jumlah kata, enforcer panjang teori, dan
 * truncator hint percakapan. Semua fungsi murni — tidak menyentuh DOM,
 * fetch, atau Date.now.
 *
 * Lihat Req 4.1, 4.2, 4.4 (panjang penjelasan teori 50–200 kata, contoh
 * ≤25 kata) dan Req 8.4 (hint percakapan ≤150 karakter).
 */

/**
 * Hitung jumlah kata pada teks dengan men-split menggunakan whitespace
 * (spasi, tab, newline) lalu membuang token kosong.
 *
 * - Whitespace yang dipakai mengikuti `\s+` JavaScript regex (cocok dengan
 *   spasi, tab, newline, vertical tab, form feed, dan whitespace Unicode
 *   ringkas yang umum pada teks LLM/Learner).
 * - String yang hanya berisi whitespace mengembalikan `0`.
 *
 * Lihat Req 3.6, 4.4, 8.3.
 */
export function countWords(s: string): number {
  if (typeof s !== 'string') return 0;
  // Trim dulu agar leading/trailing whitespace tidak menghasilkan token kosong.
  const trimmed = s.trim();
  if (trimmed.length === 0) return 0;
  return trimmed.split(/\s+/u).length;
}

/**
 * Hasil pengecekan panjang teori.
 *
 * - `ok` `true` ketika jumlah kata berada di dalam rentang `[min, max]`
 *   inklusif.
 * - `words` selalu memuat jumlah kata aktual dari `text` agar caller
 *   dapat menampilkan pesan kontekstual (mis. "saat ini X kata").
 */
export type EnforceTheoryLengthResult = { ok: boolean; words: number };

/**
 * Validasi panjang teks penjelasan teori dalam jumlah kata.
 *
 * Default rentang `[50, 200]` mengikuti Req 4.4 (panjang penjelasan inti).
 * Caller dapat menyesuaikan untuk konteks lain (mis. contoh kalimat ≤25 kata).
 *
 * Implementasi tidak melempar; rentang yang tidak valid (`min > max` atau
 * negatif) tetap dievaluasi apa adanya, namun caller seharusnya selalu
 * menyediakan rentang positif sesuai spesifikasi.
 *
 * Lihat Req 4.1, 4.2, 4.4.
 */
export function enforceTheoryLength(
  text: string,
  range: readonly [number, number] = [50, 200],
): EnforceTheoryLengthResult {
  const [min, max] = range;
  const words = countWords(text);
  const ok = words >= min && words <= max;
  return { ok, words };
}

/**
 * Truncate teks hint percakapan agar tidak melebihi `maxChars` karakter.
 *
 * - Jika panjang teks `≤ maxChars`, kembalikan teks apa adanya.
 * - Jika lebih panjang, potong di **batas whitespace terakhir** sebelum
 *   `maxChars` agar tidak memenggal kata. Jika tidak ditemukan whitespace
 *   sebelum batas, lakukan hard truncation pada `maxChars` (kasus kata
 *   tunggal sangat panjang — sangat jarang untuk hint dwibahasa).
 * - Trailing whitespace pada hasil dipangkas.
 * - `maxChars` diasumsikan bilangan bulat ≥ 0 sesuai spesifikasi (default
 *   150 untuk hint Req 8.4); nilai non-positif akan menghasilkan string
 *   kosong (defensif terhadap input yang salah).
 *
 * Lihat Req 8.4.
 */
export function truncateHint(s: string, maxChars = 150): string {
  if (typeof s !== 'string') return '';
  if (maxChars <= 0) return '';
  if (s.length <= maxChars) return s;

  const slice = s.slice(0, maxChars);
  // Cari batas whitespace terakhir di dalam slice.
  const lastWhitespace = slice.search(/\s\S*$/u);
  // `search` kembalikan -1 jika tidak ada whitespace, atau index whitespace
  // terakhir yang diikuti non-whitespace. Untuk graceful truncation, kita
  // potong tepat di whitespace tersebut (tidak menyertakan token parsial).
  const cutAt = lastWhitespace > 0 ? lastWhitespace : maxChars;
  return slice.slice(0, cutAt).trimEnd();
}
