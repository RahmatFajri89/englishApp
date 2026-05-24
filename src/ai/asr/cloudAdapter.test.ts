/**
 * Unit tests untuk Cloud ASR adapter (task 10.2).
 *
 * Fokus utama:
 *   1. Sukses path: respons valid Whisper verbose_json → `WordToken[]`
 *      lengkap dengan timestamp ms & asrConfidence dari `probability`.
 *   2. Fallback `segments[].words[]` jika top-level `words` kosong.
 *   3. Fallback split text jika provider tidak menyertakan timestamps
 *      sama sekali.
 *   4. Error mapping: 401→auth, 429→quota, 5xx→network, schema invalid
 *      →schema, network throw→network, AbortError/timeout→timeout.
 *   5. Header `Authorization`, `Cache-Control: no-store`, dan body
 *      multipart memiliki field wajib (`file`, `model`,
 *      `response_format=verbose_json`, `language`,
 *      `timestamp_granularities[]`).
 *   6. `signal.aborted` sebelum start → langsung `timeout`.
 *
 * Adapter di-test dengan `fetchImpl` yang di-stub agar tidak ada I/O
 * jaringan sungguhan.
 */

import { describe, expect, it, vi } from 'vitest';

import { createCloudASRAdapter } from './cloudAdapter';
import type { ASRTranscribeOptions } from '@/ai/adapters/types';

const baseOpts: ASRTranscribeOptions = {
  lang: 'en',
  timeoutMs: 10_000,
};

function audio(): Blob {
  return new Blob(['fake-audio-bytes'], { type: 'audio/webm' });
}

function jsonResponse(body: unknown, init: ResponseInit = { status: 200 }): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('createCloudASRAdapter', () => {
  it('parses verbose_json with top-level words[] (Groq Whisper path)', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        text: 'hello world',
        language: 'en',
        duration: 1.2,
        words: [
          { word: ' hello', start: 0.0, end: 0.5, probability: 0.92 },
          { word: ' world', start: 0.5, end: 1.0, probability: 0.81 },
        ],
        segments: [],
      }),
    );

    const adapter = createCloudASRAdapter({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'sk-test',
      model: 'whisper-large-v3',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.text).toBe('hello world');
    expect(res.value.words).toEqual([
      { text: 'hello', startMs: 0, endMs: 500, asrConfidence: 0.92 },
      { text: 'world', startMs: 500, endMs: 1000, asrConfidence: 0.81 },
    ]);
  });

  it('falls back to segments[].words[] when top-level words is empty', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        text: 'good morning',
        words: [],
        segments: [
          {
            text: 'good morning',
            start: 0,
            end: 1,
            words: [
              { word: 'good', start: 0, end: 0.4, confidence: 0.7 },
              { word: 'morning', start: 0.4, end: 1, confidence: 0.6 },
            ],
          },
        ],
      }),
    );

    const adapter = createCloudASRAdapter({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'sk-test',
      model: 'whisper-large-v3',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.words.map((w) => w.text)).toEqual(['good', 'morning']);
    expect(res.value.words[0]?.asrConfidence).toBe(0.7);
  });

  it('falls back to whitespace-split text when no timestamps are returned', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ text: 'plain text response' }),
    );

    const adapter = createCloudASRAdapter({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'sk-test',
      model: 'whisper-large-v3',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.words.map((w) => w.text)).toEqual(['plain', 'text', 'response']);
    // Tanpa timestamp → tanpa startMs/endMs/asrConfidence.
    for (const w of res.value.words) {
      expect(w.startMs).toBeUndefined();
      expect(w.endMs).toBeUndefined();
      expect(w.asrConfidence).toBeUndefined();
    }
  });

  it('sends Authorization, Cache-Control no-store, and multipart body', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get('Authorization')).toBe('Bearer sk-test');
      expect(headers.get('Cache-Control')).toBe('no-store');
      const body = init?.body as FormData;
      expect(body).toBeInstanceOf(FormData);
      expect(body.get('model')).toBe('whisper-large-v3');
      expect(body.get('response_format')).toBe('verbose_json');
      expect(body.get('language')).toBe('en');
      expect(body.getAll('timestamp_granularities[]')).toEqual(['word', 'segment']);
      const file = body.get('file');
      expect(file).toBeInstanceOf(Blob);
      return jsonResponse({ text: 'ok', words: [{ word: 'ok', start: 0, end: 0.1, probability: 1 }] });
    });

    const adapter = createCloudASRAdapter({
      baseUrl: 'https://api.groq.com/openai/v1/',
      apiKey: 'sk-test',
      model: 'whisper-large-v3',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
    const url = fetchMock.mock.calls[0]?.[0];
    expect(url).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
  });

  it('maps HTTP 401 → auth', async () => {
    const fetchMock = vi.fn(async () => new Response('unauthorized', { status: 401 }));
    const adapter = createCloudASRAdapter({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'bad',
      model: 'whisper-large-v3',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('auth');
  });

  it('maps HTTP 429 → quota', async () => {
    const fetchMock = vi.fn(async () => new Response('rate limited', { status: 429 }));
    const adapter = createCloudASRAdapter({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'sk',
      model: 'whisper-large-v3',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('quota');
  });

  it('maps HTTP 503 → network', async () => {
    const fetchMock = vi.fn(async () => new Response('upstream', { status: 503 }));
    const adapter = createCloudASRAdapter({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'sk',
      model: 'whisper-large-v3',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('network');
  });

  it('maps non-JSON body → schema', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response('<<not json>>', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    const adapter = createCloudASRAdapter({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'sk',
      model: 'whisper-large-v3',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('schema');
  });

  it('maps schema-violating JSON (missing text) → schema', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ language: 'en' }));
    const adapter = createCloudASRAdapter({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'sk',
      model: 'whisper-large-v3',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('schema');
  });

  it('maps thrown TypeError (network) → network', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const adapter = createCloudASRAdapter({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'sk',
      model: 'whisper-large-v3',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('network');
  });

  it('maps AbortError → timeout', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      // Simulate fetch reacting to abort by throwing DOMException AbortError.
      if (init?.signal?.aborted) {
        throw new DOMException('aborted', 'AbortError');
      }
      // Also simulate when AbortError is thrown directly:
      throw new DOMException('aborted', 'AbortError');
    });
    const adapter = createCloudASRAdapter({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'sk',
      model: 'whisper-large-v3',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('timeout');
  });

  it('returns timeout immediately when signal already aborted', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ text: 'hi' }));
    const adapter = createCloudASRAdapter({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: 'sk',
      model: 'whisper-large-v3',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const ctrl = new AbortController();
    ctrl.abort();
    const res = await adapter.transcribe(audio(), { ...baseOpts, signal: ctrl.signal });
    expect(res.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    if (res.ok) return;
    expect(res.error.kind).toBe('timeout');
  });

  it('aborts request and returns timeout when timeoutMs elapses', async () => {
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

      const adapter = createCloudASRAdapter({
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKey: 'sk',
        model: 'whisper-large-v3',
        fetchImpl: fetchMock as unknown as typeof fetch,
      });
      const promise = adapter.transcribe(audio(), { ...baseOpts, timeoutMs: 50 });
      // advance past timeout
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
