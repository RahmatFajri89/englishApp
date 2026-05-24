/**
 * `profileStore` — Skill_Profile, CEFR, Goals, dan flag verified Learner.
 *
 * Domain rules (Req 5.1, 5.4, 1.3):
 * - `applyExerciseScore(dim, score)` melewati `domain/profile.applyExerciseScore`
 *   untuk weighted update + bump evaluatedCount + recompute verified.
 * - Snapshot baru dipersist ke `profileRepo.save` dan satu entri `appendHistory`
 *   ditulis sehingga delta 7 hari (Req 9.2) tetap dapat direkonstruksi.
 *
 * Goals (Req 1.4) dan CEFR (Req 1.2) dipersist via `goalsRepo` dan tertanam
 * pada `SkillProfile` itu sendiri.
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';

import type { Goals, SkillProfile } from '@/domain/entities';
import type { CEFRLevel, Dimension, LearningGoal } from '@/domain/types';
import { DIMENSIONS } from '@/domain/types';
import { applyExerciseScore as applyDomain } from '@/domain/profile';
import * as profileRepo from '@/storage/repos/profileRepo';
import * as goalsRepo from '@/storage/repos/goalsRepo';
import type { StorageError } from '@/storage/types';

export interface ProfileState {
  profile: SkillProfile | null;
  cefr: CEFRLevel | null;
  goals: LearningGoal[];
  /** Convenience mirror of `profile.verified`. */
  verified: boolean;
  hydrated: boolean;
  lastSaveError: StorageError | null;
}

export interface ProfileActions {
  hydrate(): Promise<void>;
  /**
   * Set Skill_Profile awal (mis. setelah onboarding selesai). Menulis ke
   * `profileRepo.save` dan satu `appendHistory` snapshot.
   */
  setInitialProfile(profile: SkillProfile): Promise<void>;
  setGoals(goals: LearningGoal[]): Promise<void>;
  /**
   * Terapkan satu skor Exercise pada dimensi tertentu. Memanggil
   * `domain/profile.applyExerciseScore` dan persist hasilnya.
   *
   * Mengembalikan profil baru agar caller (UI) dapat segera menampilkan
   * radar yang ter-update tanpa menunggu re-render store.
   *
   * @param dim    Dimensi yang ter-update.
   * @param score  Skor 0..100.
   * @param now    Optional; default `new Date()` untuk stamping `updatedAt`.
   */
  applyExerciseScore(
    dim: Dimension,
    score: number,
    now?: Date,
  ): Promise<SkillProfile | null>;
  clearSaveError(): void;
}

const ZERO_RECORD: Record<Dimension, number> = {
  pronunciation: 0,
  grammar: 0,
  vocabulary: 0,
  fluency: 0,
  writing_coherence: 0,
  writing_mechanics: 0,
};

function freshScores(): Record<Dimension, number> {
  return { ...ZERO_RECORD };
}

function freshEvalCount(): Record<Dimension, number> {
  return { ...ZERO_RECORD };
}

/**
 * Default Skill_Profile saat onboarding di-skip (Req 1.5):
 *   CEFR=B1, semua dimensi=50, verified=false, evaluatedCount semua 0.
 */
export function buildSkippedDefaultProfile(now: Date): SkillProfile {
  const scores: Record<Dimension, number> = { ...freshScores() };
  for (const d of DIMENSIONS) scores[d] = 50;
  return {
    id: 'current',
    scores,
    evaluatedCount: freshEvalCount(),
    cefr: 'B1',
    verified: false,
    updatedAt: now.toISOString(),
    version: 1,
  };
}

export const useProfileStore = create<ProfileState & ProfileActions>()(
  immer((set, get) => ({
    profile: null,
    cefr: null,
    goals: [],
    verified: false,
    hydrated: false,
    lastSaveError: null,

    async hydrate() {
      const [profileRes, goalsRes] = await Promise.all([
        profileRepo.get(),
        goalsRepo.get(),
      ]);
      set((s) => {
        if (profileRes.ok && profileRes.value) {
          s.profile = profileRes.value;
          s.cefr = profileRes.value.cefr;
          s.verified = profileRes.value.verified;
        } else if (!profileRes.ok) {
          s.lastSaveError = profileRes.error;
        }
        if (goalsRes.ok && goalsRes.value) {
          s.goals = [...goalsRes.value.goals];
        } else if (!goalsRes.ok) {
          s.lastSaveError = goalsRes.error;
        }
        s.hydrated = true;
      });
    },

    async setInitialProfile(profile) {
      // Persist + history snapshot agar dashboard delta 7 hari tetap akurat.
      const saveRes = await profileRepo.save(profile);
      const histRes = await profileRepo.appendHistory({
        scores: profile.scores,
        evaluatedCount: profile.evaluatedCount,
        cefr: profile.cefr,
        verified: profile.verified,
        version: profile.version,
        recordedAt: profile.updatedAt,
      });
      set((s) => {
        if (saveRes.ok) {
          s.profile = saveRes.value;
          s.cefr = saveRes.value.cefr;
          s.verified = saveRes.value.verified;
          s.lastSaveError = null;
        } else {
          s.lastSaveError = saveRes.error;
        }
        if (!histRes.ok) {
          // History kegagalan tidak boleh memblokir; tetap simpan terakhir.
          s.lastSaveError = histRes.error;
        }
      });
    },

    async setGoals(goals) {
      const partial: Omit<Goals, 'id' | 'updatedAt'> = { goals };
      const res = await goalsRepo.save(partial);
      set((s) => {
        s.goals = [...goals];
        if (!res.ok) s.lastSaveError = res.error;
        else s.lastSaveError = null;
      });
    },

    async applyExerciseScore(dim, score, now) {
      const current = get().profile;
      if (!current) return null;
      const stamp = now ?? new Date();
      const next = applyDomain(current, dim, score, stamp);

      // Optimistic update agar UI radar segera reaktif.
      set((s) => {
        s.profile = next;
        s.cefr = next.cefr;
        s.verified = next.verified;
      });

      const saveRes = await profileRepo.save(next);
      const histRes = await profileRepo.appendHistory({
        scores: next.scores,
        evaluatedCount: next.evaluatedCount,
        cefr: next.cefr,
        verified: next.verified,
        version: next.version,
        recordedAt: next.updatedAt,
      });
      set((s) => {
        if (!saveRes.ok) s.lastSaveError = saveRes.error;
        else if (!histRes.ok) s.lastSaveError = histRes.error;
        else s.lastSaveError = null;
      });
      return next;
    },

    clearSaveError() {
      set((s) => {
        s.lastSaveError = null;
      });
    },
  })),
);
