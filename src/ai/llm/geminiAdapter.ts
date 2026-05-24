/**
 * Adapter LLM Google Gemini — secondary default per design.md > Design
 * Decisions Highlight ("LLM (fallback): Google Gemini ... via
 * `https://generativelanguage.googleapis.com` (OpenAI-compat endpoint
 * atau thin adapter)").
 *
 * Sumber kebenaran:
 *   - design.md > 4.1 (Adapter Interfaces).
 *   - design.md > 4.6 (Multi-Provider Fallback Strategy) — Gemini
 *     sebagai secondary slot, dipanggil saat primary (Groq) gagal
 *     dengan trigger {timeout, 5xx, 429, schema invalid, network}.
 *   - tasks.md > 10.3.
 *
 * Validates Requirements 12.3, 14.2, 14.5, 14.6.
 *
 * Strategi:
 *   1. Default jalur via endpoint OpenAI-compatibility Gemini di
 *      `https://generativelanguage.googleapis.com/v1beta/openai`. Pada
 *      jalur ini permintaan dan respons memakai shape OpenAI Chat
 *      Completions, sehingga seluruh logika delegasi ke
 *      {@link callOpenAICompatChat}.
 *   2. Bila Learner mengonfigurasi `baseUrl` lain (mis. proxy
 *      perusahaan) atau provider memutus dukungan compat di masa
 *      depan, adapter dapat memakai mode `'native'` melalui
 *      {@link createGeminiAdapter} yang melakukan thin shim:
 *      mengonversi `ChatPrompt` ke body native
 *      `:generateContent` lalu menormalkan respons kembali ke shape
 *      OpenAI sebelum diserahkan ke validator Zod.
 *
 * Catatan privasi: API key Gemini di endpoint native dikirim sebagai
 * query parameter `?key=...`. Adapter:
 *   - Menyimpan key hanya pada permintaan satu kali (closure call,
 *     bukan instance).
 *   - Tidak mencatat URL lengkap ke `cause`/log; pesan error hanya
 *     berisi status HTTP. Ini selaras Req 14.2.
 */

import type {
  ChatMessage,
  ChatPrompt,
  LLMAdapter,
  LLMGenerateOptions,
} from '@/ai/adapters/types';
import { callOpenAICompatChat } from '@/ai/llm/openAiCompatBase';
import { aiErr, ok, type AIError, type Result } from '@/ai/types';
import { z } from 'zod';

/** Endpoint OpenAI-compatibility Gemini (mode default). */
export const GEMINI_OPENAI_COMPAT_BASE_URL =
  'https://generativelanguage.googleapis.com/v1beta/openai';

/** Endpoint native Gemini (mode `'native'`). */
export const GEMINI_NATIVE_BASE_URL =
  'https://generativelanguage.googleapis.com/v1beta';

/** Model default Gemini secondary slot sesuai design decisions. */
export const GEMINI_DEFAULT_MODEL = 'gemini-2.0-flash';

/**
 * Mode jalur Gemini.
 * - `'openai_compat'` (default): POST `{baseUrl}/chat/completions`
 *   memakai shape OpenAI; tidak ada normalisasi ekstra.
 * - `'native'`: POST `{baseUrl}/models/{model}:generateContent?key=...`
 *   dan adapter melakukan shim request/response.
 */
export type GeminiMode = 'openai_compat' | 'native';

/** Konfigurasi opsional factory adapter Gemini. */
export interface GeminiAdapterOptions {
  /**
   * Pilih jalur protokol. Default `'openai_compat'` selaras design
   * decisions highlight.
   */
  mode?: GeminiMode;
  /** Override fetch untuk testing. */
  fetchImpl?: typeof fetch;
}

/**
 * Buat instance {@link LLMAdapter} untuk Gemini. Adapter mengekspos
 * antarmuka OpenAI-compatible identik dengan Groq agar orchestrator
 * (lihat task 10.11) dapat menukar slot primary/secondary tanpa
 * perlakuan khusus.
 */
export function createGeminiAdapter(
  opts: GeminiAdapterOptions = {},
): LLMAdapter {
  const mode: GeminiMode = opts.mode ?? 'openai_compat';

  return {
    async generate<T>(
      prompt: ChatPrompt,
      genOpts: LLMGenerateOptions<T>,
    ): Promise<Result<T, AIError>> {
      if (mode === 'openai_compat') {
        const callOpts = {
          ...genOpts,
          ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
        };
        return callOpenAICompatChat<T>(prompt, callOpts);
      }
      return callGeminiNative<T>(prompt, genOpts, opts.fetchImpl);
    },
  };
}

/* ------------------------------------------------------------------ */
/* Native shim                                                         */
/* ------------------------------------------------------------------ */

/**
 * Body native `:generateContent` (subset minimum yang dipakai shim).
 * Lihat https://ai.google.dev/api/generate-content.
 */
interface GeminiNativeRequest {
  contents: {
    role: 'user' | 'model';
    parts: { text: string }[];
  }[];
  systemInstruction?: { parts: { text: string }[] };
  generationConfig?: {
    temperature?: number;
    maxOutputTokens?: number;
    responseMimeType?: 'application/json' | 'text/plain';
  };
}

