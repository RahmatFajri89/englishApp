/**
 * Repositori UI preferences (singleton `id: 'ui'`).
 *
 * Memenuhi Req 10 dan Req 11.1: preferensi disimpan di IndexedDB; jika
 * penyimpanan gagal (Req 10.9), pemanggil tetap dapat menggunakan nilai
 * di-memori dan menampilkan banner ke Learner.
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type { UIPrefs } from '@/domain/entities';

const ID = 'ui' as const;

/** Snapshot preferensi UI saat ini, atau `undefined` bila belum pernah disimpan. */
export function get(): Promise<Result<UIPrefs | undefined, StorageError>> {
  return wrap(() => db.preferences.get(ID));
}

/**
 * Tulis preferensi penuh. Akan di-stamp `updatedAt` ke waktu sekarang
 * (diabaikan jika pemanggil sudah memberikan `updatedAt`).
 */
export function save(
  prefs: Omit<UIPrefs, 'id' | 'updatedAt'> & Partial<Pick<UIPrefs, 'updatedAt'>>,
): Promise<Result<UIPrefs, StorageError>> {
  const next: UIPrefs = {
    id: ID,
    theme: prefs.theme,
    lang: prefs.lang,
    fontScale: prefs.fontScale,
    bilingualTheory: prefs.bilingualTheory,
    persistAudio: prefs.persistAudio,
    ...(prefs.tourCompleted !== undefined
      ? { tourCompleted: prefs.tourCompleted }
      : {}),
    ...(prefs.conversationPersonality !== undefined
      ? { conversationPersonality: prefs.conversationPersonality }
      : {}),
    updatedAt: prefs.updatedAt ?? new Date().toISOString(),
  };
  return wrap(async () => {
    await db.preferences.put(next);
    return next;
  });
}

/**
 * Patch sebagian field tanpa harus memuat seluruh objek di pemanggil.
 * Bila record belum ada, defaultnya adalah preferensi pertama-kali yang
 * direkomendasikan oleh design (tema light, lang ID, dst.).
 */
export function mergePartial(
  patch: Partial<Omit<UIPrefs, 'id' | 'updatedAt'>>,
): Promise<Result<UIPrefs, StorageError>> {
  return wrap(async () => {
    const existing = await db.preferences.get(ID);
    const base: UIPrefs = existing ?? {
      id: ID,
      theme: 'light',
      lang: 'id',
      fontScale: 1.0,
      bilingualTheory: false,
      persistAudio: false,
      updatedAt: new Date().toISOString(),
    };
    const next: UIPrefs = {
      ...base,
      ...patch,
      id: ID,
      updatedAt: new Date().toISOString(),
    };
    await db.preferences.put(next);
    return next;
  });
}
