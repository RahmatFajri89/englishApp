/**
 * Feature: personalized-english-learning-app, Property 18: Multi-provider LLM fallback invariants
 *
 * **Validates: Requirements 14.5, 14.6, 12.3**
 *
 * Sumber kebenaran:
 *   - design.md > Property 18 (lima invariants)
 *   - design.md > 4.6 (Multi-Provider Fallback Strategy)
 *   - tasks.md > 10.13
 *
 * Lima invariants yang diuji terhadap `createOrchestrator` (`src/ai/orchestrator.ts`):
 *
 *   1. **Transient failover ≤ 2000 ms** — bila `primaryOutcome ∈
 *      {timeout, 5xx, 429, network, schema_invalid}` dan `secondary`
 *      terkonfigurasi, orchestrator menginvokasi secondary dalam
 *      ≤ 2000 ms setelah primary failure terdeteksi (di luar latensi
 *      panggilan primary). Karena orchestrator tidak menambahkan
 *      delay buatan antar slot, kami memvalidasi gap pada jam virtual
 *      (`now()`) sekaligus pada wall-clock untuk sanity.
 *   2. **Auth permanent skip per session** — sekali primary mengembalikan
 *      `auth` (401/403), seluruh panggilan LLM berikut dalam instance
 *      yang sama melompati primary; flag `primaryAuthFailed` bertahan.
 *   3. **No concurrency** — untuk satu panggilan logis, jumlah panggilan
 *      provider yang aktif bersamaan ≤ 1; tidak ada panggilan paralel
 *      ke primary dan secondary (mencegah double-charge / double-quota).
 *   4. **Both fail return Err** — bila kedua slot gagal,
 *      `isAllProvidersFailed(err)` benar dan kedua detail error hadir.
 *   5. **Rate-limit cooldown 60 s** — setelah primary `429`, panggilan
 *      dalam jendela 60 s dirutekan ke secondary terlebih dulu;
 *      setelah jendela berakhir, primary kembali ke posisi pertama.
 *
 * Strategi mocking:
 *   - Adapter `LLMAdapter` direkam (FIFO outcome queue) dan dipasangkan
 *     ke counter konkurensi bersama untuk invariant 3.
 *   - Timer dijinjeksi via `now`/`delay` opsi `OrchestratorConfig`
 *     (jam virtual) sehingga semua invariant deterministik tanpa
 *     `vi.useFakeTimers()`.
 *   - `fc.constantFrom` di atas enum outcome (`ok`, `timeout`, `5xx`,
 *     `429`, `auth`, `network`, `schema_invalid`) memenuhi quantifier
 *     "for any" pada Property 18.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  createOrchestrator,
  isAllProvidersFailed,
  type LLMOrchestrationError,
  type OrchestratorConfig,
} from '@/ai/orchestrator';
import type {
  ASRAdapter,
  ChatPrompt,
  LLMAdapter,
  LLMProviderRuntimeConfig,
  PronunciationAdapter,
} from '@/ai/adapters/types';
import { aiErr, ok, type AIError, type Result } from '@/ai/types';

import { runProp } from './_arbitraries';

/* ------------------------------------------------------------------ */
/* Outcome enum (selaras design.md Property 18)                         */
/* ------------------------------------------------------------------ */

const ALL_OUTCOMES = [
  'ok',
  'timeout',
  '5xx',
  '429',
  'auth',
  'network',
  'schema_invalid',
] as const;
type Outcome = (typeof ALL_OUTCOMES)[number];

/** Outcome yang men-trigger failover transient (Property 18 inv. 1). */
const TRANSIENT_OUTCOMES = [
  'timeout',
  '5xx',
  '429',
  'network',
  'schema_invalid',
] as const satisfies readonly Outcome[];

/** Outcome non-`ok` apa pun (Property 18 inv. 4). */
const NON_OK_OUTCOMES = [
  'timeout',
  '5xx',
  '429',
  'auth',
  'network',
  'schema_invalid',
] as const satisfies readonly Outcome[];

/**
 * Petakan outcome design.md ke `AIError` adapter. `5xx` dipetakan ke
 * `network` (kelas server-error transient, sesuai mapping
 * `openAiCompatBase.ts`); `429` ke `quota`; `schema_invalid` ke
 * `schema` (Zod parse failure).
 */
function outcomeToResult(o: Outcome, value = 'reply-ok'): Result<string, AIError> {
  switch (o) {
    case 'ok':
      return ok(value);
    case 'timeout':
      return aiErr('timeout', 'request timeout');
    case '5xx':
      return aiErr('network', 'http 503 server error');
    case '429':
      return aiErr('quota', 'http 429 rate limited');
    case 'auth':
      return aiErr('auth', 'http 401 unauthorized');
    case 'network':
      return aiErr('network', 'connection reset');
    case 'schema_invalid':
      return aiErr('schema', 'zod parse failed');
  }
}

