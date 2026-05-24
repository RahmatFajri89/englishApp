/**
 * Cloud ASR adapter — HTTP client untuk endpoint OpenAI-compatible
 * Whisper (default: Groq Whisper Large V3 / Distil-Whisper) dan
 * varian lain seperti Deepgram (selama struktur respons mendekati
 * `verbose_json`).
 *
 * Sumber kebenaran:
 *   - design.md > 4.1 (Adapter Interfaces)
 *   - design.md > 4.2 (ASR Orchestrator)
 *   - design.md > "Cloud ASR primary: Groq Whisper Large V3 / Distil-Whisper"
 *     pada Design Decisions Highlight.
 *
 * Validates Requirements 2.2, 12.1, 14.4.
 *
 * Kontrak:
 *   - Timeout default 10 000 ms via `AbortController` (Req 2.2, 12.1).
 *   - Header `Cache-Control: no-store` agar service worker / proxy
 *     tidak meng-cache jawaban yang berisi audio Learner (Req 11.4,
 *     design 4.6: "Tidak meng-cache request ke endpoint penyedia AI").
 *   - Validasi respons dengan `asrCloudResponseSchema` (Zod) →
 *     `AIError.kind='schema'` jika tidak cocok (Req 12.3).
 *   - Mapping HTTP error: 401/403 → `auth`, 429 → `quota`,
 *     5xx/network → `network`, AbortError → `timeout`.
 *   - API key dipasok per panggilan (Req 14.2); tidak ada caching key.
 *
 * Output sukses: `{ words: WordToken[], text? }` di mana `WordToken`
 * berasal dari `domain/scoring`. Jika provider tidak mengembalikan
 * word-level timestamps (mis. tier model tertentu), adapter membentuk
 * `WordToken` synthetic dari split whitespace `text` tanpa timestamp /
 * `asrConfidence` — tetap dapat dipakai oleh `alignAndScore`.
 */

import type { WordToken } from '@/domain/scoring';
import {
  asrCloudResponseSchema,
  type ASRCloudResponse,
  type ASRCloudWord,
} from '@/ai/schemas';
import type {
  ASRAdapter,
  ASRTranscribeOptions,
  ASRTranscriptionPayload,
} from '@/ai/adapters/types';
import { aiErr, ok, type AIError, type Result } from '@/ai/types';

/** Konfigurasi adapter untuk satu panggilan. */
export interface CloudASRConfig {
  /**
   * Endpoint OpenAI-compatible. Default: Groq.
   * Bentuk umum: `<baseUrl>/audio/transcriptions`.
   */
  baseUrl: string;
  /** API key Learner (BYOK). Dipasok per panggilan, tidak dipersistensi. */
  apiKey: string;
  /**
   * Model id. Default Groq:
   *   - `'whisper-large-v3'` (akurasi penuh)
   *   - `'whisper-large-v3-turbo'` / `'distil-whisper-large-v3-en'`
   *     untuk latensi rendah.
   */
  model: string;
  /** Format file audio (mis. `'audio/webm'`); dipakai untuk nama field. */
  fileMimeType?: string;
  /** Optional fetch override (untuk testing). */
  fetchImpl?: typeof fetch;
}

/** Default endpoint Groq sesuai design decisions. */
const DEFAULT_GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

/** Timeout default cloud ASR. */
const DEFAULT_TIMEOUT_MS = 10_000;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Mapping HTTP status → kategori `AIError`. */
function classifyHttpError(status: number): AIError['kind'] {
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'quota';
  if (status >= 500) return 'network';
  return 'unknown';
}

/** Bersihkan teks kata: trim spasi/punctuation tepi yang dikirim Whisper. */
function cleanWordText(raw: string): string {
  // Whisper biasanya mengembalikan token dengan leading space (mis. " hello").
  return raw.trim();
}

/**
 * Konversi `ASRCloudWord` (Whisper verbose_json word) ke `WordToken`
 * domain. Field opsional di-pertahankan hanya jika ada (kompat dengan
 * `exactOptionalPropertyTypes`).
 */
function toWordToken(word: ASRCloudWord): WordToken | null {
  const text = cleanWordText(word.word);
  if (text.length === 0) return null;
  const startMs = word.start !== undefined ? word.start * 1000 : undefined;
  const endMs = word.end !== undefined ? word.end * 1000 : undefined;
  const conf = word.probability ?? word.confidence;

  const token: WordToken = { text };
  if (startMs !== undefined) token.startMs = startMs;
  if (endMs !== undefined) token.endMs = endMs;
  if (conf !== undefined) token.asrConfidence = conf;
  return token;
}

