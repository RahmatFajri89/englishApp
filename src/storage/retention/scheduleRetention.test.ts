/**
 * Unit test untuk `scheduleRetention` (Task 9.4).
 *
 * Memvalidasi:
 *   - Job menghitung kandidat ≥365 hari berdasarkan `selectExpired`
 *     (delegasi ke domain layer task 7.2) tanpa menghapus row apa pun
 *     (Req 9.6 — retensi minimum 365 hari, hapus hanya bila eksplisit).
 *   - Tidak ada pemanggilan `bulkDelete`/`delete` di store `attempts`.
 *   - Bekerja saat database kosong.
 *   - Mengembalikan `Result.Err` saat Dexie gagal.
 *
 * Memakai `fake-indexeddb` yang dipasang oleh `src/tests/setup.ts`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Attempt } from '@/domain/entities';
import { db } from '@/storage/db';
import { RETENTION_DAYS, MS_PER_DAY } from '@/domain/retention';

import {
  scheduleRetention,
  type RetentionScanResult,
} from './scheduleRetention';

/* ----------------------------- helpers ------------------------------ */

const REFERENCE_NOW = new Date('2025-01-15T00:00:00.000Z');

function isoAtAge(daysAgo: number, base: Date = REFERENCE_NOW): string {
  return new Date(base.getTime() - daysAgo * MS_PER_DAY).toISOString();
}

function makeAttempt(partial: Partial<Attempt> & { id: string }): Attempt {
  return {
    exerciseId: 'ex-1',
    status: 'completed',
    startedAt: '2024-01-01T00:00:00.000Z',
    completedAt: '2024-01-01T00:00:05.000Z',
    hasAudio: false,
    ...partial,
  };
}

/**
 * Buat Attempt yang masih in-progress: tidak memiliki `completedAt`.
 *
 * `exactOptionalPropertyTypes: true` di tsconfig melarang assignment
 * literal `undefined`, jadi field tersebut harus benar-benar absen.
 */
function makeInProgressAttempt(
  id: string,
  status: Extract<Attempt['status'], 'in_progress' | 'pending_evaluation'>,
): Attempt {
  return {
    id,
    exerciseId: 'ex-1',
    status,
    startedAt: '2024-01-01T00:00:00.000Z',
    hasAudio: false,
  };
}

async function clearAttempts(): Promise<void> {
  await db.attempts.clear();
}

beforeEach(async () => {
  await clearAttempts();
});

afterEach(async () => {
  await clearAttempts();
});

/* ----------------------------- tests -------------------------------- */

