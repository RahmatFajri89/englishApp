/**
 * Unit tests untuk Gemini LLM adapter (task 10.3).
 *
 * Cakupan:
 *
 * Mode `'openai_compat'` (default):
 *   1. Adapter memanggil `<baseUrl>/chat/completions` dengan
 *      Authorization Bearer apiKey, mirroring Groq.
 *   2. HTTP 401 → `auth`, 429 → `quota`, parse OK → `Ok(value)`.
 *
 * Mode `'native'`:
 *   3. Adapter memanggil
 *      `<baseUrl>/models/{model}:generateContent?key=<apiKey>` dan
 *      menyertakan Cache-Control no-store. API key tidak masuk ke
 *      header Authorization.
 *   4. Body native dibentuk dari `ChatPrompt`:
 *        - `system` → `systemInstruction.parts`
 *        - `user`/`assistant` → `contents[].role` dengan mapping
 *          `assistant`→`'model'`.
 *        - `responseFormat='json_object'` →
 *          `generationConfig.responseMimeType = 'application/json'`.
 *   5. Respons native `{candidates: [{content: {parts: [{text: ...}]}}]}`
 *      → adapter join parts.text, JSON.parse jika `responseFormat`
 *      json_object, lalu validasi via Zod.
 *   6. HTTP 401 native → `auth`, 429 → `quota`, schema mismatch → `schema`.
 *   7. Privacy: `apiKey` tidak masuk ke `error.cause`/`error.message`
 *      saat kegagalan (Req 14.2).
 */

import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  createGeminiAdapter,
  GEMINI_DEFAULT_MODEL,
  GEMINI_NATIVE_BASE_URL,
  GEMINI_OPENAI_COMPAT_BASE_URL,
} from './geminiAdapter';
import type { LLMProviderRuntimeConfig } from '@/ai/adapters/types';

const schema = z.object({ msg: z.string() });

function compatEnvelope(content: string, init: ResponseInit = { status: 200 }): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    ...init,
    headers: { 'Content-Type': 'application/json' },
  });
}

function nativeEnvelope(content: string, init: ResponseInit = { status: 200 }): Response {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text: content }] } }],
    }),
    { ...init, headers: { 'Content-Type': 'application/json' } },
  );
}

const compatConfig: LLMProviderRuntimeConfig = {
  providerId: 'gemini',
  baseUrl: GEMINI_OPENAI_COMPAT_BASE_URL,
  model: GEMINI_DEFAULT_MODEL,
  apiKey: 'gemini-secret',
};

const nativeConfig: LLMProviderRuntimeConfig = {
  providerId: 'gemini',
  baseUrl: GEMINI_NATIVE_BASE_URL,
  model: GEMINI_DEFAULT_MODEL,
  apiKey: 'gemini-secret',
};

