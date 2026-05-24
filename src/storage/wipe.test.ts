/**
 * Unit test untuk `wipeAll` (Task 9.6).
 *
 * Memvalidasi Req 11.9–11.10 dan kontrak idempotency yang ditulis di
 * `wipe.ts`:
 *
 *   - Semua object stores Dexie kosong setelah wipe.
 *   - Skema di-recreate (db dapat ditulis kembali tanpa reload).
 *   - `cryptoKey` ikut terhapus → `getOrCreateDeviceKey()` setelahnya
 *     membuat kunci baru (di-validasi dengan canary ciphertext).
 *   - Pemanggilan berulang tidak melempar dan tetap `Result.Ok`.
 *   - Error pada `db.delete()` dikembalikan sebagai `Result.Err` tanpa
 *     state DB yang setengah-rusak.
 *   - Performa wipe < 5 detik untuk jejak data normal (loose bound
 *     terhadap target Req 11.10 ≤10 detik).
 *
 * Memakai `fake-indexeddb` yang dipasang di `src/tests/setup.ts`.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Attempt, ConsentRecord, UIPrefs } from '@/domain/entities';
import { db, EnglearnDB } from '@/storage/db';
import {
  __resetDeviceKeyMemoForTests,
  getOrCreateDeviceKey,
} from '@/storage/crypto/deviceKey';
import { wipeAll, reopenDb } from './wipe';

/* --------------------------- helpers -------------------------------- */

async function seedSomeData(): Promise<void> {
  const prefs: UIPrefs = {
    id: 'ui',
    theme: 'dark',
    lang: 'id',
    fontScale: 1,
    bilingualTheory: false,
    persistAudio: false,
    updatedAt: '2025-01-10T00:00:00.000Z',
  };
  const consent: ConsentRecord = {
    id: 'consent',
    granted: true,
    grantedAt: '2025-01-10T00:00:00.000Z',
    policyVersion: '1.0.0',
  };
  const attempts: Attempt[] = [
    {
      id: 'att-1',
      exerciseId: 'ex-1',
      status: 'completed',
      startedAt: '2025-01-10T00:00:00.000Z',
      completedAt: '2025-01-10T00:00:30.000Z',
      hasAudio: false,
    },
    {
      id: 'att-2',
      exerciseId: 'ex-2',
      status: 'completed',
      startedAt: '2025-01-11T00:00:00.000Z',
      completedAt: '2025-01-11T00:00:30.000Z',
      hasAudio: false,
    },
  ];
  await db.preferences.put(prefs);
  await db.consent.put(consent);
  await db.attempts.bulkAdd(attempts);
}

async function clearAll(): Promise<void> {
  if (!db.isOpen()) await db.open();
  await Promise.all([
    db.preferences.clear(),
    db.consent.clear(),
    db.providerConfig.clear(),
    db.skillProfile.clear(),
    db.skillProfileHistory.clear(),
    db.goals.clear(),
    db.dailyGoal.clear(),
    db.lessons.clear(),
    db.exercises.clear(),
    db.attempts.clear(),
    db.audioBlobs.clear(),
    db.srsItems.clear(),
    db.srsReviews.clear(),
    db.conversationSessions.clear(),
    db.conversationTurns.clear(),
    db.theoryCache.clear(),
    db.pendingDeletions.clear(),
    db.insightSnapshots.clear(),
    db.cryptoKey.clear(),
  ]);
}

beforeEach(async () => {
  __resetDeviceKeyMemoForTests();
  await clearAll();
});

afterEach(async () => {
  __resetDeviceKeyMemoForTests();
  await clearAll();
});

/* --------------------------- tests ---------------------------------- */

describe('wipeAll - drop seluruh data lokal', () => {
  it('mengosongkan setiap object store setelah wipe sukses', async () => {
    await seedSomeData();

    expect(await db.preferences.count()).toBe(1);
    expect(await db.consent.count()).toBe(1);
    expect(await db.attempts.count()).toBe(2);

    const result = await wipeAll();
    expect(result.ok).toBe(true);

    // Semua store harus kosong setelah recreate schema.
    const counts = await Promise.all([
      db.preferences.count(),
      db.consent.count(),
      db.providerConfig.count(),
      db.skillProfile.count(),
      db.skillProfileHistory.count(),
      db.goals.count(),
      db.dailyGoal.count(),
      db.lessons.count(),
      db.exercises.count(),
      db.attempts.count(),
      db.audioBlobs.count(),
      db.srsItems.count(),
      db.srsReviews.count(),
      db.conversationSessions.count(),
      db.conversationTurns.count(),
      db.theoryCache.count(),
      db.pendingDeletions.count(),
      db.insightSnapshots.count(),
      db.cryptoKey.count(),
    ]);
    expect(counts.every((c) => c === 0)).toBe(true);
  });

  it('menghapus device key sehingga bootstrap berikutnya membuat kunci baru', async () => {
    // Bootstrap kunci awal + buat canary ciphertext.
    const originalKey = await getOrCreateDeviceKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      originalKey,
      new TextEncoder().encode('canary'),
    );
    expect(await db.cryptoKey.count()).toBe(1);

    const result = await wipeAll();
    expect(result.ok).toBe(true);

    // cryptoKey store kosong setelah wipe.
    expect(await db.cryptoKey.count()).toBe(0);

    // getOrCreateDeviceKey lagi → kunci baru. Dekripsi canary HARUS
    // gagal (kunci berbeda secara material), bukti memo sudah di-reset
    // dan kunci baru benar-benar ter-generate ulang.
    const fresh = await getOrCreateDeviceKey();
    expect(fresh.extractable).toBe(false);
    await expect(
      crypto.subtle.decrypt({ name: 'AES-GCM', iv }, fresh, cipher),
    ).rejects.toBeDefined();
  });
});

