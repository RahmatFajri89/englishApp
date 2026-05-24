/**
 * Conversation Hint (LLM) — task 10.8.
 *
 * Sumber kebenaran:
 *   - design.md > 4.5 (Conversation Tutor — "minta bantuan").
 *   - tasks.md > 10.8.
 *
 * Validates Requirements 8.4.
 *
 * Modul ini ekspos satu fungsi {@link hint} yang:
 *
 *   1. Mengubah riwayat {@link ConversationTurn} menjadi urutan
 *      `ChatMessage` agar LLM mengetahui konteks percakapan saat
 *      Learner menekan tombol "minta bantuan".
 *
 *   2. Memanggil `LLMAdapter.generate` dengan
 *      `responseFormat='json_object'` dan `timeoutMs=3000` (Req 8.4 —
 *      "tepat satu saran kalimat berikutnya … paling lama 3 detik").
 *
 *   3. Menjalankan {@link truncateHint} pasca-parse pada `en` dan `id`
 *      agar masing-masing tidak melebihi 150 karakter (Req 8.4). Kami
 *      memilih truncation pasca-parse alih-alih reject saat sedikit
 *      melewati batas — UX > strict reject.
 *
 * Modul tidak memegang state atau API key — `LLMProviderRuntimeConfig`
 * dipasok per panggilan oleh caller (Req 14.2).
 */

import type {
  ChatMessage,
  ChatPrompt,
  LLMAdapter,
  LLMProviderRuntimeConfig,
} from '@/ai/adapters/types';
import {
  conversationHintSchema,
  type ConversationHintResponse,
} from '@/ai/schemas';
import { ok, type AIError, type Result } from '@/ai/types';
import type { ConversationTurn } from '@/domain/entities';
import { truncateHint } from '@/domain/validation/text';

/* ------------------------------------------------------------------ */
/* Public types                                                        */
/* ------------------------------------------------------------------ */

/** Hasil sukses {@link hint}. */
export type HintResult = ConversationHintResponse;

/** Opsi runtime untuk {@link hint}. */
export interface HintOptions {
  /** Sinyal pembatalan eksternal. */
  signal?: AbortSignal;
  /** Skenario percakapan opsional (mis. `'ordering_food'`). */
  scenario?: string;
}

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/**
 * Anggaran waktu hint percakapan. Req 8.4: "paling lama 3 detik".
 */
export const HINT_TIMEOUT_MS = 3_000;

/** Batas karakter per bahasa pada hint (Req 8.4). */
export const HINT_MAX_CHARS = 150;

/* ------------------------------------------------------------------ */
/* Prompt builders                                                     */
/* ------------------------------------------------------------------ */

/**
 * System prompt: instruksi LLM untuk memberi satu saran kalimat
 * berikut yang dapat dipakai Learner — dwibahasa EN/ID, masing-masing
 * ≤150 karakter (Req 8.4).
 */
function buildSystemPrompt(scenario: string | undefined): string {
  const scenarioLine = scenario
    ? `Conversation scenario: ${scenario}.`
    : 'Conversation scenario: open-ended small talk.';
  return [
    'You are a helpful English conversation coach for an Indonesian learner.',
    scenarioLine,
    'The learner asked for help. Suggest exactly ONE natural next sentence that the learner could say to continue the conversation.',
    'Return ONLY a JSON object that exactly matches this schema:',
    '{',
    '  "en": <English suggestion, at most 150 characters>,',
    '  "id": <Bahasa Indonesia translation of the same suggestion, at most 150 characters>',
    '}',
    'Constraints:',
    '- Provide exactly ONE sentence in each language; no alternatives.',
    '- Each value MUST be 150 characters or fewer.',
    '- Both values MUST be non-empty.',
    '- Do not include prose, markdown, or code fences. Return raw JSON only.',
  ].join('\n');
}

/**
 * Konversi satu {@link ConversationTurn} menjadi {@link ChatMessage}.
 */
function turnToMessage(turn: ConversationTurn): ChatMessage {
  return {
    role: turn.speaker === 'learner' ? 'user' : 'assistant',
    content: turn.text,
  };
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Hasilkan satu hint dwibahasa untuk Learner.
 *
 * @param history Riwayat percakapan sebelumnya (urutan kronologis);
 *                boleh kosong bila Learner menekan hint sebelum
 *                berbicara.
 * @param llm     Adapter LLM.
 * @param config  Konfigurasi runtime (sudah didekripsi).
 * @param opts    Opsi runtime (`signal`, `scenario`).
 *
 * @returns
 *   - `Ok({en, id})` dengan keduanya sudah dipotong ≤150 karakter
 *     (`truncateHint`) untuk menjamin Req 8.4 walau LLM sedikit
 *     melebihi batas.
 *   - `Err(AIError)` dari adapter (`auth`, `quota`, `timeout`,
 *     `network`, `schema`, `unknown`).
 */
export async function hint(
  history: ConversationTurn[],
  llm: LLMAdapter,
  config: LLMProviderRuntimeConfig,
  opts: HintOptions = {},
): Promise<Result<HintResult, AIError>> {
  const messages: ChatMessage[] = [
    { role: 'system', content: buildSystemPrompt(opts.scenario) },
    ...history.map(turnToMessage),
    {
      role: 'user',
      content:
        'Please suggest one natural English sentence I could say next, with its Bahasa Indonesia translation.',
    },
  ];

  const prompt: ChatPrompt = {
    messages,
    temperature: 0.3,
    responseFormat: 'json_object',
  };

  const generateOpts = {
    schema: conversationHintSchema,
    timeoutMs: HINT_TIMEOUT_MS,
    config,
    ...(opts.signal ? { signal: opts.signal } : {}),
  };

  const res = await llm.generate<HintResult>(prompt, generateOpts);
  if (!res.ok) return res;

  // Enforce 150-char cap pasca-parse (Req 8.4). truncateHint memotong
  // di batas whitespace terakhir dan menghasilkan string non-kosong
  // selama input non-kosong; schema sudah menjamin `min(1)`.
  const trimmed: HintResult = {
    en: truncateHint(res.value.en, HINT_MAX_CHARS),
    id: truncateHint(res.value.id, HINT_MAX_CHARS),
  };
  return ok(trimmed);
}
