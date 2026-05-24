/**
 * Unit tests untuk AI Orchestrator (tasks.md > 10.11).
 *
 * Validates Requirements 3.7, 12.1, 12.2, 12.3, 12.6, 14.5, 14.6.
 *
 * Cakupan:
 *   - ASR fallback cloud→onDevice + flag `offlineFallback=true`.
 *   - ASR retry policy (Req 12.2): cloud gagal, onDevice tidak tersedia.
 *   - Komposisi `transcribeAndScore` + scorer-failed → `pronunciationOverall=null`.
 *   - LLM multi-provider failover primary→secondary (transient + auth).
 *   - 429 cooldown 60 detik → routing secondary first selama jendela.
 *   - Permanent skip `primaryAuthFailed` per session.
 *   - `all_providers_failed` saat keduanya gagal.
 *   - `pingProvider` mereset health pada `ok` dan menandai
 *     `permanentlySkipped` pada auth fail.
 *   - Grammar retry 3× jeda ≥30 s + persist via attemptsRepo.markPending.
 *
 * Uses fake timers (`vi.useFakeTimers`) untuk memvalidasi gap minimum
 * tanpa benar-benar menunggu wall-clock.
 */

import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  createOrchestrator,
  isAllProvidersFailed,
  type AttemptsRepoLike,
  type Orchestrator,
  type OrchestratorConfig,
} from './orchestrator';
import type {
  ASRAdapter,
  ASRTranscribeOptions,
  ASRTranscriptionPayload,
  ChatPrompt,
  LLMAdapter,
  LLMGenerateOptions,
  LLMProviderRuntimeConfig,
  PronunciationAdapter,
  ScoreOptions,
} from '@/ai/adapters/types';
import { aiErr, ok, type AIError, type Result } from '@/ai/types';
import type { AlignAndScoreResult, WordToken } from '@/domain/scoring';

/* ------------------------------------------------------------------ */
/* Mock factories                                                      */
/* ------------------------------------------------------------------ */

function audio(): Blob {
  return new Blob(['fake-audio'], { type: 'audio/webm' });
}

function fakeWords(text: string): WordToken[] {
  return text.split(/\s+/u).map((t) => ({ text: t }));
}

interface FakeASRController {
  adapter: ASRAdapter;
  /** Atur respons untuk panggilan berikutnya. */
  setResponses(
    responses: Array<Result<ASRTranscriptionPayload, AIError>>,
  ): void;
  calls: ASRTranscribeOptions[];
}

function createFakeASR(
  initial: Array<Result<ASRTranscriptionPayload, AIError>> = [],
): FakeASRController {
  let queue = [...initial];
  const calls: ASRTranscribeOptions[] = [];
  const adapter: ASRAdapter = {
    async transcribe(_audio, opts) {
      calls.push(opts);
      const next = queue.shift();
      if (!next) return aiErr('unknown', 'queue empty');
      return next;
    },
  };
  return {
    adapter,
    setResponses(responses) {
      queue = [...responses];
    },
    calls,
  };
}

interface FakeLLMController {
  adapter: LLMAdapter;
  setResponses(responses: Array<Result<unknown, AIError>>): void;
  calls: { prompt: ChatPrompt; opts: LLMGenerateOptions<unknown> }[];
}

function createFakeLLM(
  initial: Array<Result<unknown, AIError>> = [],
): FakeLLMController {
  let queue = [...initial];
  const calls: { prompt: ChatPrompt; opts: LLMGenerateOptions<unknown> }[] = [];
  const adapter: LLMAdapter = {
    async generate<T>(
      prompt: ChatPrompt,
      opts: LLMGenerateOptions<T>,
    ): Promise<Result<T, AIError>> {
      calls.push({ prompt, opts: opts as LLMGenerateOptions<unknown> });
      const next = queue.shift();
      if (!next) return aiErr('unknown', 'llm queue empty');
      if (!next.ok) return next;
      return ok(next.value as T);
    },
  };
  return {
    adapter,
    setResponses(responses) {
      queue = [...responses];
    },
    calls,
  };
}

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

/** Buat scorer fake yang mengembalikan hasil tetap. */
function createFakeScorer(
  responses: Array<Result<AlignAndScoreResult, AIError>> = [],
): {
  adapter: PronunciationAdapter;
  calls: { target: string; opts?: ScoreOptions }[];
  setResponses: (rs: Array<Result<AlignAndScoreResult, AIError>>) => void;
} {
  let queue = [...responses];
  const calls: { target: string; opts?: ScoreOptions }[] = [];
  const adapter: PronunciationAdapter = {
    async score(target, _hyp, opts) {
      calls.push({ target, ...(opts ? { opts } : {}) });
      const next = queue.shift();
      if (!next) return aiErr('unknown', 'scorer queue empty');
      return next;
    },
  };
  return {
    adapter,
    calls,
    setResponses(rs) {
      queue = [...rs];
    },
  };
}

