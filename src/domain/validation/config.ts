/**
 * Validator nilai konfigurasi: API key, daily target, font scale.
 *
 * Lihat Req 14.1 (panjang API key 20–512 karakter), Req 13.1 (target
 * harian ∈ {5,10,15,30} menit), dan Req 10.5 (font scale 75%–200%
 * langkah 25%).
 */

/**
 * Batas minimum panjang API key (karakter). Lihat Req 14.1.
 */
export const API_KEY_MIN_LEN = 20;

/**
 * Batas maksimum panjang API key (karakter). Lihat Req 14.1.
 */
export const API_KEY_MAX_LEN = 512;

/**
 * Pilihan target harian belajar (menit). Lihat Req 13.1.
 */
export const DAILY_TARGETS = [5, 10, 15, 30] as const;

/**
 * Tipe literal nilai target harian yang sah.
 */
export type DailyTarget = (typeof DAILY_TARGETS)[number];

/**
 * Pilihan skala font (multiplier terhadap ukuran default 1.0). 0.75 = 75%,
 * 2.0 = 200%, langkah 25%. Lihat Req 10.5.
 */
export const FONT_SCALES = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;

/**
 * Tipe literal skala font yang sah.
 */
export type FontScale = (typeof FONT_SCALES)[number];

/**
 * Cek validitas API key:
 * - String non-kosong.
 * - Panjang 20–512 karakter (inklusif).
 * - Tidak mengandung whitespace (spasi, tab, newline, dst.) — penyedia
 *   AI menolak token yang mengandung whitespace dan whitespace yang
 *   ter-paste secara tidak sengaja umum menyebabkan auth gagal.
 *
 * Lihat Req 14.1.
 */
export function isValidApiKey(s: string): boolean {
  if (typeof s !== 'string') return false;
  const len = s.length;
  if (len < API_KEY_MIN_LEN || len > API_KEY_MAX_LEN) return false;
  // `\s` mencakup spasi, tab, newline, carriage return, form feed.
  return !/\s/u.test(s);
}

/**
 * Cek apakah nilai target harian termasuk salah satu pilihan yang valid
 * (5, 10, 15, atau 30 menit).
 *
 * Lihat Req 13.1.
 */
export function isValidDailyTarget(t: number): t is DailyTarget {
  if (!Number.isFinite(t)) return false;
  return (DAILY_TARGETS as readonly number[]).includes(t);
}

/**
 * Snap angka skala font sembarang ke salah satu nilai diskret pada
 * {@link FONT_SCALES}.
 *
 * Aturan:
 * - Pilih nilai dengan jarak absolut terkecil ke `f`.
 * - Bila ada dua kandidat berjarak sama, pilih nilai yang lebih kecil
 *   (perilaku stabil/deterministik).
 * - Nilai non-finite di-fallback ke 1.0 (default UI).
 *
 * Lihat Req 10.5.
 */
export function snapFontScale(f: number): FontScale {
  if (!Number.isFinite(f)) return 1;

  let best: FontScale = FONT_SCALES[0];
  let bestDist = Math.abs(f - best);
  // Mulai dari indeks 1 karena `best` sudah diinisialisasi dengan elemen 0.
  for (let i = 1; i < FONT_SCALES.length; i++) {
    const candidate = FONT_SCALES[i];
    const dist = Math.abs(f - candidate);
    // `<` (bukan `<=`) memastikan tie-break ke kandidat yang lebih kecil
    // (yang sudah lebih dulu dikunjungi pada array yang terurut menaik).
    if (dist < bestDist) {
      best = candidate;
      bestDist = dist;
    }
  }
  return best;
}
