/**
 * Unit tests untuk On-Device ASR adapter (task 10.2).
 *
 * Pendekatan: inject `pipelineFactory` dan `audioContextFactory` palsu
 * sehingga test berjalan tanpa men-download model Whisper-tiny dan tanpa
 * memerlukan Web Audio API yang nyata di jsdom.
 *
 * Validasi utama:
 *   - Sukses path: chunks word-level dengan timestamp → `WordToken[]`
 *     berisi startMs/endMs (ms).
 *   - Fallback split text saat `chunks` absen.
 *   - Lazy warm-up: pipelineFactory dipanggil sekali saja walau adapter
 *     dipanggil dua kali (caching).
 *   - Error: pipeline factory throw → `unknown`; respons schema invalid
 *     → `schema`; AudioContext tidak tersedia → `unknown`.
 *   - Pre-aborted signal → `timeout` tanpa memanggil pipeline.
 *   - Timeout race: pipeline tidak pernah resolve → adapter menyerah
 *     pada timeoutMs → `timeout`.
 */

import { describe, expect, it, vi } from 'vitest';

import { createOnDeviceASRAdapter } from './onDeviceAdapter';
import type { ASRTranscribeOptions } from '@/ai/adapters/types';

const baseOpts: ASRTranscribeOptions = {
  lang: 'en',
  timeoutMs: 15_000,
};

function audio(): Blob {
  // jsdom Blob lacks arrayBuffer in some versions; provide a polyfill instance.
  const buf = new Uint8Array([1, 2, 3, 4]);
  const blob = new Blob([buf], { type: 'audio/webm' });
  if (typeof (blob as Blob).arrayBuffer !== 'function') {
    Object.defineProperty(blob, 'arrayBuffer', {
      value: async () => buf.buffer.slice(0),
    });
  }
  return blob;
}

/**
 * AudioContext stub yang mengembalikan AudioBuffer 1 channel mono
 * konstan. Cukup untuk uji jalur sukses karena pipeline juga di-stub.
 */
function makeFakeAudioContext() {
  return () =>
    ({
      decodeAudioData: vi.fn(async () => ({
        numberOfChannels: 1,
        length: 8,
        sampleRate: 16_000,
        getChannelData: () => new Float32Array(8),
      })),
      close: vi.fn(async () => undefined),
    }) as unknown as AudioContext;
}