/* ------------------------------------------------------------------ */
/* Stub dependencies non-LLM yang dibutuhkan OrchestratorConfig         */
/* ------------------------------------------------------------------ */

const stubASR: ASRAdapter = {
  async transcribe() {
    return aiErr('unknown', 'asr unused in property 18');
  },
};
const stubScorer: PronunciationAdapter = {
  async score() {
    return aiErr('unknown', 'scorer unused in property 18');
  },
};

const cfgPrimary: LLMProviderRuntimeConfig = {
  providerId: 'groq',
  baseUrl: 'https://api.groq.com/openai/v1',
  model: 'llama-3.3-70b-versatile',
  apiKey: 'gsk-test',
};
const cfgSecondary: LLMProviderRuntimeConfig = {
  providerId: 'gemini',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  model: 'gemini-2.0-flash',
  apiKey: 'gemini-test',
};

const promptText: ChatPrompt = {
  messages: [{ role: 'user', content: 'hello' }],
  responseFormat: 'text',
};
const stringSchema = z.string();

/* ------------------------------------------------------------------ */
/* Recorder LLM adapter                                                 */
/* ------------------------------------------------------------------ */

interface SharedConcurrency {
  active: number;
  max: number;
}

interface RecLLM {
  adapter: LLMAdapter;
  /** Stempel `now()` saat tiap panggilan dimulai (1 entri per call). */
  startTimes: number[];
  /** Stempel `now()` saat tiap panggilan selesai (1 entri per call). */
  endTimes: number[];
  /** Concurrency lokal maksimum yang pernah teramati di adapter ini. */
  maxLocalActive(): number;
  /** Tambahkan outcome ke FIFO queue. */
  enqueue(rs: readonly Outcome[]): void;
}

function createRecLLM(
  nowRef: { value: number },
  shared: SharedConcurrency,
): RecLLM {
  const queue: Outcome[] = [];
  const startTimes: number[] = [];
  const endTimes: number[] = [];
  let localActive = 0;
  let localMax = 0;

  const adapter: LLMAdapter = {
    async generate<T>(): Promise<Result<T, AIError>> {
      startTimes.push(nowRef.value);
      localActive++;
      shared.active++;
      shared.max = Math.max(shared.max, shared.active);
      localMax = Math.max(localMax, localActive);

      // Yield satu microtask agar probe konkurensi efektif: bila
      // orchestrator menjalankan slot lain secara paralel, counter
      // `shared.active` akan tertangkap sebelum kita mengurangi balik.
      await Promise.resolve();

      const outcome = queue.shift() ?? 'ok';
      const res = outcomeToResult(outcome);

      localActive--;
      shared.active--;
      endTimes.push(nowRef.value);
      return res as Result<T, AIError>;
    },
  };

  return {
    adapter,
    startTimes,
    endTimes,
    maxLocalActive: () => localMax,
    enqueue(rs) {
      queue.push(...rs);
    },
  };
}

/* ------------------------------------------------------------------ */
/* Setup factory                                                        */
/* ------------------------------------------------------------------ */

interface Setup {
  orch: ReturnType<typeof createOrchestrator>;
  primary: RecLLM;
  secondary: RecLLM;
  nowRef: { value: number };
  shared: SharedConcurrency;
}

function buildSetup(overrides: Partial<OrchestratorConfig> = {}): Setup {
  const nowRef = { value: 1_000_000 };
  const shared: SharedConcurrency = { active: 0, max: 0 };
  const primary = createRecLLM(nowRef, shared);
  const secondary = createRecLLM(nowRef, shared);
  const cfg: OrchestratorConfig = {
    asrCloud: null,
    asrOnDevice: stubASR,
    scorer: stubScorer,
    primaryLLM: { adapter: primary.adapter, config: cfgPrimary },
    secondaryLLM: { adapter: secondary.adapter, config: cfgSecondary },
    now: () => nowRef.value,
    // Delay no-op: orchestrator tidak boleh memerlukan wall-clock untuk
    // melewati gap antar slot (Property 18 inv. 1).
    delay: async () => undefined,
    ...overrides,
  };
  return { orch: createOrchestrator(cfg), primary, secondary, nowRef, shared };
}

/* ------------------------------------------------------------------ */
/* Generators                                                           */
/* ------------------------------------------------------------------ */

