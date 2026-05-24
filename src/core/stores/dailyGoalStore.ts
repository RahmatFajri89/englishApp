/**
 * `dailyGoalStore` — target harian belajar dan rasio fokus speaking:writing.
 *
 * Memenuhi Req 13.1 (target ∈ {5,10,15,30}) dan Req 13.3, 13.4 (rasio
 * kelipatan 5, jumlah 100). Setter menolak nilai invalid: state in-memory
 * tetap, repo tidak di-touch, dan UI dapat menampilkan pesan error
 * (Req 13.4 — tolak penyimpanan rasio invalid).
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';

import type { DailyGoal } from '@/domain/entities';
import {
  isValidDailyTarget,
  type DailyTarget,
} from '@/domain/validation/config';
import { isValidRatio, type FocusRatio } from '@/domain/validation/ratio';
import * as dailyGoalRepo from '@/storage/repos/dailyGoalRepo';
import type { StorageError } from '@/storage/types';

/**
 * Target default saat record belum ada (Req 13.1, 13.2):
 * `minutesPerDay=10`, rasio 50/50.
 */
export const DEFAULT_DAILY_GOAL: Pick<
  DailyGoal,
  'minutesPerDay' | 'ratio'
> = {
  minutesPerDay: 10,
  ratio: { speaking: 50, writing: 50 },
};

export interface DailyGoalState {
  minutesPerDay: DailyTarget;
  ratio: FocusRatio;
  hydrated: boolean;
  /** Snapshot error tulis terakhir (storage atau validasi). `null` saat sukses. */
  lastError: StorageError | { kind: 'validation'; message: string } | null;
}

export interface DailyGoalActions {
  hydrate(): Promise<void>;
  /** Tolak nilai di luar {5,10,15,30}; mengembalikan `false` saat invalid. */
  setMinutesPerDay(value: number): Promise<boolean>;
  /**
   * Tolak rasio yang tidak valid (kelipatan 5, jumlah 100, integer ≥0).
   * Mengembalikan `false` saat invalid (state dan storage tidak berubah).
   */
  setRatio(ratio: FocusRatio): Promise<boolean>;
}

export const useDailyGoalStore = create<DailyGoalState & DailyGoalActions>()(
  immer((set, get) => ({
    minutesPerDay: DEFAULT_DAILY_GOAL.minutesPerDay,
    ratio: { ...DEFAULT_DAILY_GOAL.ratio },
    hydrated: false,
    lastError: null,

    async hydrate() {
      const res = await dailyGoalRepo.get();
      set((s) => {
        if (res.ok && res.value) {
          // Defensif terhadap data lama: jatuhkan ke default jika invalid.
          s.minutesPerDay = isValidDailyTarget(res.value.minutesPerDay)
            ? res.value.minutesPerDay
            : DEFAULT_DAILY_GOAL.minutesPerDay;
          s.ratio = isValidRatio(res.value.ratio)
            ? { ...res.value.ratio }
            : { ...DEFAULT_DAILY_GOAL.ratio };
          s.lastError = null;
        } else if (!res.ok) {
          s.lastError = res.error;
        }
        s.hydrated = true;
      });
    },

    async setMinutesPerDay(value) {
      if (!isValidDailyTarget(value)) {
        set((s) => {
          s.lastError = {
            kind: 'validation',
            message: `Target harian tidak valid: ${value}. Pilih 5, 10, 15, atau 30 menit.`,
          };
        });
        return false;
      }
      const ratio = get().ratio;
      const res = await dailyGoalRepo.save({ minutesPerDay: value, ratio });
      set((s) => {
        if (res.ok) {
          s.minutesPerDay = value;
          s.lastError = null;
        } else {
          s.lastError = res.error;
        }
      });
      return res.ok;
    },

    async setRatio(ratio) {
      if (!isValidRatio(ratio)) {
        set((s) => {
          s.lastError = {
            kind: 'validation',
            message: `Rasio tidak valid (${ratio.speaking}/${ratio.writing}). Wajib kelipatan 5 dan jumlah 100.`,
          };
        });
        return false;
      }
      const minutesPerDay = get().minutesPerDay;
      const res = await dailyGoalRepo.save({
        minutesPerDay,
        ratio: { speaking: ratio.speaking, writing: ratio.writing },
      });
      set((s) => {
        if (res.ok) {
          s.ratio = { speaking: ratio.speaking, writing: ratio.writing };
          s.lastError = null;
        } else {
          s.lastError = res.error;
        }
      });
      return res.ok;
    },
  })),
);
