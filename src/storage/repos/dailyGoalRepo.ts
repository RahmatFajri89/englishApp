/**
 * Repositori target harian belajar (singleton `id: 'current'`).
 *
 * Memenuhi Req 13.1, 13.3.
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type { DailyGoal } from '@/domain/entities';

const ID = 'current' as const;

export function get(): Promise<Result<DailyGoal | undefined, StorageError>> {
  return wrap(() => db.dailyGoal.get(ID));
}

export function save(
  input: Omit<DailyGoal, 'id' | 'updatedAt'> &
    Partial<Pick<DailyGoal, 'updatedAt'>>,
): Promise<Result<DailyGoal, StorageError>> {
  const next: DailyGoal = {
    id: ID,
    minutesPerDay: input.minutesPerDay,
    ratio: input.ratio,
    updatedAt: input.updatedAt ?? new Date().toISOString(),
  };
  return wrap(async () => {
    await db.dailyGoal.put(next);
    return next;
  });
}