function buildOrchestrator(overrides: Partial<OrchestratorConfig> = {}): {
  orch: Orchestrator;
  cloud: FakeASRController;
  onDev: FakeASRController;
  primary: FakeLLMController;
  secondary: FakeLLMController;
  scorer: ReturnType<typeof createFakeScorer>;
  delaySpy: ReturnType<typeof vi.fn>;
  nowRef: { value: number };
} {
  const cloud = createFakeASR();
  const onDev = createFakeASR();
  const primary = createFakeLLM();
  const secondary = createFakeLLM();
  const scorer = createFakeScorer();
  const nowRef = { value: 1_000_000 };
  const delaySpy = vi.fn(async (_ms: number) => undefined);

  const cfg: OrchestratorConfig = {
    asrCloud: cloud.adapter,
    asrOnDevice: onDev.adapter,
    scorer: scorer.adapter,
    primaryLLM: { adapter: primary.adapter, config: cfgPrimary },
    secondaryLLM: { adapter: secondary.adapter, config: cfgSecondary },
    now: () => nowRef.value,
    delay: delaySpy,
    ...overrides,
  };
  return {
    orch: createOrchestrator(cfg),
    cloud,
    onDev,
    primary,
    secondary,
    scorer,
    delaySpy,
    nowRef,
  };
}

/* ------------------------------------------------------------------ */
/* ASR                                                                 */
/* ------------------------------------------------------------------ */

describe('Orchestrator.transcribe (ASR fallback)', () => {
  it('cloud sukses → kembalikan words tanpa offlineFallback', async () => {
    const { orch, cloud, onDev } = buildOrchestrator();
    cloud.setResponses([ok({ words: fakeWords('hello world'), text: 'hello world' })]);

    const res = await orch.transcribe(audio());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.words).toHaveLength(2);
    expect(res.value.text).toBe('hello world');
    expect(res.value.offlineFallback).toBeUndefined();
    expect(onDev.calls).toHaveLength(0);
  });

  it('cloud gagal + onDevice tersedia → fallback dengan offlineFallback=true (Req 12.1)', async () => {
    const { orch, cloud, onDev } = buildOrchestrator();
    cloud.setResponses([aiErr('timeout', 'cloud timeout')]);
    onDev.setResponses([ok({ words: fakeWords('hello'), text: 'hello' })]);

    const res = await orch.transcribe(audio());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.offlineFallback).toBe(true);
    expect(res.value.text).toBe('hello');
    expect(onDev.calls).toHaveLength(1);
    expect(onDev.calls[0]!.timeoutMs).toBe(15_000);
  });

  it('cloud timeout + onDevice tidak tersedia → retry hingga 3× dengan jeda 2 s (Req 12.2)', async () => {
    const { orch, cloud, delaySpy } = buildOrchestrator({
      asrOnDeviceAvailable: () => false,
    });
    cloud.setResponses([
      aiErr('timeout', 't1'),
      aiErr('timeout', 't2'),
      aiErr('timeout', 't3'),
    ]);

    const res = await orch.transcribe(audio());
    expect(res.ok).toBe(false);
    expect(cloud.calls).toHaveLength(3);
    expect(delaySpy).toHaveBeenCalledTimes(2); // jeda antar retry
    expect(delaySpy.mock.calls.every((c) => c[0] === 2_000)).toBe(true);
  });

  it('asrCloud null → langsung onDevice tanpa offlineFallback', async () => {
    const onDev = createFakeASR([ok({ words: fakeWords('a b c') })]);
    const orch = createOrchestrator({
      asrCloud: null,
      asrOnDevice: onDev.adapter,
      scorer: createFakeScorer().adapter,
      primaryLLM: null,
      secondaryLLM: null,
    });
    const res = await orch.transcribe(audio());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.offlineFallback).toBeUndefined();
    expect(res.value.words).toHaveLength(3);
  });
});