/** Skema respons native — hanya field yang dipakai shim. */
const geminiNativeResponseSchema = z
  .object({
    candidates: z
      .array(
        z
          .object({
            content: z
              .object({
                parts: z
                  .array(z.object({ text: z.string() }).passthrough())
                  .optional(),
              })
              .passthrough()
              .optional(),
          })
          .passthrough(),
      )
      .optional(),
  })
  .passthrough();

/** Konversi `ChatPrompt` (OpenAI shape) → `GeminiNativeRequest`. */
function toNativeRequest(prompt: ChatPrompt): GeminiNativeRequest {
  const systemMessages = prompt.messages.filter((m) => m.role === 'system');
  const nonSystem = prompt.messages.filter((m) => m.role !== 'system');

  const contents = nonSystem.map<GeminiNativeRequest['contents'][number]>(
    (m: ChatMessage) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }),
  );

  const req: GeminiNativeRequest = { contents };

  if (systemMessages.length > 0) {
    req.systemInstruction = {
      parts: systemMessages.map((m) => ({ text: m.content })),
    };
  }

  const generationConfig: NonNullable<GeminiNativeRequest['generationConfig']> = {};
  if (prompt.temperature !== undefined) {
    generationConfig.temperature = prompt.temperature;
  }
  if (prompt.maxTokens !== undefined) {
    generationConfig.maxOutputTokens = prompt.maxTokens;
  }
  if (prompt.responseFormat === 'json_object') {
    generationConfig.responseMimeType = 'application/json';
  }
  if (Object.keys(generationConfig).length > 0) {
    req.generationConfig = generationConfig;
  }

  return req;
}

/** Buang fence Markdown ```json ... ``` jika ada (sama seperti compat). */
function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('```')) return trimmed;
  return trimmed
    .replace(/^```[\w-]*\s*\n?/u, '')
    .replace(/\n?```\s*$/u, '')
    .trim();
}

/** Mapping HTTP status → kategori `AIError`. */
function classifyHttpError(status: number): AIError['kind'] {
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'quota';
  if (status >= 500) return 'network';
  return 'unknown';
}

/** Cek error AbortController. */
function isAbortError(e: unknown): boolean {
  if (e instanceof DOMException) return e.name === 'AbortError';
  const name = (e as { name?: string } | undefined)?.name;
  return name === 'AbortError';
}

async function callGeminiNative<T>(
  prompt: ChatPrompt,
  opts: LLMGenerateOptions<T>,
  fetchImpl?: typeof fetch,
): Promise<Result<T, AIError>> {
  const { schema, timeoutMs, config, signal } = opts;

  if (signal?.aborted) {
    return aiErr('timeout', 'LLM aborted before start');
  }

  const baseUrl = config.baseUrl.replace(/\/+$/u, '');
  // Note: API key di query parameter sengaja TIDAK dimasukkan ke
  // `cause` atau pesan error — hanya status HTTP yang dilog (Req 14.2).
  const url = `${baseUrl}/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
  const fetchFn = fetchImpl ?? fetch;

  const controller = new AbortController();
  let internalAbort = false;
  let externalAbort = false;
  const timer = setTimeout(() => {
    internalAbort = true;
    controller.abort();
  }, timeoutMs > 0 ? timeoutMs : 1);
  const onExternalAbort = (): void => {
    externalAbort = true;
    controller.abort();
  };
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const body: GeminiNativeRequest = toNativeRequest(prompt);

    let response: Response;
    try {
      response = await fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (e) {
      if (isAbortError(e)) {
        if (internalAbort) {
          return aiErr('timeout', `LLM timeout after ${timeoutMs}ms`);
        }
        if (externalAbort) {
          return aiErr('timeout', 'LLM aborted by caller');
        }
        return aiErr('timeout', 'LLM aborted', e);
      }
      return aiErr('network', 'LLM network error', e);
    }

    if (!response.ok) {
      const kind = classifyHttpError(response.status);
      let bodyText = '';
      try {
        bodyText = await response.text();
      } catch {
        /* ignore */
      }
      return aiErr(kind, `LLM HTTP ${response.status}`, bodyText || undefined);
    }

    let envelope: unknown;
    try {
      envelope = await response.json();
    } catch (e) {
      return aiErr('schema', 'LLM response is not JSON', e);
    }

    const env = geminiNativeResponseSchema.safeParse(envelope);
    if (!env.success) {
      return aiErr(
        'schema',
        'Gemini native response failed shape validation',
        env.error.issues,
      );
    }

    const parts = env.data.candidates?.[0]?.content?.parts;
    const content = parts?.map((p) => p.text).join('') ?? '';
    if (content.length === 0) {
      return aiErr('schema', 'Gemini native response missing candidates[0].content.parts');
    }

    const wantsJson = (prompt.responseFormat ?? 'text') === 'json_object';
    let parsedRaw: unknown;
    if (wantsJson) {
      try {
        parsedRaw = JSON.parse(stripJsonCodeFence(content));
      } catch (e) {
        return aiErr('schema', 'LLM JSON content failed to parse', e);
      }
    } else {
      parsedRaw = content;
    }

    const parsed = schema.safeParse(parsedRaw);
    if (!parsed.success) {
      return aiErr(
        'schema',
        'LLM response failed schema validation',
        parsed.error.issues,
      );
    }
    return ok(parsed.data);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
