/**
 * Property test: Retention policy (Property 16, task 7.4).
 *
 * Validates Requirements 9.6.
 *
 * Invariants yang diuji:
 *   1. **In-progress wajib retained**: attempt tanpa `completedAt` →
 *      `shouldRetain` selalu `true`.
 *   2. **< 365 hari wajib retained**: `completedAt` ≤ 365 hari lalu →
 *      `shouldRetain === true`.
 *   3. **≥ 365 hari → expired**: `completedAt` > 365 hari lalu →
 *      `shouldRetain === false`.
 *   4. **Corrupt `completedAt` (NaN parse) defensif retained**: tetap
 *      `true` agar tidak ada penghapusan tak disengaja.
 *   5. **selectExpired** equivalent to filter `!shouldRetain`.
 *   6. **selectExpired stable order**: hasil mempertahankan urutan input.
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  MS_PER_DAY,
  RETENTION_DAYS,
  selectExpired,
  shouldRetain,
} from '@/domain/retention/policy';
import type { Attempt } from '@/domain/entities';

import {
  arbAttemptHistory,
  arbDate,
  CHEAP_NUM_RUNS,
  runProp,
} from './_arbitraries';

function baseAttempt(): Attempt {
  return {
    id: 'a',
    exerciseId: 'e',
    status: 'completed',
    startedAt: '2025-01-01T00:00:00Z',
    hasAudio: false,
  };
}

describe('Property 16: Retention policy invariants', () => {
  it('attempt tanpa completedAt selalu retained', () => {
    runProp(
      fc.property(arbDate(), (now) => {
        const a: Attempt = baseAttempt(); // tanpa completedAt
        expect(shouldRetain(a, now)).toBe(true);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('completedAt < 365 hari lalu → retained', () => {
    runProp(
      fc.property(
        arbDate(new Date('2025-01-01'), new Date('2025-12-31')),
        fc.integer({ min: 0, max: RETENTION_DAYS - 1 }),
        (now, ageDays) => {
          const completedAt = new Date(now.getTime() - ageDays * MS_PER_DAY).toISOString();
          const a: Attempt = { ...baseAttempt(), completedAt };
          expect(shouldRetain(a, now)).toBe(true);
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('completedAt ≥ 365 hari lalu → expired', () => {
    runProp(
      fc.property(
        arbDate(new Date('2025-01-01'), new Date('2025-12-31')),
        fc.integer({ min: RETENTION_DAYS + 1, max: RETENTION_DAYS * 3 }),
        (now, ageDays) => {
          const completedAt = new Date(now.getTime() - ageDays * MS_PER_DAY).toISOString();
          const a: Attempt = { ...baseAttempt(), completedAt };
          expect(shouldRetain(a, now)).toBe(false);
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('completedAt corrupt (NaN parse) → defensif retained', () => {
    runProp(
      fc.property(arbDate(), (now) => {
        const a: Attempt = { ...baseAttempt(), completedAt: 'not-a-date' };
        expect(shouldRetain(a, now)).toBe(true);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('completedAt di masa depan (clock skew) → retained', () => {
    runProp(
      fc.property(
        arbDate(new Date('2025-01-01'), new Date('2025-12-31')),
        fc.integer({ min: 1, max: 100 }),
        (now, futureDays) => {
          const completedAt = new Date(now.getTime() + futureDays * MS_PER_DAY).toISOString();
          const a: Attempt = { ...baseAttempt(), completedAt };
          expect(shouldRetain(a, now)).toBe(true);
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('selectExpired ≡ filter !shouldRetain', () => {
    runProp(
      fc.property(
        arbAttemptHistory({ count: 12, rangeDays: 400 }),
        arbDate(new Date('2025-06-01'), new Date('2025-12-31')),
        (history, now) => {
          const expected = history.filter((a) => !shouldRetain(a, now));
          const actual = selectExpired(history, now);
          expect(actual).toEqual(expected);
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });
});