describe('Orchestrator.transcribeAndScore', () => {
  it('komposisi sukses → mengembalikan overall + perWord', async () => {
    const { orch, cloud, scorer } = buildOrchestrator();
    cloud.setResponses([ok({ words: fakeWords('hello world') })]);
    scorer.setResponses([
      ok({
        overall: 88,
        perWord: [
          { word: 'hello', score: 90, mispronounced: false },
          { word: 'world', score: 86, mispronounced: false },
        ],
      }),
    ]);

    const res = await orch.transcribeAndScore(audio(), 'hello world');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.pronunciationOverall).toBe(88);
    expect(res.value.perWord).toHaveLength(2);
    expect(res.value.scorerUnavailable).toBeUndefined();
  });

  it('scorer gagal → pronunciationOverall=null + scorerUnavailable=true (Req 12.6)', async () => {
    const { orch, cloud, scorer } = buildOrchestrator();
    cloud.setResponses([ok({ words: fakeWords('hello') })]);
    scorer.setResponses([aiErr('timeout', 'scorer_failed')]);

    const res = await orch.transcribeAndScore(audio(), 'hello');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.pronunciationOverall).toBeNull();
    expect(res.value.perWord).toEqual([]);
    expect(res.value.scorerUnavailable).toBe(true);
    // Transkripsi tetap hadir.
    expect(res.value.words).toHaveLength(1);
  });

  it('preserve offlineFallback=true bila ASR fallback ke onDevice', async () => {
    const { orch, cloud, onDev, scorer } = buildOrchestrator();
    cloud.setResponses([aiErr('network', 'down')]);
    onDev.setResponses([ok({ words: fakeWords('hi') })]);
    scorer.setResponses([
      ok({ overall: 70, perWord: [{ word: 'hi', score: 70, mispronounced: false }] }),
    ]);

    const res = await orch.transcribeAndScore(audio(), 'hi');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.offlineFallback).toBe(true);
    expect(res.value.pronunciationOverall).toBe(70);
  });
});

/* ------------------------------------------------------------------ */
/* LLM                                                                 */
/* ------------------------------------------------------------------ */

const stringSchema = z.string();

function chatPrompt(text = 'hello'): ChatPrompt {
  return {
    messages: [{ role: 'user', content: text }],
    responseFormat: 'text',
  };
}

