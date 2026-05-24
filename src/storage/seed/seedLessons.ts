/**
 * Seeder Lesson + Exercise catalog (idempotent).
 *
 * Dipanggil dari `main.tsx` saat startup. Logika:
 *  1. Cek total `lessons` di IndexedDB.
 *  2. Kalau 0 → seed full catalog (bulkPut).
 *  3. Kalau sudah ada → skip (tidak overwrite agar user-edited lessons
 *     aman untuk versi mendatang).
 *
 * Untuk skenario migrasi konten ke depan, gunakan `contentVersion`
 * field pada Lesson untuk selective update — tidak diimplementasi di
 * versi seed pertama ini.
 *
 * Tidak melempar; semua error log ke console + return error counter.
 */

import { db } from '@/storage/db';
import * as lessonsRepo from '@/storage/repos/lessonsRepo';
import * as exercisesRepo from '@/storage/repos/exercisesRepo';

import { getSeedData } from './lessonCatalog';

export interface SeedResult {
  /** `true` jika seeder benar-benar menulis (catalog kosong sebelumnya). */
  seeded: boolean;
  /** Jumlah Lesson yang disimpan. */
  lessonCount: number;
  /** Jumlah Exercise yang disimpan. */
  exerciseCount: number;
  /** Pesan info untuk log/debugging. */
  message: string;
}

/**
 * Seed catalog jika belum ada Lesson sama sekali.
 * Idempotent: aman dipanggil setiap startup.
 */
export async function seedLessonsIfEmpty(): Promise<SeedResult> {
  // Cek apakah catalog sudah ada.
  const existingCatalog = await lessonsRepo.getCatalog();
  if (!existingCatalog.ok) {
    return {
      seeded: false,
      lessonCount: 0,
      exerciseCount: 0,
      message: `Gagal membaca catalog: ${existingCatalog.error.message}`,
    };
  }

  if (existingCatalog.value.length > 0) {
    return {
      seeded: false,
      lessonCount: existingCatalog.value.length,
      exerciseCount: 0,
      message: `Catalog sudah ada ${existingCatalog.value.length} lesson — skip seeding.`,
    };
  }

  // Catalog kosong → seed.
  const { lessons, exercises } = getSeedData();

  // Transaksi tunggal agar atomic.
  try {
    await db.transaction('rw', db.lessons, db.exercises, async () => {
      await db.lessons.bulkPut(lessons);
      await db.exercises.bulkPut(exercises);
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      seeded: false,
      lessonCount: 0,
      exerciseCount: 0,
      message: `Gagal seed catalog: ${msg}`,
    };
  }

  // Verify hasil (defensive).
  const exerciseCountRes = await exercisesRepo.count();
  const exerciseCount = exerciseCountRes.ok ? exerciseCountRes.value : 0;

  return {
    seeded: true,
    lessonCount: lessons.length,
    exerciseCount,
    message: `Catalog di-seed: ${lessons.length} lesson, ${exerciseCount} exercise.`,
  };
}
