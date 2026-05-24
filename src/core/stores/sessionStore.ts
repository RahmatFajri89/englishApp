/**
 * `sessionStore` — state volatile per-tab untuk Exercise dan Conversation.
 *
 * Tidak dipersist ke IndexedDB. Setelah reload tab, semua field di-reset.
 * Cocok untuk:
 * - Draft Attempt yang belum selesai (mis. teks writing yang sedang diketik).
 * - Blob audio mentah hasil rekam (memori sesi, sesuai Req 11.4 saat
 *   `persistAudio=false` blob dibuang dalam ≤5s pasca scoring).
 * - Sesi Conversation aktif (judul scenario, turns yang sudah dimainkan).
 *
 * Lihat design.md > 2.1 Zustand Stores > sessionStore.
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';

import type { ConversationSession } from '@/domain/entities';

/**
 * Draft Attempt selama Exercise berlangsung. Dibedakan dari `Attempt` final
 * agar UI tidak perlu berhadapan dengan field opsional dari record IndexedDB.
 */
export interface AttemptDraft {
  /** ID Attempt (UUID) yang sudah di-allocate sejak start. */
  attemptId: string;
  exerciseId: string;
  startedAt: string;
  /** Untuk writing — teks yang sedang Learner ketik. */
  text?: string;
  /** Untuk speaking — transkripsi setelah ASR sukses. */
  transcription?: string;
}

export interface SessionState {
  currentAttempt: AttemptDraft | null;
  /** Blob audio mentah hasil rekaman terbaru; URL `Blob` ada di memori sesi. */
  recordingBlob: Blob | null;
  currentConversationSession: ConversationSession | null;
}

export interface SessionActions {
  setCurrentAttempt(draft: AttemptDraft | null): void;
  patchCurrentAttempt(patch: Partial<Omit<AttemptDraft, 'attemptId'>>): void;
  setRecordingBlob(blob: Blob | null): void;
  /**
   * Hapus blob audio dari memori sesi. Dipanggil oleh layer scoring setelah
   * skor di-derive bila `persistAudio=false` (Req 11.4 — buang dalam ≤5s).
   */
  clearRecordingBlob(): void;
  setConversationSession(session: ConversationSession | null): void;
  /** Reset seluruh state volatile (mis. pada navigasi keluar Exercise). */
  clearSession(): void;
}

export const useSessionStore = create<SessionState & SessionActions>()(
  immer((set) => ({
    currentAttempt: null,
    recordingBlob: null,
    currentConversationSession: null,

    setCurrentAttempt(draft) {
      set((s) => {
        s.currentAttempt = draft;
      });
    },

    patchCurrentAttempt(patch) {
      set((s) => {
        if (!s.currentAttempt) return;
        s.currentAttempt = { ...s.currentAttempt, ...patch };
      });
    },

    setRecordingBlob(blob) {
      set((s) => {
        s.recordingBlob = blob;
      });
    },

    clearRecordingBlob() {
      set((s) => {
        s.recordingBlob = null;
      });
    },

    setConversationSession(session) {
      set((s) => {
        s.currentConversationSession = session;
      });
    },

    clearSession() {
      set((s) => {
        s.currentAttempt = null;
        s.recordingBlob = null;
        s.currentConversationSession = null;
      });
    },
  })),
);
