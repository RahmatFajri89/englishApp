/**
 * Edit distance Levenshtein murni dan varian ter-normalisasi.
 *
 * Dipakai oleh `alignAndScore` (design.md > 3.6) untuk menghitung kemiripan
 * karakter antara token target dan token hipotesis ASR. Implementasi
 * dynamic programming O(|a|·|b|) dengan dua baris rolling untuk memori
 * O(min(|a|, |b|)).
 *
 * Pure: tidak ada DOM/Date/IndexedDB.
 */

/**
 * Hitung edit distance Levenshtein klasik (insert, delete, substitute,
 * masing-masing biaya 1) antara dua string.
 *
 * Selalu mengembalikan integer non-negatif.
 *
 * @example
 *   editDistance('kitten', 'sitting'); // 3
 *   editDistance('', 'abc');           // 3
 *   editDistance('same', 'same');      // 0
 */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  // Pakai string yang lebih pendek sebagai dimensi baris (kolom DP) untuk
  // memori minimum.
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  const m = shorter.length;
  const n = longer.length;

  // Dua baris: previous (i-1) dan current (i). Inisialisasi `previous`
  // = jarak transformasi string kosong → prefix `shorter`.
  let previous = new Array<number>(m + 1);
  let current = new Array<number>(m + 1);
  for (let j = 0; j <= m; j++) previous[j] = j;

  for (let i = 1; i <= n; i++) {
    current[0] = i;
    const cLong = longer.charCodeAt(i - 1);
    for (let j = 1; j <= m; j++) {
      const cost = cLong === shorter.charCodeAt(j - 1) ? 0 : 1;
      const del = (previous[j] as number) + 1;
      const ins = (current[j - 1] as number) + 1;
      const sub = (previous[j - 1] as number) + cost;
      let min = del;
      if (ins < min) min = ins;
      if (sub < min) min = sub;
      current[j] = min;
    }
    // Swap baris.
    const tmp = previous;
    previous = current;
    current = tmp;
  }

  return previous[m] as number;
}

/**
 * Levenshtein ter-normalisasi pada [0, 1]:
 *
 *   `normalizedLevenshtein(a, b) = editDistance(a, b) / max(|a|, |b|)`
 *
 * Konvensi tepi: jika kedua string kosong, mengembalikan `0` (jarak nol,
 * dianggap "identik kosong"). Ini sengaja dipilih agar formula skor
 * `alignAndScore` tidak menghasilkan NaN ketika token kosong dipasangkan
 * dengan token kosong (kasus teoritis; tokenizer membuang token kosong).
 *
 * Hasil selalu pada [0, 1] inklusif.
 *
 * @example
 *   normalizedLevenshtein('', '');       // 0
 *   normalizedLevenshtein('cat', 'cat'); // 0
 *   normalizedLevenshtein('cat', 'bat'); // 1/3
 *   normalizedLevenshtein('abc', 'xyz'); // 1
 */
export function normalizedLevenshtein(a: string, b: string): number {
  const la = a.length;
  const lb = b.length;
  if (la === 0 && lb === 0) return 0;
  const denom = la >= lb ? la : lb;
  return editDistance(a, b) / denom;
}
