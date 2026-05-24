/**
 * On-device ASR adapter — Whisper-tiny INT8 via `@xenova/transformers`
 * (WASM/WebGPU). Aktif sebagai fallback ketika cloud gagal atau saat
 * device offline (Req 2.3, 12.1, 12.4).
 *
 * Sumber kebenaran:
 *   - design.md > "On-device ASR: whisper-web (Whisper-tiny INT8 via
 *     transformers.js WASM/WebGPU)" pada Design Decisions Highlight.
 *   - design.md > 4.2 (ASR Orchestrator) — fallback path & timeout 15 s.
 *
 * Validates Requirements 2.3, 12.1, 14.4.
 *
 * Kontrak:
 *   - Pipeline `automatic-speech-recognition` di-load **lazy** pada
 *     panggilan pertama (warm-up); panggilan berikutnya menggunakan
 *     instance yang sudah di-cache di module-scope. Saat warm-up
 *     gagal, cache TIDAK diset agar percobaan berikutnya tetap bisa
 *     dicoba ulang.
 *   - Timeout total 15 000 ms via `AbortController` + race terhadap
 *     promise inferensi (pipeline transformers.js tidak menerima
 *     `signal` langsung, jadi kita race manual dan biarkan inferensi
 *     selesai di latar belakang sambil mengembalikan timeout error
 *     ke caller).
 *   - Konversi `Blob` audio → `Float32Array` mono 16 kHz lewat
 *     `AudioContext` browser. Saat `AudioContext` tidak tersedia,
 *     adapter mengembalikan `AIError.kind='unknown'` agar orchestrator
 *     menampilkan pesan ID yang sesuai (Req 12.2).
 *   - Validasi respons pipeline dengan `asrOnDeviceResponseSchema`
 *     (Zod) → `AIError.kind='schema'` jika tidak cocok (Req 12.3).
 *
 * Output: `{ words: WordToken[], text }`. Word-level timestamps
 * berasal dari `chunks[].timestamp` (return_timestamps='word').
 * `asrConfidence` tidak disediakan oleh transformers.js untuk Whisper
 * sehingga di-leave undefined (di-treat sebagai 0 oleh `alignAndScore`).
 */

import { pipeline, type Pipeline } from '@xenova/transformers';

import type { WordToken } from '@/domain/scoring';
import {
  asrOnDeviceResponseSchema,
  type ASROnDeviceResponse,
} from '@/ai/schemas';
import type {
  ASRAdapter,
  ASRTranscribeOptions,
  ASRTranscriptionPayload,
} from '@/ai/adapters/types';
import { aiErr, ok, type AIError, type Result } from '@/ai/types';

/** Konfigurasi adapter on-device. */
export interface OnDeviceASRConfig {
  /**
   * Model HuggingFace Hub. Default Whisper-tiny.en INT8 (≈75 MB) yang
   * aman untuk WASM tanpa WebGPU.
   *
   * Opsi: `'Xenova/whisper-tiny.en'`, `'Xenova/whisper-base.en'`,
   * `'Xenova/whisper-tiny'` (multilingual).
   */
  model?: string;
  /**
   * Sample rate target untuk Whisper (16 kHz wajib).
   * Disediakan sebagai konfigurasi untuk testing.
   */
  sampleRate?: number;
  /** Override pipeline factory untuk testing. */
  pipelineFactory?: typeof pipeline;
  /** Override AudioContext factory untuk testing/Node. */
  audioContextFactory?: () => AudioContext;
}

const DEFAULT_MODEL = 'Xenova/whisper-tiny.en';
const DEFAULT_TIMEOUT_MS = 15_000;
const WHISPER_SAMPLE_RATE = 16_000;

/* ------------------------------------------------------------------ */
/* Pipeline cache (warm-up lazy, module-scope)                         */
/* ------------------------------------------------------------------ */

/**
 * Cache pipeline per (factory, model). Map agar test yang memberi
 * factory custom tidak mencemari cache adapter produksi.
 */
const pipelineCache = new WeakMap<
  typeof pipeline,
  Map<string, Promise<Pipeline>>
>();

/**
 * Resolusi pipeline dengan lazy warm-up. Jika promise di cache reject,
 * entri dihapus agar caller berikutnya dapat mencoba ulang.
 */
async function getPipeline(
  factory: typeof pipeline,
  model: string,
): Promise<Pipeline> {
  let perFactory = pipelineCache.get(factory);
  if (!perFactory) {
    perFactory = new Map();
    pipelineCache.set(factory, perFactory);
  }
  let entry = perFactory.get(model);
  if (!entry) {
    entry = (async () => {
      try {
        return await factory('automatic-speech-recognition', model);
      } catch (e) {
        // Hapus dari cache agar bisa retry pada panggilan berikutnya.
        perFactory!.delete(model);
        throw e;
      }
    })();
    perFactory.set(model, entry);
  }
  return entry;
}

/* ------------------------------------------------------------------ */
/* Audio decoding                                                      */
/* ------------------------------------------------------------------ */

/**
 * Decode `Blob` audio menjadi `Float32Array` mono pada `sampleRate`
 * yang diminta. Memakai `AudioContext` browser; pada lingkungan tanpa
 * `AudioContext` (mis. Node murni), throws agar caller mengembalikan
 * `AIError`.
 */
