/**
 * Unit tests untuk Conversation Hint (task 10.8).
 *
 * Validates Requirements 8.4.
 *
 * Cakupan:
 *   1. Success path: respons LLM valid → `Ok({en, id})`.
 *   2. Length truncation: respons LLM yang melebihi 150 karakter
 *      dipotong via `truncateHint` pasca-parse, masing-masing
 *      ≤150 karakter.
 *   3. Prompt structure:
 *        - system prompt menyebut batas 150 karakter dan format JSON;
 *        - history Learner/tutor diserialisasi sebagai user/assistant;
 *        - request hint dikirim sebagai pesan `user` final;
 *        - `responseFormat='json_object'`, `timeoutMs=3000` (Req 8.4),
 *          `config` diteruskan apa adanya;
 *        - `scenario` opsional masuk ke system prompt;
 *        - `signal` eksternal diteruskan ke adapter.
 *   4. Adapter error mapping passthrough.
 *   5. Schema validation passthrough: respons dengan `en` kosong →
 *      adapter mengembalikan `Err({kind:'schema'})`.
 */

import { describe, expect, it, vi } from 'vitest';

import type {
  ChatPrompt,
  LLMAdapter,
  LLMGenerateOptions,
  LLMProviderRuntimeConfig,
} from '@/ai/adapters/types';
import { aiErr, ok, type AIError, type Result } from '@/ai/types';
import type { ConversationTurn } from '@/domain/entities';

import { HINT_MAX_CHARS, HINT_TIMEOUT_MS, hint } from './conversationHint';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const groqConfig: LLMProviderRuntimeConfig = {
  providerId: 'groq',
  baseUrl: 'https://api.groq.com/openai/v1',
  model: 'llama-3.3-70b-versatile',
  apiKey: 'sk-groq-test',
};

function makeTurn(
  id: number,
  sessionId: string,
  turnIndex: number,
  speaker: 'learner' | 'tutor',
  text: string,
): ConversationTurn {
  return {
    id,
    sessionId,
    turnIndex,
    speaker,
    text,
    createdAt: '2025-03-15T10:00:00.000Z',
  };
}

const validHint = {
  en: 'Could you recommend a vegetarian dish, please?',
  id: 'Bisakah Anda merekomendasikan menu vegetarian?',
};

interface MockCall {
  prompt: ChatPrompt;
  opts: LLMGenerateOptions<unknown>;
}

interface MockAdapter {
  adapter: LLMAdapter;
  calls: MockCall[];
}

function makeMockAdapter(
  response: Result<unknown, AIError>,
): MockAdapter {
  const calls: MockCall[] = [];
  const generateFn = vi.fn(
    async (prompt: ChatPrompt, opts: LLMGenerateOptions<unknown>) => {
      calls.push({ prompt, opts });
      return response;
    },
  );
  const adapter: LLMAdapter = {
    generate: generateFn as unknown as LLMAdapter['generate'],
  };
  return { adapter, calls };
}

/* ------------------------------------------------------------------ */
/* hint()                                                              */
/* ------------------------------------------------------------------ */

describe('hint (Conversation_Hint)', () => {
  it('returns Ok with parsed hint on success', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validHint));

    const res = await hint([], adapter, groqConfig);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual(validHint);
    expect(calls).toHaveLength(1);
  });

  it('truncates en/id to 150 characters when LLM exceeds the cap', async () => {
    // 200-character single line per language (whitespace-separated tokens).
    const longEn = Array.from({ length: 50 }, () => 'word').join(' '); // 50*4 + 49 = 249 chars
    const longId = Array.from({ length: 50 }, () => 'kata').join(' '); // 50*4 + 49 = 249 chars

    const { adapter } = makeMockAdapter(
      ok({ en: longEn, id: longId }),
    );

    const res = await hint([], adapter, groqConfig);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.en.length).toBeLessThanOrEqual(HINT_MAX_CHARS);
    expect(res.value.id.length).toBeLessThanOrEqual(HINT_MAX_CHARS);
    expect(HINT_MAX_CHARS).toBe(150);
    // truncateHint memotong di whitespace terakhir → string non-kosong.
    expect(res.value.en.length).toBeGreaterThan(0);
    expect(res.value.id.length).toBeGreaterThan(0);
  });

  it('keeps en/id unchanged when both are within 150 characters', async () => {
    const { adapter } = makeMockAdapter(ok(validHint));

    const res = await hint([], adapter, groqConfig);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.en).toBe(validHint.en);
    expect(res.value.id).toBe(validHint.id);
  });

  it('serializes history then appends the help request as final user message', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validHint));
    const sessionId = 'sess-1';
    const history: ConversationTurn[] = [
      makeTurn(1, sessionId, 0, 'tutor', 'Welcome, how can I help?'),
      makeTurn(2, sessionId, 1, 'learner', 'I want food.'),
    ];

    await hint(history, adapter, groqConfig);

    const { prompt } = calls[0]!;
    expect(prompt.messages).toHaveLength(4); // system + 2 history + 1 hint request
    expect(prompt.messages[0]!.role).toBe('system');
    expect(prompt.messages[1]).toEqual({
      role: 'assistant',
      content: 'Welcome, how can I help?',
    });
    expect(prompt.messages[2]).toEqual({
      role: 'user',
      content: 'I want food.',
    });
    expect(prompt.messages[3]!.role).toBe('user');
    expect(prompt.messages[3]!.content.toLowerCase()).toContain('suggest');
  });

  it('passes prompt with json_object format and 3000ms timeout', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validHint));

    await hint([], adapter, groqConfig);

    const { prompt, opts } = calls[0]!;
    expect(prompt.responseFormat).toBe('json_object');
    expect(opts.timeoutMs).toBe(HINT_TIMEOUT_MS);
    expect(opts.timeoutMs).toBe(3_000);
    expect(opts.config).toBe(groqConfig);
  });

  it('includes 150-character constraint in system prompt', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validHint));

    await hint([], adapter, groqConfig);

    const system = calls[0]!.prompt.messages[0]!;
    expect(system.role).toBe('system');
    expect(system.content).toContain('150 characters');
    expect(system.content).toContain('Bahasa Indonesia');
    expect(system.content).toContain('exactly ONE');
  });

  it('embeds the scenario when provided', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validHint));

    await hint([], adapter, groqConfig, { scenario: 'travel_check_in' });

    const system = calls[0]!.prompt.messages[0]!;
    expect(system.content).toContain('travel_check_in');
  });

  it('forwards external AbortSignal to the adapter', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validHint));
    const ac = new AbortController();

    await hint([], adapter, groqConfig, { signal: ac.signal });

    expect(calls[0]!.opts.signal).toBe(ac.signal);
  });

  it.each([
    ['auth' as const],
    ['quota' as const],
    ['timeout' as const],
    ['network' as const],
    ['schema' as const],
    ['unknown' as const],
  ])('forwards adapter error kind=%s as-is', async (kind) => {
    const { adapter } = makeMockAdapter(aiErr(kind, `mock ${kind}`));

    const res = await hint([], adapter, groqConfig);

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe(kind);
  });

  it('truncates only one side when only that side exceeds 150 chars', async () => {
    const tooLongEn = 'a '.repeat(100).trim(); // 199 chars roughly
    const { adapter } = makeMockAdapter(
      ok({ en: tooLongEn, id: 'Halo, apa kabar?' }),
    );

    const res = await hint([], adapter, groqConfig);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.en.length).toBeLessThanOrEqual(HINT_MAX_CHARS);
    expect(res.value.id).toBe('Halo, apa kabar?');
  });
});