describe('wipeAll - recreate schema (db tetap usable)', () => {
  it('mengizinkan tulisan baru ke seluruh repo tanpa reload', async () => {
    await seedSomeData();
    const result = await wipeAll();
    expect(result.ok).toBe(true);

    // db harus dalam keadaan terbuka pasca wipe.
    expect(db.isOpen()).toBe(true);

    // Tulisan ke beberapa store harus sukses (skema ada lagi).
    await db.preferences.put({
      id: 'ui',
      theme: 'light',
      lang: 'id',
      fontScale: 1,
      bilingualTheory: true,
      persistAudio: false,
      updatedAt: '2025-02-01T00:00:00.000Z',
    });
    await db.attempts.add({
      id: 'att-after-wipe',
      exerciseId: 'ex-3',
      status: 'completed',
      startedAt: '2025-02-01T00:00:00.000Z',
      completedAt: '2025-02-01T00:00:30.000Z',
      hasAudio: false,
    });

    expect(await db.preferences.count()).toBe(1);
    expect(await db.attempts.count()).toBe(1);
    const reread = await db.attempts.get('att-after-wipe');
    expect(reread?.exerciseId).toBe('ex-3');
  });

  it('reopenDb idempotent untuk db yang sudah open', async () => {
    expect(db.isOpen()).toBe(true);
    await expect(reopenDb()).resolves.toBeUndefined();
    expect(db.isOpen()).toBe(true);
  });
});

describe('wipeAll - idempotency', () => {
  it('panggilan berulang tetap Result.Ok dan tidak melempar', async () => {
    await seedSomeData();

    const r1 = await wipeAll();
    const r2 = await wipeAll();
    const r3 = await wipeAll();

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r3.ok).toBe(true);

    // Tidak ada residual dari pemanggilan kedua/ketiga.
    expect(await db.preferences.count()).toBe(0);
    expect(await db.attempts.count()).toBe(0);
    expect(db.isOpen()).toBe(true);
  });

  it('panggilan konkuren memetakan ke satu eksekusi (in-flight memo)', async () => {
    await seedSomeData();

    const [a, b, c] = await Promise.all([wipeAll(), wipeAll(), wipeAll()]);
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(c.ok).toBe(true);

    expect(await db.attempts.count()).toBe(0);
    expect(db.isOpen()).toBe(true);
  });
});

describe('wipeAll - error path', () => {
  it('mengembalikan Result.Err saat database.delete() melempar', async () => {
    // Fake EnglearnDB-like dengan delete() yang melempar TransactionInactiveError.
    let openCalled = 0;
    const fakeDb = {
      delete: async () => {
        throw Object.assign(new Error('idb in bad state'), {
          name: 'TransactionInactiveError',
        });
      },
      open: async () => {
        openCalled += 1;
      },
      isOpen: () => false,
    } as unknown as EnglearnDB;

    const result = await wipeAll({ database: fakeDb });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('transaction');
    expect(result.error.message).toContain('idb in bad state');
    // Tidak boleh berusaha re-open setelah delete gagal — invariannya:
    // jika delete tidak bersih, jangan tinggalkan koneksi setengah-jadi.
    expect(openCalled).toBe(0);
  });

  it('mengklasifikasikan QuotaExceededError ke kind quota_exceeded', async () => {
    const fakeDb = {
      delete: async () => {
        throw Object.assign(new Error('over quota'), {
          name: 'QuotaExceededError',
        });
      },
      open: async () => {},
      isOpen: () => false,
    } as unknown as EnglearnDB;

    const result = await wipeAll({ database: fakeDb });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('quota_exceeded');
  });
});

describe('wipeAll - performa (Req 11.10 ≤10s)', () => {
  it('selesai jauh di bawah 5 detik untuk jejak data normal', async () => {
    // Seed data ringan namun cukup banyak agar bukan no-op.
    const rows: Attempt[] = [];
    for (let i = 0; i < 500; i += 1) {
      rows.push({
        id: `att-${i}`,
        exerciseId: `ex-${i % 25}`,
        status: 'completed',
        startedAt: '2025-01-01T00:00:00.000Z',
        completedAt: '2025-01-01T00:00:05.000Z',
        hasAudio: false,
      });
    }
    await db.attempts.bulkAdd(rows);

    const start = Date.now();
    const result = await wipeAll();
    const elapsedMs = Date.now() - start;

    expect(result.ok).toBe(true);
    expect(elapsedMs).toBeLessThan(5_000);
    expect(await db.attempts.count()).toBe(0);
  });
});
