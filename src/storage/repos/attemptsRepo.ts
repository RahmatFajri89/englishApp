/**
 * Repositori Attempt (riwayat pengerjaan Exercise).
 *
 * Memenuhi Req 9.3–9.6 (riwayat, retensi 365 hari) dan Req 12.3 (draft
 * tulisan disimpan saat Grammar_Evaluator gagal).
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type { Attempt } from '@/domain/entities';

/**
 * Tambah Attempt baru. Pemanggil bertanggung jawab atas `id` (umumnya UUID
 * yang dibangkitkan di domain layer), `startedAt`, dan flag `hasAudio`.
 */
export function add(attempt: Attempt): Promise<Result<Attempt, StorageError>> {
  return wrap(async () => {
    await db.attempts.add(attempt);
    return attempt;
  });
}

/**
 * Lengkapi Attempt yang sebelumnya `in_progress` menjadi `completed` (atau
 * `failed`). `completedAt` di-stamp ke waktu sekarang bila tidak diberikan.
 */
export function complete(
  id: string,
  payload: Partial<
    Omit<Attempt, 'id' | 'exerciseId' | 'startedAt' | 'status' | 'hasAudio'>
  > & { hasAudio?: boolean },
  status: Extract<Attempt['status'], 'completed' | 'failed'> = 'completed',
): Promise<Result<Attempt, StorageError>> {
  return wrap(async () => {
    const existing = await db.attempts.get(id);
    if (!existing) {
      const err = new Error(`Attempt ${id} tidak ditemukan`);
      err.name = 'NotFoundError';
      throw err;
    }
    const next: Attempt = {
      ...existing,
      ...payload,
      status,
      completedAt: payload.completedAt ?? new Date().toISOString(),
      hasAudio: payload.hasAudio ?? existing.hasAudio,
    };
    await db.attempts.put(next);
    return next;
  });
}

/**
 * Tandai Attempt sebagai `pending_evaluation`. Dipakai saat Grammar_Evaluator
 * gagal: tulisan/transkrip tetap tersimpan untuk retry (Req 12.3).
 */
export function markPending(
  id: string,
  patch: Partial<
    Omit<Attempt, 'id' | 'exerciseId' | 'startedAt' | 'status'>
  > = {},
): Promise<Result<Attempt, StorageError>> {
  return wrap(async () => {
    const existing = await db.attempts.get(id);
    if (!existing) {
      const err = new Error(`Attempt ${id} tidak ditemukan`);
      err.name = 'NotFoundError';
      throw err;
    }
    const next: Attempt = {
      ...existing,
      ...patch,
      status: 'pending_evaluation',
    };
    await db.attempts.put(next);
    return next;
  });
}

/**
 * Daftar Attempt dengan `completedAt` ∈ [`fromISO`, `toISO`], terurut
 * menurun secara default (untuk paginasi riwayat 20 entri di Req 9.3).
 *
 * Range bersifat inklusif untuk kedua ujung.
 */
export function listByDateRange(
  fromISO: string,
  toISO: string,
  opts: { order?: 'asc' | 'desc' } = {},
): Promise<Result<Attempt[], StorageError>> {
  const order = opts.order ?? 'desc';
  return wrap(async () => {
    const rows = await db.attempts
      .where('completedAt')
      .between(fromISO, toISO, true, true)
      .toArray();
    rows.sort((a, b) => {
      const av = a.completedAt ?? '';
      const bv = b.completedAt ?? '';
      if (av === bv) return 0;
      if (order === 'asc') return av < bv ? -1 : 1;
      return av < bv ? 1 : -1;
    });
    return rows;
  });
}

/** Cari Attempt berdasarkan id. */
export function findById(
  id: string,
): Promise<Result<Attempt | undefined, StorageError>> {
  return wrap(() => db.attempts.get(id));
}

/**
 * Hapus Attempt yang `completedAt`-nya **lebih lama** dari `cutoffISO` dan
 * sudah final (`completed` atau `failed`). Untuk privasi (Req 9.6), Attempt
 * yang masih `in_progress`/`pending_evaluation` tidak pernah ikut dihapus.
 *
 * Mengembalikan jumlah Attempt yang terhapus.
 */
export function purgeExpired(
  cutoffISO: string,
): Promise<Result<number, StorageError>> {
  return wrap(async () => {
    const candidates = await db.attempts
      .where('completedAt')
      .below(cutoffISO)
      .filter(
        (a) => a.status === 'completed' || a.status === 'failed',
      )
      .primaryKeys();
    if (candidates.length === 0) return 0;
    await db.attempts.bulkDelete(candidates);
    return candidates.length;
  });
}
