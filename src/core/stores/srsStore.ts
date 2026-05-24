/**
 * `srsStore` — antrian SRS due hari ini dan operasi review.
 *
 * Memenuhi Req 7.1, 7.2, 7.4: store hanya cache `dueToday` count;
 * penjadwalan ulang menggunakan `domain/srs/scheduler.schedule` dan persist
 * via `srsRepo.recordReview`. Item baru ditambahkan via `addItem(now,
 * partial)` yang men-delegate `domain/srs.initItem`.
 *
 * Konvensi waktu: setter menerima `now: Date` opsional; default `new Date()`
 * di sisi store agar layer domain tetap bebas `Date.now()`.
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';

import type { SRSItem } from '@/domain/entities';
import {
  initItem as initDomainItem,
  schedule as scheduleDomain,
} from '@/domain/srs';
import * as srsRepo from '@/storage/repos/srsRepo';
import type { StorageError } from '@/storage/types';

export interface SRSState {
  /** Jumlah SRSItem yang `dueAt <= now`. Cache; refresh via `loadDueCount`. */
  dueToday: number;
  /** Timestamp terakhir `dueToday` di-refresh; untuk debugging UX staleness. */
  lastLoadedAt: string | null;
  lastError: StorageError | null;
}

export interface SRSActions {
  /** Re-fetch jumlah due dari `srsRepo.countDue(now)`. */
  loadDueCount(now?: Date): Promise<void>;
  /**
   * Tambah item baru (mis. dari Exercise yang menghasilkan vocab/pattern baru).
   * Memanggil `domain/srs.initItem` untuk schedule awal lalu persist ke
   * `srsRepo.addItem`. Mengembalikan item yang tertulis.
   */
  addItem(
    now: Date,
    partial: {
      id: string;
      itemType: SRSItem['itemType'];
      payload: SRSItem['payload'];
    },
  ): Promise<SRSItem | null>;
  /**
   * Catat hasil review dengan `score` 0..100. Memuat item terkini, memanggil
   * `domain/srs.schedule(item, score, now)`, lalu persist next item + review
   * record via `srsRepo.recordReview`.
   *
   * Mengembalikan item yang sudah ter-jadwal-ulang, atau `null` bila item
   * tidak ditemukan / tulis gagal (pemanggil dapat memeriksa `lastError`).
   */
  reviewItem(itemId: string, score: number, now?: Date): Promise<SRSItem | null>;
}

export const useSRSStore = create<SRSState & SRSActions>()(
  immer((set, get) => ({
    dueToday: 0,
    lastLoadedAt: null,
    lastError: null,

    async loadDueCount(now = new Date()) {
      const res = await srsRepo.countDue(now);
      set((s) => {
        if (res.ok) {
          s.dueToday = res.value;
          s.lastError = null;
        } else {
          s.lastError = res.error;
        }
        s.lastLoadedAt = now.toISOString();
      });
    },

    async addItem(now, partial) {
      const item = initDomainItem(now, partial);
      const res = await srsRepo.addItem(item);
      if (!res.ok) {
        set((s) => {
          s.lastError = res.error;
        });
        return null;
      }
      // initItem mem-set dueAt = now+1d, jadi tidak perlu refresh dueToday.
      return res.value;
    },

    async reviewItem(itemId, score, now = new Date()) {
      const existingRes = await srsRepo.getById(itemId);
      if (!existingRes.ok) {
        set((s) => {
          s.lastError = existingRes.error;
        });
        return null;
      }
      const existing = existingRes.value;
      if (!existing) {
        // Item hilang (mis. di-purge saat wipe). Treat as no-op tetapi
        // refresh due count untuk konsistensi UI.
        await get().loadDueCount(now);
        return null;
      }

      const next = scheduleDomain(existing, score, now);
      const writeRes = await srsRepo.recordReview({
        nextItem: next,
        score,
        now,
      });
      if (!writeRes.ok) {
        set((s) => {
          s.lastError = writeRes.error;
        });
        return null;
      }

      // Setelah review, due count berubah (item ini bergeser keluar dari due).
      await get().loadDueCount(now);
      return next;
    },
  })),
);
