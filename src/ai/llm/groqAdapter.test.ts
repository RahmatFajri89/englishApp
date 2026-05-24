/**
 * Unit tests untuk Groq LLM adapter (task 10.3).
 *
 * Adapter ini sangat tipis — sebagian besar logika diuji di
 * `openAiCompatBase.test.ts`. Tes di sini fokus pada kontrak
 * factory:
 *   1. `createGroqAdapter()` mengembalikan `LLMAdapter` yang memanggil
 *      endpoint `chat/completions` di base URL config dan mengirim
 *      header `Authorization: Bearer <apiKey>`.
 *   2. Default constants `GROQ_DEFAULT_BASE_URL` dan
 *      `GROQ_DEFAULT_MODEL` selaras design.md (Groq OpenAI-compat,
 *      `llama-3.3-70b-versatile`).
 *   3. Adapter sukses mengembalikan `Ok` dengan payload terval idasi
 *      Zod, dan `Err({kind:'auth'})` saat HTTP 401.
 *   4. API key tidak masuk ke `error.cause`/`error.message` saat
 *      kegagalan (Req 14.2).
 *   5. Tidak ada caching kunci antar panggilan: dua panggilan dengan
 *      key berbeda mengirim Authorization yang berbeda (per-call
 *      config).
 */

import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  createGroqAdapter,
  GROQ_DEFAULT_BASE_URL,
  GROQ_DEFAULT_MODEL,
} from './groqAdapter';
import type { LLMProviderRuntimeConfig } from '@/ai/adapters/types';

const schema = z.object({ msg: z.string() });

function envelope(content: string, init: ResponseInit = { status: 200 }): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    ...init,
    headers: { 'Content-Type': 'application/json' },
  });
}

const groqConfig: LLMProviderRuntimeConfig = {
  providerId: 'groq',
  baseUrl: GROQ_DEFAULT_BASE_URL,
  model: GROQ_DEFAULT_MODEL,
  apiKey: 'sk-groq-secret',
};

describe('createGroqAdapter', () => {
  it('exposes Groq defaults aligned with design.md', () => {
    expect(GROQ_DEFAULT_BASE_URL).toBe('https://api.groq.com/openai/v1');
    expect(GROQ_DEFAULT_MODEL).toBe('llama-3.3-70b-versatile');
  });

  it('POSTs to <baseUrl>/chat/completions with Authorization Bearer apiKey', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
      const headers = new Headers(init?.headers);
      expect(headers.get('Authorization')).toBe('Bearer sk-groq-secret');
      expect(headers.get('Cache-Control')).toBe('no-store');
      const body = JSON.parse(init?.body as string) as Record<string, unknown>;
      expect(body.model).toBe('llama-3.3-70b-versatile');
      return envelope('{"msg":"ok"}');
    });

    const adapter = createGroqAdapter({ fetchImpl: fetchMock as unknown as typeof fetch });
    const res = await adapter.generate(
      { messages: [{ role: 'user', content: 'hi' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: groqConfig },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual({ msg: 'ok' });
  });

  it('returns Err({kind:"auth"}) on HTTP 401 without leaking apiKey', async () => {
    const fetchMock = vi.fn(async () => new Response('unauthorized', { status: 401 }));
    const adapter = createGroqAdapter({ fetchImpl: fetchMock as unknown as typeof fetch });

    const res = await adapter.generate(
      { messages: [{ role: 'user', content: 'hi' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: groqConfig },
    );

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('auth');
    expect(JSON.stringify(res.error)).not.toContain('sk-groq-secret');
  });

  it('returns Err({kind:"quota"}) on HTTP 429', async () => {
    const fetchMock = vi.fn(async () => new Response('rate limited', { status: 429 }));
    const adapter = createGroqAdapter({ fetchImpl: fetchMock as unknown as typeof fetch });
    const res = await adapter.generate(
      { messages: [{ role: 'user', content: 'hi' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: groqConfig },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('quota');
  });

  it('does not cache apiKey across calls (per-call config)', async () => {
    const seenAuth: string[] = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seenAuth.push(headers.get('Authorization') ?? '');
      return envelope('{"msg":"ok"}');
    });

    const adapter = createGroqAdapter({ fetchImpl: fetchMock as unknown as typeof fetch });

    await adapter.generate(
      { messages: [{ role: 'user', content: 'a' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: { ...groqConfig, apiKey: 'sk-key-1' } },
    );
    await adapter.generate(
      { messages: [{ role: 'user', content: 'b' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: { ...groqConfig, apiKey: 'sk-key-2' } },
    );

    expect(seenAuth).toEqual(['Bearer sk-key-1', 'Bearer sk-key-2']);
  });
});
