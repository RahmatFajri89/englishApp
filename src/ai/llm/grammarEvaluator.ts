/**
 * Grammar Evaluator (LLM) — task 10.4.
 *
 * Sumber kebenaran:
 *   - design.md > 4.3 (Grammar Evaluator).
 *   - design.md > 4.6 (Multi-Provider Fallback Strategy).
 *   - tasks.md > 10.4.
 *
 * Validates Requirements 3.2, 3.3, 3.5, 12.3.
 *
 * Modul ini ekspos dua fungsi:
 *
 *   1. {@link evaluate} — entry-point fitur yang:
 *        a. Validasi panjang teks Learner 20–2000 kata sebelum
 *           panggilan LLM (Req 3.6); di luar rentang →
 *           `Err({kind:'schema'})` agar UI tidak memanggil LLM secara
 *           sia-sia.
 *        b. Bangun prompt sistem + user, panggil
 *           `LLMAdapter.generate` dengan `responseFormat='json_object'`
 *           dan `timeoutMs=15000` (Req 3.2).
 *        c. Output: `Ok({corrections, scores})` atau `Err(AIError)`.
 *
 *   2. {@link parseGrammarResponse} — parser respons mentah independen
 *      dari adapter, dipakai oleh Property 8 PBT (tasks.md > 10.5)
 *      untuk memvalidasi shape lintas-provider (Groq + Gemini).
 *      Memvalidasi:
 *        - `span.start < span.end` per correction.
 *        - `category ∈ enum 10 nilai`.
 *        - `severity ∈ {minor, major}`.
 *        - `scores.{grammar,vocabulary,writing_coherence,writing_mechanics}`
 *          integer 0..100.
 *
 * Tidak memegang state atau API key — `LLMProviderRuntimeConfig`
 * dipasok per panggilan oleh caller (Req 14.2). Adapter menangani
 * mapping HTTP → AIError; modul ini hanya menyusun prompt dan
 * memvalidasi shape respons.
 */

import type {
  ChatMessage,
  ChatPrompt,
  LLMAdapter,
  LLMProviderRuntimeConfig,
} from '@/ai/adapters/types';
import {
  GRAMMAR_CATEGORY_VALUES,
  grammarResponseSchema,
  type GrammarResponse,
} from '@/ai/schemas';
import { aiErr, ok, type AIError, type Result } from '@/ai/types';
import { isValidWordCount } from '@/domain/validation/wordCount';

/* ------------------------------------------------------------------ */
/* Public types                                                        */
/* ------------------------------------------------------------------ */

/**
 * Hasil sukses {@link evaluate} — sengaja diturunkan langsung dari
 * {@link GrammarResponse} agar UI tidak melihat detail Zod parse-time.
 */
export type GrammarEvaluation = GrammarResponse;

/** Opsi runtime untuk {@link evaluate}. */
export interface GrammarEvaluateOptions {
  /** Sinyal pembatalan eksternal (mis. dari orchestrator). */
  signal?: AbortSignal;
}

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/**
 * Anggaran waktu Grammar_Evaluator. Req 3.2 + design.md > 4.3:
 * "Timeout 15 detik".
 */
export const GRAMMAR_TIMEOUT_MS = 15_000;

/* ------------------------------------------------------------------ */
/* Prompt builders                                                     */
/* ------------------------------------------------------------------ */

/**
 * System prompt: instruksi LLM untuk mengembalikan JSON ketat sesuai
 * skema design.md > 4.3. Daftar kategori dipasok dari
 * `GRAMMAR_CATEGORY_VALUES` agar tidak menjadi sumber kebenaran ganda.
 *
 * Tetap dalam Bahasa Inggris karena payload prompt biasanya lebih
 * stabil di model OpenAI-compat untuk instruksi struktural; UI akan
 * memformat ulang error ke ID di lapisan presentasi.
 */
