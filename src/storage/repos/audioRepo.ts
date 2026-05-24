/**
 * Repositori blob audio Learner.
 *
 * Memenuhi Req 11.4–11.6: blob hanya disimpan jika preferensi
 * `persistAudio=true`. Saat toggle `persistAudio` ON→OFF, pemanggil
 * memanggil `purgeAll()` yang harus selesai ≤10 detik (Req 11.5).
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type { AudioBlobRecord } from '@/storage/db';

/** Simpan blob audio terkait Attempt tertentu. Idempotent (overwrite). */
export function save(
  attemptId: string,
  blob: Blob,
): Promise<Result<AudioBlobRecord, StorageError>> {
  const record: AudioBlobRecord = {
    attemptId,
    blob,
    size: blob.size,
    createdAt: new Date().toISOString(),
  };
  return wrap(async () => {
    await db.audioBlobs.put(record);
    return record;
  });
}

/** Hapus blob audio untuk satu Attempt. Idempotent. */
export function remove(
  attemptId: string,
): Promise<Result<void, StorageError>> {
  return wrap(async () => {
    await db.audioBlobs.delete(attemptId);
  });
}

// Alias `delete` agar sesuai signature di tasks.md tanpa bertabrakan dengan
// keyword `delete` saat di-import sebagai property method. Pemanggil dapat
// memilih `audioRepo.delete(...)` lewat namespace import.
export { remove as delete };

/**
 * Ambil blob audio untuk satu Attempt (atau `undefined`). Tidak diwajibkan
 * di tasks.md, tetapi dipakai oleh `audioPlayback` di SpeakingPage.
 */
export function get(
  attemptId: string,
): Promise<Result<AudioBlobRecord | undefined, StorageError>> {
  return wrap(() => db.audioBlobs.get(attemptId));
}

/**
 * Hapus seluruh blob audio (Req 11.5: ≤10 detik). Diimplementasikan sebagai
 * single object-store clear agar cepat.
 */
export function purgeAll(): Promise<Result<void, StorageError>> {
  return wrap(async () => {
    await db.audioBlobs.clear();
  });
}
