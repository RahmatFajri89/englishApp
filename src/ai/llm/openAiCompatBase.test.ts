/**
 * Unit tests untuk helper bersama OpenAI-compat (`openAiCompatBase.ts`).
 *
 * Fokus utama (selaras tasks.md > 10.3):
 *   1. Sukses path: respons valid `choices[0].message.content` JSON
 *      sesuai skema → `Ok(parsed)`.
 *   2. Sukses path: code-fence Markdown ```json ... ``` di-strip
 *      sebelum `JSON.parse`.
 *   3. Sukses path: `responseFormat='text'` → content dilewatkan
 *      langsung ke skema (tanpa JSON.parse).
 *   4. Header: `Authorization: Bearer <apiKey>`, `Cache-Control:
 *      no-store`, `Content-Type: application/json`. URL menambahkan
 *      `/chat/completions` ke base URL (trailing slash dinormalisasi).
 *   5. Body: `model`, `messages`, `temperature?`, `max_tokens?`,
 *      `response_format?` di-passthrough; `transformBody` dapat
 *      memodifikasi.
 *   6. Mapping error: 401→auth, 403→auth, 429→quota, 5xx→network,
 *      non-JSON body→schema, schema mismatch→schema, network throw→
 *      network, AbortError sebelum start (aborted signal)→timeout,
 *      AbortError karena timeout→timeout.
 *   7. Field privacy: `apiKey` tidak pernah masuk ke `error.message`
 *      atau `error.cause` saat HTTP error.
 */

import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { callOpenAICompatChat } from './openAiCompatBase';
import type { LLMProviderRuntimeConfig } from '@/ai/adapters/types';

const baseConfig: LLMProviderRuntimeConfig = {
  providerId: 'groq',
  baseUrl: 'https://api.groq.com/openai/v1',
  model: 'llama-3.3-70b-versatile',
  apiKey: 'sk-test-secret',
};

const pingSchema = z.object({ msg: z.string() });