describe('createOnDeviceASRAdapter', () => {
  it('parses chunks[] with word timestamps into WordToken[]', async () => {
    const fakePipeline = vi.fn(async () => ({
      text: 'hello world',
      chunks: [
        { text: ' hello', timestamp: [0.0, 0.5] as [number, number] },
        { text: ' world', timestamp: [0.5, 1.0] as [number, number] },
      ],
    }));
    const factory = vi.fn(async () => fakePipeline as unknown as never);

    const adapter = createOnDeviceASRAdapter({
      model: 'Xenova/whisper-tiny.en',
      pipelineFactory: factory as never,
      audioContextFactory: makeFakeAudioContext(),
    });

    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.text).toBe('hello world');
    expect(res.value.words).toEqual([
      { text: 'hello', startMs: 0, endMs: 500 },
      { text: 'world', startMs: 500, endMs: 1000 },
    ]);
    // `asrConfidence` tidak disediakan pipeline transformers.js.
    for (const w of res.value.words) {
      expect(w.asrConfidence).toBeUndefined();
    }
  });

  it('falls back to whitespace-split text when chunks are absent', async () => {
    const fakePipeline = vi.fn(async () => ({ text: 'good morning' }));
    const factory = vi.fn(async () => fakePipeline as unknown as never);

    const adapter = createOnDeviceASRAdapter({
      pipelineFactory: factory as never,
      audioContextFactory: makeFakeAudioContext(),
    });

    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.words.map((w) => w.text)).toEqual(['good', 'morning']);
  });

  it('warms up pipeline lazily and reuses cached instance', async () => {
    const fakePipeline = vi.fn(async () => ({ text: 'hi' }));
    const factory = vi.fn(async () => fakePipeline as unknown as never);

    const adapter = createOnDeviceASRAdapter({
      pipelineFactory: factory as never,
      audioContextFactory: makeFakeAudioContext(),
    });

    await adapter.transcribe(audio(), baseOpts);
    await adapter.transcribe(audio(), baseOpts);

    expect(factory).toHaveBeenCalledTimes(1);
    expect(fakePipeline).toHaveBeenCalledTimes(2);
  });

  it('returns unknown when pipeline factory throws', async () => {
    const factory = vi.fn(async () => {
      throw new Error('failed to load model');
    });

    const adapter = createOnDeviceASRAdapter({
      pipelineFactory: factory as never,
      audioContextFactory: makeFakeAudioContext(),
    });

    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('unknown');
  });

  it('allows retry after warm-up failure (cache evicted on reject)', async () => {
    let attempt = 0;
    const fakePipeline = vi.fn(async () => ({ text: 'ok' }));
    const factory = vi.fn(async () => {
      attempt++;
      if (attempt === 1) throw new Error('boom');
      return fakePipeline as unknown as never;
    });

    const adapter = createOnDeviceASRAdapter({
      pipelineFactory: factory as never,
      audioContextFactory: makeFakeAudioContext(),
      // unique model id memastikan tidak bentrok dengan test lain.
      model: 'Xenova/whisper-tiny-retry-test',
    });

    const first = await adapter.transcribe(audio(), baseOpts);
    expect(first.ok).toBe(false);
    const second = await adapter.transcribe(audio(), baseOpts);
    expect(second.ok).toBe(true);
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('returns schema when pipeline output is malformed', async () => {
    const fakePipeline = vi.fn(async () => ({ /* missing text */ chunks: [] }));
    const factory = vi.fn(async () => fakePipeline as unknown as never);

    const adapter = createOnDeviceASRAdapter({
      pipelineFactory: factory as never,
      audioContextFactory: makeFakeAudioContext(),
      model: 'Xenova/whisper-tiny-schema-test',
    });

    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('schema');
  });

  it('returns unknown when AudioContext is unavailable', async () => {
    const fakePipeline = vi.fn(async () => ({ text: 'never run' }));
    const factory = vi.fn(async () => fakePipeline as unknown as never);

    const adapter = createOnDeviceASRAdapter({
      pipelineFactory: factory as never,
      audioContextFactory: () => {
        throw new Error('AudioContext unavailable');
      },
      model: 'Xenova/whisper-tiny-noaudio-test',
    });

    const res = await adapter.transcribe(audio(), baseOpts);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('unknown');
  });

  it('returns timeout immediately when signal already aborted', async () => {
    const fakePipeline = vi.fn(async () => ({ text: 'unused' }));
    const factory = vi.fn(async () => fakePipeline as unknown as never);

    const adapter = createOnDeviceASRAdapter({
      pipelineFactory: factory as never,
      audioContextFactory: makeFakeAudioContext(),
      model: 'Xenova/whisper-tiny-pre-abort-test',
    });

    const ctrl = new AbortController();
    ctrl.abort();
    const res = await adapter.transcribe(audio(), { ...baseOpts, signal: ctrl.signal });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.kind).toBe('timeout');
    expect(factory).not.toHaveBeenCalled();
  });

  it('returns timeout when inference exceeds timeoutMs', async () => {
    vi.useFakeTimers();
    try {
      // Pipeline yang tidak pernah resolve dalam batas waktu.
      const fakePipeline = vi.fn(
        () => new Promise<{ text: string }>(() => undefined),
      );
      const factory = vi.fn(async () => fakePipeline as unknown as never);

      const adapter = createOnDeviceASRAdapter({
        pipelineFactory: factory as never,
        audioContextFactory: makeFakeAudioContext(),
        model: 'Xenova/whisper-tiny-timeout-test',
      });

      const promise = adapter.transcribe(audio(), { ...baseOpts, timeoutMs: 25 });
      await vi.advanceTimersByTimeAsync(50);
      const res = await promise;
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.error.kind).toBe('timeout');
    } finally {
      vi.useRealTimers();
    }
  });
});
