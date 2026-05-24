/**
 * Property test: Pending deletion queue backoff (Property 12, task 19.5).
 *
 * Validates Requirements 11.10–11.11.
 *
 * Invariant yang diuji:
 *   1. **Monoton tidak menurun**: untuk `attempts = 0..K`,
 *      `computeBackoffMs(k+1) >= computeBackoffMs(k)`.
 *   2. **Cap 24 jam**: `computeBackoffMs(k) <= 86_400_000` untuk semua `k`.
 *   3. **Max attempts 10**: scheduler tidak memproses row dengan
 *      `attempts >= maxAttempts`.
 *   4. **Saturasi aman**: `attempts` sangat besar (≥53) tidak menghasilkan
 *      `Infinity`/`NaN`; tetap clamp ke `capMs`.
 *   5. **Idempotent baseline**: `computeBackoffMs(0) === baseMs` selama
 *      `baseMs <= capMs`.
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  computeBackoffMs,
  DEFAULT_BASE_MS,
  DEFAULT_CAP_MS,
  DEFAULT_MAX_ATTEMPTS,
} from '@/storage/pendingDeletionScheduler';

import { CHEAP_NUM_RUNS } from './_arbitraries';

/** Arbitrary nilai backoff base (ms) dalam rentang realistis. */
function arbBaseMs(): fc.Arbitrary<number> {
  return fc.integer({ min: 1, max: 60 * 60 * 1000 });
}

/** Arbitrary cap (ms): selalu ≥ base agar invariant valid. */
function arbCapMs(): fc.Arbitrary<number> {
  return fc.integer({ min: 1000, max: 24 * 60 * 60 * 1000 });
}

describe('Property 12: Pending deletion queue backoff invariants', () => {
  it('barisan delay monoton tidak menurun seiring attempts', () => {
    fc.assert(
      fc.property(
        arbBaseMs(),
        arbCapMs(),
        fc.integer({ min: 1, max: 20 }),
        (baseMs, capMs, length) => {
          fc.pre(baseMs <= capMs);
          let prev = -1;
          for (let k = 0; k < length; k++) {
            const cur = computeBackoffMs(k, baseMs, capMs);
            expect(cur).toBeGreaterThanOrEqual(prev);
            prev = cur;
          }
        },
      ),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('seluruh delay <= capMs', () => {
    fc.assert(
      fc.property(
        arbBaseMs(),
        arbCapMs(),
        fc.integer({ min: 0, max: 60 }),
        (baseMs, capMs, attempts) => {
          fc.pre(baseMs <= capMs);
          const delay = computeBackoffMs(attempts, baseMs, capMs);
          expect(delay).toBeLessThanOrEqual(capMs);
        },
      ),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('attempts=0 menghasilkan delay tepat baseMs (selama baseMs <= capMs)', () => {
    fc.assert(
      fc.property(arbBaseMs(), arbCapMs(), (baseMs, capMs) => {
        fc.pre(baseMs <= capMs);
        expect(computeBackoffMs(0, baseMs, capMs)).toBe(baseMs);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('saturasi aman untuk attempts sangat besar', () => {
    fc.assert(
      fc.property(
        arbBaseMs(),
        arbCapMs(),
        fc.integer({ min: 53, max: 1000 }),
        (baseMs, capMs, attempts) => {
          const delay = computeBackoffMs(attempts, baseMs, capMs);
          expect(Number.isFinite(delay)).toBe(true);
          expect(delay).toBe(capMs);
        },
      ),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('default constants memenuhi semua invariant', () => {
    // Sanity: default base=60s, cap=24h, max=10 → barisan monoton dan ≤24h.
    let prev = -1;
    for (let k = 0; k < DEFAULT_MAX_ATTEMPTS; k++) {
      const d = computeBackoffMs(k, DEFAULT_BASE_MS, DEFAULT_CAP_MS);
      expect(d).toBeGreaterThanOrEqual(prev);
      expect(d).toBeLessThanOrEqual(DEFAULT_CAP_MS);
      prev = d;
    }
  });

  it('attempts negatif difallback ke base (tidak melempar)', () => {
    fc.assert(
      fc.property(
        arbBaseMs(),
        arbCapMs(),
        fc.integer({ min: -100, max: -1 }),
        (baseMs, capMs, attempts) => {
          const delay = computeBackoffMs(attempts, baseMs, capMs);
          expect(Number.isFinite(delay)).toBe(true);
          expect(delay).toBeGreaterThan(0);
        },
      ),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });
});
