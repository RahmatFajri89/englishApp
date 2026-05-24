/**
 * Unit tests untuk Grammar Evaluator (task 10.4).
 *
 * Validates Requirements 3.2, 3.3, 3.5, 12.3.
 *
 * Cakupan:
 *   1. Success path: respons LLM valid → `Ok({corrections, scores})`.
 *   2. Pre-flight word count validator (Req 3.6): teks <20 atau >2000
 *      kata → `Err({kind:'schema'})` tanpa memanggil adapter.
 *   3. Adapter error mapping bersifat passthrough: `auth`, `quota`,
 *      `timeout`, `network`, `schema`, `unknown` dari adapter
 *      diteruskan apa adanya.
 *   4. `parseGrammarResponse` independen dari adapter:
 *        - shape valid → `Ok`.
 *        - `span.start >= span.end` → `Err({kind:'schema'})`.
 *        - kategori di luar enum → `Err({kind:'schema'})`.
 *        - severity di luar enum → `Err({kind:'schema'})`.
 *        - skor non-integer / di luar [0,100] → `Err({kind:'schema'})`.
 *        - skor < 4 dimensi → `Err({kind:'schema'})`.
 *        - corrections kosong + skor lengkap → `Ok` (Req 3.8).
 *   5. Prompt yang dikirim ke adapter:
 *        - berisi system prompt + user prompt yang membungkus teks Learner.
 *        - `responseFormat='json_object'`.
 *        - `timeoutMs=15000` (Req 3.2).
 *        - `config` diteruskan apa adanya (no caching key).
 */

import { describe, expect, it, vi } from 'vitest';

import {
  evaluate,
  parseGrammarResponse,
  GRAMMAR_TIMEOUT_MS,
} from './grammarEvaluator';
import type {
  ChatPrompt,
  LLMAdapter,
  LLMGenerateOptions,
  LLMProviderRuntimeConfig,
} from '@/ai/adapters/types';
import { aiErr, ok, type AIError, type Result } from '@/ai/types';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const groqConfig: LLMProviderRuntimeConfig = {
  providerId: 'groq',
  baseUrl: 'https://api.groq.com/openai/v1',
  model: 'llama-3.3-70b-versatile',
  apiKey: 'sk-groq-test',
};

/** Bangun teks dengan panjang `n` kata terhitung whitespace-separated. */
function makeText(words: number): string {
  return Array.from({ length: words }, (_, i) => `word${i}`).join(' ');
}

const validResponse = {
  corrections: [
    {
      span: { start: 0, end: 4 },
      original: 'I has',
      suggestion: 'I have',
      category: 'subject_verb_agreement' as const,
      severity: 'major' as const,
    },
  ],
  scores: {
    grammar: 70,
    vocabulary: 80,
    writing_coherence: 75,
    writing_mechanics: 85,
  },
};

interface MockCall {
  prompt: ChatPrompt;
  // Cast sengaja generic-erased agar mock dapat mencatat opts dari
  // berbagai schema tanpa duplikasi tipe.
  opts: LLMGenerateOptions<unknown>;
}

interface MockAdapter {
  adapter: LLMAdapter;
  calls: MockCall[];
}

/**
 * Buat mock adapter yang mengembalikan `response` saat `generate`
 * dipanggil. Mencatat prompt + opts ke `calls[]` untuk asersi.
 */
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
  // Type-assertion lokal: mock memang generic-erased; adapter konkret
  // selalu memanggil dengan tipe yang konsisten antara `schema` dan
  // `T`, sehingga aman dipakai sebagai `LLMAdapter` dalam test ini.
  const adapter: LLMAdapter = {
    generate: generateFn as unknown as LLMAdapter['generate'],
  };
  return { adapter, calls };
}

/* ------------------------------------------------------------------ */
/* evaluate()                                                          */
/* ------------------------------------------------------------------ */

describe('evaluate (Grammar_Evaluator)', () => {
  it('returns Ok with parsed corrections + scores on success', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validResponse));

    const text = makeText(50);
    const res = await evaluate(text, adapter, groqConfig);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual(validResponse);
    expect(calls).toHaveLength(1);
  });

  it('passes prompt with system + user messages and JSON response format', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validResponse));

    const text = makeText(30);
    await evaluate(text, adapter, groqConfig);

    const { prompt, opts } = calls[0]!;
    expect(prompt.messages).toHaveLength(2);
    expect(prompt.messages[0]!.role).toBe('system');
    expect(prompt.messages[0]!.content).toContain('grammar evaluator');
    expect(prompt.messages[0]!.content).toContain('span.start MUST be strictly less than span.end');
    expect(prompt.messages[1]!.role).toBe('user');
    // Teks Learner dibungkus tag <text> agar tidak menyatu dengan instruksi.
    expect(prompt.messages[1]!.content).toContain('<text>');
    expect(prompt.messages[1]!.content).toContain(text);
    expect(prompt.messages[1]!.content).toContain('</text>');
    expect(prompt.responseFormat).toBe('json_object');
    expect(opts.timeoutMs).toBe(GRAMMAR_TIMEOUT_MS);
    expect(opts.timeoutMs).toBe(15_000);
    expect(opts.config).toBe(groqConfig);
  });

  it('forwards external AbortSignal to the adapter', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validResponse));
    const ac = new AbortController();

    await evaluate(makeText(25), adapter, groqConfig, { signal: ac.signal });

    expect(calls[0]!.opts.signal).toBe(ac.signal);
  });

  it('returns Err({kind:"schema"}) without calling adapter when text < 20 words', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validResponse));

    const res = await evaluate(makeText(5), adapter, groqConfig);

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('schema');
    expect(res.error.message).toContain('5 words');
    expect(res.error.message).toContain('too_short');
    expect(calls).toHaveLength(0);
  });

  it('returns Err({kind:"schema"}) without calling adapter when text > 2000 words', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validResponse));

    const res = await evaluate(makeText(2001), adapter, groqConfig);

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('schema');
    expect(res.error.message).toContain('2001 words');
    expect(res.error.message).toContain('too_long');
    expect(calls).toHaveLength(0);
  });

  it('accepts boundary lengths 20 and 2000 words', async () => {
    const { adapter, calls } = makeMockAdapter(ok(validResponse));

    const res20 = await evaluate(makeText(20), adapter, groqConfig);
    const res2000 = await evaluate(makeText(2000), adapter, groqConfig);

    expect(res20.ok).toBe(true);
    expect(res2000.ok).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it.each([
    ['auth' as const, 401],
    ['quota' as const, 429],
    ['timeout' as const, 0],
    ['network' as const, 502],
    ['schema' as const, 200],
    ['unknown' as const, 0],
  ])(
    'forwards adapter error kind=%s as-is',
    async (kind, _httpStatus) => {
      const { adapter } = makeMockAdapter(aiErr(kind, `mock ${kind}`));

      const res = await evaluate(makeText(50), adapter, groqConfig);

      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.kind).toBe(kind);
    },
  );
});

