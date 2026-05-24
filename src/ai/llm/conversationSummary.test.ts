/**
 * Unit tests untuk Conversation Summary (task 10.8).
 *
 * Validates Requirements 8.3, 8.7.
 *
 * Cakupan:
 *   1. Success path: respons LLM valid → `Ok(ConversationSummary)`.
 *   2. Bounds enforced by schema:
 *        - `topErrorCategories.length` > 3 → adapter mengembalikan
 *          `Err({kind:'schema'})`.
 *        - `newVocab.length` > 10 → `Err({kind:'schema'})`.
 *        - `suggestions.length` < 3 → `Err({kind:'schema'})`.
 *        - kategori bukan-enum → `Err({kind:'schema'})`.
 *   3. Prompt structure:
 *        - system prompt menyebut bounds (≤3 kategori, ≤10 kosakata,
 *          ≥3 saran) + daftar 10 kategori;
 *        - history Learner/tutor diserialisasi sebagai user/assistant;
 *        - pesan agregasi terakhir mengandung scenario, total turns,
 *          histogram error categories yang dihitung pra-prompt, dan
 *          daftar kandidat kosakata dedup;
 *        - `responseFormat='json_object'`, `timeoutMs=8000`,
 *          `config` diteruskan apa adanya;
 *        - `signal` eksternal diteruskan ke adapter.
 *   4. Aggregation behaviour:
 *        - kategori dijumlahkan lintas turn dan diurut descending;
 *        - kosakata dideduplikasi berdasar `en` lower-case.
 *   5. Adapter error mapping passthrough.
 */

import { describe, expect, it, vi } from 'vitest';

import type {
  ChatPrompt,
  LLMAdapter,
  LLMGenerateOptions,
  LLMProviderRuntimeConfig,
} from '@/ai/adapters/types';
import { aiErr, ok, type AIError, type Result } from '@/ai/types';
import type {
  ConversationSession,
  ConversationTurn,
} from '@/domain/entities';

import {
  CONVERSATION_SUMMARY_TIMEOUT_MS,
  summarize,
} from './conversationSummary';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const groqConfig: LLMProviderRuntimeConfig = {
  providerId: 'groq',
  baseUrl: 'https://api.groq.com/openai/v1',
  model: 'llama-3.3-70b-versatile',
  apiKey: 'sk-groq-test',
};

const session: ConversationSession = {
  id: 'sess-1',
  scenario: 'ordering_food',
  startedAt: '2025-03-15T10:00:00.000Z',
  endedAt: '2025-03-15T10:05:00.000Z',
  turns: 4,
};

function makeTurn(
  id: number,
  turnIndex: number,
  speaker: 'learner' | 'tutor',
  text: string,
  errorCategoriesDetected?: ConversationTurn['errorCategoriesDetected'],
  newVocab?: ConversationTurn['newVocab'],
): ConversationTurn {
  const turn: ConversationTurn = {
    id,
    sessionId: session.id,
    turnIndex,
    speaker,
    text,
    createdAt: '2025-03-15T10:00:00.000Z',
  };
  if (errorCategoriesDetected) {
    turn.errorCategoriesDetected = errorCategoriesDetected;
  }
  if (newVocab) {
    turn.newVocab = newVocab;
  }
  return turn;
}

const turns: ConversationTurn[] = [
  makeTurn(1, 0, 'tutor', 'Welcome, what would you like?'),
  makeTurn(
    2,
    1,
    'learner',
    'I wants vegetable curry please',
    ['subject_verb_agreement', 'article'],
    [{ en: 'curry', id: 'kari' }],
  ),
  makeTurn(3, 2, 'tutor', 'Sure, anything to drink?'),
  makeTurn(
    4,
    3,
    'learner',
    'A glass of water please',
    ['subject_verb_agreement'],
    [{ en: 'sparkling', id: 'berkilau (untuk air bersoda)' }],
  ),
];

