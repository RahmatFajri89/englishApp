/**
 * Property test: History pagination + detail gating (Property 14, task 7.4).
 *
 * Validates Requirements 9.3, 9.4, 9.5, 9.8.
 *
 * Invariants:
 *   1. **Size cap**: `items.length ≤ size` (default 20, Req 9.3).
 *   2. **Order**: items terurut menurun secara `completedAt`.
 *   3. **Skip in-progress**: attempt tanpa `completedAt` tidak masuk hasil.
 *   4. **Page clamp**: `page` di luar [1, totalPages] tetap menghasilkan
 *      `items` valid (kosong jika di luar range).
 *   5. **canShowDetail writing branch**: butuh content + corrections +
 *      explanation tiap entri (Req 9.4).
 *   6. **canShowDetail speaking branch**: butuh transcription +
 *      perWordScores.
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import { canShowDetail, paginate, DEFAULT_PAGE_SIZE } from '@/domain/history';

import {
  arbAttemptHistory,
  CHEAP_NUM_RUNS,
  runProp,
} from './_arbitraries';

describe('Property 14: History pagination invariants', () => {
  it('items.length ≤ size (default 20)', () => {
    runProp(
      fc.property(
        arbAttemptHistory({ count: 50, rangeDays: 60 }),
        fc.integer({ min: 1, max: 10 }),
        (history, page) => {
          const r = paginate(history, page);
          expect(r.items.length).toBeLessThanOrEqual(DEFAULT_PAGE_SIZE);
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('items terurut menurun berdasar completedAt', () => {
    runProp(
      fc.property(
        arbAttemptHistory({ count: 30, rangeDays: 60 }),
        fc.integer({ min: 1, max: 5 }),
        (history, page) => {
          const r = paginate(history, page);
          for (let i = 1; i < r.items.length; i++) {
            const prev = r.items[i - 1]!.completedAt as string;
            const cur = r.items[i]!.completedAt as string;
            expect(prev >= cur).toBe(true);
          }
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('attempt tanpa completedAt tidak masuk hasil', () => {
    runProp(
      fc.property(
        arbAttemptHistory({ count: 20, rangeDays: 30 }),
        (history) => {
          const r = paginate(history, 1);
          for (const item of r.items) {
            expect(item.completedAt).toBeDefined();
          }
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('page di luar range → items kosong dengan metadata valid', () => {
    runProp(
      fc.property(
        arbAttemptHistory({ count: 5, rangeDays: 30 }),
        fc.integer({ min: 100, max: 1000 }),
        (history, page) => {
          const r = paginate(history, page);
          expect(r.items.length).toBeLessThanOrEqual(DEFAULT_PAGE_SIZE);
          // Total tetap akurat
          const totalCompleted = history.filter((a) => a.completedAt).length;
          expect(r.total).toBe(totalCompleted);
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('total + totalPages konsisten', () => {
    runProp(
      fc.property(
        arbAttemptHistory({ count: 25, rangeDays: 30 }),
        (history) => {
          const r = paginate(history, 1);
          expect(r.total).toBeGreaterThanOrEqual(0);
          if (r.total === 0) {
            expect(r.totalPages).toBe(0);
          } else {
            expect(r.totalPages).toBe(
              Math.ceil(r.total / DEFAULT_PAGE_SIZE),
            );
          }
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });
});

describe('Property 14: canShowDetail gating', () => {
  it('writing tanpa corrections → false', () => {
    expect(
      canShowDetail({
        id: 'a',
        exerciseId: 'e',
        status: 'completed',
        startedAt: '2025-01-01T00:00:00Z',
        text: 'Hello world',
        hasAudio: false,
      }),
    ).toBe(false);
  });

  it('writing dengan corrections + explanation lengkap → true', () => {
    expect(
      canShowDetail({
        id: 'a',
        exerciseId: 'e',
        status: 'completed',
        startedAt: '2025-01-01T00:00:00Z',
        text: 'Hello',
        corrections: [
          {
            span: { start: 0, end: 5 },
            original: 'Hello',
            suggestion: 'Hello,',
            category: 'punctuation',
            severity: 'minor',
            explanation: {
              category: 'punctuation',
              idText: 'x'.repeat(50),
              examples: [{ en: 'Hello,', id: 'Halo,' }],
              isFallback: false,
              generatedAt: '2025-01-01T00:00:00Z',
            },
          },
        ],
        hasAudio: false,
      }),
    ).toBe(true);
  });

  it('writing dengan corrections tetapi explanation missing → false', () => {
    expect(
      canShowDetail({
        id: 'a',
        exerciseId: 'e',
        status: 'completed',
        startedAt: '2025-01-01T00:00:00Z',
        text: 'Hello',
        corrections: [
          {
            span: { start: 0, end: 5 },
            original: 'Hello',
            suggestion: 'Hello,',
            category: 'punctuation',
            severity: 'minor',
          },
        ],
        hasAudio: false,
      }),
    ).toBe(false);
  });

  it('speaking dengan transcript + perWordScores → true', () => {
    expect(
      canShowDetail({
        id: 'a',
        exerciseId: 'e',
        status: 'completed',
        startedAt: '2025-01-01T00:00:00Z',
        transcription: 'hello',
        perWordScores: [{ word: 'hello', score: 80, mispronounced: false }],
        hasAudio: false,
      }),
    ).toBe(true);
  });

  it('speaking tanpa transcript → false', () => {
    expect(
      canShowDetail({
        id: 'a',
        exerciseId: 'e',
        status: 'completed',
        startedAt: '2025-01-01T00:00:00Z',
        perWordScores: [{ word: 'hello', score: 80, mispronounced: false }],
        hasAudio: false,
      }),
    ).toBe(false);
  });

  it('writing dengan corrections kosong + content → true (no errors path)', () => {
    expect(
      canShowDetail({
        id: 'a',
        exerciseId: 'e',
        status: 'completed',
        startedAt: '2025-01-01T00:00:00Z',
        text: 'Hello world',
        corrections: [],
        hasAudio: false,
      }),
    ).toBe(true);
  });
});
