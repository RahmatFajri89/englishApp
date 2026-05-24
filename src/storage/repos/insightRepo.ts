/**
 * Repositori snapshot Insight_Card.
 *
 * Memenuhi Req 9.2 dan offline support (Req 12.4): saat Learner offline,
 * dashboard menampilkan snapshot terakhir.
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type { InsightCard, InsightSnapshot } from '@/domain/entities';

/**
 * Simpan snapshot baru. ID auto-increment dari Dexie dikembalikan.
 */
export function saveSnapshot(args: {
  cards: InsightCard[];
  generatedAt?: string;
}): Promise<Result<InsightSnapshot, StorageError>> {
  const record: Omit<InsightSnapshot, 'id'> = {
    generatedAt: args.generatedAt ?? new Date().toISOString(),
    cards: args.cards,
  };
  return wrap(async () => {
    const id = (await db.insightSnapshots.add(
      record as InsightSnapshot,
    )) as number;
    return { ...record, id } as InsightSnapshot;
  });
}

/**
 * Snapshot terbaru berdasarkan `generatedAt`, atau `undefined` jika
 * belum ada snapshot tersimpan.
 */
export function latest(): Promise<
  Result<InsightSnapshot | undefined, StorageError>
> {
  return wrap(async () => {
    const row = await db.insightSnapshots
      .orderBy('generatedAt')
      .reverse()
      .first();
    return row;
  });
}