const validSummary = {
  turns: 4,
  topErrorCategories: [
    { category: 'subject_verb_agreement' as const, count: 2 },
    { category: 'article' as const, count: 1 },
  ],
  newVocab: [
    { en: 'curry', id: 'kari' },
    { en: 'sparkling', id: 'berkilau (untuk air bersoda)' },
  ],
  suggestions: [
    'Latih bentuk subject-verb agreement: "I want" bukan "I wants".',
    'Tambahkan article "a/the" sebelum kata benda tunggal.',
    'Coba ulangi pola "I would like ..." untuk pemesanan sopan.',
  ],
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
/* summarize()                                                         */
/* ------------------------------------------------------------------ */

describe('summarize (Conversation_Summary)', () => {
  it('returns Ok with parsed summary on success', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validSummary));

    const res = await summarize(session, turns, adapter, groqConfig);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual(validSummary);
    expect(calls).toHaveLength(1);
  });

  it('passes prompt with json_object format and 8000ms timeout', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validSummary));

    await summarize(session, turns, adapter, groqConfig);

    const { prompt, opts } = calls[0]!;
    expect(prompt.responseFormat).toBe('json_object');
    expect(opts.timeoutMs).toBe(CONVERSATION_SUMMARY_TIMEOUT_MS);
    expect(opts.timeoutMs).toBe(8_000);
    expect(opts.config).toBe(groqConfig);
  });

  it('includes bounds (≤3, ≤10, ≥3) and 10 categories in system prompt', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validSummary));

    await summarize(session, turns, adapter, groqConfig);

    const system = calls[0]!.prompt.messages[0]!;
    expect(system.role).toBe('system');
    expect(system.content).toContain('at most 3');
    expect(system.content).toContain('at most 10');
    expect(system.content).toContain('at least 3');
    expect(system.content).toContain('Bahasa Indonesia');
    expect(system.content).toContain('tense');
    expect(system.content).toContain('subject_verb_agreement');
    expect(system.content).toContain('register');
  });

  it('serializes history then appends a session metadata + aggregation message', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validSummary));

    await summarize(session, turns, adapter, groqConfig);

    const { prompt } = calls[0]!;
    // 1 system + 4 turns + 1 aggregation = 6 messages
    expect(prompt.messages).toHaveLength(6);
    expect(prompt.messages[0]!.role).toBe('system');
    expect(prompt.messages[1]).toEqual({
      role: 'assistant',
      content: 'Welcome, what would you like?',
    });
    expect(prompt.messages[2]).toEqual({
      role: 'user',
      content: 'I wants vegetable curry please',
    });
    const aggregation = prompt.messages[5]!;
    expect(aggregation.role).toBe('user');
    expect(aggregation.content).toContain('ordering_food');
    expect(aggregation.content).toContain('total turns: 4');
    // Histogram includes both categories with subject_verb_agreement first
    // (count=2) then article (count=1).
    expect(aggregation.content).toContain('subject_verb_agreement');
    expect(aggregation.content).toContain('"count":2');
    expect(aggregation.content).toContain('article');
    // Vocab candidates deduplicated
    expect(aggregation.content).toContain('curry');
    expect(aggregation.content).toContain('sparkling');
  });

  it('aggregates error categories across turns sorted by descending count', async () => {
    const heavyTurns: ConversationTurn[] = [
      makeTurn(1, 0, 'learner', 'a', ['tense']),
      makeTurn(2, 1, 'learner', 'b', ['tense', 'preposition']),
      makeTurn(3, 2, 'learner', 'c', ['tense', 'article', 'article']),
    ];
    const { adapter, calls } = makeMockAdapter(ok(validSummary));

    await summarize(session, heavyTurns, adapter, groqConfig);

    const aggregation = calls[0]!.prompt.messages.at(-1)!;
    // Expect tense=3, article=2, preposition=1 in that order.
    const json = aggregation.content.match(/\[\s*\{[^\]]*\}\s*\]/)?.[0];
    expect(json).toBeDefined();
    expect(json).not.toBeNull();
    const parsed = JSON.parse(json as string) as Array<{
      category: string;
      count: number;
    }>;
    expect(parsed[0]).toEqual({ category: 'tense', count: 3 });
    expect(parsed[1]).toEqual({ category: 'article', count: 2 });
    expect(parsed[2]).toEqual({ category: 'preposition', count: 1 });
  });

  it('deduplicates new vocab candidates by lowercased en', async () => {
    const dupTurns: ConversationTurn[] = [
      makeTurn(1, 0, 'learner', 'x', undefined, [
        { en: 'errand', id: 'urusan' },
      ]),
      makeTurn(2, 1, 'learner', 'y', undefined, [
        { en: 'Errand', id: 'urusan kecil' }, // duplicate (different casing)
        { en: 'commute', id: 'perjalanan harian' },
      ]),
    ];
    const { adapter, calls } = makeMockAdapter(ok(validSummary));

    await summarize(session, dupTurns, adapter, groqConfig);

    const aggregation = calls[0]!.prompt.messages.at(-1)!.content;
    // Should contain 'errand' once and 'commute' once.
    const errandMatches = aggregation.match(/"en":"errand"/gi) ?? [];
    expect(errandMatches).toHaveLength(1);
    expect(aggregation).toContain('commute');
  });

  it('handles a session with no errors or vocab gracefully', async () => {
    const cleanTurns: ConversationTurn[] = [
      makeTurn(1, 0, 'tutor', 'Hi'),
      makeTurn(2, 1, 'learner', 'Hello.'),
    ];
    const { adapter, calls } = makeMockAdapter(ok(validSummary));

    await summarize(session, cleanTurns, adapter, groqConfig);

    const aggregation = calls[0]!.prompt.messages.at(-1)!.content;
    expect(aggregation).toContain('no errors detected');
    expect(aggregation).toContain('no new vocabulary detected');
  });

  it('forwards external AbortSignal to the adapter', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validSummary));
    const ac = new AbortController();

    await summarize(session, turns, adapter, groqConfig, {
      signal: ac.signal,
    });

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

    const res = await summarize(session, turns, adapter, groqConfig);

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe(kind);
  });
});

