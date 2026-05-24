/**
 * Helper bersama untuk adapter LLM OpenAI-compatible.
 *
 * Sumber kebenaran:
 *   - design.md > 4.1 (Adapter Interfaces).
 *   - design.md > 4.6 (Multi-Provider Fallback Strategy) — adapter LLM
 *     mengekspos antarmuka OpenAI-compatible meski provider native
 *     berbeda (Groq native, Gemini via endpoint OpenAI-compat).
 *   - tasks.md > 10.3 — "Common helper `src/ai/llm/openAiCompatBase.ts`
 *     untuk fetch + AbortController + parse JSON + Zod validation
 *     (deduplicate logic)".
 *
 * Validates Requirements 12.3, 14.2, 14.5, 14.6.
 *
 * Modul ini ekspos `callOpenAICompatChat<T>()` yang:
 *   1. Mengirim POST `{baseUrl}/chat/completions` dengan body
 *      `{model, messages, temperature?, max_tokens?, response_format?}`.
 *   2. Mengikat `AbortController` ke `timeoutMs` dan ke `opts.signal`
 *      eksternal sehingga adapter tidak mengulang boilerplate timeout.
 *   3. Memetakan status HTTP ke {@link AIError}:
 *        - 401 / 403 → `auth`
 *        - 429       → `quota`
 *        - 5xx / network throw → `network`
 *        - AbortError → `timeout`
 *   4. Mengekstrak `choices[0].message.content`, men-strip code-fence
 *      Markdown opsional, lalu `JSON.parse` jika `responseFormat ==
 *      'json_object'` (default untuk skema struktural).
 *   5. Memvalidasi hasil terhadap `opts.schema` Zod; mismatch →
 *      `AIError.kind='schema'` dengan `cause` berisi `issues[]`.
 *
 * Kontrak privasi (Req 14.2):
 *   - API key hanya dipakai sekali pada header `Authorization` dan
 *     tidak pernah masuk ke `cause` / pesan error / log.
 *   - Header `Cache-Control: no-store` ditegaskan agar service worker
 *     atau proxy intermediate tidak meng-cache prompt Learner.
 */

import type { z } from 'zod';

import type {
  ChatPrompt,
  LLMGenerateOptions,
} from '@/ai/adapters/types';
import { aiErr, ok, type AIError, type Result } from '@/ai/types';

/* ------------------------------------------------------------------ */
/* Public types                                                        */
/* ------------------------------------------------------------------ */

/**
 * Konfigurasi panggilan satu kali ke endpoint chat OpenAI-compat.
 * `LLMGenerateOptions` digabung dengan override per-adapter via
 * `extraHeaders` (mis. Gemini menambahkan `x-goog-api-client`).
 */
export interface OpenAICompatCallOptions<T> extends LLMGenerateOptions<T> {
  /**
   * Header tambahan provider-specific. Tidak boleh menimpa
   * `Authorization` atau `Cache-Control` yang sudah dipasang helper.
   */
  extraHeaders?: Record<string, string>;
  /** Override fetch implementation untuk testing. */
  fetchImpl?: typeof fetch;
  /**
   * Ubah body request sebelum dikirim. Dipakai adapter untuk
   * menambahkan field provider-specific (mis. `top_k` Gemini) tanpa
   * mengubah kontrak shared.
   */
  transformBody?: (body: ChatCompletionRequestBody) => ChatCompletionRequestBody;
}

/**
 * Bentuk body OpenAI-compatible. Field tambahan provider boleh
 * disisipkan via `transformBody` di `OpenAICompatCallOptions`.
 */
export interface ChatCompletionRequestBody {
  model: string;
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
  temperature?: number;
  max_tokens?: number;
  response_format?: { type: 'json_object' | 'text' };
  [extra: string]: unknown;
}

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

/**
 * Buang fence Markdown ```json ... ``` yang kadang dikembalikan model
 * meski diminta JSON. Hanya melepas pasangan fence terluar; isi tidak
 * disentuh.
 */
function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('```')) return trimmed;
  // Hapus baris pertama (```lang) dan baris penutup (```).
  const withoutOpen = trimmed.replace(/^```[\w-]*\s*\n?/u, '');
  return withoutOpen.replace(/\n?```\s*$/u, '').trim();
}

/**
 * Bangun `AbortController` yang abort otomatis pada `timeoutMs` atau
 * saat `external` di-abort. Mengembalikan controller + cleanup fn yang
 * harus dipanggil pada `finally`.
 */
