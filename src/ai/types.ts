/**
 * Tipe inti untuk lapisan AI/ML Integration: `Result<T, E>` tagged union
 * dan `AIError` taxonomy.
 *
 * Sumber kebenaran: design.md > 4. AI/ML Integration Layer.
 *
 * Catatan: file ini sengaja dibuat minimal untuk kebutuhan task 10.2
 * (ASR adapters). Permukaan tipe akan diperluas pada task 10.1 ketika
 * skema dan adapter LLM/TTS/Pronunciation lengkap ditambahkan.
 *
 * Adapter mengembalikan `Result<T, AIError>` agar caller (orchestrator)
 * dapat melakukan dispatch fallback berdasarkan `kind` tanpa menggunakan
 * `try/catch` lintas-layer (pure-domain friendly, mudah ditest).
 */

/**
 * Klasifikasi kegagalan layer AI. Orchestrator memetakan ini ke
 * keputusan fallback (mis. `auth` → permanent skip, `quota` → cooldown
 * 60s, `timeout`/`network`/`schema` → failover ke secondary).
 *
 * Lihat design.md > 4.6 (Multi-Provider Fallback Strategy) dan
 * Req 12.1, 12.2, 12.3.
 */
export type AIErrorKind =
  | 'timeout'
  | 'auth'
  | 'schema'
  | 'network'
  | 'quota'
  | 'unknown';

/**
 * Detail kegagalan AI. `cause` opsional untuk debugging — tidak boleh
 * mengandung API key atau payload Learner mentah ketika di-log.
 */
export interface AIError {
  kind: AIErrorKind;
  /** Pesan human-readable singkat (Bahasa Inggris untuk log; UI memformat ulang ke ID). */
  message: string;
  /** Opsional: error/object asli untuk diagnosis. */
  cause?: unknown;
}

/** Sukses generik. */
export interface Ok<T> {
  ok: true;
  value: T;
}

/** Gagal generik. */
export interface Err<E> {
  ok: false;
  error: E;
}

/**
 * Tagged union sukses/gagal. Default `E = AIError` untuk adapter AI;
 * lapisan domain/storage mendefinisikan tipe error lain (mis.
 * `StorageError`) dan menggunakan `Result<T, StorageError>`.
 */
export type Result<T, E = AIError> = Ok<T> | Err<E>;

/** Helper konstruktor sukses. */
export const ok = <T>(value: T): Ok<T> => ({ ok: true, value });

/** Helper konstruktor gagal. */
export const err = <E>(error: E): Err<E> => ({ ok: false, error });

/**
 * Helper khusus AI yang membangun `Err<AIError>` dengan `cause` opsional.
 * Menghindari menulis `cause: undefined` secara eksplisit (incompatible
 * dengan `exactOptionalPropertyTypes`).
 */
export function aiErr(
  kind: AIErrorKind,
  message: string,
  cause?: unknown,
): Err<AIError> {
  const error: AIError =
    cause === undefined ? { kind, message } : { kind, message, cause };
  return { ok: false, error };
}