/* ------------------------------------------------------------------ */
/* Schema bounds (verified via the actual zod schema)                  */
/* ------------------------------------------------------------------ */

import { conversationSummarySchema } from '@/ai/schemas';

describe('conversationSummarySchema bounds', () => {
  it('accepts the canonical valid summary', () => {
    expect(conversationSummarySchema.safeParse(validSummary).success).toBe(
      true,
    );
  });

  it('rejects topErrorCategories with more than 3 items', () => {
    const tooMany = {
      ...validSummary,
      topErrorCategories: [
        { category: 'tense' as const, count: 4 },
        { category: 'article' as const, count: 3 },
        { category: 'preposition' as const, count: 2 },
        { category: 'spelling' as const, count: 1 },
      ],
    };
    const res = conversationSummarySchema.safeParse(tooMany);
    expect(res.success).toBe(false);
  });

  it('rejects newVocab with more than 10 items', () => {
    const tooMany = {
      ...validSummary,
      newVocab: Array.from({ length: 11 }, (_, i) => ({
        en: `word${i}`,
        id: `kata${i}`,
      })),
    };
    const res = conversationSummarySchema.safeParse(tooMany);
    expect(res.success).toBe(false);
  });

  it('rejects suggestions with fewer than 3 items', () => {
    const tooFew = {
      ...validSummary,
      suggestions: ['saran 1', 'saran 2'],
    };
    const res = conversationSummarySchema.safeParse(tooFew);
    expect(res.success).toBe(false);
  });

  it('rejects category outside the 10-value enum', () => {
    const badCategory = {
      ...validSummary,
      topErrorCategories: [
        { category: 'syntax', count: 1 },
      ],
    };
    const res = conversationSummarySchema.safeParse(badCategory);
    expect(res.success).toBe(false);
  });

  it('rejects negative or non-integer turns', () => {
    expect(
      conversationSummarySchema.safeParse({ ...validSummary, turns: -1 })
        .success,
    ).toBe(false);
    expect(
      conversationSummarySchema.safeParse({ ...validSummary, turns: 4.5 })
        .success,
    ).toBe(false);
  });

  it('accepts an empty newVocab and empty topErrorCategories', () => {
    const res = conversationSummarySchema.safeParse({
      ...validSummary,
      topErrorCategories: [],
      newVocab: [],
    });
    expect(res.success).toBe(true);
  });
});
