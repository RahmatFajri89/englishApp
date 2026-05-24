/**
 * Repositori SRS_Engine: SRSItem (antrian) dan SRSReview (riwayat).
 *
 * Memenuhi Req 7.1, 7.2, 7.4, 7.5: penambahan offline, listing due,
 * persist riwayat review. Logika SM-2 ada di `domain/srs/scheduler` dan
 * dipanggil oleh App Core sebelum memanggil `recordReview` di sini.
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type { SRSItem, SRSReview } from '@/domain/entities';

/** Tambahkan SRSItem baru ke antrian. */
export function addItem(item: SRSItem): Promise<Result<SRSItem, StorageError>> {
  return wrap(async () => {
    await db.srsItems.add(item);
    return item;
  });
}

/**
 * Ambil satu SRSItem berdasarkan id; `undefined` bila tidak ada.
 *
 * Digunakan oleh `srsStore.reviewItem` untuk memuat snapshot item yang akan
 * dijadwalkan ulang oleh `domain/srs/scheduler.schedule`.
 */
export function getById(
  id: string,
): Promise<Result<SRSItem | undefined, StorageError>> {
  return wrap(() => db.srsItems.get(id));
}

/** SRSItem yang due (`dueAt <= now`), terurut paling awal jatuh tempo dulu. */
export function listDue(now: Date): Promise<Result<SRSItem[], StorageError>> {
  const cutoff = now.toISOString();
  return wrap(() =>
    db.srsItems.where('dueAt').belowOrEqual(cutoff).sortBy('dueAt'),
  );
}

/**
 * Jumlah SRSItem yang due (`dueAt <= now`). Lebih efisien daripada
 * `listDue(now).length` karena menghindari materialisasi seluruh record.
 *
 * Digunakan oleh `srsStore.loadDueCount()` (dashboard "due today").
 */
export function countDue(now: Date): Promise<Result<number, StorageError>> {
  const cutoff = now.toISOString();
  return wrap(() => db.srsItems.where('dueAt').belowOrEqual(cutoff).count());
}

/**
 * Catat hasil review dan perbarui item terkait. Pemanggil sudah memanggil
 * `domain/srs/scheduler.schedule(item, score, now)` untuk menghitung
 * `nextItem`; repo hanya menulis dua tabel dalam satu transaksi.
 *
 * Mengembalikan record review yang baru tersimpan (lengkap dengan id auto).
 */
export function recordReview(args: {
  nextItem: SRSItem;
  score: number;
  now: Date;
  syncedAt?: string;
}): Promise<Result<SRSReview, StorageError>> {
  const { nextItem, score, now, syncedAt } = args;
  return wrap(async () => {
    return db.transaction('rw', db.srsItems, db.srsReviews, async () => {
      await db.srsItems.put(nextItem);
      const reviewBase = {
        itemId: nextItem.id,
        score,
        reviewedAt: now.toISOString(),
        ...(syncedAt ? { syncedAt } : {}),
      };
      const id = (await db.srsReviews.add(reviewBase as SRSReview)) as number;
      return { ...reviewBase, id } as SRSReview;
    });
  });
}

/** Seluruh SRSItem (untuk dashboard / property test sync). */
export function listAll(): Promise<Result<SRSItem[], StorageError>> {
  return wrap(() => db.srsItems.toArray());
}
