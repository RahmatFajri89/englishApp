/**
 * Wipe lokal seluruh penyimpanan Learner (Task 9.6).
 *
 * Memenuhi Req 11.9–11.10 dan design.md > Privacy and Data Lifecycle >
 * 5. Export & Hapus:
 *
 *   1. `db.delete()` — Dexie menutup koneksi terbuka dan menghapus
 *      database IndexedDB secara keseluruhan (semua object stores
 *      sekaligus, lebih cepat dari `clear()` per-store).
 *   2. `db.open()` — buka kembali instance Dexie yang sama; karena
 *      konfigurasi `version().stores({...})` sudah ter-bind di
 *      constructor `EnglearnDB`, panggilan ini me-recreate schema
 *      kosong tanpa Learner perlu reload halaman.
 *   3. Reset memoisasi in-flight `deviceKey` agar bootstrap berikutnya
 *      menghasilkan kunci baru (semua ciphertext API key lama otomatis
 *      tidak dapat didekripsi → sesuai semantik "hapus semua data").
 *
 * Operasi ini hanya menangani **lokal-storage** dari "hapus semua data".
 * Antrian penghapusan ke penyedia AI (`pendingDeletions` queue, retry
 * eksponensial sampai 10x dalam ≤24 jam) adalah concern terpisah yang
 * dijadwalkan di task 19.4 dan dipanggil oleh UI Settings setelah
 * `wipeAll()` sukses.
 *
 * Kontrak:
 *   - **Idempotent**: pemanggilan berulang tidak melempar; setiap
 *     pemanggilan tetap mengembalikan `Result.Ok` selama lingkungan
 *     IndexedDB sehat. Internal in-flight promise mencegah dua wipe
 *     paralel saling balapan.
 *   - **Atomic terhadap pemanggil**: Dexie men-commit `delete()` sebagai
 *     satu transaksi atomic IDB. Jika `delete()` gagal di tengah,
 *     `open()` tidak dipanggil dan `Result.Err` dikembalikan agar UI
 *     dapat menampilkan pesan kesalahan dalam Bahasa Indonesia (Req
 *     11.10).
 *   - **Performa**: di lingkungan operasional normal (single-user
 *     PWA pada perangkat modern), `db.delete()` + `db.open()`
 *     diharapkan selesai jauh di bawah 10 detik (Req 11.10). Test
 *     unit menyertakan loose-bound 5s untuk mendeteksi regresi.
 */

import { __resetDeviceKeyMemoForTests } from '@/storage/crypto/deviceKey';
import { db, type EnglearnDB } from '@/storage/db';
import {
  classifyError,
  Err,
  Ok,
  type Result,
  type StorageError,
} from '@/storage/types';

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/** Opsi internal — utamanya untuk testability (injeksi `database`). */
export interface WipeAllOptions {
  /** Override database singleton (default: `db`). */
  database?: EnglearnDB;
}

/**
 * Reopen koneksi Dexie ke instance yang diberikan dengan skema kosong.
 *
 * Dipisah dari `wipeAll` agar mudah dipanggil oleh test (memvalidasi
 * skema benar-benar di-recreate) dan oleh kode yang perlu memastikan
 * koneksi terbuka kembali setelah `db.delete()` manual.
 *
 * Catatan: `Dexie.open()` idempotent — memanggil pada instance yang
 * sudah terbuka akan resolve segera tanpa side-effect.
 */
export async function reopenDb(database: EnglearnDB = db): Promise<void> {
  if (database.isOpen()) return;
  await database.open();
}

/**
 * Memoisasi in-flight wipe untuk mencegah race ketika dipanggil
 * konkuren (mis. dua tombol "Hapus" yang ditekan beruntun, atau
 * StrictMode yang me-mount Settings dua kali). Selalu mengacu pada
 * singleton `db` default; pemanggilan dengan `opts.database` (test
 * fakes) tidak ikut di-memoize.
 */
let inFlight: Promise<Result<void, StorageError>> | null = null;

/**
 * Hapus seluruh data Learner di sisi lokal: drop database IndexedDB,
 * recreate skema kosong, dan reset memoisasi device key.
 *
 * Idempotent dan aman dipanggil berulang.
 */
export function wipeAll(
  opts: WipeAllOptions = {},
): Promise<Result<void, StorageError>> {
  const overrideDb = opts.database;

  // Hanya bagi promise jika pemanggil memakai singleton default — fake
  // database di test harus dieksekusi independen agar isolasi terjaga.
  if (!overrideDb && inFlight) return inFlight;

  const promise = performWipe(overrideDb ?? db).finally(() => {
    if (!overrideDb) inFlight = null;
  });

  if (!overrideDb) inFlight = promise;
  return promise;
}

/* ------------------------------------------------------------------ */
/* Internal                                                            */
/* ------------------------------------------------------------------ */

async function performWipe(
  database: EnglearnDB,
): Promise<Result<void, StorageError>> {
  try {
    // 1. Drop seluruh object stores. Dexie menutup koneksi otomatis.
    await database.delete();

    // 2. Re-create skema kosong agar repo lain dapat menulis lagi
    //    tanpa Learner perlu me-refresh halaman.
    await database.open();

    // 3. Reset memo device key agar `getOrCreateDeviceKey()` berikutnya
    //    membuat kunci baru. Tanpa ini, in-flight promise lama akan
    //    mengembalikan kunci yang sudah tidak ada di store baru.
    __resetDeviceKeyMemoForTests();

    return Ok(undefined);
  } catch (err) {
    return Err({
      kind: classifyError(err),
      message: err instanceof Error ? err.message : String(err),
      cause: err,
    });
  }
}
