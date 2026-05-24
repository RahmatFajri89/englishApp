/**
 * Repositori catatan persetujuan privasi (singleton `id: 'consent'`).
 *
 * Memenuhi Req 11.2 dan Req 11.3: status persetujuan menentukan apakah
 * fitur AI eksternal aktif (lihat `useFeatureGate`).
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type { ConsentRecord } from '@/domain/entities';

const ID = 'consent' as const;

/** Versi kebijakan privasi default; di-bump saat copy berubah. */
export const CURRENT_POLICY_VERSION = '1.0.0';

/** Snapshot consent saat ini, atau `undefined` bila Learner belum diminta. */
export function get(): Promise<Result<ConsentRecord | undefined, StorageError>> {
  return wrap(() => db.consent.get(ID));
}

/** Setujui pemrosesan oleh penyedia AI eksternal. */
export function grant(
  policyVersion: string = CURRENT_POLICY_VERSION,
): Promise<Result<ConsentRecord, StorageError>> {
  const next: ConsentRecord = {
    id: ID,
    granted: true,
    grantedAt: new Date().toISOString(),
    policyVersion,
  };
  return wrap(async () => {
    await db.consent.put(next);
    return next;
  });
}

/** Cabut persetujuan. Fitur AI eksternal akan ter-disable via feature gate. */
export function revoke(): Promise<Result<ConsentRecord, StorageError>> {
  return wrap(async () => {
    const existing = await db.consent.get(ID);
    const next: ConsentRecord = {
      id: ID,
      granted: false,
      revokedAt: new Date().toISOString(),
      policyVersion: existing?.policyVersion ?? CURRENT_POLICY_VERSION,
      ...(existing?.grantedAt ? { grantedAt: existing.grantedAt } : {}),
    };
    await db.consent.put(next);
    return next;
  });
}
