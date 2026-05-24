/**
 * Penjadwalan Spaced Repetition System (SM-2) untuk item vocab/pattern.
 *
 * Implementasi murni: tidak memanggil `Date.now()` atau API runtime apa pun;
 * seluruh waktu disuplai oleh caller via parameter `now: Date`. Hal ini
 * membuat fungsi deterministik dan ramah property-based testing.
 *
 * Lihat design.md > Components and Interfaces > 3.1 `domain/srs` dan
 * Req 7.1, 7.2, 7.4.
 */

import type { SRSItem } from '../entities';
import { addDays } from './dateMath';

/* ------------------------------------------------------------------ */
/* Konstanta SM-2                                                      */
/* ------------------------------------------------------------------ */

const INITIAL_EASE_FACTOR = 2.5;
const MIN_EASE_FACTOR = 1.3;
const MIN_INTERVAL_DAYS = 1;
const MAX_INTERVAL_DAYS = 365;
/** Ambang q untuk jalur "reset" (gagal). q ∈ [0,5], q ≤ 3 → reset. */
const RESET_Q_THRESHOLD = 3;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Memetakan skor 0..100 ke skala SM-2 0..5 dengan pembulatan ke bilangan
 * bulat terdekat. Skor di luar rentang akan di-clamp lebih dulu agar `q`
 * selalu berada di [0, 5].
 */
function scoreToQ(score: number): number {
  const clamped = clamp(score, 0, 100);
  const q = Math.round(clamped / 20);
  return clamp(q, 0, 5);
}

/**
 * Formula update ease factor SM-2:
 *   EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
 * Hasil di-clamp pada `MIN_EASE_FACTOR`.
 */
function updateEaseFactor(prevEf: number, q: number): number {
  const diff = 5 - q;
  const next = prevEf + (0.1 - diff * (0.08 + diff * 0.02));
  return Math.max(MIN_EASE_FACTOR, next);
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Inisialisasi `SRSItem` baru saat Learner pertama kali bertemu kata/pola
 * pada sebuah Exercise.
 *
 * Default sesuai Req 7.1: `intervalDays=1`, `easeFactor=2.5`,
 * `repetition=0`, `dueAt = now + 1 hari`, `createdAt = now`.
 *
 * @param now Waktu saat Exercise selesai (dipakai sebagai `createdAt` dan
 *   basis perhitungan `dueAt`).
 * @param partial Data identitas dan payload item; dimensi penjadwalan diisi
 *   oleh fungsi ini.
 */
export function initItem(
  now: Date,
  partial: {
    id: string;
    itemType: SRSItem['itemType'];
    payload: SRSItem['payload'];
  },
): SRSItem {
  return {
    id: partial.id,
    itemType: partial.itemType,
    payload: partial.payload,
    intervalDays: MIN_INTERVAL_DAYS,
    easeFactor: INITIAL_EASE_FACTOR,
    repetition: 0,
    dueAt: addDays(now, 1).toISOString(),
    createdAt: now.toISOString(),
  };
}

/**
 * Hitung jadwal review berikutnya untuk sebuah `SRSItem` setelah Learner
 * menyelesaikan review dengan `score` pada skala 0..100.
 *
 * Aturan (lihat Req 7.2 dan 7.4):
 * - `q = round(clamp(score, 0, 100) / 20)` → skala SM-2 0..5.
 * - Jika `q ≤ 3` (skor ≤ 60): reset `intervalDays = 1`, `dueAt = now + 1d`,
 *   `repetition = 0`. `easeFactor` tetap diperbarui dengan formula SM-2 dan
 *   di-clamp pada minimum 1.3.
 * - Jika `q > 3`: progresi standar SM-2.
 *   - `repetition += 1`
 *   - `repetition === 1` → `intervalDays = 1`
 *   - `repetition === 2` → `intervalDays = 6`
 *   - selain itu → `intervalDays = round(prevInterval * easeFactor)`
 *   - `easeFactor` diperbarui (clamp ≥ 1.3)
 *   - `dueAt = now + intervalDays * 1 hari`
 * - `intervalDays` final selalu di-clamp pada [1, 365].
 *
 * Fungsi tidak memutasi `item` masukan; mengembalikan `SRSItem` baru.
 */
export function schedule(item: SRSItem, score: number, now: Date): SRSItem {
  const q = scoreToQ(score);
  const nextEaseFactor = updateEaseFactor(item.easeFactor, q);

  let nextRepetition: number;
  let rawInterval: number;

  if (q <= RESET_Q_THRESHOLD) {
    // Jalur reset (Req 7.4).
    nextRepetition = 0;
    rawInterval = 1;
  } else {
    // Progresi standar SM-2.
    nextRepetition = item.repetition + 1;
    if (nextRepetition === 1) {
      rawInterval = 1;
    } else if (nextRepetition === 2) {
      rawInterval = 6;
    } else {
      rawInterval = Math.round(item.intervalDays * nextEaseFactor);
    }
  }

  const nextInterval = clamp(
    rawInterval,
    MIN_INTERVAL_DAYS,
    MAX_INTERVAL_DAYS,
  );

  return {
    ...item,
    intervalDays: nextInterval,
    easeFactor: nextEaseFactor,
    repetition: nextRepetition,
    dueAt: addDays(now, nextInterval).toISOString(),
  };
}

/**
 * Mengembalikan `true` apabila item sudah jatuh tempo pada `now`, yaitu
 * `Date.parse(item.dueAt) <= now.getTime()`.
 */
export function isDue(item: SRSItem, now: Date): boolean {
  return Date.parse(item.dueAt) <= now.getTime();
}
