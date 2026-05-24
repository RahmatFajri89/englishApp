/**
 * Repositori Exercise — task individual di dalam Lesson.
 *
 * Memenuhi Req 6.x (lesson catalog) dan Req 12.4 (offline-ready).
 * Exercise di-seed bersama Lesson lewat `storage/seed/seedLessons.ts`.
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type { Exercise } from '@/domain/entities';

/** Ambil Exercise berdasarkan id; `undefined` bila tidak ada. */
export function getById(
  id: string,
): Promise<Result<Exercise | undefined, StorageError>> {
  return wrap(() => db.exercises.get(id));
}

/** Seluruh Exercise milik satu Lesson. */
export function listByLesson(
  lessonId: string,
): Promise<Result<Exercise[], StorageError>> {
  return wrap(() => db.exercises.where('lessonId').equals(lessonId).toArray());
}

/** Hitung total Exercise (dipakai seeder untuk cek apakah katalog kosong). */
export function count(): Promise<Result<number, StorageError>> {
  return wrap(() => db.exercises.count());
}

/** Bulk insert beberapa Exercise sekaligus. Idempotent: `put` overwrite by id. */
export function bulkPut(
  exercises: Exercise[],
): Promise<Result<number, StorageError>> {
  return wrap(async () => {
    await db.exercises.bulkPut(exercises);
    return exercises.length;
  });
}
