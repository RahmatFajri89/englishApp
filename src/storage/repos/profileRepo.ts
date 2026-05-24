/**
 * Repositori Skill_Profile saat ini (singleton `id: 'current'`) dan riwayat
 * perubahannya (`skillProfileHistory`).
 *
 * Memenuhi Req 5.1, 5.4, 1.3 dan dukungan dashboard delta 7 hari (Req 9.2).
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type { SkillProfile } from '@/domain/entities';
import type { SkillProfileHistoryRecord } from '@/storage/db';

const ID = 'current' as const;

/** Snapshot Skill_Profile saat ini, atau `undefined` jika belum onboarding. */
export function get(): Promise<Result<SkillProfile | undefined, StorageError>> {
  return wrap(() => db.skillProfile.get(ID));
}

/**
 * Tulis ulang Skill_Profile saat ini secara penuh.
 *
 * Pemanggil bertanggung jawab membuat snapshot `appendHistory` jika ingin
 * melacak perubahan (kebanyakan kasus update melalui domain layer akan
 * memanggil keduanya).
 */
export function save(
  profile: Omit<SkillProfile, 'id' | 'updatedAt'> &
    Partial<Pick<SkillProfile, 'updatedAt'>>,
): Promise<Result<SkillProfile, StorageError>> {
  const next: SkillProfile = {
    id: ID,
    scores: profile.scores,
    evaluatedCount: profile.evaluatedCount,
    cefr: profile.cefr,
    verified: profile.verified,
    version: profile.version,
    updatedAt: profile.updatedAt ?? new Date().toISOString(),
  };
  return wrap(async () => {
    await db.skillProfile.put(next);
    return next;
  });
}

/**
 * Tambah satu entri ke histori Skill_Profile. `recordedAt` default ke waktu
 * sekarang. ID auto-increment dari Dexie dikembalikan via record yang ditulis.
 */
export function appendHistory(
  entry: Omit<SkillProfileHistoryRecord, 'id' | 'recordedAt'> &
    Partial<Pick<SkillProfileHistoryRecord, 'recordedAt'>>,
): Promise<Result<SkillProfileHistoryRecord, StorageError>> {
  const record: SkillProfileHistoryRecord = {
    recordedAt: entry.recordedAt ?? new Date().toISOString(),
    scores: entry.scores,
    evaluatedCount: entry.evaluatedCount,
    cefr: entry.cefr,
    verified: entry.verified,
    version: entry.version,
  };
  return wrap(async () => {
    const id = await db.skillProfileHistory.add(record);
    return { ...record, id: id as number };
  });
}

/**
 * List seluruh snapshot `skillProfileHistory` dalam rentang waktu.
 * Hasil terurut menaik berdasarkan `recordedAt` (paling lama dulu)
 * agar bisa langsung di-plot di chart timeline.
 *
 * @param fromISO Inclusive lower bound (ISO date).
 * @param toISO   Inclusive upper bound (ISO date).
 */
export function listRange(
  fromISO: string,
  toISO: string,
): Promise<Result<SkillProfileHistoryRecord[], StorageError>> {
  return wrap(async () => {
    const rows = await db.skillProfileHistory
      .where('recordedAt')
      .between(fromISO, toISO, true, true)
      .toArray();
    rows.sort((a, b) => {
      if (a.recordedAt === b.recordedAt) return 0;
      return a.recordedAt < b.recordedAt ? -1 : 1;
    });
    return rows;
  });
}
