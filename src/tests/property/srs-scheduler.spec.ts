/**
 * Property test: SM-2 SRS scheduler (Property 2, task 4.2).
 *
 * Validates Requirements 7.1, 7.2, 7.4.
 *
 * Invariants yang diuji:
 *   1. **Init**: `initItem(now)` selalu menghasilkan `intervalDays=1`,
 *      `easeFactor=2.5`, `repetition=0`, `dueAt = now+1d`.
 *   2. **Reset jalur gagal**: `score ≤ 60` (q ≤ 3) mereset
 *      `intervalDays=1` dan `repetition=0`, terlepas dari nilai sebelumnya.
 *   3. **Clamp interval**: `intervalDays` final selalu di rentang [1, 365].
 *   4. **Clamp easeFactor**: `easeFactor` final selalu ≥ 1.3.
 *   5. **`dueAt` future**: `Date.parse(dueAt) >= now.getTime() + 1d`
 *      (minimum 1 hari ke depan).
 *   6. **`isDue` konsisten**: `isDue(item, now)` benar iff `dueAt ≤ now`.
 *   7. **Determinisme**: panggilan kedua dengan input identik menghasilkan
 *      hasil identik (pure function).
 *   8. **Tidak memutasi input**: snapshot input sebelum panggilan tidak
 *      berubah setelahnya.
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import { initItem, isDue, schedule } from '@/domain/srs/scheduler';
import type { SRSItem } from '@/domain/entities';

import { CHEAP_NUM_RUNS, arbDate, arbSRSItem, arbScore, runProp } from './_arbitraries';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

describe('Property 2: SM-2 scheduler invariants', () => {
  it('initItem menghasilkan default sesuai Req 7.1', () => {
    runProp(
      fc.property(arbDate(), (now) => {
        const item = initItem(now, {
          id: 'x',
          itemType: 'vocab',
          payload: { en: 'hello' },
        });
        expect(item.intervalDays).toBe(1);
        expect(item.easeFactor).toBe(2.5);
        expect(item.repetition).toBe(0);
        expect(Date.parse(item.dueAt)).toBeCloseTo(
          now.getTime() + ONE_DAY_MS,
          -2, // toleransi 100ms (DST/serialization rounding)
        );
        expect(item.createdAt).toBe(now.toISOString());
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('score ≤ 60 selalu mereset intervalDays=1 dan repetition=0', () => {
    runProp(
      fc.property(
        arbSRSItem(),
        fc.integer({ min: 0, max: 60 }),
        arbDate(),
        (item, score, now) => {
          const next = schedule(item, score, now);
          expect(next.intervalDays).toBe(1);
          expect(next.repetition).toBe(0);
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('intervalDays final selalu dalam [1, 365]', () => {
    runProp(
      fc.property(arbSRSItem(), arbScore(), arbDate(), (item, score, now) => {
        const next = schedule(item, score, now);
        expect(next.intervalDays).toBeGreaterThanOrEqual(1);
        expect(next.intervalDays).toBeLessThanOrEqual(365);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('easeFactor final selalu ≥ 1.3', () => {
    runProp(
      fc.property(arbSRSItem(), arbScore(), arbDate(), (item, score, now) => {
        const next = schedule(item, score, now);
        expect(next.easeFactor).toBeGreaterThanOrEqual(1.3);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('dueAt minimal now + 1 hari', () => {
    runProp(
      fc.property(arbSRSItem(), arbScore(), arbDate(), (item, score, now) => {
        const next = schedule(item, score, now);
        const dueMs = Date.parse(next.dueAt);
        expect(dueMs).toBeGreaterThanOrEqual(now.getTime() + ONE_DAY_MS - 1);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('isDue konsisten dengan parse(dueAt) ≤ now', () => {
    runProp(
      fc.property(arbSRSItem(), arbDate(), (item, now) => {
        const dueMs = Date.parse(item.dueAt);
        const expected = dueMs <= now.getTime();
        expect(isDue(item, now)).toBe(expected);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('schedule deterministik (idempotent untuk input identik)', () => {
    runProp(
      fc.property(arbSRSItem(), arbScore(), arbDate(), (item, score, now) => {
        const a = schedule(item, score, now);
        const b = schedule(item, score, now);
        expect(a).toEqual(b);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('schedule tidak memutasi input', () => {
    runProp(
      fc.property(arbSRSItem(), arbScore(), arbDate(), (item, score, now) => {
        const before: SRSItem = {
          ...item,
          payload: { ...item.payload },
        };
        schedule(item, score, now);
        // Per-field check (kita tidak deep-clone payload nested di before).
        expect(item.intervalDays).toBe(before.intervalDays);
        expect(item.easeFactor).toBe(before.easeFactor);
        expect(item.repetition).toBe(before.repetition);
        expect(item.dueAt).toBe(before.dueAt);
        expect(item.createdAt).toBe(before.createdAt);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('score 100 (q=5) menjalankan progresi standar SM-2', () => {
    runProp(
      fc.property(arbDate(), (now) => {
        const item = initItem(now, {
          id: 'x',
          itemType: 'vocab',
          payload: { en: 'word' },
        });
        // Review pertama dengan q=5 → repetition=1, intervalDays=1
        const r1 = schedule(item, 100, now);
        expect(r1.repetition).toBe(1);
        expect(r1.intervalDays).toBe(1);
        // Review kedua → repetition=2, intervalDays=6
        const r2 = schedule(r1, 100, now);
        expect(r2.repetition).toBe(2);
        expect(r2.intervalDays).toBe(6);
        // Review ketiga → repetition=3, intervalDays = round(6 * EF)
        const r3 = schedule(r2, 100, now);
        expect(r3.repetition).toBe(3);
        expect(r3.intervalDays).toBeGreaterThanOrEqual(6);
        expect(r3.intervalDays).toBeLessThanOrEqual(365);
      }),
      CHEAP_NUM_RUNS,
    );
  });
});
