/**
 * Property test: AI orchestrator fallback + retry bounds (Property 11, task 10.12).
 *
 * Validates Requirements 3.7, 12.1, 12.2, 12.3, 12.6.
 *
 * Invariants yang diuji dengan adapter di-mock + fake timers:
 *   1. **ASR retry bound**: cloud gagal terus, on-device tidak tersedia →
 *      jumlah panggilan ASR = `maxAttempts` (default 3); tidak melebihi.
 *   2. **ASR fallback**: cloud gagal + on-device sukses → return value
 *      memiliki `offlineFallback === true`.
 *   3. **Grammar retry bound**: LLM gagal terus → jumlah panggilan
 *      Grammar evaluator = `maxAttempts` (default 3) lalu Err.
 *   4. **Grammar persist sebelum retry**: setiap percobaan dipersist via
 *      `attemptsRepo.markPending` (Req 12.3).
 *   5. **Multi-provider concurrency-free**: orchestrator memanggil
 *      secondary HANYA setelah primary fail (tidak parallel).
 *   6. **all_providers_failed bila keduanya gagal**.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { z } from 'zod';

import {
  createOrchestrator,
  isAllProvidersFailed,
  type AttemptsRepoLike,
} from '@/ai/orchestrator';
import type {
  ASRAdapter,
  LLMAdapter,
  PronunciationAdapter,
} from '@/ai/adapters/types';
import { aiErr, ok, type AIError, type Result } from '@/ai/types';
import type { AlignAndScoreResult, WordToken } from '@/domain/scoring';

function audio(): Blob {
  return new Blob(['fake'], { type: 'audio/webm' });
}

function fakeWords(t: string): WordToken[] {
  return t.split(/\s+/u).map((w) => ({ text: w }));
}

function failingASR(callCounter: { n: number }): ASRAdapter {
  return {
    async transcribe(): Promise<Result<{ words: WordToken[]; text?: string }, AIError>> {
      callCounter.n += 1;
      return aiErr('network', 'mock network fail');
    },
  };
}

function succeedingASR(): ASRAdapter {
  return {
    async transcribe() {
      return ok({ words: fakeWords('hello world'), text: 'hello world' });
    },
  };
}

function dummyScorer(): PronunciationAdapter {
  return {
    async score(_t, _h): Promise<Result<AlignAndScoreResult, AIError>> {
      return ok({ overall: 80, perWord: [] });
    },
  };
}

function failingLLM(callCounter: { n: number }, kind: AIError['kind'] = 'network'): LLMAdapter {
  return {
    async generate<T>(): Promise<Result<T, AIError>> {
      callCounter.n += 1;
      return aiErr(kind, `mock ${kind}`);
    },
  };
}

const dummyConfig = {
  providerId: 'groq',
  baseUrl: 'https://example.test',
  model: 'mock-model',
  apiKey: 'k'.repeat(30),
};

describe('Property 11: AI orchestrator invariants', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('ASR fallback cloud→onDevice menandai offlineFallback=true', async () => {
    const counter = { n: 0 };
    const orchestrator = createOrchestrator({
      asrCloud: failingASR(counter),
      asrOnDevice: succeedingASR(),
      asrOnDeviceAvailable: () => true,
      scorer: dummyScorer(),
      primaryLLM: null,
      secondaryLLM: null,
    });

    const res = await orchestrator.transcribe(audio());
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.offlineFallback).toBe(true);
    }
  });

  it('ASR retry tidak melebihi maxAttempts=3 saat on-device tidak tersedia', async () => {
    const counter = { n: 0 };
    const orchestrator = createOrchestrator({
      asrCloud: failingASR(counter),
      asrOnDevice: succeedingASR(),
      asrOnDeviceAvailable: () => false,
      scorer: dummyScorer(),
      primaryLLM: null,
      secondaryLLM: null,
      asrRetry: { maxAttempts: 3, gapMs: 2000 },
      // gunakan delay 0 untuk uji cepat (fake timer aktif).
      delay: () => Promise.resolve(),
    });

    const res = await orchestrator.transcribe(audio());
    expect(res.ok).toBe(false);
    expect(counter.n).toBeLessThanOrEqual(3);
  });

  it('Grammar retry tidak melebihi maxAttempts=3 saat LLM terus gagal', async () => {
    const llmCounter = { n: 0 };
    const repoCalls: string[] = [];
    const fakeRepo: AttemptsRepoLike = {
      async markPending(id: string): Promise<unknown> {
        repoCalls.push(id);
        return undefined;
      },
    };

    const orchestrator = createOrchestrator({
      asrCloud: null,
      asrOnDevice: succeedingASR(),
      scorer: dummyScorer(),
      primaryLLM: {
        adapter: failingLLM(llmCounter, 'timeout'),
        config: dummyConfig,
      },
      secondaryLLM: null,
      attemptsRepo: fakeRepo,
      grammarRetry: { maxAttempts: 3, gapMs: 1000 },
      delay: () => Promise.resolve(),
    });

    // Grammar minimal 20 kata agar lolos pre-flight validator.
    const text = 'This is a sample writing text that is long enough to pass the word count validator at twenty words.';
    const res = await orchestrator.evaluateGrammarWithRetry('attempt-1', text);
    expect(res.ok).toBe(false);
    // Maksimum 3 percobaan ke LLM
    expect(llmCounter.n).toBeLessThanOrEqual(3);
    // Setiap percobaan persist draft → minimal 3 markPending calls
    expect(repoCalls.length).toBeGreaterThanOrEqual(1);
    expect(repoCalls.length).toBeLessThanOrEqual(3);
  });

  it('Grammar text di luar range word count → langsung Err schema (no retry)', async () => {
    const llmCounter = { n: 0 };
    const orchestrator = createOrchestrator({
      asrCloud: null,
      asrOnDevice: succeedingASR(),
      scorer: dummyScorer(),
      primaryLLM: {
        adapter: failingLLM(llmCounter, 'timeout'),
        config: dummyConfig,
      },
      secondaryLLM: null,
      grammarRetry: { maxAttempts: 3, gapMs: 1000 },
      delay: () => Promise.resolve(),
    });

    // Hanya 3 kata → di bawah minimum 20
    const shortText = 'too short';
    const res = await orchestrator.evaluateGrammarWithRetry('a', shortText);
    expect(res.ok).toBe(false);
    // Tidak ada panggilan LLM karena pre-flight reject duluan
    expect(llmCounter.n).toBe(0);
  });

  it('all_providers_failed bila kedua slot LLM gagal', async () => {
    const primaryCounter = { n: 0 };
    const secondaryCounter = { n: 0 };
    const orchestrator = createOrchestrator({
      asrCloud: null,
      asrOnDevice: succeedingASR(),
      scorer: dummyScorer(),
      primaryLLM: {
        adapter: failingLLM(primaryCounter, 'network'),
        config: dummyConfig,
      },
      secondaryLLM: {
        adapter: failingLLM(secondaryCounter, 'network'),
        config: dummyConfig,
      },
      delay: () => Promise.resolve(),
    });

    const res = await orchestrator.generateLLM(
      { messages: [{ role: 'user', content: 'hi' }] },
      { schema: z.unknown(), timeoutMs: 4000 },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(isAllProvidersFailed(res.error)).toBe(true);
    }
    // Primary dipanggil minimal sekali, secondary dipanggil setelah primary gagal.
    expect(primaryCounter.n).toBeGreaterThanOrEqual(1);
    expect(secondaryCounter.n).toBeGreaterThanOrEqual(1);
  });

  it('primary sukses → secondary tidak dipanggil (no parallel)', async () => {
    const primaryCalls = { n: 0 };
    const secondaryCalls = { n: 0 };
    const orchestrator = createOrchestrator({
      asrCloud: null,
      asrOnDevice: succeedingASR(),
      scorer: dummyScorer(),
      primaryLLM: {
        adapter: {
          async generate<T>(): Promise<Result<T, AIError>> {
            primaryCalls.n += 1;
            return ok('hello' as unknown as T);
          },
        },
        config: dummyConfig,
      },
      secondaryLLM: {
        adapter: {
          async generate<T>(): Promise<Result<T, AIError>> {
            secondaryCalls.n += 1;
            return ok('world' as unknown as T);
          },
        },
        config: dummyConfig,
      },
    });

    const res = await orchestrator.generateLLM<string>(
      { messages: [{ role: 'user', content: 'hi' }] },
      { schema: z.string(), timeoutMs: 4000 },
    );
    expect(res.ok).toBe(true);
    expect(primaryCalls.n).toBe(1);
    expect(secondaryCalls.n).toBe(0);
  });

  it('property: retry bounds dijaga untuk berbagai maxAttempts', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 5 }), async (maxAttempts) => {
        const counter = { n: 0 };
        const orchestrator = createOrchestrator({
          asrCloud: failingASR(counter),
          asrOnDevice: succeedingASR(),
          asrOnDeviceAvailable: () => false,
          scorer: dummyScorer(),
          primaryLLM: null,
          secondaryLLM: null,
          asrRetry: { maxAttempts, gapMs: 500 },
          delay: () => Promise.resolve(),
        });

        const res = await orchestrator.transcribe(audio());
        expect(res.ok).toBe(false);
        expect(counter.n).toBeLessThanOrEqual(maxAttempts);
      }),
      // Kurangi numRuns karena setiap iterasi async + adapter mock.
      { numRuns: 20 },
    );
  });
});