/**
 * Ekstraksi `WordToken[]` dari respons Whisper verbose_json. Prioritas:
 *   1. `response.words[]` (top-level word timestamps; default Groq).
 *   2. `response.segments[].words[]` (word timestamps di dalam segment).
 *   3. Fallback: split `response.text` per whitespace tanpa timestamp.
 */
function extractWordTokens(response: ASRCloudResponse): WordToken[] {
  const collected: WordToken[] = [];

  if (response.words && response.words.length > 0) {
    for (const w of response.words) {
      const tk = toWordToken(w);
      if (tk) collected.push(tk);
    }
    if (collected.length > 0) return collected;
  }

  if (response.segments && response.segments.length > 0) {
    for (const seg of response.segments) {
      if (!seg.words) continue;
      for (const w of seg.words) {
        const tk = toWordToken(w);
        if (tk) collected.push(tk);
      }
    }
    if (collected.length > 0) return collected;
  }

  // Fallback final: split text mentah.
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
 * Buat instance `ASRAdapter` untuk endpoint OpenAI-compatible Whisper.
 *
 * Adapter sengaja factory (bukan class) agar API key dan konfigurasi
 * lain dipasok per panggilan via closure tanpa state global.
 */
export function createCloudASRAdapter(config: CloudASRConfig): ASRAdapter {
  const baseUrl = (config.baseUrl ?? DEFAULT_GROQ_BASE_URL).replace(/\/+$/u, '');
  const fetchImpl = config.fetchImpl ?? fetch;

  return {
    async transcribe(
      audio: Blob,
      opts: ASRTranscribeOptions,
    ): Promise<Result<ASRTranscriptionPayload, AIError>> {
      const timeoutMs = opts.timeoutMs > 0 ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;

      // Sudah aborted sebelum dimulai → langsung timeout.
      if (opts.signal?.aborted) {
        return aiErr('timeout', 'ASR cloud aborted before start');
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onExternalAbort = () => controller.abort();
      opts.signal?.addEventListener('abort', onExternalAbort, { once: true });

      try {
        const form = new FormData();
        const fileName = `audio.${guessExtension(config.fileMimeType ?? audio.type)}`;
        form.append('file', audio, fileName);
        form.append('model', config.model);
        form.append('response_format', 'verbose_json');
        form.append('language', opts.lang);
        // Word-level timestamps (sesuai Whisper API param Groq).
        form.append('timestamp_granularities[]', 'word');
        form.append('timestamp_granularities[]', 'segment');

        let response: Response;
        try {
          response = await fetchImpl(`${baseUrl}/audio/transcriptions`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${config.apiKey}`,
              // Cegah caching baik di SW maupun proxy intermediate.
              'Cache-Control': 'no-store',
            },
            body: form,
            signal: controller.signal,
          });
        } catch (e) {
          // AbortError → timeout; lainnya → network.
          const isAbort =
            e instanceof DOMException
              ? e.name === 'AbortError'
              : (e as { name?: string } | undefined)?.name === 'AbortError';
          if (isAbort) {
            return aiErr('timeout', `ASR cloud timeout after ${timeoutMs}ms`, e);
          }
          return aiErr('network', 'ASR cloud network error', e);
        }

        if (!response.ok) {
          const kind = classifyHttpError(response.status);
          let bodyText = '';
          try {
            bodyText = await response.text();
          } catch {
            /* ignore */
          }
          return aiErr(
            kind,
            `ASR cloud HTTP ${response.status}`,
            bodyText || undefined,
          );
        }

        let json: unknown;
        try {
          json = await response.json();
        } catch (e) {
          return aiErr('schema', 'ASR cloud response is not JSON', e);
        }

        const parsed = asrCloudResponseSchema.safeParse(json);
        if (!parsed.success) {
          return aiErr(
            'schema',
            'ASR cloud response failed schema validation',
            parsed.error.issues,
          );
        }

        const words = extractWordTokens(parsed.data);
        const payload: ASRTranscriptionPayload = { words };
        if (parsed.data.text) payload.text = parsed.data.text;
        return ok(payload);
      } finally {
        clearTimeout(timer);
        opts.signal?.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

/** Tebak ekstensi file dari MIME type untuk multipart filename. */
function guessExtension(mime: string): string {
  if (!mime) return 'webm';
  const sub = mime.split(';')[0]?.split('/')[1] ?? 'webm';
  // `audio/x-m4a` → `m4a`; `audio/webm;codecs=opus` → `webm`.
  return sub.replace(/^x-/u, '');
}