/* ------------------------------------------------------------------ */
/* parseGrammarResponse()                                              */
/* ------------------------------------------------------------------ */

describe('parseGrammarResponse', () => {
  it('returns Ok for a well-formed response', () => {
    const res = parseGrammarResponse(validResponse);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual(validResponse);
  });

  it('returns Ok for empty corrections + valid scores (Req 3.8)', () => {
    const res = parseGrammarResponse({
      corrections: [],
      scores: {
        grammar: 100,
        vocabulary: 100,
        writing_coherence: 100,
        writing_mechanics: 100,
      },
    });
    expect(res.ok).toBe(true);
  });

  it('rejects span where start >= end', () => {
    const res = parseGrammarResponse({
      corrections: [
        {
          ...validResponse.corrections[0],
          span: { start: 5, end: 5 },
        },
      ],
      scores: validResponse.scores,
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('schema');
  });

  it('rejects span where start > end', () => {
    const res = parseGrammarResponse({
      corrections: [
        {
          ...validResponse.corrections[0],
          span: { start: 10, end: 4 },
        },
      ],
      scores: validResponse.scores,
    });
    expect(res.ok).toBe(false);
  });

  it('rejects negative span.start', () => {
    const res = parseGrammarResponse({
      corrections: [
        {
          ...validResponse.corrections[0],
          span: { start: -1, end: 4 },
        },
      ],
      scores: validResponse.scores,
    });
    expect(res.ok).toBe(false);
  });

  it('rejects category outside the 10-value enum', () => {
    const res = parseGrammarResponse({
      corrections: [
        {
          ...validResponse.corrections[0],
          category: 'syntax',
        },
      ],
      scores: validResponse.scores,
    });
    expect(res.ok).toBe(false);
  });

  it('accepts all 10 supported categories', () => {
    const categories = [
      'tense',
      'subject_verb_agreement',
      'article',
      'preposition',
      'word_choice',
      'spelling',
      'punctuation',
      'sentence_structure',
      'coherence',
      'register',
    ] as const;

    for (const category of categories) {
      const res = parseGrammarResponse({
        corrections: [
          {
            span: { start: 0, end: 1 },
            original: 'a',
            suggestion: 'b',
            category,
            severity: 'minor',
          },
        ],
        scores: validResponse.scores,
      });
      expect(res.ok).toBe(true);
    }
  });

  it('rejects severity outside {minor, major}', () => {
    const res = parseGrammarResponse({
      corrections: [
        {
          ...validResponse.corrections[0],
          severity: 'critical',
        },
      ],
      scores: validResponse.scores,
    });
    expect(res.ok).toBe(false);
  });

  it('rejects non-integer scores', () => {
    const res = parseGrammarResponse({
      corrections: [],
      scores: {
        grammar: 70.5,
        vocabulary: 80,
        writing_coherence: 75,
        writing_mechanics: 85,
      },
    });
    expect(res.ok).toBe(false);
  });

  it.each([
    ['below 0', { grammar: -1 }],
    ['above 100', { grammar: 101 }],
  ])('rejects scores out of [0,100] (%s)', (_label, override) => {
    const res = parseGrammarResponse({
      corrections: [],
      scores: { ...validResponse.scores, ...override },
    });
    expect(res.ok).toBe(false);
  });

  it('rejects missing score dimension', () => {
    const res = parseGrammarResponse({
      corrections: [],
      scores: {
        grammar: 70,
        vocabulary: 80,
        writing_coherence: 75,
        // writing_mechanics intentionally missing
      },
    });
    expect(res.ok).toBe(false);
  });

  it('rejects null / non-object input', () => {
    expect(parseGrammarResponse(null).ok).toBe(false);
    expect(parseGrammarResponse(undefined).ok).toBe(false);
    expect(parseGrammarResponse('not-json').ok).toBe(false);
    expect(parseGrammarResponse(42).ok).toBe(false);
  });

  it('rejects when corrections is not an array', () => {
    const res = parseGrammarResponse({
      corrections: 'oops',
      scores: validResponse.scores,
    });
    expect(res.ok).toBe(false);
  });
});
