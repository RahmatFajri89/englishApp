/**
 * `uiStore` — preferensi tampilan dan status konektivitas in-memory.
 *
 * Field yang dipersist (lewat `preferencesRepo`):
 * - `theme` (`'light' | 'dark'`) — Req 10.1, 10.2
 * - `lang`  (`'id' | 'en'`)      — Req 10.3, 10.4
 * - `fontScale` (75%–200%, langkah 25%) — Req 10.5
 * - `bilingualTheory` (toggle dwibahasa Theory_Explainer) — Req 4.3
 * - `persistAudio` (default `false` privacy by default) — Req 11.4
 *
 * Field volatile (tidak dipersist):
 * - `isOnline` — Req 12.5; di-set oleh `useOnlineStatus` (task 11.2).
 *
 * Konvensi error: setter berperilaku optimistic — state in-memory di-update
 * dulu, lalu repo dipanggil. Jika repo gagal (Req 10.9), `lastSaveError`
 * disetel agar UI dapat menampilkan banner "preferensi belum tersimpan".
 *
 * Validasi nilai diskret (`fontScale`, dst.) dilakukan di domain validator
 * (task 2.1). Store mempercayai pemanggil; UI bertanggung jawab memvalidasi
 * sebelum memanggil setter.
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';

import * as preferencesRepo from '@/storage/repos/preferencesRepo';
import type { UIPrefs } from '@/domain/entities';
import type { StorageError } from '@/storage/types';
import { snapFontScale, type FontScale } from '@/domain/validation/config';

/** Subset preferensi yang dipersist (tanpa `id`/`updatedAt`). */
export type PersistedUIPrefs = Pick<
  UIPrefs,
  'theme' | 'lang' | 'fontScale' | 'bilingualTheory' | 'persistAudio'
> & {
  /** Default `false`; di-set `true` setelah tour selesai/skip. */
  tourCompleted: boolean;
  /** Default `'friendly'`; tutor personality untuk Conversation. */
  conversationPersonality: 'friendly' | 'professional' | 'exam_coach';
};

export interface UIState extends PersistedUIPrefs {
  /** Volatile: di-set oleh `useOnlineStatus`. Default `true` (asumsi online). */
  isOnline: boolean;
  /** `true` setelah `hydrate()` selesai (sukses atau record kosong). */
  hydrated: boolean;
  /** Snapshot error tulis terakhir (untuk banner). `null` saat sukses. */
  lastSaveError: StorageError | null;
}

export interface UIActions {
  /** Muat preferensi dari `preferencesRepo`. Idempotent. */
  hydrate(): Promise<void>;
  setTheme(theme: UIPrefs['theme']): Promise<void>;
  setLang(lang: UIPrefs['lang']): Promise<void>;
  /** Pemanggil sebaiknya sudah memanggil `snapFontScale` jika nilai bebas. */
  setFontScale(fontScale: FontScale): Promise<void>;
  setBilingualTheory(enabled: boolean): Promise<void>;
  setPersistAudio(enabled: boolean): Promise<void>;
  /** Tandai onboarding tour sebagai selesai (P0.3). */
  setTourCompleted(value: boolean): Promise<void>;
  /** Set personality untuk Conversation Tutor. */
  setConversationPersonality(
    value: PersistedUIPrefs['conversationPersonality'],
  ): Promise<void>;
  setOnline(isOnline: boolean): void;
  /** Bersihkan flag `lastSaveError` setelah UI menampilkannya. */
  clearSaveError(): void;
}

/** Default state pre-hydrate, sesuai design (light, ID, scale 1.0, audio off). */
const DEFAULT_STATE: PersistedUIPrefs = {
  theme: 'light',
  lang: 'id',
  fontScale: 1,
  bilingualTheory: false,
  persistAudio: false,
  tourCompleted: false,
  conversationPersonality: 'friendly',
};

/**
 * Persist patch ke repo dan reflect hasil di state. Repo diasumsikan idempotent
 * — pemanggilan paralel (mis. dua setter bersamaan) akan menghasilkan urutan
 * write last-wins, yang aman untuk single-user single-tab dominan.
 */
async function persistPatch(
  patch: Partial<PersistedUIPrefs>,
  set: (fn: (s: UIState & UIActions) => void) => void,
): Promise<void> {
  const result = await preferencesRepo.mergePartial(patch);
  set((s) => {
    if (result.ok) {
      s.lastSaveError = null;
    } else {
      s.lastSaveError = result.error;
    }
  });
}

export const useUIStore = create<UIState & UIActions>()(
  immer((set) => ({
    ...DEFAULT_STATE,
    isOnline: true,
    hydrated: false,
    lastSaveError: null,

    async hydrate() {
      const result = await preferencesRepo.get();
      set((s) => {
        if (result.ok && result.value) {
          const v = result.value;
          s.theme = v.theme;
          s.lang = v.lang;
          // Snap incoming fontScale defensively — record dari versi lama
          // mungkin di luar grid 25%.
          s.fontScale = snapFontScale(v.fontScale);
          s.bilingualTheory = v.bilingualTheory;
          s.persistAudio = v.persistAudio;
          s.tourCompleted = v.tourCompleted ?? false;
          s.conversationPersonality =
            v.conversationPersonality ?? 'friendly';
          s.lastSaveError = null;
        } else if (!result.ok) {
          s.lastSaveError = result.error;
        }
        s.hydrated = true;
      });
    },

    async setTheme(theme) {
      set((s) => {
        s.theme = theme;
      });
      await persistPatch({ theme }, set);
    },

    async setLang(lang) {
      set((s) => {
        s.lang = lang;
      });
      await persistPatch({ lang }, set);
    },

    async setFontScale(fontScale) {
      set((s) => {
        s.fontScale = fontScale;
      });
      await persistPatch({ fontScale }, set);
    },

    async setBilingualTheory(enabled) {
      set((s) => {
        s.bilingualTheory = enabled;
      });
      await persistPatch({ bilingualTheory: enabled }, set);
    },

    async setPersistAudio(enabled) {
      set((s) => {
        s.persistAudio = enabled;
      });
      await persistPatch({ persistAudio: enabled }, set);
    },

    async setTourCompleted(value) {
      set((s) => {
        s.tourCompleted = value;
      });
      await persistPatch({ tourCompleted: value }, set);
    },

    async setConversationPersonality(value) {
      set((s) => {
        s.conversationPersonality = value;
      });
      await persistPatch({ conversationPersonality: value }, set);
    },

    setOnline(isOnline) {
      set((s) => {
        s.isOnline = isOnline;
      });
    },

    clearSaveError() {
      set((s) => {
        s.lastSaveError = null;
      });
    },
  })),
);
