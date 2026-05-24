/**
 * Cache penjelasan teori per `ErrorCategory`.
 *
 * Memenuhi Req 4.5: hasil Theory_Explainer (atau template fallback) disimpan
 * sehingga tap-koreksi dengan kategori yang sama dapat dilayani offline.
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type { ErrorCategory } from '@/domain/types';
import type { TheoryExplanation } from '@/domain/entities';
import type { TheoryCacheRecord } from '@/storage/db';

/** Ambil entri cache untuk sebuah kategori. */
export function get(
  category: ErrorCategory,
): Promise<Result<TheoryCacheRecord | undefined, StorageError>> {
  return wrap(() => db.theoryCache.get(category));
}

/** Simpan / overwrite penjelasan untuk sebuah kategori. */
export function set(
  explanation: TheoryExplanation,
): Promise<Result<TheoryCacheRecord, StorageError>> {
  const record: TheoryCacheRecord = explanation;
  return wrap(async () => {
    await db.theoryCache.put(record);
    return record;
  });
}