async function decodeAudioToMono(
  blob: Blob,
  sampleRate: number,
  factory?: () => AudioContext,
): Promise<Float32Array> {
  const ctxFactory =
    factory ??
    (() => {
      type Ctor = typeof AudioContext;
      const w = globalThis as unknown as {
        AudioContext?: Ctor;
        webkitAudioContext?: Ctor;
      };
      const Ctor = w.AudioContext ?? w.webkitAudioContext;
      if (!Ctor) {
        throw new Error('AudioContext is not available in this environment');
      }
      return new Ctor({ sampleRate });
    });

  const ctx = ctxFactory();
  try {
    const buf = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(buf);

    // Mix down ke mono jika multi-channel.
    if (decoded.numberOfChannels === 1) {
      return decoded.getChannelData(0);
    }
    const length = decoded.length;
    const mono = new Float32Array(length);
    for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
      const data = decoded.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        mono[i] = (mono[i] ?? 0) + data[i]! / decoded.numberOfChannels;
      }
    }
    return mono;
  } finally {
    // Sebagian browser menyediakan `close()`; abaikan jika tidak ada.
    const maybeClose = (ctx as unknown as { close?: () => Promise<void> }).close;
    if (typeof maybeClose === 'function') {
      try {
        await maybeClose.call(ctx);
      } catch {
        /* ignore */
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Word extraction                                                     */
/* ------------------------------------------------------------------ */

/** Bersihkan token Whisper (leading/trailing whitespace). */
function cleanWordText(raw: string): string {
  return raw.trim();
}

/**
 * Bangun `WordToken[]` dari output transformers.js.
 *
 * - Saat `chunks[]` tersedia (return_timestamps='word'), gunakan
 *   `timestamp[0]`/`timestamp[1]` (detik) → ms.
 * - Jika tidak ada `chunks` atau kosong, fallback split `text` per
 *   whitespace (tanpa timestamp).
 */
function extractWordTokens(response: ASROnDeviceResponse): WordToken[] {
  const collected: WordToken[] = [];

  if (response.chunks && response.chunks.length > 0) {
    for (const c of response.chunks) {
      const text = cleanWordText(c.text);
      if (!text) continue;
      const tk: WordToken = { text };
      if (c.timestamp) {
        const [s, e] = c.timestamp;
        if (typeof s === 'number') tk.startMs = s * 1000;
        if (typeof e === 'number') tk.endMs = e * 1000;
      }
      collected.push(tk);
    }
    if (collected.length > 0) return collected;
  }

  return response.text
    .split(/\s+/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map<WordToken>((text) => ({ text }));
}

/* ------------------------------------------------------------------ */
/* Adapter factory                                                     */
/* ------------------------------------------------------------------ */

/**
 * Buat instance `ASRAdapter` on-device. Tidak melakukan warm-up
 * sinkron; warm-up terjadi pada panggilan `transcribe` pertama agar
 * shell PWA tetap ringan saat startup.
 */
export function createOnDeviceASRAdapter(
  config: OnDeviceASRConfig = {},
): ASRAdapter {
  const model = config.model ?? DEFAULT_MODEL;
  const sampleRate = config.sampleRate ?? WHISPER_SAMPLE_RATE;
  const pipelineFactory = config.pipelineFactory ?? pipeline;
  const audioContextFactory = config.audioContextFactory;

  return {
    async transcribe(
      audio: Blob,
      opts: ASRTranscribeOptions,
    ): Promise<Result<ASRTranscriptionPayload, AIError>> {
      const timeoutMs = opts.timeoutMs > 0 ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;

      if (opts.signal?.aborted) {
        return aiErr('timeout', 'ASR on-device aborted before start');
      }

      // Race manual: timeout dijalankan terhadap keseluruhan jalur
      // (warm-up + decode + inferensi). Promise inferensi tetap
      // berjalan di latar belakang sampai selesai (transformers.js
      // tidak menyediakan API pembatalan).
      let timer: ReturnType<typeof setTimeout> | null = null;
      const timeoutPromise = new Promise<Result<ASRTranscriptionPayload, AIError>>(
        (resolve) => {
          timer = setTimeout(() => {
            resolve(
              aiErr('timeout', `ASR on-device timeout after ${timeoutMs}ms`),
            );
          }, timeoutMs);
          opts.signal?.addEventListener(
            'abort',
            () =>
              resolve(aiErr('timeout', 'ASR on-device aborted by caller')),
            { once: true },
          );
        },
      );

      const work = (async (): Promise<Result<ASRTranscriptionPayload, AIError>> => {
        let asr: Pipeline;
        try {
          asr = await getPipeline(pipelineFactory, model);
        } catch (e) {
          return aiErr(
            'unknown',
            'Failed to warm up on-device ASR pipeline',
            e,
          );
        }

        let waveform: Float32Array;
        try {
          waveform = await decodeAudioToMono(audio, sampleRate, audioContextFactory);
        } catch (e) {
          return aiErr('unknown', 'Failed to decode audio for on-device ASR', e);
        }

        let raw: unknown;
        try {
          raw = await (asr as unknown as (
            input: Float32Array,
            options: { return_timestamps: 'word'; chunk_length_s: number },
          ) => Promise<unknown>)(waveform, {
            return_timestamps: 'word',
            // Whisper context window ≈30 detik; durasi rekaman Learner
            // di-cap 30 detik (Req 2.9) sehingga 30 cukup tanpa overlap.
            chunk_length_s: 30,
          });
        } catch (e) {
          return aiErr('unknown', 'On-device ASR inference failed', e);
        }

        const parsed = asrOnDeviceResponseSchema.safeParse(raw);
        if (!parsed.success) {
          return aiErr(
            'schema',
            'On-device ASR response failed schema validation',
            parsed.error.issues,
          );
        }

        const words = extractWordTokens(parsed.data);
        return ok({ words, text: parsed.data.text });
      })();

      try {
        return await Promise.race([work, timeoutPromise]);
      } finally {
        if (timer !== null) clearTimeout(timer);
      }
    },
  };
}
