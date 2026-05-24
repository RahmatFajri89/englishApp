/**
 * Unit test `srsStore` (task 11.1).
 *
 * Memvalidasi Req 7.1, 7.2, 7.4:
 * - `addItem` memanggil `domain/srs.initItem` dan persist via `srsRepo.addItem`.
 * - `reviewItem` memanggil `domain/srs.schedule` lalu persist via
 *   `srsRepo.recordReview`; `dueToday` di-refresh setelahnya.
 * - `loadDueCount` mengembalikan jumlah item yang `dueAt <= now`.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/storage/db';
import { useSRSStore } from './srsStore';

const NOW = new Date('2025-02-15T10:00:00.000Z');
/** 1 hari setelah NOW (item baru `initItem` akan due di sini). */
const TOMORROW = new Date('2025-02-16T10:00:00.000Z');

async function resetDb(): Promise<void> {
  await Promise.all([db.srsItems.clear(), db.srsReviews.clear()]);
}

function resetStore(): void {
  useSRSStore.setState({
    dueToday: 0,
    lastLoadedAt: null,
    lastError: null,
  });
}

beforeEach(async () => {
  resetStore();
  await resetDb();
});

afterEach(async () => {
  await resetDb();
});

describe('srsStore.addItem', () => {
  it('persist item baru dengan default SM-2', async () => {
    const item = await useSRSStore
      .getState()
      .addItem(NOW, {
        id: 'srs-1',
        itemType: 'vocab',
        payload: { en: 'serendipity', id: 'kebetulan menyenangkan' },
      });

    expect(item).not.toBeNull();
    expect(item?.intervalDays).toBe(1);
    expect(item?.easeFactor).toBeCloseTo(2.5, 5);
    expect(item?.repetition).toBe(0);

    const persisted = await db.srsItems.get('srs-1');
    expect(persisted).toBeDefined();
    expect(persisted?.payload.en).toBe('serendipity');
  });
});

describe('srsStore.loadDueCount', () => {
  it('menghitung item dengan dueAt <= now', async () => {
    // Tambahkan dua item: satu due (kemarin), satu belum due (besok).
    await db.srsItems.bulkAdd([
      {
        id: 'due-1',
        itemType: 'vocab',
        payload: { en: 'a' },
        intervalDays: 1,
        easeFactor: 2.5,
        repetition: 0,
        dueAt: '2025-02-14T10:00:00.000Z',
        createdAt: '2025-02-13T10:00:00.000Z',
      },
      {
        id: 'future-1',
        itemType: 'vocab',
        payload: { en: 'b' },
        intervalDays: 7,
        easeFactor: 2.5,
        repetition: 1,
        dueAt: '2025-02-22T10:00:00.000Z',
        createdAt: '2025-02-15T10:00:00.000Z',
      },
    ]);

    await useSRSStore.getState().loadDueCount(NOW);

    expect(useSRSStore.getState().dueToday).toBe(1);
  });

  it('mengembalikan 0 saat tidak ada item', async () => {
    await useSRSStore.getState().loadDueCount(NOW);
    expect(useSRSStore.getState().dueToday).toBe(0);
  });
});

describe('srsStore.reviewItem', () => {
  it('reset interval saat skor ≤ 60 (Req 7.4)', async () => {
    await useSRSStore
      .getState()
      .addItem(NOW, {
        id: 'srs-fail',
        itemType: 'vocab',
        payload: { en: 'a' },
      });

    // Jadikan due agar bisa di-review.
    await db.srsItems.update('srs-fail', { dueAt: NOW.toISOString() });

    const next = await useSRSStore
      .getState()
      .reviewItem('srs-fail', 30, TOMORROW);

    expect(next?.intervalDays).toBe(1);
    expect(next?.repetition).toBe(0);

    const review = await db.srsReviews
      .where('itemId')
      .equals('srs-fail')
      .first();
    expect(review?.score).toBe(30);
  });

  it('progresi interval saat skor tinggi', async () => {
    await useSRSStore
      .getState()
      .addItem(NOW, {
        id: 'srs-pass',
        itemType: 'vocab',
        payload: { en: 'a' },
      });
    await db.srsItems.update('srs-pass', { dueAt: NOW.toISOString() });

    const next = await useSRSStore
      .getState()
      .reviewItem('srs-pass', 90, TOMORROW);

    expect(next?.repetition).toBe(1);
    expect(next?.intervalDays).toBe(1);

    // Review kedua: repetition===2 → interval 6 hari.
    await db.srsItems.update('srs-pass', { dueAt: TOMORROW.toISOString() });
    const after2 = await useSRSStore
      .getState()
      .reviewItem('srs-pass', 90, new Date('2025-02-17T10:00:00.000Z'));
    expect(after2?.repetition).toBe(2);
    expect(after2?.intervalDays).toBe(6);
  });

  it('mengembalikan null saat item tidak ditemukan', async () => {
    const result = await useSRSStore
      .getState()
      .reviewItem('missing-id', 80, NOW);
    expect(result).toBeNull();
  });

  it('refresh dueToday setelah review sukses', async () => {
    await useSRSStore
      .getState()
      .addItem(NOW, {
        id: 'srs-x',
        itemType: 'vocab',
        payload: { en: 'a' },
      });
    await db.srsItems.update('srs-x', { dueAt: NOW.toISOString() });

    await useSRSStore.getState().loadDueCount(NOW);
    expect(useSRSStore.getState().dueToday).toBe(1);

    await useSRSStore.getState().reviewItem('srs-x', 90, NOW);
    // Setelah review, dueAt bergeser ke +1 hari → tidak lagi due pada NOW.
    expect(useSRSStore.getState().dueToday).toBe(0);
  });
});
