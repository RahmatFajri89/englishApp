/**
 * Job retensi 365 hari (Task 9.4).
 *
 * Dipanggil **saat startup aplikasi** (lihat task wiring di App Core, mis.
 * `src/main.tsx`/`src/core/router.tsx`) untuk men-scan riwayat `Attempt`
 * yang sudah melewati ambang retensi minimum 365 hari (`shouldRetain` →
 * `false`, lihat `domain/retention/policy.ts` task 7.2) dan **melaporkan**
 * jumlah kandidat tersebut.
 *
 * Penting (Req 9.6):
 *   THE System SHALL menyimpan riwayat Exercise pada penyimpanan lokal
 *   Learner minimal selama 365 hari sejak tanggal penyelesaian dan
 *   mempertahankan data hingga Learner secara eksplisit menghapusnya.
 *
 * Implikasi desain:
 *   1. Job ini **tidak pernah** memanggil `attemptsRepo.purgeExpired`
 *      secara otomatis. Penghapusan adalah aksi eksplisit Learner
 *      ("Hapus riwayat lama" / "Hapus semua data" di Settings, lihat
 *      Req 11.9–11.11).
 *   2. Output dipakai untuk diagnostik UI (mis. badge "Anda memiliki N
 *      Attempt yang sudah berusia >365 hari, hapus?") dan logging lokal.
 *   3. Implementasi privasi-pertama: tidak mengirim daftar attempt ke
 *      luar perangkat; hanya angka kardinalitas yang relevan.
 *
 * Lapisan storage tipikal sudah membungkus error Dexie ke `Result`. Job
 * ini menambahkan pembungkusan yang sama agar pemanggil di App Core
 * cukup mengecek `result.ok`.
 */

import type { Attempt } from '@/domain/entities';
import { selectExpired } from '@/domain/retention';
import { db, type EnglearnDB } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';

/**
 * Ringkasan hasil scan retensi.
 *
 * Sengaja minimal: hanya kardinalitas + waktu acuan. Daftar konkret
 * kandidat tidak diekspor agar tidak ada konsumer yang tergoda untuk
 * memakainya sebagai input penghapusan otomatis (lihat Req 9.6).
 */
export interface RetentionScanResult {
  /**
   * Jumlah Attempt yang `completedAt`-nya berusia ≥ 365 hari pada
   * waktu `scannedAt`. Selalu `≥ 0`.
   */
  candidateCount: number;
  /**
   * ISO timestamp waktu scan dilakukan (mirroring parameter `now`).
   * Berguna sebagai breadcrumb di console log lokal / diagnostik.
   */
  scannedAt: string;
}

/**
 * Default logger ringan yang hanya menulis ke `console.info`. Pemanggil
 * test dapat menyuntikkan logger sendiri untuk memverifikasi format.
 */
function defaultLogger(scan: RetentionScanResult): void {
  // Tidak men-log isi Attempt — privasi (Req 11). Hanya jumlah kandidat.
  if (scan.candidateCount > 0) {
    // eslint-disable-next-line no-console
    console.info(
      `[retention] ${scan.candidateCount} attempt(s) telah melewati ` +
        `ambang retensi 365 hari pada ${scan.scannedAt}. ` +
        `Tidak ada penghapusan otomatis (Req 9.6).`,
    );
  } else {
    // eslint-disable-next-line no-console
    console.info(
      `[retention] tidak ada kandidat retensi pada ${scan.scannedAt}.`,
    );
  }
}

/**
 * Opsi job retensi. Semua field opsional agar pemakaian default
 * (`scheduleRetention()`) tetap mudah dari `main.tsx`.
 */
export interface ScheduleRetentionOptions {
  /**
   * Waktu acuan untuk evaluasi `shouldRetain`. Default: `new Date()` saat
   * fungsi dipanggil. Test menyuntikkan tanggal tetap untuk determinisme
   * (lihat juga konvensi domain layer task 7.2).
   */
  now?: Date;
  /**
   * Database Dexie yang dipakai. Default: singleton `db`. Test memakai
   * instance terpisah dengan nama unik agar tidak saling mengganggu.
   */
  database?: EnglearnDB;
  /**
   * Sink log opsional. Default mencetak ke `console.info` (jumlah saja,
   * tanpa data Learner). Test menyuntikkan spy.
   */
  logger?: (scan: RetentionScanResult) => void;
}

/**
 * Scan riwayat `Attempt` untuk mencari kandidat yang sudah melewati
 * ambang retensi minimum 365 hari.
 *
 * Tidak menghapus apa pun. Lihat catatan kepala file untuk justifikasi
 * Req 9.6.
 *
 * @returns `Ok({ candidateCount, scannedAt })` saat scan sukses, atau
 *          `Err(StorageError)` saat Dexie gagal membaca store
 *          `attempts` (mis. `QuotaExceededError`, transaction failure).
 */
export function scheduleRetention(
  opts: ScheduleRetentionOptions = {},
): Promise<Result<RetentionScanResult, StorageError>> {
  const now = opts.now ?? new Date();
  const database = opts.database ?? db;
  const logger = opts.logger ?? defaultLogger;

  return wrap(async () => {
    // Hanya tarik field yang dibutuhkan untuk keputusan retensi. Ambil
    // seluruh row karena `selectExpired` di task 7.2 menerima array
    // `Attempt`. Untuk perangkat single-user, jumlah Attempt realistis
    // <100k → memuat seluruhnya tetap dapat diterima.
    const all: Attempt[] = await database.attempts.toArray();
    const expired = selectExpired(all, now);

    const scan: RetentionScanResult = {
      candidateCount: expired.length,
      scannedAt: now.toISOString(),
    };

    // Log diagnostik lokal saja — tanpa data Learner.
    try {
      logger(scan);
    } catch {
      // Logger tidak boleh menjatuhkan job. Diam-diam abaikan; perilaku
      // ini dipatuhi default logger juga.
    }

    return scan;
  });
}
