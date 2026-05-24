/**
 * Unit tests untuk Theory Explainer (task 10.6).
 *
 * Validates Requirements 4.1, 4.2, 4.4, 4.5, 4.6, 4.7.
 *
 * Cakupan:
 *   1. Cache hit: cache mengandung entri kategori → kembalikan langsung
 *      tanpa memanggil LLM (Req 4.5, 12.4).
 *   2. Success path: respons LLM valid → `Ok(explanation)` dengan
 *      `isFallback=false`, dan disimpan ke cache.
 *   3. Length retry success: respons pertama `idText` di luar 50..200
 *      kata → satu retry korektif → respons kedua valid → `Ok` dengan
 *      `isFallback=false`.
 *   4. Length retry failure → fallback: respons kedua tetap di luar
 *      rentang → `Ok(fallback)` dengan `isFallback=true`.
 *   5. Adapter error (auth/quota/timeout/network/schema) → tidak retry,
 *      langsung fallback dengan `isFallback=true`.
 *   6. Prompt structure: berisi kategori, original, suggestion, dan
 *      instruksi rentang 50..200 + contoh ≤25 kata; `responseFormat
 *      ='json_object'`; `timeoutMs=5000`; `config` diteruskan apa adanya;
 *      `signal` eksternal diteruskan ke adapter.
 *   7. Cache `set` dipanggil pada hasil sukses dan pada fallback;
 *      kegagalan tulis cache tidak menggagalkan hasil.
 */

import { describe, expect, it, vi } from 'vitest';

import type {
  ChatPrompt,
  LLMAdapter,
  LLMGenerateOptions,
  LLMProviderRuntimeConfig,
} from '@/ai/adapters/types';
import { aiErr, ok, type AIError, type Result } from '@/ai/types';
import type { TheoryExplanation } from '@/domain/entities';
import type { ErrorCategory } from '@/domain/types';

import {
  THEORY_TIMEOUT_MS,
  explainTheory,
  type TheoryCacheLike,
} from './theoryExplainer';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const groqConfig: LLMProviderRuntimeConfig = {
  providerId: 'groq',
  baseUrl: 'https://api.groq.com/openai/v1',
  model: 'llama-3.3-70b-versatile',
  apiKey: 'sk-groq-test',
};

/** Bangun teks Indonesia dengan panjang `n` kata persis. */
function makeIdText(n: number): string {
  return Array.from({ length: n }, (_, i) => `kata${i}`).join(' ');
}

const validResponse = {
  idText: makeIdText(80),
  enText: 'A short English explanation that mirrors the Indonesian text.',
  examples: [
    { en: 'I studied English yesterday.', id: 'Saya belajar Bahasa Inggris kemarin.' },
    { en: 'She is reading a book now.', id: 'Dia sedang membaca buku sekarang.' },
  ],
};

const tooShortResponse = {
  idText: makeIdText(10),
  examples: validResponse.examples,
};

const tooLongResponse = {
  idText: makeIdText(250),
  examples: validResponse.examples,
};

interface MockCall {
  prompt: ChatPrompt;
  opts: LLMGenerateOptions<unknown>;
}

interface MockAdapter {
  adapter: LLMAdapter;
  calls: MockCall[];
}

/**
 * Buat mock adapter yang mengembalikan response dari sequence; setiap
 * panggilan berikutnya mengambil item berikutnya. Bila habis, lemparkan
 * agar test gagal eksplisit (tidak ada panggilan tak terduga).
 */
function makeSequencedAdapter(
  responses: Array<Result<unknown, AIError>>,
): MockAdapter {
  const calls: MockCall[] = [];
  const queue = [...responses];
  const generateFn = vi.fn(
    async (prompt: ChatPrompt, opts: LLMGenerateOptions<unknown>) => {
      calls.push({ prompt, opts });
      const next = queue.shift();
      if (!next) {
        throw new Error('Mock LLM adapter ran out of responses');
      }
      return next;
    },
  );
  const adapter: LLMAdapter = {
    generate: generateFn as unknown as LLMAdapter['generate'],
  };
  return { adapter, calls };
}

/** Cache in-memory minimal yang sesuai kontrak {@link TheoryCacheLike}. */
function makeMemoryCache(initial?: Partial<Record<ErrorCategory, TheoryExplanation>>): {
  cache: TheoryCacheLike;
  store: Map<ErrorCategory, TheoryExplanation>;
  setCalls: TheoryExplanation[];
} {
  const store = new Map<ErrorCategory, TheoryExplanation>();
  if (initial) {
    for (const [k, v] of Object.entries(initial)) {
      if (v) store.set(k as ErrorCategory, v);
    }
  }
  const setCalls: TheoryExplanation[] = [];
  const cache: TheoryCacheLike = {
    async get(category) {
      return store.get(category);
    },
    async set(explanation) {
      setCalls.push(explanation);
      store.set(explanation.category, explanation);
    },
  };
  return { cache, store, setCalls };
}

