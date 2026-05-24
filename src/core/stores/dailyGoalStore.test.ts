/**
 * Unit test `dailyGoalStore` (task 11.1).
 *
 * Memvalidasi Req 13.1, 13.3, 13.4:
 * - `setMinutesPerDay` hanya menerima {5,10,15,30}.
 * - `setRatio` menolak rasio yang tidak kelipatan 5 atau jumlah ≠ 100.
 * - Nilai valid dipersist ke `dailyGoalRepo`; nilai invalid tidak menyentuh storage.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/storage/db';
import { useDailyGoalStore } from './dailyGoalStore';

async function resetDb(): Promise<void> {
  await db.dailyGoal.clear();
}

function resetStore(): void {
  useDailyGoalStore.setState({
    minutesPerDay: 10,
    ratio: { speaking: 50, writing: 50 },
    hydrated: false,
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

describe('dailyGoalStore.setMinutesPerDay', () => {
  it.each([5, 10, 15, 30] as const)(
    'menerima target valid %i menit',
    async (value) => {
      const ok = await useDailyGoalStore.getState().setMinutesPerDay(value);
      expect(ok).toBe(true);
      expect(useDailyGoalStore.getState().minutesPerDay).toBe(value);

      const persisted = await db.dailyGoal.get('current');
      expect(persisted?.minutesPerDay).toBe(value);
    },
  );

  it.each([0, 1, 7, 20, 60, -5, 12.5])(
    'menolak target invalid %s',
    async (value) => {
      const ok = await useDailyGoalStore
        .getState()
        .setMinutesPerDay(value as 5);
      expect(ok).toBe(false);
      // State tidak berubah dari default.
      expect(useDailyGoalStore.getState().minutesPerDay).toBe(10);
      // Repo tidak ditulis.
      const persisted = await db.dailyGoal.get('current');
      expect(persisted).toBeUndefined();
      expect(useDailyGoalStore.getState().lastError?.kind).toBe('validation');
    },
  );
});

describe('dailyGoalStore.setRatio', () => {
  it('menerima rasio valid kelipatan 5 dengan jumlah 100', async () => {
    const ok = await useDailyGoalStore
      .getState()
      .setRatio({ speaking: 70, writing: 30 });
    expect(ok).toBe(true);
    expect(useDailyGoalStore.getState().ratio).toEqual({
      speaking: 70,
      writing: 30,
    });

    const persisted = await db.dailyGoal.get('current');
    expect(persisted?.ratio).toEqual({ speaking: 70, writing: 30 });
  });

  it.each([
    { speaking: 33, writing: 67 }, // bukan kelipatan 5
    { speaking: 60, writing: 50 }, // jumlah ≠ 100
    { speaking: 100, writing: 5 }, // jumlah ≠ 100
    { speaking: -5, writing: 105 }, // out of range
  ])('menolak rasio invalid %p', async (ratio) => {
    const ok = await useDailyGoalStore.getState().setRatio(ratio);
    expect(ok).toBe(false);
    expect(useDailyGoalStore.getState().ratio).toEqual({
      speaking: 50,
      writing: 50,
    });
    const persisted = await db.dailyGoal.get('current');
    expect(persisted).toBeUndefined();
  });
});

describe('dailyGoalStore.hydrate', () => {
  it('memuat record valid dari IndexedDB', async () => {
    await db.dailyGoal.put({
      id: 'current',
      minutesPerDay: 30,
      ratio: { speaking: 75, writing: 25 },
      updatedAt: '2025-01-01T00:00:00.000Z',
    });

    await useDailyGoalStore.getState().hydrate();

    const s = useDailyGoalStore.getState();
    expect(s.hydrated).toBe(true);
    expect(s.minutesPerDay).toBe(30);
    expect(s.ratio).toEqual({ speaking: 75, writing: 25 });
  });

  it('jatuh ke default saat record invalid', async () => {
    await db.dailyGoal.put({
      id: 'current',
      // Nilai tidak valid (mis. data lama / corrupt).
      minutesPerDay: 7 as 10,
      ratio: { speaking: 33, writing: 67 },
      updatedAt: '2025-01-01T00:00:00.000Z',
    });

    await useDailyGoalStore.getState().hydrate();

    const s = useDailyGoalStore.getState();
    expect(s.minutesPerDay).toBe(10);
    expect(s.ratio).toEqual({ speaking: 50, writing: 50 });
  });
});