function buildSystemPrompt(): string {
  const categoryList = GRAMMAR_CATEGORY_VALUES.join(', ');
  return [
    'You are an English grammar evaluator for an Indonesian learner.',
    'Analyze the learner text and return ONLY a JSON object that exactly matches this schema:',
    '{',
    '  "corrections": [',
    '    {',
    '      "span": { "start": <int>, "end": <int> },',
    '      "original": <string>,',
    '      "suggestion": <string>,',
    `      "category": <one of: ${categoryList}>,`,
    '      "severity": <"minor" | "major">',
    '    }',
    '  ],',
    '  "scores": {',
    '    "grammar": <int 0-100>,',
    '    "vocabulary": <int 0-100>,',
    '    "writing_coherence": <int 0-100>,',
    '    "writing_mechanics": <int 0-100>',
    '  }',
    '}',
    'Constraints:',
    '- span.start and span.end are character offsets into the learner text.',
    '- span.start MUST be strictly less than span.end (start < end).',
    '- span.start is 0-based and non-negative; span.end is positive.',
    '- All four scores are integers in [0, 100] inclusive.',
    '- If there are no errors, return an empty corrections array and still compute the four scores.',
    '- Do not include any prose, explanation, or markdown code fences. Return raw JSON only.',
  ].join('\n');
}

/**
 * User prompt: teks Learner. Disajikan sebagai blok yang jelas agar
 * model tidak mencampur instruksi dengan konten.
 */
function buildUserPrompt(text: string): string {
  return [
    'Learner text to evaluate (between <text> tags):',
    '<text>',
    text,
    '</text>',
  ].join('\n');
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Evaluasi grammar sebuah submission writing.
 *
 * @param text Teks Learner; akan divalidasi panjang 20–2000 kata.
 * @param llm  Adapter LLM (Groq primary atau Gemini secondary).
 * @param config Konfigurasi runtime (sudah didekripsi oleh caller).
 * @param opts Opsi runtime (`signal` untuk pembatalan eksternal).
 *
 * @returns
 *   - `Ok({corrections, scores})` saat respons LLM valid sesuai
 *     {@link grammarResponseSchema}.
 *   - `Err({kind:'schema'})` saat panjang teks di luar rentang valid
 *     (pra-panggilan, hemat kuota) atau respons LLM tidak konform.
 *   - `Err(AIError)` lain dari adapter (`auth`, `quota`, `timeout`,
 *     `network`, `unknown`).
 */
export async function evaluate(
  text: string,
  llm: LLMAdapter,
  config: LLMProviderRuntimeConfig,
  opts: GrammarEvaluateOptions = {},
): Promise<Result<GrammarEvaluation, AIError>> {
  // Pra-validasi panjang Learner text (Req 3.6). Kembalikan `schema`
  // kind agar caller dapat memetakan ke pesan ID yang menyebut batas
  // 20–2000 kata + jumlah kata aktual; pre-flight ini juga mencegah
  // pemborosan kuota LLM gratis.
  const lengthCheck = isValidWordCount(text);
  if (!lengthCheck.ok) {
    return aiErr(
      'schema',
      `text length out of range: ${lengthCheck.words} words (allowed 20-2000, ${lengthCheck.reason})`,
    );
  }

  const messages: ChatMessage[] = [
    { role: 'system', content: buildSystemPrompt() },
    { role: 'user', content: buildUserPrompt(text) },
  ];

  const prompt: ChatPrompt = {
    messages,
    // Suhu rendah agar struktur JSON stabil; nilai bukan fakta acak.
    temperature: 0,
    responseFormat: 'json_object',
  };

  const generateOpts = {
    schema: grammarResponseSchema,
    timeoutMs: GRAMMAR_TIMEOUT_MS,
    config,
    ...(opts.signal ? { signal: opts.signal } : {}),
  };

  return llm.generate<GrammarEvaluation>(prompt, generateOpts);
}

/**
 * Parse + validasi respons mentah Grammar_Evaluator dari layer
 * apa pun (langsung dari `JSON.parse(content)` atau objek hasil
 * normalisasi adapter). Dipakai oleh Property 8 PBT (tasks.md > 10.5)
 * untuk memvalidasi shape lintas-provider tanpa membutuhkan jaringan
 * atau adapter konkret.
 *
 * Validates Requirements 3.2, 3.3, 3.5.
 */
export function parseGrammarResponse(
  raw: unknown,
): Result<GrammarEvaluation, AIError> {
  const parsed = grammarResponseSchema.safeParse(raw);
  if (!parsed.success) {
    return aiErr(
      'schema',
      'grammar response failed schema validation',
      parsed.error.issues,
    );
  }
  return ok(parsed.data);
}