function setupAbort(timeoutMs: number, external?: AbortSignal): {
  controller: AbortController;
  cleanup: () => void;
  isInternalAbort: () => boolean;
  isExternalAbort: () => boolean;
} {
  const controller = new AbortController();
  let internalAbort = false;
  let externalAbort = false;

  const onTimeout = (): void => {
    internalAbort = true;
    controller.abort();
  };
  const onExternalAbort = (): void => {
    externalAbort = true;
    controller.abort();
  };

  const timer = setTimeout(onTimeout, timeoutMs);
  external?.addEventListener('abort', onExternalAbort, { once: true });

  return {
    controller,
    cleanup: () => {
      clearTimeout(timer);
      external?.removeEventListener('abort', onExternalAbort);
    },
    isInternalAbort: () => internalAbort,
    isExternalAbort: () => externalAbort,
  };
}

/** Cek apakah error berasal dari AbortController. */
function isAbortError(e: unknown): boolean {
  if (e instanceof DOMException) return e.name === 'AbortError';
  const name = (e as { name?: string } | undefined)?.name;
  return name === 'AbortError';
}

/* ------------------------------------------------------------------ */
/* Response shape (OpenAI Chat Completions)                            */
/* ------------------------------------------------------------------ */

/**
 * Bentuk minimum respons OpenAI Chat Completions. Hanya `choices[].
 * message.content` yang dipakai helper; field lain di-passthrough
 * untuk kompat masa depan.
 */
interface OpenAIChatCompletionEnvelope {
  choices?: { message?: { content?: string | null } }[];
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Panggil endpoint `chat/completions` OpenAI-compat dan kembalikan
 * `Result<T, AIError>` di mana `T` adalah hasil parse Zod terhadap
 * `choices[0].message.content`.
 *
 * Caller (adapter konkret) menyusun `prompt`, `opts.schema`, dan
 * `opts.config` (sudah berisi plaintext `apiKey` hasil dekripsi).
 *
 * @example
 *   const res = await callOpenAICompatChat({
 *     messages: [{ role: 'user', content: 'ping' }],
 *     responseFormat: 'json_object',
 *   }, {
 *     schema: pingSchema,
 *     timeoutMs: 5000,
 *     config: { providerId: 'groq', baseUrl, model, apiKey },
 *   });
 */
export async function callOpenAICompatChat<T>(
  prompt: ChatPrompt,
  opts: OpenAICompatCallOptions<T>,
): Promise<Result<T, AIError>> {
  const { schema, timeoutMs, config, signal, extraHeaders, fetchImpl, transformBody } =
    opts;

  if (signal?.aborted) {
    return aiErr('timeout', 'LLM aborted before start');
  }

  const baseUrl = config.baseUrl.replace(/\/+$/u, '');
  const url = `${baseUrl}/chat/completions`;
  const fetchFn = fetchImpl ?? fetch;

  const baseBody: ChatCompletionRequestBody = {
    model: config.model,
    messages: prompt.messages.map((m) => ({ role: m.role, content: m.content })),
  };
  if (prompt.temperature !== undefined) baseBody.temperature = prompt.temperature;
  if (prompt.maxTokens !== undefined) baseBody.max_tokens = prompt.maxTokens;
  if (prompt.responseFormat) {
    baseBody.response_format = { type: prompt.responseFormat };
  }
  const body = transformBody ? transformBody(baseBody) : baseBody;

  const { controller, cleanup, isInternalAbort, isExternalAbort } = setupAbort(
    timeoutMs > 0 ? timeoutMs : 1,
    signal,
  );

  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
      // Cegah caching baik di SW maupun proxy intermediate (privacy).
      'Cache-Control': 'no-store',
      ...extraHeaders,
    };

    let response: Response;
    try {
      response = await fetchFn(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (e) {
      if (isAbortError(e)) {
        if (isInternalAbort()) {
          return aiErr('timeout', `LLM timeout after ${timeoutMs}ms`);
        }
        if (isExternalAbort()) {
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
      return aiErr(
        kind,
        `LLM HTTP ${response.status}`,
        bodyText || undefined,
      );
    }

    let envelope: unknown;
    try {
      envelope = await response.json();
    } catch (e) {
      return aiErr('schema', 'LLM response is not JSON', e);
    }

    const content = extractMessageContent(envelope);
    if (content === null) {
      return aiErr(
        'schema',
        'LLM response missing choices[0].message.content',
      );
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

    return validateWithSchema(parsedRaw, schema);
  } finally {
    cleanup();
  }
}

/* ------------------------------------------------------------------ */
/* Internals                                                           */
/* ------------------------------------------------------------------ */

function extractMessageContent(envelope: unknown): string | null {
  const env = envelope as OpenAIChatCompletionEnvelope | null | undefined;
  const choice = env?.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content !== 'string' || content.length === 0) return null;
  return content;
}

function validateWithSchema<T>(
  raw: unknown,
  schema: z.ZodType<T>,
): Result<T, AIError> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return aiErr(
      'schema',
      'LLM response failed schema validation',
      parsed.error.issues,
    );
  }
  return ok(parsed.data);
}