const fixedDate = new Date('2025-03-15T10:00:00.000Z');
const fixedNow = (): Date => fixedDate;

/* ------------------------------------------------------------------ */
/* explainTheory                                                       */
/* ------------------------------------------------------------------ */

describe('explainTheory', () => {
  it('returns Ok(explanation) on a valid LLM response and caches it', async () => {
    const { adapter, calls } = makeSequencedAdapter([ok(validResponse)]);
    const { cache, setCalls, store } = makeMemoryCache();

    const res = await explainTheory(
      'tense',
      'I has eaten the apple',
      'I have eaten the apple',
      adapter,
      groqConfig,
      { cache, now: fixedNow },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.category).toBe('tense');
    expect(res.value.isFallback).toBe(false);
    expect(res.value.idText).toBe(validResponse.idText);
    expect(res.value.enText).toBe(validResponse.enText);
    expect(res.value.examples).toEqual(validResponse.examples);
    expect(res.value.generatedAt).toBe(fixedDate.toISOString());

    expect(calls).toHaveLength(1);
    expect(setCalls).toHaveLength(1);
    expect(store.get('tense')?.isFallback).toBe(false);
  });

  it('short-circuits on cache hit without calling LLM', async () => {
    const cached: TheoryExplanation = {
      category: 'article',
      idText: makeIdText(80),
      examples: [{ en: 'A book.', id: 'Sebuah buku.' }],
      isFallback: false,
      generatedAt: '2024-12-01T00:00:00.000Z',
    };
    const { adapter, calls } = makeSequencedAdapter([]);
    const { cache, setCalls } = makeMemoryCache({ article: cached });

    const res = await explainTheory(
      'article',
      'I bought book',
      'I bought a book',
      adapter,
      groqConfig,
      { cache, now: fixedNow },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual(cached);
    expect(calls).toHaveLength(0);
    expect(setCalls).toHaveLength(0);
  });

  it('builds prompt with category, original, suggestion, and length constraints', async () => {
    const { adapter, calls } = makeSequencedAdapter([ok(validResponse)]);

    await explainTheory(
      'subject_verb_agreement',
      'She have a cat',
      'She has a cat',
      adapter,
      groqConfig,
      { now: fixedNow },
    );

    const { prompt, opts } = calls[0]!;
    expect(prompt.messages).toHaveLength(2);
    expect(prompt.messages[0]!.role).toBe('system');
    expect(prompt.messages[0]!.content).toContain('Bahasa Indonesia');
    expect(prompt.messages[0]!.content).toContain('50 to 200 words');
    expect(prompt.messages[0]!.content).toContain('25 words or fewer');
    expect(prompt.messages[0]!.content).toContain('1 and 3 items');
    expect(prompt.messages[1]!.role).toBe('user');
    expect(prompt.messages[1]!.content).toContain('subject_verb_agreement');
    expect(prompt.messages[1]!.content).toContain('She have a cat');
    expect(prompt.messages[1]!.content).toContain('She has a cat');

    expect(prompt.responseFormat).toBe('json_object');
    expect(opts.timeoutMs).toBe(THEORY_TIMEOUT_MS);
    expect(opts.timeoutMs).toBe(5_000);
    expect(opts.config).toBe(groqConfig);
  });

  it('forwards external AbortSignal to the adapter', async () => {
    const { adapter, calls } = makeSequencedAdapter([ok(validResponse)]);
    const ac = new AbortController();

    await explainTheory(
      'preposition',
      'I am at home in 8 PM',
      'I am at home at 8 PM',
      adapter,
      groqConfig,
      { signal: ac.signal, now: fixedNow },
    );

    expect(calls[0]!.opts.signal).toBe(ac.signal);
  });

  it('retries once with corrective instruction when idText is too short', async () => {
    const { adapter, calls } = makeSequencedAdapter([
      ok(tooShortResponse),
      ok(validResponse),
    ]);
    const { cache, setCalls } = makeMemoryCache();

    const res = await explainTheory(
      'spelling',
      'I recieved the letter',
      'I received the letter',
      adapter,
      groqConfig,
      { cache, now: fixedNow },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.isFallback).toBe(false);
    expect(res.value.idText).toBe(validResponse.idText);

    expect(calls).toHaveLength(2);
    // Retry prompt menyertakan korektif: jumlah kata aktual + rentang.
    const retry = calls[1]!.prompt;
    const lastMessage = retry.messages[retry.messages.length - 1]!;
    expect(lastMessage.role).toBe('user');
    expect(lastMessage.content).toContain('10 words');
    expect(lastMessage.content).toContain('50 to 200 words');

    // Hanya hasil sukses akhir yang masuk cache.
    expect(setCalls).toHaveLength(1);
    expect(setCalls[0]!.isFallback).toBe(false);
  });

  it('retries once when idText is too long', async () => {
    const { adapter, calls } = makeSequencedAdapter([
      ok(tooLongResponse),
      ok(validResponse),
    ]);

    const res = await explainTheory(
      'word_choice',
      'I make a fault',
      'I made a mistake',
      adapter,
      groqConfig,
      { now: fixedNow },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.isFallback).toBe(false);
    expect(calls).toHaveLength(2);
    const retry = calls[1]!.prompt;
    const lastMessage = retry.messages[retry.messages.length - 1]!;
    expect(lastMessage.content).toContain('250 words');
  });

  it('falls back to template when retry still violates length', async () => {
    const { adapter, calls } = makeSequencedAdapter([
      ok(tooShortResponse),
      ok(tooShortResponse),
    ]);
    const { cache, setCalls } = makeMemoryCache();

    const res = await explainTheory(
      'punctuation',
      'I went home however it was late',
      'I went home; however, it was late',
      adapter,
      groqConfig,
      { cache, now: fixedNow },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.isFallback).toBe(true);
    expect(res.value.category).toBe('punctuation');
    expect(res.value.generatedAt).toBe(fixedDate.toISOString());

    expect(calls).toHaveLength(2);
    expect(setCalls).toHaveLength(1);
    expect(setCalls[0]!.isFallback).toBe(true);
  });

  it.each([
    ['auth' as const],
    ['quota' as const],
    ['timeout' as const],
    ['network' as const],
    ['schema' as const],
    ['unknown' as const],
  ])(
    'falls back to template (no retry) on adapter error kind=%s',
    async (kind) => {
      const { adapter, calls } = makeSequencedAdapter([aiErr(kind, `mock ${kind}`)]);
      const { cache, setCalls } = makeMemoryCache();

      const res = await explainTheory(
        'coherence',
        'However I went home it was late',
        'However, I went home because it was late',
        adapter,
        groqConfig,
        { cache, now: fixedNow },
      );

      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.value.isFallback).toBe(true);
      expect(res.value.category).toBe('coherence');
      // Tidak ada retry pada transport error → hanya 1 panggilan adapter.
      expect(calls).toHaveLength(1);
      expect(setCalls).toHaveLength(1);
      expect(setCalls[0]!.isFallback).toBe(true);
    },
  );

  it('falls back when an example sentence exceeds 25 words (no retry)', async () => {
    const longSentence = Array.from({ length: 30 }, (_, i) => `w${i}`).join(' ');
    const { adapter, calls } = makeSequencedAdapter([
      ok({
        idText: makeIdText(80),
        examples: [{ en: longSentence, id: 'terjemahan singkat.' }],
      }),
    ]);

    const res = await explainTheory(
      'sentence_structure',
      'When I went home is raining',
      'When I went home it was raining',
      adapter,
      groqConfig,
      { now: fixedNow },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.isFallback).toBe(true);
    // Pelanggaran panjang contoh tidak memicu retry korektif → 1 call saja.
    expect(calls).toHaveLength(1);
  });

  it('still returns a successful explanation when cache.set rejects', async () => {
    const { adapter } = makeSequencedAdapter([ok(validResponse)]);
    const cache: TheoryCacheLike = {
      async get() {
        return undefined;
      },
      async set() {
        throw new Error('quota exceeded');
      },
    };

    const res = await explainTheory(
      'register',
      'Hey boss can u send the file pls',
      'Could you please send the file?',
      adapter,
      groqConfig,
      { cache, now: fixedNow },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.isFallback).toBe(false);
  });

  it('still queries LLM when cache.get throws', async () => {
    const { adapter, calls } = makeSequencedAdapter([ok(validResponse)]);
    const cache: TheoryCacheLike = {
      async get() {
        throw new Error('IDB unavailable');
      },
      async set() {
        /* noop */
      },
    };

    const res = await explainTheory(
      'tense',
      'I has eaten the apple',
      'I have eaten the apple',
      adapter,
      groqConfig,
      { cache, now: fixedNow },
    );

    expect(res.ok).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it('omits enText when LLM returns empty string', async () => {
    const { adapter } = makeSequencedAdapter([
      ok({
        ...validResponse,
        enText: '',
      }),
    ]);

    const res = await explainTheory(
      'tense',
      'I has eaten',
      'I have eaten',
      adapter,
      groqConfig,
      { now: fixedNow },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.enText).toBeUndefined();
  });

  it('treats schema mismatch from adapter as transport failure (fallback)', async () => {
    // Adapter sudah menjalankan Zod; bila adapter mengembalikan
    // `Err({kind:'schema'})`, Theory_Explainer harus jatuh ke fallback
    // tanpa retry korektif (yang hanya berlaku untuk pelanggaran panjang
    // pada respons yang sudah terstruktur valid).
    const { adapter, calls } = makeSequencedAdapter([
      aiErr('schema', 'LLM response failed schema validation'),
    ]);

    const res = await explainTheory(
      'register',
      'Hey send the report',
      'Please send the report',
      adapter,
      groqConfig,
      { now: fixedNow },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.isFallback).toBe(true);
    expect(calls).toHaveLength(1);
  });
});
