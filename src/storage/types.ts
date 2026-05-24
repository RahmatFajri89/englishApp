/**
 * Tipe inti untuk Storage Layer.
 *
 * `Result<T, E>` adalah tagged union yang dipakai semua repositori untuk
 * membungkus exception yang berasal dari Dexie / IndexedDB ke nilai data
 * (lihat design.md > Error Handling > 4. Kontrak Antar Layer).
 *
 * Pemanggil tidak perlu menggunakan `try/catch`; cukup mengecek `result.ok`.
 */

/**
 * Klasifikasi kegagalan storage. Sengaja kasar agar UI dapat memilih pesan
 * dalam Bahasa Indonesia tanpa harus mengetahui detail Dexie.
 *
 * - `not_found`     — record yang dicari tidak ada (mis. singleton belum dibuat).
 * - `validation`    — pelanggaran skema (Dexie `ConstraintError`/`DataError`).
 * - `quota_exceeded`— `QuotaExceededError` dari IndexedDB.
 * - `transaction`   — gagal commit transaction Dexie.
 * - `corrupted`     — data tersimpan tetapi tidak dapat dideserialisasi
 *                     dengan asumsi minimum (mis. shape tidak cocok).
 * - `unknown`       — error lain yang belum diklasifikasikan.
 */
export type StorageErrorKind =
  | 'not_found'
  | 'validation'
  | 'quota_exceeded'
  | 'transaction'
  | 'corrupted'
  | 'unknown';

/**
 * Error yang dikembalikan oleh repositori. `cause` selalu diisi dengan
 * exception aslinya agar dapat di-log lokal (tidak dikirim ke pihak ketiga
 * sesuai kebijakan privasi single-user).
 */
export interface StorageError {
  kind: StorageErrorKind;
  message: string;
  cause?: unknown;
}

/**
 * Tagged union sukses/gagal.
 *
 * Konvensi: success branch memakai `value`, failure branch memakai `error`.
 */
export type Result<T, E = StorageError> =
  | { ok: true; value: T }
  | { ok: false; error: E };

/** Konstruktor sukses. */
export const Ok = <T>(value: T): Result<T, never> => ({ ok: true, value });

/** Konstruktor gagal. */
export const Err = <E>(error: E): Result<never, E> => ({ ok: false, error });

/**
 * Petakan exception (umumnya dari Dexie) ke `StorageErrorKind`. Heuristik
 * berbasis `error.name` agar tidak bergantung pada simbol kelas tertentu.
 */
export function classifyError(err: unknown): StorageErrorKind {
  if (err instanceof Error) {
    switch (err.name) {
      case 'QuotaExceededError':
        return 'quota_exceeded';
      case 'ConstraintError':
      case 'DataError':
      case 'DataCloneError':
        return 'validation';
      case 'NotFoundError':
        return 'not_found';
      case 'TransactionInactiveError':
      case 'InvalidStateError':
        return 'transaction';
    }
  }
  return 'unknown';
}

/**
 * Bungkus operasi storage asinkron menjadi `Result`. Semua repo memakai
 * helper ini agar perilaku error-handling konsisten.
 *
 * @example
 * return wrap(() => db.preferences.get('ui'));
 */
export async function wrap<T>(
  fn: () => Promise<T>,
): Promise<Result<T, StorageError>> {
  try {
    const value = await fn();
    return Ok(value);
  } catch (err) {
    return Err({
      kind: classifyError(err),
      message: err instanceof Error ? err.message : String(err),
      cause: err,
    });
  }
}
