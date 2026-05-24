/**
 * Adapter LLM Groq — primary default per design.md > Design Decisions
 * Highlight ("LLM (primary): Groq OpenAI-compatible API
 * `https://api.groq.com/openai/v1` — model default
 * `llama-3.3-70b-versatile`").
 *
 * Sumber kebenaran:
 *   - design.md > 4.1 (Adapter Interfaces).
 *   - design.md > 4.6 (Multi-Provider Fallback Strategy) — Groq sebagai
 *     primary slot, gagal → failover ke Gemini secondary.
 *   - tasks.md > 10.3.
 *
 * Validates Requirements 12.3, 14.2, 14.5, 14.6.
 *
 * Adapter ini sangat tipis: Groq menggunakan endpoint OpenAI-compat
 * murni, jadi seluruh logika (timeout, AbortController, parse JSON,
 * Zod validation, mapping HTTP error) didelegasikan ke
 * {@link callOpenAICompatChat} di `openAiCompatBase.ts`.
 *
 * Adapter dibangun sebagai factory tanpa state agar:
 *   1. API key & base URL bisa dirotasi tanpa rebuild instance.
 *   2. Tidak ada caching kunci (Req 14.2) — caller meneruskan
 *      `LLMProviderRuntimeConfig` per panggilan.
 */

import type {
  ChatPrompt,
  LLMAdapter,
  LLMGenerateOptions,
} from '@/ai/adapters/types';
import { callOpenAICompatChat } from '@/ai/llm/openAiCompatBase';
import type { AIError, Result } from '@/ai/types';

/** Base URL default Groq OpenAI-compat (lihat design.md). */
export const GROQ_DEFAULT_BASE_URL = 'https://api.groq.com/openai/v1';

/** Model default Groq sesuai design decisions highlight. */
export const GROQ_DEFAULT_MODEL = 'llama-3.3-70b-versatile';

/** Konfigurasi opsional yang dipakai factory adapter Groq. */
export interface GroqAdapterOptions {
  /** Override fetch untuk testing. */
  fetchImpl?: typeof fetch;
}

/**
 * Buat instance {@link LLMAdapter} untuk Groq.
 *
 * `opts.config.providerId` di sisi caller diharapkan `'groq'`, tetapi
 * adapter tidak memvalidasinya — orchestrator memilih adapter yang
 * sesuai per slot (primary/secondary).
 */
export function createGroqAdapter(opts: GroqAdapterOptions = {}): LLMAdapter {
  return {
    async generate<T>(
      prompt: ChatPrompt,
      genOpts: LLMGenerateOptions<T>,
    ): Promise<Result<T, AIError>> {
      const callOpts = {
        ...genOpts,
        ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
      };
      return callOpenAICompatChat<T>(prompt, callOpts);
    },
  };
}