function envelopeWithContent(content: string, init: ResponseInit = { status: 200 }): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content } }] }),
    { ...init, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('callOpenAICompatChat', () => {
  it('returns Ok with parsed JSON content on success', async () => {
    const fetchMock = vi.fn(async () =>
      envelopeWithContent(JSON.stringify({ msg: 'hello' })),
    );

    const res = await callOpenAICompatChat(
      {
        messages: [{ role: 'user', content: 'ping' }],
        responseFormat: 'json_object',
      },
      {
        schema: pingSchema,
        timeoutMs: 5000,
        config: baseConfig,
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual({ msg: 'hello' });
  });

  it('strips ```json code fence before JSON.parse', async () => {
    const fenced = '```json\n{"msg":"fenced"}\n```';
    const fetchMock = vi.fn(async () => envelopeWithContent(fenced));

    const res = await callOpenAICompatChat(
      {
        messages: [{ role: 'user', content: 'ping' }],
        responseFormat: 'json_object',
      },
      {
        schema: pingSchema,
        timeoutMs: 5000,
        config: baseConfig,
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual({ msg: 'fenced' });
  });

  it('passes content directly to schema when responseFormat is text', async () => {
    const fetchMock = vi.fn(async () => envelopeWithContent('plain text reply'));

    const res = await callOpenAICompatChat(
      {
        messages: [{ role: 'user', content: 'say hi' }],
        responseFormat: 'text',
      },
      {
        schema: z.string(),
        timeoutMs: 5000,
        config: baseConfig,
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toBe('plain text reply');
  });

  it('sends Authorization, Cache-Control, Content-Type and posts to /chat/completions', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
      const headers = new Headers(init?.headers);
      expect(headers.get('Authorization')).toBe('Bearer sk-test-secret');
      expect(headers.get('Cache-Control')).toBe('no-store');
      expect(headers.get('Content-Type')).toBe('application/json');
      const body = JSON.parse(init?.body as string) as Record<string, unknown>;
      expect(body.model).toBe('llama-3.3-70b-versatile');
      expect(body.messages).toEqual([
        { role: 'system', content: 'sys' },
        { role: 'user', content: 'hi' },
      ]);
      expect(body.temperature).toBe(0.2);
      expect(body.max_tokens).toBe(64);
      expect(body.response_format).toEqual({ type: 'json_object' });
      return envelopeWithContent('{"msg":"ok"}');
    });

    const res = await callOpenAICompatChat(
      {
        messages: [
          { role: 'system', content: 'sys' },
          { role: 'user', content: 'hi' },
        ],
        temperature: 0.2,
        maxTokens: 64,
        responseFormat: 'json_object',
      },
      {
        schema: pingSchema,
        timeoutMs: 5000,
        config: { ...baseConfig, baseUrl: 'https://api.groq.com/openai/v1/' },
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );

    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('honors transformBody to inject provider-specific fields', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(init?.body as string) as Record<string, unknown>;
      expect(body.top_k).toBe(40);
      expect(body.model).toBe('llama-3.3-70b-versatile');
      return envelopeWithContent('{"msg":"ok"}');
    });

    const res = await callOpenAICompatChat(
      { messages: [{ role: 'user', content: 'p' }], responseFormat: 'json_object' },
      {
        schema: pingSchema,
        timeoutMs: 5000,
        config: baseConfig,
        fetchImpl: fetchMock as unknown as typeof fetch,
        transformBody: (b) => ({ ...b, top_k: 40 }),
      },
    );
    expect(res.ok).toBe(true);
  });

  it('maps HTTP 401 → auth and does not leak apiKey', async () => {
    const fetchMock = vi.fn(async () => new Response('unauth', { status: 401 }));
    const res = await callOpenAICompatChat(
      { messages: [{ role: 'user', content: 'x' }], responseFormat: 'json_object' },
      {
        schema: pingSchema,
        timeoutMs: 5000,
        config: baseConfig,
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('auth');
    const serialized = JSON.stringify(res.error);
    expect(serialized).not.toContain('sk-test-secret');
  });

  it('maps HTTP 403 → auth', async () => {
    const fetchMock = vi.fn(async () => new Response('forbidden', { status: 403 }));
    const res = await callOpenAICompatChat(
      { messages: [{ role: 'user', content: 'x' }], responseFormat: 'json_object' },
      {
        schema: pingSchema,
        timeoutMs: 5000,
        config: baseConfig,
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('auth');
  });

  it('maps HTTP 429 → quota', async () => {
    const fetchMock = vi.fn(async () => new Response('rate', { status: 429 }));
    const res = await callOpenAICompatChat(
      { messages: [{ role: 'user', content: 'x' }], responseFormat: 'json_object' },
      {
        schema: pingSchema,
        timeoutMs: 5000,
        config: baseConfig,
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('quota');
  });

  it('maps HTTP 503 → network', async () => {
    const fetchMock = vi.fn(async () => new Response('upstream', { status: 503 }));
    const res = await callOpenAICompatChat(
      { messages: [{ role: 'user', content: 'x' }], responseFormat: 'json_object' },
      {
        schema: pingSchema,
        timeoutMs: 5000,
        config: baseConfig,
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('network');
  });

  it('maps non-JSON envelope → schema', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response('<<not json>>', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    const res = await callOpenAICompatChat(
      { messages: [{ role: 'user', content: 'x' }], responseFormat: 'json_object' },
      {
        schema: pingSchema,
        timeoutMs: 5000,
        config: baseConfig,
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('schema');
  });

  it('maps missing choices[0].message.content → schema', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ choices: [{ message: {} }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    const res = await callOpenAICompatChat(
      { messages: [{ role: 'user', content: 'x' }], responseFormat: 'json_object' },
      {
        schema: pingSchema,
        timeoutMs: 5000,
        config: baseConfig,
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('schema');
  });

  it('maps schema-violating JSON content → schema', async () => {
    const fetchMock = vi.fn(async () => envelopeWithContent('{"unexpected":"shape"}'));
    const res = await callOpenAICompatChat(
      { messages: [{ role: 'user', content: 'x' }], responseFormat: 'json_object' },
      {
        schema: pingSchema,
        timeoutMs: 5000,
        config: baseConfig,
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('schema');
  });

  it('maps invalid JSON content (after fence strip) → schema', async () => {
    const fetchMock = vi.fn(async () => envelopeWithContent('{not json'));
    const res = await callOpenAICompatChat(
      { messages: [{ role: 'user', content: 'x' }], responseFormat: 'json_object' },
      {
        schema: pingSchema,
        timeoutMs: 5000,
        config: baseConfig,
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('schema');
  });

  it('maps thrown TypeError (network) → network', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const res = await callOpenAICompatChat(
      { messages: [{ role: 'user', content: 'x' }], responseFormat: 'json_object' },
      {
        schema: pingSchema,
        timeoutMs: 5000,
        config: baseConfig,
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('network');
  });

  it('returns timeout immediately when external signal already aborted', async () => {
    const fetchMock = vi.fn(async () => envelopeWithContent('{"msg":"x"}'));
    const ctrl = new AbortController();
    ctrl.abort();
    const res = await callOpenAICompatChat(
      { messages: [{ role: 'user', content: 'x' }], responseFormat: 'json_object' },
      {
        schema: pingSchema,
        timeoutMs: 5000,
        config: baseConfig,
        signal: ctrl.signal,
        fetchImpl: fetchMock as unknown as typeof fetch,
      },
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('timeout');
  });

  it('aborts and returns timeout when timeoutMs elapses', async () => {
    vi.useFakeTimers();
    try {
      let abortedFromInit = false;
      const fetchMock = vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              abortedFromInit = true;
              reject(new DOMException('aborted', 'AbortError'));
            });
          }),
      );
      const promise = callOpenAICompatChat(
        { messages: [{ role: 'user', content: 'x' }], responseFormat: 'json_object' },
        {
          schema: pingSchema,
          timeoutMs: 50,
          config: baseConfig,
          fetchImpl: fetchMock as unknown as typeof fetch,
        },
      );
      await vi.advanceTimersByTimeAsync(60);
      const res = await promise;
      expect(abortedFromInit).toBe(true);
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.kind).toBe('timeout');
    } finally {
      vi.useRealTimers();
    }
  });
});