describe('Orchestrator.generateLLM (multi-provider routing)', () => {
  it('primary sukses → tidak panggil secondary', async () => {
    const { orch, primary, secondary } = buildOrchestrator();
    primary.setResponses([ok('hi from groq')]);
    const res = await orch.generateLLM<string>(chatPrompt(), {
      schema: stringSchema,
      timeoutMs: 5_000,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toBe('hi from groq');
    expect(secondary.calls).toHaveLength(0);
  });

  it('primary timeout → failover ke secondary (Property 18 invariant 1)', async () => {
    const { orch, primary, secondary } = buildOrchestrator();
    primary.setResponses([aiErr('timeout', 'primary timeout')]);
    secondary.setResponses([ok('fallback ok')]);
    const res = await orch.generateLLM<string>(chatPrompt(), {
      schema: stringSchema,
      timeoutMs: 5_000,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toBe('fallback ok');
    expect(primary.calls).toHaveLength(1);
    expect(secondary.calls).toHaveLength(1);
  });

  it('primary 429 → cooldown 60 s, panggilan berikut routing secondary first (Property 18 invariant 5)', async () => {
    const ctx = buildOrchestrator();
    ctx.primary.setResponses([aiErr('quota', 'rate limit')]);
    ctx.secondary.setResponses([ok('ok-1'), ok('ok-2')]);

    // Panggilan 1: primary gagal 429 → routes ke secondary; cooldown
    // dipasang.
    const r1 = await ctx.orch.generateLLM<string>(chatPrompt(), {
      schema: stringSchema,
      timeoutMs: 5_000,
    });
    expect(r1.ok).toBe(true);
    expect(ctx.primary.calls).toHaveLength(1);
    expect(ctx.secondary.calls).toHaveLength(1);

    // Panggilan 2 dalam jendela cooldown (now belum bertambah):
    // urutan harus secondary first. Primary tidak diuji ulang karena
    // secondary sukses dan kita break loop.
    const r2 = await ctx.orch.generateLLM<string>(chatPrompt(), {
      schema: stringSchema,
      timeoutMs: 5_000,
    });
    expect(r2.ok).toBe(true);
    // Primary tidak boleh dipanggil ulang dalam cooldown ini.
    expect(ctx.primary.calls).toHaveLength(1);
    expect(ctx.secondary.calls).toHaveLength(2);

    // Setelah cooldown lewat, primary kembali ke posisi pertama.
    ctx.nowRef.value += 60_001;
    ctx.primary.setResponses([ok('primary back')]);
    const r3 = await ctx.orch.generateLLM<string>(chatPrompt(), {
      schema: stringSchema,
      timeoutMs: 5_000,
    });
    expect(r3.ok).toBe(true);
    if (!r3.ok) return;
    expect(r3.value).toBe('primary back');
    expect(ctx.primary.calls).toHaveLength(2);
  });

  it('primary 401 → permanent skip per session (Property 18 invariant 2)', async () => {
    const ctx = buildOrchestrator();
    ctx.primary.setResponses([aiErr('auth', 'invalid key')]);
    ctx.secondary.setResponses([ok('ok-1'), ok('ok-2')]);

    const r1 = await ctx.orch.generateLLM<string>(chatPrompt(), {
      schema: stringSchema,
      timeoutMs: 5_000,
    });
    expect(r1.ok).toBe(true);
    expect(ctx.primary.calls).toHaveLength(1);
    expect(ctx.secondary.calls).toHaveLength(1);

    const r2 = await ctx.orch.generateLLM<string>(chatPrompt(), {
      schema: stringSchema,
      timeoutMs: 5_000,
    });
    expect(r2.ok).toBe(true);
    // Primary harus di-skip pada panggilan kedua.
    expect(ctx.primary.calls).toHaveLength(1);
    expect(ctx.secondary.calls).toHaveLength(2);

    expect(ctx.orch.getHealth().primary.permanentlySkipped).toBe(true);
  });

  it('keduanya gagal → all_providers_failed (Property 18 invariant 4)', async () => {
    const { orch, primary, secondary } = buildOrchestrator();
    primary.setResponses([aiErr('timeout', 'p')]);
    secondary.setResponses([aiErr('network', 's')]);

    const res = await orch.generateLLM<string>(chatPrompt(), {
      schema: stringSchema,
      timeoutMs: 5_000,
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(isAllProvidersFailed(res.error)).toBe(true);
    if (!isAllProvidersFailed(res.error)) return;
    expect(res.error.primary?.kind).toBe('timeout');
    expect(res.error.secondary?.kind).toBe('network');
  });

  it('no concurrency: primary di-await sebelum secondary dipanggil (Property 18 invariant 3)', async () => {
    let primaryActive = false;
    let secondaryActive = false;
    let observedConcurrent = false;

    const primary: LLMAdapter = {
      async generate<T>() {
        primaryActive = true;
        // berikan kesempatan ke task lain.
        await Promise.resolve();
        if (secondaryActive) observedConcurrent = true;
        primaryActive = false;
        return aiErr('timeout', 'primary timeout') as Result<T, AIError>;
      },
    };
    const secondary: LLMAdapter = {
      async generate<T>() {
        secondaryActive = true;
        if (primaryActive) observedConcurrent = true;
        await Promise.resolve();
        secondaryActive = false;
        return ok('ok' as unknown as T);
      },
    };
    const orch = createOrchestrator({
      asrCloud: null,
      asrOnDevice: createFakeASR().adapter,
      scorer: createFakeScorer().adapter,
      primaryLLM: { adapter: primary, config: cfgPrimary },
      secondaryLLM: { adapter: secondary, config: cfgSecondary },
    });
    const res = await orch.generateLLM<string>(chatPrompt(), {
      schema: stringSchema,
      timeoutMs: 5_000,
    });
    expect(res.ok).toBe(true);
    expect(observedConcurrent).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Health check                                                        */
/* ------------------------------------------------------------------ */

describe('Orchestrator.pingProvider', () => {
  it('ping sukses mereset cooldown & permanent skip', async () => {
    const ctx = buildOrchestrator();
    // Pasang quota cooldown via panggilan gagal.
    ctx.primary.setResponses([aiErr('quota', '429')]);
    ctx.secondary.setResponses([ok('ok')]);
    await ctx.orch.generateLLM<string>(chatPrompt(), {
      schema: stringSchema,
      timeoutMs: 5_000,
    });
    expect(ctx.orch.getHealth().primary.cooldownUntil).toBeGreaterThan(0);

    // Ping sukses → reset.
    ctx.primary.setResponses([ok('pong')]);
    const res = await ctx.orch.pingProvider('primary', {
      adapter: ctx.primary.adapter,
      config: cfgPrimary,
    });
    expect(res.status).toBe('ok');
    expect(ctx.orch.getHealth().primary.cooldownUntil).toBe(0);
    expect(ctx.orch.getHealth().primary.permanentlySkipped).toBe(false);
  });

  it('ping auth_failed → permanentlySkipped=true', async () => {
    const ctx = buildOrchestrator();
    ctx.primary.setResponses([aiErr('auth', 'forbidden')]);
    const res = await ctx.orch.pingProvider('primary', {
      adapter: ctx.primary.adapter,
      config: cfgPrimary,
    });
    expect(res.status).toBe('auth_failed');
    expect(ctx.orch.getHealth().primary.permanentlySkipped).toBe(true);
  });

  it('ping unreachable → tidak menandai permanentlySkipped', async () => {
    const ctx = buildOrchestrator();
    ctx.primary.setResponses([aiErr('network', 'dns')]);
    const res = await ctx.orch.pingProvider('primary', {
      adapter: ctx.primary.adapter,
      config: cfgPrimary,
    });
    expect(res.status).toBe('unreachable');
    expect(ctx.orch.getHealth().primary.permanentlySkipped).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Grammar retry                                                       */
/* ------------------------------------------------------------------ */

describe('Orchestrator.evaluateGrammarWithRetry', () => {
  const validText = Array.from({ length: 30 }, () => 'word').join(' ');
  const validResponse = {
    corrections: [],
    scores: {
      grammar: 80,
      vocabulary: 80,
      writing_coherence: 80,
      writing_mechanics: 80,
    },
  };

  it('persist via attemptsRepo.markPending sebelum tiap percobaan (Req 3.7, 12.3)', async () => {
    const repoCalls: { id: string; patch?: Record<string, unknown> }[] = [];
    const repo: AttemptsRepoLike = {
      async markPending(id, patch) {
        repoCalls.push({ id, ...(patch ? { patch } : {}) });
        return { id };
      },
    };
    const ctx = buildOrchestrator({ attemptsRepo: repo });
    ctx.primary.setResponses([
      aiErr('timeout', '1'),
      aiErr('timeout', '2'),
      ok(validResponse),
    ]);
    ctx.secondary.setResponses([
      aiErr('timeout', '1'),
      aiErr('timeout', '2'),
    ]);
    const res = await ctx.orch.evaluateGrammarWithRetry('attempt-1', validText);
    expect(res.ok).toBe(true);
    expect(repoCalls.length).toBeGreaterThanOrEqual(1);
    expect(repoCalls[0]!.id).toBe('attempt-1');
    expect((repoCalls[0]!.patch as { text?: string } | undefined)?.text).toBe(
      validText,
    );
  });

  it('retry jeda ≥30 s dan max 3× (Req 12.3)', async () => {
    const ctx = buildOrchestrator({ attemptsRepo: null });
    // 3 percobaan × 2 slot = 6 panggilan, semuanya gagal.
    ctx.primary.setResponses([
      aiErr('timeout', '1'),
      aiErr('timeout', '2'),
      aiErr('timeout', '3'),
    ]);
    ctx.secondary.setResponses([
      aiErr('timeout', '1'),
      aiErr('timeout', '2'),
      aiErr('timeout', '3'),
    ]);
    const res = await ctx.orch.evaluateGrammarWithRetry('a', validText);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(isAllProvidersFailed(res.error)).toBe(true);
    expect(ctx.primary.calls).toHaveLength(3);
    expect(ctx.secondary.calls).toHaveLength(3);
    // 2 jeda antar 3 percobaan, masing-masing ≥30 000 ms.
    expect(ctx.delaySpy).toHaveBeenCalledTimes(2);
    expect(ctx.delaySpy.mock.calls.every((c) => c[0] >= 30_000)).toBe(true);
  });

  it('pre-flight word count error → tidak retry, langsung kembalikan', async () => {
    const ctx = buildOrchestrator({ attemptsRepo: null });
    const res = await ctx.orch.evaluateGrammarWithRetry('a', 'too short');
    expect(res.ok).toBe(false);
    if (res.ok) return;
    // Bukan all_providers_failed; ini AIError schema.
    expect(isAllProvidersFailed(res.error)).toBe(false);
    expect((res.error as AIError).kind).toBe('schema');
    expect(ctx.primary.calls).toHaveLength(0);
    expect(ctx.secondary.calls).toHaveLength(0);
    expect(ctx.delaySpy).toHaveBeenCalledTimes(0);
  });
});

/* ------------------------------------------------------------------ */
/* Slot health management                                              */
/* ------------------------------------------------------------------ */

describe('Orchestrator.resetSlotHealth', () => {
  it('mereset cooldown + permanent skip pada slot tertentu', async () => {
    const ctx = buildOrchestrator();
    ctx.primary.setResponses([aiErr('auth', 'forbidden')]);
    ctx.secondary.setResponses([ok('ok')]);
    await ctx.orch.generateLLM<string>(chatPrompt(), {
      schema: stringSchema,
      timeoutMs: 5_000,
    });
    expect(ctx.orch.getHealth().primary.permanentlySkipped).toBe(true);
    ctx.orch.resetSlotHealth('primary');
    expect(ctx.orch.getHealth().primary.permanentlySkipped).toBe(false);
  });
});
