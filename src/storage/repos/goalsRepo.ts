/**
 * Repositori tujuan belajar Learner (singleton `id: 'current'`).
 *
 * Memenuhi Req 1.4 (default `daily_conversation`) dan dukungan curriculum
 * ranker (Req 6.4, 6.5).
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type { Goals } from '@/domain/entities';

const ID = 'current' as const;

export function get(): Promise<Result<Goals | undefined, StorageError>> {
  return wrap(() => db.goals.get(ID));
}

export function save(
  input: Omit<Goals, 'id' | 'updatedAt'> & Partial<Pick<Goals, 'updatedAt'>>,
): Promise<Result<Goals, StorageError>> {
  const next: Goals = {
    id: ID,
    goals: input.goals,
    updatedAt: input.updatedAt ?? new Date().toISOString(),
  };
  return wrap(async () => {
    await db.goals.put(next);
    return next;
  });
}