describe('scheduleRetention - kardinalitas kandidat', () => {
  it('menghitung jumlah Attempt yang sudah ≥365 hari sejak completedAt', async () => {
    await db.attempts.bulkAdd([
      makeAttempt({
        id: 'a-fresh',
        completedAt: isoAtAge(10),
      }),
      makeAttempt({
        id: 'a-edge-just-under',
        completedAt: isoAtAge(RETENTION_DAYS - 1),
      }),
      makeAttempt({
        id: 'a-just-expired',
        completedAt: isoAtAge(RETENTION_DAYS),
      }),
      makeAttempt({
        id: 'a-very-old',
        completedAt: isoAtAge(RETENTION_DAYS + 200),
      }),
    ]);

    const result = await scheduleRetention({
      now: REFERENCE_NOW,
      logger: () => {},
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.candidateCount).toBe(2);
    expect(result.value.scannedAt).toBe(REFERENCE_NOW.toISOString());
  });

  it('mengembalikan 0 saat tidak ada Attempt sama sekali', async () => {
    const result = await scheduleRetention({
      now: REFERENCE_NOW,
      logger: () => {},
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.candidateCount).toBe(0);
  });

  it('tidak menghitung Attempt yang masih in_progress (completedAt undefined) sebagai kandidat', async () => {
    await db.attempts.bulkAdd([
      makeInProgressAttempt('in-progress', 'in_progress'),
      makeInProgressAttempt('pending-eval', 'pending_evaluation'),
      makeAttempt({
        id: 'expired',
        completedAt: isoAtAge(RETENTION_DAYS + 1),
      }),
    ]);

    const result = await scheduleRetention({
      now: REFERENCE_NOW,
      logger: () => {},
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.candidateCount).toBe(1);
  });
});

describe('scheduleRetention - tidak menghapus apa pun (Req 9.6)', () => {
  it('mempertahankan semua Attempt setelah scan, termasuk yang ≥365 hari', async () => {
    const attempts: Attempt[] = [
      makeAttempt({ id: 'a1', completedAt: isoAtAge(10) }),
      makeAttempt({
        id: 'a2',
        completedAt: isoAtAge(RETENTION_DAYS + 30),
      }),
      makeAttempt({
        id: 'a3',
        completedAt: isoAtAge(RETENTION_DAYS + 1000),
      }),
    ];
    await db.attempts.bulkAdd(attempts);

    const before = await db.attempts.count();
    const result = await scheduleRetention({
      now: REFERENCE_NOW,
      logger: () => {},
    });
    const after = await db.attempts.count();

    expect(result.ok).toBe(true);
    expect(before).toBe(3);
    expect(after).toBe(3);

    // ID asli masih utuh.
    const ids = (await db.attempts.toArray()).map((a) => a.id).sort();
    expect(ids).toEqual(['a1', 'a2', 'a3']);
  });

  it('tidak memanggil bulkDelete atau delete pada tabel attempts', async () => {
    await db.attempts.bulkAdd([
      makeAttempt({
        id: 'old',
        completedAt: isoAtAge(RETENTION_DAYS + 50),
      }),
    ]);

    const bulkDeleteSpy = vi.spyOn(db.attempts, 'bulkDelete');
    const deleteSpy = vi.spyOn(db.attempts, 'delete');

    await scheduleRetention({ now: REFERENCE_NOW, logger: () => {} });

    expect(bulkDeleteSpy).not.toHaveBeenCalled();
    expect(deleteSpy).not.toHaveBeenCalled();

    bulkDeleteSpy.mockRestore();
    deleteSpy.mockRestore();
  });
});

describe('scheduleRetention - logger diagnostik', () => {
  it('memanggil logger dengan candidateCount dan scannedAt', async () => {
    await db.attempts.bulkAdd([
      makeAttempt({
        id: 'old',
        completedAt: isoAtAge(RETENTION_DAYS + 5),
      }),
    ]);

    const logger = vi.fn();
    await scheduleRetention({ now: REFERENCE_NOW, logger });

    expect(logger).toHaveBeenCalledTimes(1);
    const arg = logger.mock.calls[0][0] as RetentionScanResult;
    expect(arg.candidateCount).toBe(1);
    expect(arg.scannedAt).toBe(REFERENCE_NOW.toISOString());
  });

  it('tidak menjatuhkan job bila logger melempar exception', async () => {
    await db.attempts.bulkAdd([
      makeAttempt({ id: 'fresh', completedAt: isoAtAge(1) }),
    ]);

    const logger = vi.fn(() => {
      throw new Error('logger failure');
    });

    const result = await scheduleRetention({ now: REFERENCE_NOW, logger });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.candidateCount).toBe(0);
    }
  });
});

describe('scheduleRetention - error handling', () => {
  it('mengembalikan Result.Err saat Dexie gagal membaca attempts', async () => {
    const failingDb = {
      attempts: {
        toArray: () =>
          Promise.reject(
            Object.assign(new Error('quota gone'), {
              name: 'QuotaExceededError',
            }),
          ),
      },
    } as unknown as typeof db;

    const result = await scheduleRetention({
      now: REFERENCE_NOW,
      database: failingDb,
      logger: () => {},
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('quota_exceeded');
      expect(result.error.message).toContain('quota gone');
    }
  });
});
