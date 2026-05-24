/**
 * Repositori katalog Lesson.
 *
 * Memenuhi Req 6.x dan Req 12.4 (akses Lesson yang sudah diunduh saat
 * offline). `markOfflineReady` dipakai oleh `pwa/lessonDownloader` setelah
 * asset Lesson ter-cache di Workbox cache `lessons-v1`.
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type { Lesson } from '@/domain/entities';

/** Seluruh entri katalog Lesson. */
export function getCatalog(): Promise<Result<Lesson[], StorageError>> {
  return wrap(() => db.lessons.toArray());
}

/** Lesson tunggal berdasarkan id, atau `undefined` bila tidak ada. */
export function getById(
  id: string,
): Promise<Result<Lesson | undefined, StorageError>> {
  return wrap(() => db.lessons.get(id));
}

/**
 * Tandai Lesson sebagai siap-offline. Ditulis hanya jika Lesson ada;
 * mengembalikan `not_found` bila id tidak dikenal.
 */
export function markOfflineReady(
  id: string,
  ready = true,
): Promise<Result<Lesson, StorageError>> {
  return wrap(async () => {
    const lesson = await db.lessons.get(id);
    if (!lesson) {
      const err = new Error(`Lesson ${id} tidak ditemukan`);
      err.name = 'NotFoundError';
      throw err;
    }
    const next: Lesson = { ...lesson, isOfflineReady: ready };
    await db.lessons.put(next);
    return next;
  });
}
