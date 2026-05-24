/**
 * Property 6: Audio input validators.
 *
 * **Validates: Requirements 2.7, 2.9, 8.6**
 *
 * Memvalidasi invarian dari validator audio murni di
 * `@/domain/validation/audio`:
 *
 *   - `isValidAudioDuration(ms)` menerima iff `500 ≤ ms ≤ 30000` (Req 2.7, 2.9).
 *   - `clampRecordingDurationMs(ms)` selalu mengembalikan nilai dalam
 *     [0, 30000] dan menanganinya dengan aturan auto-stop 30 s (Req 2.9).
 *   - `isValidConversationDuration(ms)` menerima iff `1000 ≤ ms ≤ 30000`
 *     (Req 8.6).
 *   - `isValidAudioActivity(samples, threshold, intervalMs)` menerima iff
 *     `count(s > threshold) * intervalMs ≥ 300 ms` (Req 2.7).
 *
 * Validator-validator ini murni dan murah (tanpa async/I/O), sehingga
 * iterasi yang dipakai adalah `CHEAP_NUM_RUNS` (≥ 200) sesuai Testing
 * Strategy.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  clampRecordingDurationMs,
  CONVERSATION_MAX_MS,
  CONVERSATION_MIN_MS,
  isValidAudioActivity,
  isValidAudioDuration,
  isValidConversationDuration,
  MIN_ACTIVE_AUDIO_MS,
  SPEAKING_MAX_MS,
  SPEAKING_MIN_MS,
} from '@/domain/validation/audio';

import { CHEAP_NUM_RUNS, runProp } from './_arbitraries';

describe('Property 6: Audio input validators', () => {
  /* ---------------------------------------------------------------- */
  /* isValidAudioDuration — Req 2.7, 2.9                               */
  /* ---------------------------------------------------------------- */

  describe('isValidAudioDuration', () => {
    it('menerima setiap integer ms di [500, 30000]', () => {
      runProp(
        fc.property(
          fc.integer({ min: SPEAKING_MIN_MS, max: SPEAKING_MAX_MS }),
          (ms) => {
            expect(isValidAudioDuration(ms)).toBe(true);
          },
        ),
        CHEAP_NUM_RUNS,
      );
    });

    it('menolak setiap finite ms < 500', () => {
      runProp(
        fc.property(
          fc.integer({ min: -100_000, max: SPEAKING_MIN_MS - 1 }),
          (ms) => {
            expect(isValidAudioDuration(ms)).toBe(false);
          },
        ),
        CHEAP_NUM_RUNS,
      );
    });

    it('menolak setiap finite ms > 30000', () => {
      runProp(
        fc.property(
          fc.integer({ min: SPEAKING_MAX_MS + 1, max: 10_000_000 }),
          (ms) => {
            expect(isValidAudioDuration(ms)).toBe(false);
          },
        ),
        CHEAP_NUM_RUNS,
      );
    });
  });

  /* ---------------------------------------------------------------- */
  /* clampRecordingDurationMs — Req 2.9                                */
  /* ---------------------------------------------------------------- */

  describe('clampRecordingDurationMs', () => {
    it('selalu mengembalikan nilai dalam [0, 30000] untuk input finite', () => {
      runProp(
        fc.property(
          fc.double({ noNaN: true, noDefaultInfinity: true }),
          (ms) => {
            const out = clampRecordingDurationMs(ms);
            expect(out).toBeGreaterThanOrEqual(0);
            expect(out).toBeLessThanOrEqual(SPEAKING_MAX_MS);
          },
        ),
        CHEAP_NUM_RUNS,
      );
    });

    it('mengembalikan 0 untuk ms < 0', () => {
      runProp(
        fc.property(
          fc.double({
            min: -1_000_000,
            max: -Number.MIN_VALUE,
            noNaN: true,
            noDefaultInfinity: true,
          }),
          (ms) => {
            expect(clampRecordingDurationMs(ms)).toBe(0);
          },
        ),
        CHEAP_NUM_RUNS,
      );
    });

    it('mengembalikan 30000 untuk ms > 30000', () => {
      runProp(
        fc.property(
          fc.double({
            min: SPEAKING_MAX_MS + 1,
            max: 1_000_000,
            noNaN: true,
            noDefaultInfinity: true,
          }),
          (ms) => {
            expect(clampRecordingDurationMs(ms)).toBe(SPEAKING_MAX_MS);
          },
        ),
        CHEAP_NUM_RUNS,
      );
    });

    it('mengembalikan ms tanpa perubahan untuk ms ∈ [0, 30000]', () => {
      runProp(
        fc.property(
          fc.double({
            min: 0,
            max: SPEAKING_MAX_MS,
            noNaN: true,
            noDefaultInfinity: true,
          }),
          (ms) => {
            expect(clampRecordingDurationMs(ms)).toBe(ms);
          },
        ),
        CHEAP_NUM_RUNS,
      );
    });

    it('mengembalikan 0 (bukan NaN) untuk input NaN', () => {
      const out = clampRecordingDurationMs(Number.NaN);
      expect(Number.isNaN(out)).toBe(false);
      expect(out).toBe(0);
    });
  });

  /* ---------------------------------------------------------------- */
  /* isValidConversationDuration — Req 8.6                             */
  /* ---------------------------------------------------------------- */

  describe('isValidConversationDuration', () => {
    it('menerima setiap finite ms ∈ [1000, 30000]', () => {
      runProp(
        fc.property(
          fc.integer({
            min: CONVERSATION_MIN_MS,
            max: CONVERSATION_MAX_MS,
          }),
          (ms) => {
            expect(isValidConversationDuration(ms)).toBe(true);
          },
        ),
        CHEAP_NUM_RUNS,
      );
    });

    it('menolak setiap finite ms < 1000', () => {
      runProp(
        fc.property(
          fc.integer({ min: -100_000, max: CONVERSATION_MIN_MS - 1 }),
          (ms) => {
            expect(isValidConversationDuration(ms)).toBe(false);
          },
        ),
        CHEAP_NUM_RUNS,
      );
    });

    it('menolak setiap finite ms > 30000', () => {
      runProp(
        fc.property(
          fc.integer({ min: CONVERSATION_MAX_MS + 1, max: 10_000_000 }),
          (ms) => {
            expect(isValidConversationDuration(ms)).toBe(false);
          },
        ),
        CHEAP_NUM_RUNS,
      );
    });
  });

  /* ---------------------------------------------------------------- */
  /* isValidAudioActivity — Req 2.7                                    */
  /* ---------------------------------------------------------------- */

  describe('isValidAudioActivity', () => {
    /**
     * Generator deterministik untuk skenario aktivitas audio:
     *   - `samples`: 0..200 nilai RMS pada [0, 1].
     *   - `threshold`: nilai RMS pada [0, 1].
     *   - `intervalMs`: salah satu framing VAD umum (5/10/20/50 ms).
     */
    const arbActivityScenario = fc.record({
      samples: fc.array(
        fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }),
        { minLength: 0, maxLength: 200 },
      ),
      threshold: fc.double({
        min: 0,
        max: 1,
        noNaN: true,
        noDefaultInfinity: true,
      }),
      intervalMs: fc.constantFrom(5, 10, 20, 50),
    });

    it('menerima iff jumlah kumulatif sampel di atas threshold ≥ 300 ms', () => {
      runProp(
        fc.property(arbActivityScenario, ({ samples, threshold, intervalMs }) => {
          const activeCount = samples.filter((s) => s > threshold).length;
          const cumulativeMs = activeCount * intervalMs;
          const expected = cumulativeMs >= MIN_ACTIVE_AUDIO_MS;
          expect(isValidAudioActivity(samples, threshold, intervalMs)).toBe(
            expected,
          );
        }),
        CHEAP_NUM_RUNS,
      );
    });
  });
});