describe('createGeminiAdapter (openai_compat mode)', () => {
  it('exposes Gemini defaults aligned with design.md', () => {
    expect(GEMINI_OPENAI_COMPAT_BASE_URL).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai',
    );
    expect(GEMINI_NATIVE_BASE_URL).toBe(
      'https://generativelanguage.googleapis.com/v1beta',
    );
    expect(GEMINI_DEFAULT_MODEL).toBe('gemini-2.0-flash');
  });

  it('POSTs to <baseUrl>/chat/completions with Authorization Bearer apiKey', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(
        'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      );
      const headers = new Headers(init?.headers);
      expect(headers.get('Authorization')).toBe('Bearer gemini-secret');
      expect(headers.get('Cache-Control')).toBe('no-store');
      return compatEnvelope('{"msg":"ok"}');
    });

    const adapter = createGeminiAdapter({
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await adapter.generate(
      { messages: [{ role: 'user', content: 'hi' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: compatConfig },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual({ msg: 'ok' });
  });

  it('maps HTTP 401 → auth without leaking apiKey', async () => {
    const fetchMock = vi.fn(async () => new Response('nope', { status: 401 }));
    const adapter = createGeminiAdapter({ fetchImpl: fetchMock as unknown as typeof fetch });
    const res = await adapter.generate(
      { messages: [{ role: 'user', content: 'hi' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: compatConfig },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('auth');
    expect(JSON.stringify(res.error)).not.toContain('gemini-secret');
  });

  it('maps HTTP 429 → quota', async () => {
    const fetchMock = vi.fn(async () => new Response('rate', { status: 429 }));
    const adapter = createGeminiAdapter({ fetchImpl: fetchMock as unknown as typeof fetch });
    const res = await adapter.generate(
      { messages: [{ role: 'user', content: 'hi' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: compatConfig },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('quota');
  });
});

describe('createGeminiAdapter (native mode)', () => {
  it('POSTs to /models/{model}:generateContent?key=<apiKey> with Cache-Control', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=gemini-secret',
      );
      const headers = new Headers(init?.headers);
      expect(headers.get('Authorization')).toBeNull();
      expect(headers.get('Cache-Control')).toBe('no-store');
      expect(headers.get('Content-Type')).toBe('application/json');
      return nativeEnvelope('{"msg":"native"}');
    });

    const adapter = createGeminiAdapter({
      mode: 'native',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await adapter.generate(
      { messages: [{ role: 'user', content: 'hi' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: nativeConfig },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual({ msg: 'native' });
  });

  it('maps system role to systemInstruction and assistant→model in contents', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(init?.body as string) as {
        contents: { role: string; parts: { text: string }[] }[];
        systemInstruction?: { parts: { text: string }[] };
        generationConfig?: { responseMimeType?: string; temperature?: number };
      };
      expect(body.systemInstruction).toEqual({
        parts: [{ text: 'system rules' }],
      });
      expect(body.contents).toEqual([
        { role: 'user', parts: [{ text: 'hi' }] },
        { role: 'model', parts: [{ text: 'previous reply' }] },
        { role: 'user', parts: [{ text: 'follow up' }] },
      ]);
      expect(body.generationConfig?.responseMimeType).toBe('application/json');
      expect(body.generationConfig?.temperature).toBe(0.4);
      return nativeEnvelope('{"msg":"ok"}');
    });

    const adapter = createGeminiAdapter({
      mode: 'native',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await adapter.generate(
      {
        messages: [
          { role: 'system', content: 'system rules' },
          { role: 'user', content: 'hi' },
          { role: 'assistant', content: 'previous reply' },
          { role: 'user', content: 'follow up' },
        ],
        responseFormat: 'json_object',
        temperature: 0.4,
      },
      { schema, timeoutMs: 5000, config: nativeConfig },
    );

    expect(res.ok).toBe(true);
  });

  it('joins multi-part text candidate before JSON.parse', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: '{"msg":' }, { text: '"split"}' }],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    const adapter = createGeminiAdapter({
      mode: 'native',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await adapter.generate(
      { messages: [{ role: 'user', content: 'q' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: nativeConfig },
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual({ msg: 'split' });
  });

  it('maps HTTP 401 native → auth without leaking apiKey', async () => {
    const fetchMock = vi.fn(async () => new Response('nope', { status: 401 }));
    const adapter = createGeminiAdapter({
      mode: 'native',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const res = await adapter.generate(
      { messages: [{ role: 'user', content: 'hi' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: nativeConfig },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('auth');
    expect(JSON.stringify(res.error)).not.toContain('gemini-secret');
  });

  it('maps HTTP 429 native → quota', async () => {
    const fetchMock = vi.fn(async () => new Response('rate', { status: 429 }));
    const adapter = createGeminiAdapter({
      mode: 'native',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const res = await adapter.generate(
      { messages: [{ role: 'user', content: 'hi' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: nativeConfig },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('quota');
  });

  it('maps schema-violating JSON content → schema', async () => {
    const fetchMock = vi.fn(async () => nativeEnvelope('{"unexpected":"shape"}'));
    const adapter = createGeminiAdapter({
      mode: 'native',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const res = await adapter.generate(
      { messages: [{ role: 'user', content: 'q' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: nativeConfig },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('schema');
  });

  it('maps thrown TypeError → network', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const adapter = createGeminiAdapter({
      mode: 'native',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const res = await adapter.generate(
      { messages: [{ role: 'user', content: 'q' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: nativeConfig },
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('network');
  });

  it('returns timeout when external signal already aborted', async () => {
    const fetchMock = vi.fn(async () => nativeEnvelope('{"msg":"x"}'));
    const ctrl = new AbortController();
    ctrl.abort();
    const adapter = createGeminiAdapter({
      mode: 'native',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const res = await adapter.generate(
      { messages: [{ role: 'user', content: 'q' }], responseFormat: 'json_object' },
      { schema, timeoutMs: 5000, config: nativeConfig, signal: ctrl.signal },
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('timeout');
  });
});
