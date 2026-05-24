/**
 * Retention policy helpers (pure) untuk riwayat `Attempt`.
 *
 * Req 9.6 mewajibkan sistem menyimpan riwayat Exercise pada penyimpanan
 * lokal Learner **minimal 365 hari** sejak `completedAt` dan
 * mempertahankan data hingga Learner secara eksplisit menghapusnya.
 *
 * Modul ini menyediakan dua keputusan murni yang dipakai oleh job retensi
 * harian (`storage/retention/scheduleRetention.ts`, task 9.4) maupun oleh
 * UI Settings ketika Learner meminta penghapusan eksplisit:
 *
 * - {@link shouldRetain} menjawab "apakah Attempt ini WAJIB dipertahankan
 *   menurut kebijakan minimum 365 hari?"
 * - {@link selectExpired} mengembalikan Attempt yang bukan kandidat
 *   retensi wajib (i.e. `shouldRetain === false`) — *bukan* langsung
 *   dihapus, melainkan disurfacekan ke gate aksi Learner.
 *
 * Lapisan `domain/` harus tetap murni: tidak menyentuh DOM, fetch,
 * IndexedDB, atau `Date.now()`. Semua waktu disuplai melalui parameter.
 */

import type { Attempt } from '../entities';

/**
 * Jumlah milidetik dalam satu hari kalender 24 jam.
 *
 * Disengaja menggunakan 24 jam tetap (bukan kalender astronomis) sesuai
 * Req 9.6 yang berbicara dalam satuan "hari" generic. DST tidak
 * diperhitungkan; perbedaan ±1 jam tidak material untuk batas 365 hari.
 */
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Ambang retensi minimum yang diwajibkan Req 9.6.
 *
 * Catatan: ambang ini adalah *minimum*. Kebijakan default aplikasi adalah
 * mempertahankan data tanpa batas hingga Learner menghapusnya secara
 * eksplisit; helper di sini hanya mengidentifikasi Attempt yang sudah
 * **melewati** ambang minimum sehingga aman bila Learner memilih untuk
 * membersihkan riwayat lama.
 */
export const RETENTION_DAYS = 365;

/**
 * Apakah `attempt` masih wajib dipertahankan pada waktu `now`.
 *
 * Aturan:
 * 1. Bila `attempt.completedAt` tidak ada (Attempt masih
 *    `in_progress` / `pending_evaluation` / `failed` belum selesai),
 *    sistem **wajib** mempertahankan data untuk memungkinkan retry
 *    Grammar/ASR (Req 12.3) — kembalikan `true`.
 * 2. Bila `completedAt` ada tetapi tidak dapat di-parse menjadi waktu
 *    valid (data corrupt yang sangat jarang), bersikap defensif: tetap
 *    pertahankan (`true`) agar tidak ada penghapusan tak disengaja.
 * 3. Jika selisih `now - completedAt < RETENTION_DAYS hari`, kembalikan
 *    `true` (masih dalam jendela retensi wajib).
 * 4. Jika selisih `>= RETENTION_DAYS hari`, kembalikan `false` (sudah
 *    melewati ambang minimum; menjadi kandidat penghapusan **bila**
 *    Learner memintanya).
 *
 * Fungsi ini tidak menghapus apa pun — hanya melaporkan apakah retensi
 * wajib. Keputusan delete dilakukan di layer aksi Learner, sesuai
 * desain privasi-pertama (Req 9.6, Req 11.x).
 *
 * @param attempt Attempt yang dievaluasi.
 * @param now     Waktu acuan (disuplai oleh caller, bukan `Date.now()`).
 * @returns `true` bila Attempt masih dalam jendela retensi wajib.
 */
export function shouldRetain(attempt: Attempt, now: Date): boolean {
  const completedAt = attempt.completedAt;
  // Belum ada completedAt → masih in-progress / belum tuntas → wajib retain.
  if (completedAt === undefined) return true;

  const completedMs = Date.parse(completedAt);
  // Defensif terhadap timestamp invalid: jangan pernah secara diam-diam
  // mengkategorikan Attempt corrupt sebagai expired.
  if (Number.isNaN(completedMs)) return true;

  const ageMs = now.getTime() - completedMs;
  // Attempt yang completedAt-nya berada di masa depan (clock skew) tetap
  // wajib retained: ageMs < 0 < ambang.
  return ageMs < RETENTION_DAYS * MS_PER_DAY;
}

/**
 * Pilih Attempt yang **bukan** kandidat retensi wajib pada waktu `now`.
 *
 * Setara dengan `history.filter((a) => !shouldRetain(a, now))`. Hasilnya
 * dipakai oleh job harian (lihat task 9.4) untuk mensurfacekan kandidat
 * penghapusan ke Learner — gate hapus tetap pada aksi eksplisit Learner
 * sesuai Req 9.6.
 *
 * Urutan output mengikuti urutan input (stable).
 *
 * @param history Daftar Attempt yang akan dievaluasi.
 * @param now     Waktu acuan (disuplai oleh caller, bukan `Date.now()`).
 * @returns Sub-array Attempt yang sudah melewati ambang retensi minimum.
 */
export function selectExpired(
  history: readonly Attempt[],
  now: Date,
): Attempt[] {
  const expired: Attempt[] = [];
  for (const attempt of history) {
    if (!shouldRetain(attempt, now)) {
      expired.push(attempt);
    }
  }
  return expired;
}
