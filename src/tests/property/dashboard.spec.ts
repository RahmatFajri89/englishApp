/**
 * Property test: Dashboard aggregator + Insight_Card constraints
 * (Property 13, task 6.5).
 *
 * Validates Requirements 9.1, 9.2, 9.7, 13.5.
 *
 * Invariants yang diuji untuk `aggregate`:
 *   1. **Non-negatif**: `lessonCount7d, totalMinutes7d, dueCount` ≥ 0.
 *   2. **Bounded by input**: `lessonCount7d ≤ jumlah attempt completed`.
 *   3. **Window 7 hari**: hanya attempt dengan `completedAt ∈ [now-7d, now]`
 *      yang dihitung.
 *   4. **Determinisme**: panggilan kedua sama dengan input identik.
 *
 * Invariants yang diuji untuk `generateInsights`:
 *   1. **Size**: 1–3 kartu (Req 9.2).
 *   2. **Length per kartu**: 50–280 karakter setelah `enforceLength`.
 *   3. **Variant valid**: ∈ {progress, weakness, goal_completed, streak}.
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import { aggregate } from '@/domain/insight/dashboardAggregator';
import {
  generateInsights,
  enforceLength,
  INSIGHT_TEXT_MAX,
  INSIGHT_TEXT_MIN,
} from '@/domain/insight/generator';
import type { InsightCard, SRSItem } from '@/domain/entities';

import {
  arbAttemptHistory,
  arbSkillProfile,
  arbSRSItem,
  arbDate,
  CHEAP_NUM_RUNS,
  runProp,
} from './_arbitraries';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

describe('Property 13: Dashboard aggregator invariants', () => {
  it('lessonCount7d, totalMinutes7d, dueCount semuanya non-negatif', () => {
    runProp(
      fc.property(
        arbAttemptHistory({ count: 12, rangeDays: 30 }),
        fc.array(arbSRSItem(), { minLength: 0, maxLength: 20 }),
        arbDate(),
        (history, srsItems, now) => {
          const m = aggregate(history, srsItems, now);
          expect(m.lessonCount7d).toBeGreaterThanOrEqual(0);
          expect(m.totalMinutes7d).toBeGreaterThanOrEqual(0);
          expect(m.dueCount).toBeGreaterThanOrEqual(0);
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('lessonCount7d ≤ jumlah attempt completed di window 7d', () => {
    runProp(
      fc.property(
        arbAttemptHistory({ count: 12, rangeDays: 7 }),
        arbDate(new Date('2025-01-01'), new Date('2025-12-31')),
        (history, now) => {
          const m = aggregate(history, [], now);
          const completedInWindow = history.filter((a) => {
            if (!a.completedAt) return false;
            const t = Date.parse(a.completedAt);
            return t >= now.getTime() - SEVEN_DAYS_MS && t <= now.getTime();
          });
          // lessonCount7d adalah distinct exerciseId/lessonId, jadi ≤ jumlah
          // attempt valid di window.
          expect(m.lessonCount7d).toBeLessThanOrEqual(completedInWindow.length);
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('dueCount = jumlah SRSItem dengan dueAt ≤ now', () => {
    runProp(
      fc.property(
        fc.array(arbSRSItem(), { minLength: 0, maxLength: 15 }),
        arbDate(),
        (srsItems, now) => {
          const m = aggregate([], srsItems, now);
          const expected = srsItems.filter((it: SRSItem) => {
            const dueMs = Date.parse(it.dueAt);
            return Number.isFinite(dueMs) && dueMs <= now.getTime();
          }).length;
          expect(m.dueCount).toBe(expected);
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('determinisme: panggilan kedua identik', () => {
    runProp(
      fc.property(
        arbAttemptHistory({ count: 5, rangeDays: 14 }),
        fc.array(arbSRSItem(), { minLength: 0, maxLength: 10 }),
        arbDate(),
        (history, srsItems, now) => {
          const a = aggregate(history, srsItems, now);
          const b = aggregate(history, srsItems, now);
          expect(a).toEqual(b);
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });
});

describe('Property 13: Insight_Card constraints', () => {
  it('hasil 1..3 kartu dengan panjang teks 50..280 karakter', () => {
    runProp(
      fc.property(
        arbAttemptHistory({ count: 5, rangeDays: 14 }),
        arbSkillProfile(),
        arbSkillProfile(),
        (history, profile, prevProfile) => {
          const cards = generateInsights(history, profile, prevProfile);
          expect(cards.length).toBeGreaterThanOrEqual(1);
          expect(cards.length).toBeLessThanOrEqual(3);
          for (const card of cards) {
            expect(card.text.length).toBeGreaterThanOrEqual(INSIGHT_TEXT_MIN);
            expect(card.text.length).toBeLessThanOrEqual(INSIGHT_TEXT_MAX);
          }
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('semua variant valid', () => {
    const VALID_VARIANTS: InsightCard['variant'][] = [
      'progress',
      'weakness',
      'goal_completed',
      'streak',
    ];
    runProp(
      fc.property(
        arbAttemptHistory({ count: 3, rangeDays: 14 }),
        arbSkillProfile(),
        arbSkillProfile(),
        (history, profile, prevProfile) => {
          const cards = generateInsights(history, profile, prevProfile);
          for (const card of cards) {
            expect(VALID_VARIANTS).toContain(card.variant);
          }
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('enforceLength mengembalikan teks dengan panjang [50, 280]', () => {
    runProp(
      fc.property(fc.string({ minLength: 0, maxLength: 400 }), (raw) => {
        const out = enforceLength(raw);
        expect(out.length).toBeGreaterThanOrEqual(INSIGHT_TEXT_MIN);
        expect(out.length).toBeLessThanOrEqual(INSIGHT_TEXT_MAX);
      }),
      CHEAP_NUM_RUNS,
    );
  });
});
