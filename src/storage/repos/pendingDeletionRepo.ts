/**
 * Antrian permintaan penghapusan ke penyedia AI eksternal.
 *
 * Memenuhi Req 11.10–11.11: setelah Learner menekan "hapus semua data",
 * permintaan DELETE ke setiap penyedia di-enqueue. Backoff sampai 24 jam
 * dan maksimum 10 percobaan dijaga oleh logika orchestrator (Property 12).
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type { PendingDeletion } from '@/domain/entities';

/**
 * Enqueue permintaan baru. Pemanggil memberikan `providerId`, `payloadRef`,
 * dan opsional `nextAttemptAt`. `attempts` mulai dari 0.
 */
export function enqueue(args: {
  providerId: string;
  payloadRef: string;
  nextAttemptAt?: string;
}): Promise<Result<PendingDeletion, StorageError>> {
  const record: Omit<PendingDeletion, 'id'> = {
    providerId: args.providerId,
    payloadRef: args.payloadRef,
    attempts: 0,
    nextAttemptAt: args.nextAttemptAt ?? new Date().toISOString(),
  };
  return wrap(async () => {
    const id = (await db.pendingDeletions.add(
      record as PendingDeletion,
    )) as number;
    return { ...record, id } as PendingDeletion;
  });
}

/**
 * Ambil seluruh permintaan yang `nextAttemptAt <= now` dan belum selesai
 * (`attempts < 10`). Tidak menghapus dari antrian; penghapusan/dilakukan
 * lewat `markDone` setelah sukses, atau `reschedule` saat gagal.
 */
export function dequeueDue(
  now: Date,
): Promise<Result<PendingDeletion[], StorageError>> {
  const cutoff = now.toISOString();
  return wrap(async () => {
    const rows = await db.pendingDeletions
      .where('nextAttemptAt')
      .belowOrEqual(cutoff)
      .toArray();
    return rows.filter((r) => r.attempts < 10);
  });
}

/**
 * Catat satu kegagalan: increment `attempts`, set `nextAttemptAt` baru, dan
 * `lastError`. Pemanggil menghitung backoff (mis. exponential cap 24 jam).
 */
export function reschedule(args: {
  id: number;
  nextAttemptAt: string;
  lastError?: string;
}): Promise<Result<PendingDeletion, StorageError>> {
  return wrap(async () => {
    const existing = await db.pendingDeletions.get(args.id);
    if (!existing) {
      const err = new Error(`PendingDeletion ${args.id} tidak ditemukan`);
      err.name = 'NotFoundError';
      throw err;
    }
    const next: PendingDeletion = {
      ...existing,
      attempts: existing.attempts + 1,
      nextAttemptAt: args.nextAttemptAt,
      ...(args.lastError !== undefined ? { lastError: args.lastError } : {}),
    };
    await db.pendingDeletions.put(next);
    return next;
  });
}

/** Tandai sebagai selesai (sukses): hapus dari antrian. */
export function markDone(id: number): Promise<Result<void, StorageError>> {
  return wrap(async () => {
    await db.pendingDeletions.delete(id);
  });
}
