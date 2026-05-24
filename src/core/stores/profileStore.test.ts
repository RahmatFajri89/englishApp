/**
 * Unit test `profileStore` (task 11.1).
 *
 * Memvalidasi Req 5.1, 5.4, 1.3:
 * - `applyExerciseScore` memanggil weighted updater dan persist ke
 *   `profileRepo.save` + `appendHistory`.
 * - `verified` flip ke `true` hanya saat semua dimensi mencapai
 *   `evaluatedCount >= 5`.
 * - `setGoals` persist tujuan ke `goalsRepo`.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/storage/db';
import type { SkillProfile } from '@/domain/entities';
import type { Dimension } from '@/domain/types';
import { DIMENSIONS } from '@/domain/types';
import {
  buildSkippedDefaultProfile,
  useProfileStore,
} from './profileStore';

const NOW = new Date('2025-02-01T10:00:00.000Z');

function freshProfile(overrides: Partial<SkillProfile> = {}): SkillProfile {
  const scores: Record<Dimension, number> = {
    pronunciation: 50,
    grammar: 50,
    vocabulary: 50,
    fluency: 50,
    writing_coherence: 50,
    writing_mechanics: 50,
  };
  const evaluatedCount: Record<Dimension, number> = {
    pronunciation: 0,
    grammar: 0,
    vocabulary: 0,
    fluency: 0,
    writing_coherence: 0,
    writing_mechanics: 0,
  };
  return {
    id: 'current',
    scores,
    evaluatedCount,
    cefr: 'B1',
    verified: false,
    updatedAt: NOW.toISOString(),
    version: 1,
    ...overrides,
  };
}

async function resetDb(): Promise<void> {
  await Promise.all([
    db.skillProfile.clear(),
    db.skillProfileHistory.clear(),
    db.goals.clear(),
  ]);
}

function resetStore(): void {
  useProfileStore.setState({
    profile: null,
    cefr: null,
    goals: [],
    verified: false,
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

describe('profileStore.setInitialProfile', () => {
  it('persist Skill_Profile dan menulis snapshot history', async () => {
    const profile = buildSkippedDefaultProfile(NOW);

    await useProfileStore.getState().setInitialProfile(profile);

    const s = useProfileStore.getState();
    expect(s.profile?.cefr).toBe('B1');
    expect(s.cefr).toBe('B1');
    expect(s.verified).toBe(false);

    const persisted = await db.skillProfile.get('current');
    expect(persisted?.cefr).toBe('B1');

    const history = await db.skillProfileHistory.toArray();
    expect(history).toHaveLength(1);
    expect(history[0]?.cefr).toBe('B1');
  });
});

describe('profileStore.applyExerciseScore', () => {
  it('mengupdate score dengan weighted average dan increment evaluatedCount', async () => {
    await useProfileStore
      .getState()
      .setInitialProfile(freshProfile({ updatedAt: NOW.toISOString() }));

    await useProfileStore
      .getState()
      .applyExerciseScore('grammar', 80, NOW);

    const s = useProfileStore.getState();
    // 0.7 * 50 + 0.3 * 80 = 59.0
    expect(s.profile?.scores.grammar).toBeCloseTo(59.0, 5);
    expect(s.profile?.evaluatedCount.grammar).toBe(1);
    // Versi naik per panggilan (1 setInitial + 1 apply = 2).
    expect(s.profile?.version).toBe(2);
  });

  it('verified menjadi true saat semua dimensi mencapai 5+ evaluasi', async () => {
    await useProfileStore.getState().setInitialProfile(freshProfile());

    // Loop 5 kali per dimensi (6 dimensi × 5 = 30 panggilan).
    for (let i = 0; i < 5; i += 1) {
      for (const d of DIMENSIONS) {
        await useProfileStore
          .getState()
          .applyExerciseScore(d, 70, NOW);
      }
    }

    const s = useProfileStore.getState();
    expect(s.verified).toBe(true);
    expect(s.profile?.verified).toBe(true);
    for (const d of DIMENSIONS) {
      expect(s.profile?.evaluatedCount[d]).toBe(5);
    }
  });

  it('tetap unverified saat hanya sebagian dimensi terpenuhi', async () => {
    await useProfileStore.getState().setInitialProfile(freshProfile());

    for (let i = 0; i < 5; i += 1) {
      await useProfileStore
        .getState()
        .applyExerciseScore('grammar', 70, NOW);
    }

    expect(useProfileStore.getState().verified).toBe(false);
  });

  it('mengembalikan null saat profile belum di-init', async () => {
    const result = await useProfileStore
      .getState()
      .applyExerciseScore('grammar', 80);
    expect(result).toBeNull();
  });
});

describe('profileStore.setGoals', () => {
  it('persist goals ke goalsRepo dan mirror ke state', async () => {
    await useProfileStore
      .getState()
      .setGoals(['exam_prep_IELTS', 'business']);

    expect(useProfileStore.getState().goals).toEqual([
      'exam_prep_IELTS',
      'business',
    ]);

    const persisted = await db.goals.get('current');
    expect(persisted?.goals).toEqual(['exam_prep_IELTS', 'business']);
  });
});

describe('profileStore.hydrate', () => {
  it('memuat profile dan goals dari IndexedDB', async () => {
    const profile = buildSkippedDefaultProfile(NOW);
    await db.skillProfile.put(profile);
    await db.goals.put({
      id: 'current',
      goals: ['daily_conversation', 'travel'],
      updatedAt: NOW.toISOString(),
    });

    await useProfileStore.getState().hydrate();

    const s = useProfileStore.getState();
    expect(s.hydrated).toBe(true);
    expect(s.profile?.cefr).toBe('B1');
    expect(s.goals).toEqual(['daily_conversation', 'travel']);
  });
});