const arbAnyOutcome: fc.Arbitrary<Outcome> = fc.constantFrom(...ALL_OUTCOMES);
const arbTransientOutcome: fc.Arbitrary<Outcome> = fc.constantFrom(
  ...TRANSIENT_OUTCOMES,
);
const arbNonOkOutcome: fc.Arbitrary<Outcome> = fc.constantFrom(
  ...NON_OK_OUTCOMES,
);

/* ------------------------------------------------------------------ */
/* Properties                                                           */
/* ------------------------------------------------------------------ */

describe('Property 18: Multi-provider LLM fallback invariants', () => {
  /* ---------------------------------------------------------------- */
  /* Invariant 1 — transient failover ≤ 2000 ms                        */
  /* ---------------------------------------------------------------- */
  it('Invariant 1 — secondary diinvokasi ≤ 2000 ms setelah primary failure transient', async () => {
    await runProp(
      fc.asyncProperty(arbTransientOutcome, async (primaryOutcome) => {
        const { orch, primary, secondary } = buildSetup();
        primary.enqueue([primaryOutcome]);
        secondary.enqueue(['ok']);

        const realStart = Date.now();
        const res = await orch.generateLLM<string>(promptText, {
          schema: stringSchema,
          timeoutMs: 5_000,
        });
        const realElapsed = Date.now() - realStart;

        // Primary dipanggil tepat 1×, lalu secondary dipanggil 1×.
        expect(primary.startTimes).toHaveLength(1);
        expect(secondary.startTimes).toHaveLength(1);

        // Gap pada jam virtual: orchestrator tidak menambahkan delay
        // buatan antara slot, sehingga `endTimes[0]` primary ==
        // `startTimes[0]` secondary (gap = 0 ms ≤ 2000 ms).
        const primaryEnd = primary.endTimes[0]!;
        const secondaryStart = secondary.startTimes[0]!;
        const virtualGap = secondaryStart - primaryEnd;
        expect(virtualGap).toBeGreaterThanOrEqual(0);
        expect(virtualGap).toBeLessThanOrEqual(2_000);

        // Sanity wall-clock: total panggilan logis selesai < 2 s.
        expect(realElapsed).toBeLessThan(2_000);

        // Secondary OK ⇒ panggilan logis sukses (termasuk pada outcome
        // 429 yang memicu cooldown — cooldown diperiksa di Inv. 5).
        expect(res.ok).toBe(true);
      }),
      30,
    );
  });

  /* ---------------------------------------------------------------- */
  /* Invariant 2 — auth permanent skip per session                     */
  /* ---------------------------------------------------------------- */
  it('Invariant 2 — setelah primary auth, panggilan berikutnya melompati primary', async () => {
    await runProp(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 8 }),
        async (followUpCount) => {
          const { orch, primary, secondary } = buildSetup();

          // Panggilan #1: primary `auth` (401/403), secondary `ok`.
          primary.enqueue(['auth']);
          secondary.enqueue(['ok']);
          const r1 = await orch.generateLLM<string>(promptText, {
            schema: stringSchema,
            timeoutMs: 5_000,
          });
          expect(r1.ok).toBe(true);
          expect(primary.startTimes).toHaveLength(1);
          expect(secondary.startTimes).toHaveLength(1);
          expect(orch.getHealth().primary.permanentlySkipped).toBe(true);

          // N panggilan berikutnya (variabel via fast-check): secondary
          // `ok`, primary HARUS tetap di-skip.
          for (let i = 0; i < followUpCount; i++) {
            secondary.enqueue(['ok']);
            const rN = await orch.generateLLM<string>(promptText, {
              schema: stringSchema,
              timeoutMs: 5_000,
            });
            expect(rN.ok).toBe(true);
          }
          expect(primary.startTimes).toHaveLength(1); // tidak bertambah
          expect(secondary.startTimes).toHaveLength(1 + followUpCount);
        },
      ),
      30,
    );
  });

  /* ---------------------------------------------------------------- */
  /* Invariant 3 — no concurrency                                       */
  /* ---------------------------------------------------------------- */
  it('Invariant 3 — primary dan secondary tidak diinvokasi paralel', async () => {
    await runProp(
      fc.asyncProperty(
        arbAnyOutcome,
        arbAnyOutcome,
        async (primaryOutcome, secondaryOutcome) => {
          const { orch, primary, secondary, shared } = buildSetup();
          primary.enqueue([primaryOutcome]);
          secondary.enqueue([secondaryOutcome]);

          await orch.generateLLM<string>(promptText, {
            schema: stringSchema,
            timeoutMs: 5_000,
          });

          // Concurrency global lintas-slot ≤ 1 selama panggilan logis.
          expect(shared.max).toBeLessThanOrEqual(1);
          // Per-slot concurrency ≤ 1 (no parallel calls dalam 1 slot).
          expect(primary.maxLocalActive()).toBeLessThanOrEqual(1);
          expect(secondary.maxLocalActive()).toBeLessThanOrEqual(1);
        },
      ),
      40,
    );
  });

  /* ---------------------------------------------------------------- */
  /* Invariant 4 — both fail returns Err(all_providers_failed)          */
  /* ---------------------------------------------------------------- */
  it('Invariant 4 — kedua slot gagal ⇒ Err({ reason: all_providers_failed, primary, secondary })', async () => {
    await runProp(
      fc.asyncProperty(
        arbNonOkOutcome,
        arbNonOkOutcome,
        async (primaryOutcome, secondaryOutcome) => {
          const { orch, primary, secondary } = buildSetup();
          primary.enqueue([primaryOutcome]);
          secondary.enqueue([secondaryOutcome]);

          const res = await orch.generateLLM<string>(promptText, {
            schema: stringSchema,
            timeoutMs: 5_000,
          });

          expect(res.ok).toBe(false);
          if (res.ok) return;
          const e: LLMOrchestrationError = res.error;
          expect(isAllProvidersFailed(e)).toBe(true);
          if (!isAllProvidersFailed(e)) return;
          // Detail error untuk kedua slot wajib hadir & bermakna.
          expect(e.primary).not.toBeNull();
          expect(e.secondary).not.toBeNull();
          expect(typeof e.primary?.kind).toBe('string');
          expect(typeof e.secondary?.kind).toBe('string');
          expect(typeof e.primary?.message).toBe('string');
          expect(typeof e.secondary?.message).toBe('string');
        },
      ),
      40,
    );
  });

  /* ---------------------------------------------------------------- */
  /* Invariant 5 — 429 cooldown 60 s                                    */
  /* ---------------------------------------------------------------- */
  it('Invariant 5 — primary 429 ⇒ secondary first dalam 60 s; primary kembali setelah cooldown', async () => {
    await runProp(
      fc.asyncProperty(
        // Banyaknya panggilan dalam jendela cooldown.
        fc.integer({ min: 1, max: 6 }),
        // Gap antar panggilan dalam ms; nilai dipotong agar total ≤ 50 s.
        fc.array(fc.integer({ min: 100, max: 5_000 }), {
          minLength: 1,
          maxLength: 6,
        }),
        async (n, gaps) => {
          const { orch, primary, secondary, nowRef } = buildSetup();
          const startNow = nowRef.value;

          // Trigger awal: primary `429`, secondary `ok` ⇒ cooldown aktif.
          primary.enqueue(['429']);
          secondary.enqueue(['ok']);
          const r1 = await orch.generateLLM<string>(promptText, {
            schema: stringSchema,
            timeoutMs: 5_000,
          });
          expect(r1.ok).toBe(true);
          const baselinePrimary = primary.startTimes.length; // = 1
          const baselineSecondary = secondary.startTimes.length; // = 1
          expect(orch.getHealth().primary.cooldownUntil).toBe(
            startNow + 60_000,
          );

          // Lakukan n panggilan dalam jendela cooldown (≤ 50 s elapsed).
          let elapsed = 0;
          for (let i = 0; i < n; i++) {
            const requested = gaps[i % gaps.length] ?? 1_000;
            const remaining = 50_000 - elapsed;
            if (remaining <= 0) break;
            const step = Math.max(1, Math.min(requested, remaining));
            nowRef.value += step;
            elapsed += step;
            secondary.enqueue(['ok']);
            const r = await orch.generateLLM<string>(promptText, {
              schema: stringSchema,
              timeoutMs: 5_000,
            });
            expect(r.ok).toBe(true);
          }
          // Primary tidak boleh dipanggil lagi selama cooldown
          // (secondary first + secondary `ok` ⇒ short-circuit).
          expect(primary.startTimes.length).toBe(baselinePrimary);
          expect(secondary.startTimes.length).toBeGreaterThanOrEqual(
            baselineSecondary,
          );

          // Lewati cooldown: total dari `startNow` > 60 000 ms.
          const advanceToExit = 60_001 - elapsed;
          nowRef.value += advanceToExit;
          expect(nowRef.value).toBeGreaterThan(startNow + 60_000);

          // Setelah cooldown: primary kembali ke posisi pertama.
          primary.enqueue(['ok']);
          const rPost = await orch.generateLLM<string>(promptText, {
            schema: stringSchema,
            timeoutMs: 5_000,
          });
          expect(rPost.ok).toBe(true);
          expect(primary.startTimes.length).toBe(baselinePrimary + 1);
        },
      ),
      20,
    );
  });
});
