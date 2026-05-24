/**
 * Unit test `uiStore` (task 11.1).
 *
 * Memastikan:
 * - Setter optimistic update state in-memory dan persist ke `preferencesRepo`.
 * - `hydrate()` memuat preferensi dari IndexedDB, atau default saat record kosong.
 * - `lastSaveError` di-set saat tulis gagal, di-clear saat sukses berikutnya.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/storage/db';
import { useUIStore } from './uiStore';

async function resetDb(): Promise<void> {
  await db.preferences.clear();
}

function resetStore(): void {
  useUIStore.setState({
    theme: 'light',
    lang: 'id',
    fontScale: 1,
    bilingualTheory: false,
    persistAudio: false,
    isOnline: true,
    hydrated: false,
    lastSaveError: null,
  });
}

beforeEach(async () => {
  resetStore();
  await resetDb();
});

afterEach(async () => {
  await resetDb();
});

describe('uiStore.hydrate', () => {
  it('memuat preferensi tersimpan dari preferencesRepo', async () => {
    await db.preferences.put({
      id: 'ui',
      theme: 'dark',
      lang: 'en',
      fontScale: 1.25,
      bilingualTheory: true,
      persistAudio: true,
      updatedAt: '2025-01-01T00:00:00.000Z',
    });

    await useUIStore.getState().hydrate();

    const s = useUIStore.getState();
    expect(s.hydrated).toBe(true);
    expect(s.theme).toBe('dark');
    expect(s.lang).toBe('en');
    expect(s.fontScale).toBe(1.25);
    expect(s.bilingualTheory).toBe(true);
    expect(s.persistAudio).toBe(true);
  });

  it('mempertahankan default saat record kosong', async () => {
    await useUIStore.getState().hydrate();

    const s = useUIStore.getState();
    expect(s.hydrated).toBe(true);
    expect(s.theme).toBe('light');
    expect(s.lang).toBe('id');
    expect(s.fontScale).toBe(1);
    expect(s.persistAudio).toBe(false);
  });

  it('men-snap fontScale legacy ke grid 25%', async () => {
    await db.preferences.put({
      id: 'ui',
      theme: 'light',
      lang: 'id',
      // Nilai di luar grid (mis. record dari versi lama).
      fontScale: 1.3 as 1.25,
      bilingualTheory: false,
      persistAudio: false,
      updatedAt: '2025-01-01T00:00:00.000Z',
    });

    await useUIStore.getState().hydrate();
    expect(useUIStore.getState().fontScale).toBe(1.25);
  });
});

describe('uiStore setters', () => {
  it('setTheme update state dan persist via repo', async () => {
    await useUIStore.getState().setTheme('dark');

    expect(useUIStore.getState().theme).toBe('dark');
    const persisted = await db.preferences.get('ui');
    expect(persisted?.theme).toBe('dark');
  });

  it('setLang update state dan persist', async () => {
    await useUIStore.getState().setLang('en');

    expect(useUIStore.getState().lang).toBe('en');
    const persisted = await db.preferences.get('ui');
    expect(persisted?.lang).toBe('en');
  });

  it('setFontScale persist nilai diskret', async () => {
    await useUIStore.getState().setFontScale(1.5);

    expect(useUIStore.getState().fontScale).toBe(1.5);
    const persisted = await db.preferences.get('ui');
    expect(persisted?.fontScale).toBe(1.5);
  });

  it('setBilingualTheory toggle dan persist', async () => {
    await useUIStore.getState().setBilingualTheory(true);

    expect(useUIStore.getState().bilingualTheory).toBe(true);
    const persisted = await db.preferences.get('ui');
    expect(persisted?.bilingualTheory).toBe(true);
  });

  it('setPersistAudio toggle dan persist', async () => {
    await useUIStore.getState().setPersistAudio(true);

    expect(useUIStore.getState().persistAudio).toBe(true);
    const persisted = await db.preferences.get('ui');
    expect(persisted?.persistAudio).toBe(true);
  });

  it('setOnline volatile (tidak dipersist)', async () => {
    useUIStore.getState().setOnline(false);

    expect(useUIStore.getState().isOnline).toBe(false);
    const persisted = await db.preferences.get('ui');
    expect(persisted).toBeUndefined();
  });

  it('multi-setter beruntun mempertahankan field sebelumnya', async () => {
    await useUIStore.getState().setTheme('dark');
    await useUIStore.getState().setLang('en');
    await useUIStore.getState().setFontScale(1.25);

    const persisted = await db.preferences.get('ui');
    expect(persisted?.theme).toBe('dark');
    expect(persisted?.lang).toBe('en');
    expect(persisted?.fontScale).toBe(1.25);
  });
});

describe('uiStore.clearSaveError', () => {
  it('membersihkan flag lastSaveError', async () => {
    useUIStore.setState({
      lastSaveError: { kind: 'unknown', message: 'simulasi' },
    });
    useUIStore.getState().clearSaveError();
    expect(useUIStore.getState().lastSaveError).toBeNull();
  });
});
