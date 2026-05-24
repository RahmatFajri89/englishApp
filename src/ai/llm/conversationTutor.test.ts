/**
 * Unit tests untuk Conversation Tutor (task 10.8).
 *
 * Validates Requirements 8.2, 8.3, 8.7.
 *
 * Cakupan:
 *   1. Success path: respons LLM valid → `Ok({replyText,
 *      errorCategoriesDetected, newVocab})`.
 *   2. Prompt structure:
 *        - system prompt mengandung instruksi tutor + daftar 10
 *          kategori kesalahan;
 *        - history Learner/tutor diserialisasi sebagai user/assistant
 *          dalam urutan kronologis;
 *        - transkrip Learner saat ini menjadi pesan `user` terakhir;
 *        - `responseFormat='json_object'`, `timeoutMs=4000` (Req 8.2),
 *          `config` diteruskan apa adanya;
 *        - `scenario` opsional masuk ke system prompt;
 *        - `signal` eksternal diteruskan ke adapter.
 *   3. Adapter error mapping passthrough (auth/quota/timeout/network/
 *      schema/unknown).
 *   4. Schema validation passthrough: respons mengandung kategori
 *      bukan-enum atau `replyText` kosong → adapter mengembalikan
 *      `Err({kind:'schema'})` (disimulasikan via mock; modul ini
 *      tidak melakukan retry korektif).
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

import {
  CONVERSATION_TURN_TIMEOUT_MS,
  chatTurn,
} from './conversationTutor';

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

const validReply = {
  replyText: 'Nice to meet you. What did you do this morning?',
  errorCategoriesDetected: ['tense' as const, 'preposition' as const],
  newVocab: [{ en: 'errand', id: 'urusan kecil' }],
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
/* chatTurn()                                                          */
/* ------------------------------------------------------------------ */

describe('chatTurn (Conversation_Tutor)', () => {
  it('returns Ok with parsed reply on success', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validReply));

    const res = await chatTurn(
      [],
      'I goes to the office in 8 AM',
      adapter,
      groqConfig,
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual(validReply);
    expect(calls).toHaveLength(1);
  });

  it('serializes history as user/assistant messages in chronological order', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validReply));
    const sessionId = 'sess-1';
    const history: ConversationTurn[] = [
      makeTurn(1, sessionId, 0, 'tutor', 'Hi! How are you today?'),
      makeTurn(2, sessionId, 1, 'learner', 'I am good thanks.'),
      makeTurn(3, sessionId, 2, 'tutor', 'What did you do this morning?'),
    ];

    await chatTurn(history, 'I goed to the gym.', adapter, groqConfig);

    const { prompt } = calls[0]!;
    // 1 system + 3 history + 1 current learner = 5 messages
    expect(prompt.messages).toHaveLength(5);
    expect(prompt.messages[0]!.role).toBe('system');
    expect(prompt.messages[1]).toEqual({
      role: 'assistant',
      content: 'Hi! How are you today?',
    });
    expect(prompt.messages[2]).toEqual({
      role: 'user',
      content: 'I am good thanks.',
    });
    expect(prompt.messages[3]).toEqual({
      role: 'assistant',
      content: 'What did you do this morning?',
    });
    expect(prompt.messages[4]).toEqual({
      role: 'user',
      content: 'I goed to the gym.',
    });
  });

  it('handles empty history (first turn)', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validReply));

    await chatTurn([], 'Hello tutor.', adapter, groqConfig);

    const { prompt } = calls[0]!;
    expect(prompt.messages).toHaveLength(2);
    expect(prompt.messages[0]!.role).toBe('system');
    expect(prompt.messages[1]).toEqual({
      role: 'user',
      content: 'Hello tutor.',
    });
  });

  it('passes prompt with json_object format and 4000ms timeout', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validReply));

    await chatTurn([], 'hi', adapter, groqConfig);

    const { prompt, opts } = calls[0]!;
    expect(prompt.responseFormat).toBe('json_object');
    expect(opts.timeoutMs).toBe(CONVERSATION_TURN_TIMEOUT_MS);
    expect(opts.timeoutMs).toBe(4_000);
    expect(opts.config).toBe(groqConfig);
  });

  it('includes the 10 error categories and tutor instruction in system prompt', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validReply));

    await chatTurn([], 'hi', adapter, groqConfig);

    const system = calls[0]!.prompt.messages[0]!;
    expect(system.role).toBe('system');
    expect(system.content).toContain('English conversation tutor');
    expect(system.content).toContain('Indonesian learner');
    // Daftar 10 kategori kesalahan
    expect(system.content).toContain('tense');
    expect(system.content).toContain('subject_verb_agreement');
    expect(system.content).toContain('article');
    expect(system.content).toContain('preposition');
    expect(system.content).toContain('word_choice');
    expect(system.content).toContain('spelling');
    expect(system.content).toContain('punctuation');
    expect(system.content).toContain('sentence_structure');
    expect(system.content).toContain('coherence');
    expect(system.content).toContain('register');
    // Schema fields
    expect(system.content).toContain('replyText');
    expect(system.content).toContain('errorCategoriesDetected');
    expect(system.content).toContain('newVocab');
  });

  it('embeds the scenario when provided', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validReply));

    await chatTurn([], 'Table for two please', adapter, groqConfig, {
      scenario: 'ordering_food',
    });

    const system = calls[0]!.prompt.messages[0]!;
    expect(system.content).toContain('ordering_food');
  });

  it('uses a default scenario hint when none is provided', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validReply));

    await chatTurn([], 'hi', adapter, groqConfig);

    const system = calls[0]!.prompt.messages[0]!;
    expect(system.content).toContain('open-ended small talk');
  });

  it('forwards external AbortSignal to the adapter', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validReply));
    const ac = new AbortController();

    await chatTurn([], 'hi', adapter, groqConfig, { signal: ac.signal });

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

    const res = await chatTurn([], 'hi', adapter, groqConfig);

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe(kind);
  });

  it('does not call the adapter twice (no internal retry)', async () => {
    const { adapter, calls } = makeMockAdapter(aiErr('timeout', 'mock'));

    await chatTurn([], 'hi', adapter, groqConfig);

    // chatTurn delegates retry to the orchestrator (design Section 9).
    expect(calls).toHaveLength(1);
  });

  it('accepts empty errorCategoriesDetected and newVocab', async () => {
    const { adapter } = makeMockAdapter(
      ok({
        replyText: 'Sounds great!',
        errorCategoriesDetected: [],
        newVocab: [],
      }),
    );

    const res = await chatTurn([], 'I love coffee.', adapter, groqConfig);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.errorCategoriesDetected).toEqual([]);
    expect(res.value.newVocab).toEqual([]);
  });
});
