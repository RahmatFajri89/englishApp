/**
 * Unit tests untuk Pronunciation Scorer adapter (tasks.md > 10.10).
 *
 * Mencakup:
 *   - Sukses: hasil `alignAndScore` ter-bungkus dalam `Result.Ok`.
 *   - Timeout 8s default → `Result.Err({kind:'timeout'})` dengan pesan
 *     `scorer_failed`.
 *   - Custom `timeoutMs` dapat di-override untuk pengujian.
 *   - Compute yang melempar → `Result.Err({kind:'unknown'})` dengan pesan
 *     `scorer_failed`.
 *   - `AbortSignal` eksternal dapat membatalkan operasi.
 *   - Signal yang sudah aborted sebelum panggilan langsung ditolak.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SCORER_TIMEOUT_MS,
  createPronunciationScorer,
  pronunciationScorer,
} from './scorer';
import type { WordToken, AlignAndScoreResult } from '@/domain/scoring';

const TARGET = 'hello world';
const HYP: WordToken[] = [
  { text: 'hello', asrConfidence: 0.95 },
  { text: 'world', asrConfidence: 0.9 },
];

describe('pronunciationScorer (default singleton)', () => {
  it('mengembalikan Ok dengan overall + perWord untuk hipotesis yang cocok', async () => {
    const result = await pronunciationScorer.score(TARGET, HYP);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.perWord).toHaveLength(2);
    expect(result.value.overall).toBeGreaterThanOrEqual(0);
    expect(result.value.overall).toBeLessThanOrEqual(100);
    for (const w of result.value.perWord) {
      expect(w.score).toBeGreaterThanOrEqual(0);
      expect(w.score).toBeLessThanOrEqual(100);
      expect(w.mispronounced).toBe(w.score < 60);
    }
  });

  it('Ok untuk target kosong → perWord kosong, overall 0', async () => {
    const result = await pronunciationScorer.score('', []);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.perWord).toEqual([]);
    expect(result.value.overall).toBe(0);
  });
});

describe('createPronunciationScorer (timeout & error mapping)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('default timeout = 8000 ms (Req 12.6)', () => {
    expect(DEFAULT_SCORER_TIMEOUT_MS).toBe(8000);
  });

  it('mengembalikan Err.timeout saat compute melebihi 8 detik', async () => {
    const adapter = createPronunciationScorer({
      compute: () =>
        new Promise<AlignAndScoreResult>((resolve) => {
          // Sengaja lebih lama dari budget agar timer menang.
          setTimeout(
            () => resolve({ overall: 100, perWord: [] }),
            DEFAULT_SCORER_TIMEOUT_MS + 1000,
          );
        }),
    });

    const promise = adapter.score(TARGET, HYP);
    await vi.advanceTimersByTimeAsync(DEFAULT_SCORER_TIMEOUT_MS);
    const result = await promise;

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('timeout');
    expect(result.error.message).toMatch(/scorer_failed/);
    expect(result.error.message).toMatch(/8000ms/);
  });

  it('honors custom timeoutMs dari ScoreOptions', async () => {
    const adapter = createPronunciationScorer({
      compute: () =>
        new Promise<AlignAndScoreResult>((resolve) =>
          setTimeout(() => resolve({ overall: 100, perWord: [] }), 500),
        ),
    });

    const promise = adapter.score(TARGET, HYP, { timeoutMs: 100 });
    await vi.advanceTimersByTimeAsync(100);
    const result = await promise;

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('timeout');
    expect(result.error.message).toMatch(/100ms/);
  });

  it('memetakan exception sinkron ke Err.unknown dengan prefix scorer_failed', async () => {
    const adapter = createPronunciationScorer({
      compute: () => {
        throw new Error('boom');
      },
    });

    const result = await adapter.score(TARGET, HYP);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('unknown');
    expect(result.error.message).toBe('scorer_failed: boom');
  });

  it('memetakan promise rejection ke Err.unknown', async () => {
    const adapter = createPronunciationScorer({
      compute: () => Promise.reject(new Error('async boom')),
    });

    const result = await adapter.score(TARGET, HYP);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('unknown');
    expect(result.error.message).toBe('scorer_failed: async boom');
  });

  it('menghormati AbortSignal yang sudah aborted sebelum panggilan', async () => {
    const adapter = createPronunciationScorer();
    const ac = new AbortController();
    ac.abort();

    const result = await adapter.score(TARGET, HYP, { signal: ac.signal });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('unknown');
    expect(result.error.message).toBe('aborted');
  });

  it('AbortSignal yang abort di tengah jalan → Err.unknown(aborted)', async () => {
    const adapter = createPronunciationScorer({
      compute: () =>
        new Promise<AlignAndScoreResult>((resolve) =>
          setTimeout(() => resolve({ overall: 50, perWord: [] }), 1000),
        ),
    });

    const ac = new AbortController();
    const promise = adapter.score(TARGET, HYP, { signal: ac.signal });
    ac.abort();
    const result = await promise;

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('unknown');
    expect(result.error.message).toBe('aborted');
  });

  it('compute yang resolve cepat menang dari timer (jalur Ok)', async () => {
    const fakeOutput: AlignAndScoreResult = {
      overall: 88,
      perWord: [{ word: 'hi', score: 88, mispronounced: false }],
    };
    const adapter = createPronunciationScorer({
      compute: () => Promise.resolve(fakeOutput),
    });

    const result = await adapter.score('hi', [{ text: 'hi' }]);
    expect(result).toEqual({ ok: true, value: fakeOutput });
  });
});
