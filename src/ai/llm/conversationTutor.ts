/**
 * Conversation Tutor (LLM) — task 10.8.
 *
 * Sumber kebenaran:
 *   - design.md > 4.5 (Conversation Tutor).
 *   - design.md > Section 9 timeout & retry budget — "Conversation Tutor
 *     4 s/turn, retry 1 per turn".
 *   - tasks.md > 10.8.
 *
 * Validates Requirements 8.2, 8.3, 8.7.
 *
 * Modul ini ekspos satu fungsi {@link chatTurn} yang:
 *
 *   1. Mengubah riwayat {@link ConversationTurn} menjadi urutan
 *      `ChatMessage` (`learner` → `user`, `tutor` → `assistant`) sehingga
 *      LLM melihat percakapan persis seperti yang dialami Learner
 *      (Req 8.2). Transkrip turn aktif Learner ditambahkan sebagai
 *      `user` terakhir.
 *
 *   2. Memanggil `LLMAdapter.generate` dengan
 *      `responseFormat='json_object'` dan `timeoutMs=4000` (Req 8.2 +
 *      design Section 9). Schema {@link conversationReplySchema}
 *      menjamin bentuk `{replyText, errorCategoriesDetected[],
 *      newVocab[]}`.
 *
 *   3. Mengembalikan hasil parse Zod apa adanya. Akumulasi lintas-turn
 *      (untuk summary akhir) dilakukan oleh orchestrator level di atas
 *      modul ini — Tutor per turn bersifat stateless terhadap state
 *      sesi (modul tetap dapat diuji secara murni).
 *
 *   4. Tidak melakukan retry korektif sendiri — kebijakan
 *      "1 retry per turn" (design Section 9) dijalankan oleh
 *      orchestrator multi-provider yang memutuskan apakah retry
 *      dilakukan ke primary atau dialihkan ke secondary.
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
  conversationReplySchema,
  type ConversationReplyResponse,
} from '@/ai/schemas';
import type { AIError, Result } from '@/ai/types';
import type { ConversationTurn } from '@/domain/entities';

/* ------------------------------------------------------------------ */
/* Public types                                                        */
/* ------------------------------------------------------------------ */

/** Hasil sukses {@link chatTurn} — alias eksplisit untuk konsumen UI. */
export type ChatTurnResult = ConversationReplyResponse;

/**
 * Personality preset untuk tutor.
 *
 * Setiap personality mempengaruhi tone, formalitas, dan strategi
 * koreksi tanpa mengubah schema response.
 */
export type ConversationPersonality = 'friendly' | 'professional' | 'exam_coach';

/** Opsi runtime untuk {@link chatTurn}. */
export interface ChatTurnOptions {
  /** Sinyal pembatalan eksternal (mis. dari orchestrator). */
  signal?: AbortSignal;
  /**
   * Skenario percakapan opsional, mis. `'ordering_food'`. Disertakan
   * dalam system prompt agar tutor tetap dalam konteks (Req 8.1).
   */
  scenario?: string;
  /**
   * Personality preset. Default `'friendly'` untuk natural conversation.
   */
  personality?: ConversationPersonality;
}

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/**
 * Anggaran waktu Conversation Tutor per turn. Req 8.2 + design
 * Section 9 ("Conversation Tutor 4 s/turn").
 */
export const CONVERSATION_TURN_TIMEOUT_MS = 4_000;

/* ------------------------------------------------------------------ */
/* Prompt builders                                                     */
/* ------------------------------------------------------------------ */

/**
 * System prompt: instruksi LLM untuk berperan sebagai tutor percakapan
 * EN bagi Learner Indonesia. JSON ketat agar UI dapat menampilkan
 * `replyText` sambil mengakumulasi `errorCategoriesDetected[]` dan
 * `newVocab[]` untuk summary akhir (Req 8.3).
 */
/**
 * Personality voice line yang menentukan tone tutor.
 *
 * - friendly: casual, supportive, encouraging — cocok untuk daily use
 * - professional: polite, slightly formal — cocok untuk business setting
 * - exam_coach: rigorous, push for precise grammar — cocok untuk IELTS/TOEFL prep
 */
const PERSONALITY_VOICE: Record<ConversationPersonality, string> = {
  friendly:
    'You are a friendly, encouraging English conversation tutor for an Indonesian learner. Be warm, casual, and supportive — use everyday vocabulary and contractions. Praise good attempts.',
  professional:
    'You are a polite, professional English conversation tutor for an Indonesian learner. Use clear and slightly formal language suited for business contexts. Be concise and respectful, avoiding slang.',
  exam_coach:
    'You are a rigorous English exam coach for an Indonesian learner preparing for IELTS/TOEFL. Push for precise grammar and richer academic vocabulary. Be direct about mistakes but constructive. Ask follow-up questions that extend turn length.',
};

function buildSystemPrompt(
  scenario: string | undefined,
  personality: ConversationPersonality = 'friendly',
): string {
  const scenarioLine = scenario
    ? `Conversation scenario: ${scenario}.`
    : 'Conversation scenario: open-ended small talk.';
  return [
    PERSONALITY_VOICE[personality],
    scenarioLine,
    'Respond naturally to keep the conversation flowing, and at the same time analyse the learner latest utterance for grammar errors and useful new vocabulary.',
    'Return ONLY a JSON object that exactly matches this schema:',
    '{',
    '  "replyText": <your natural English reply, 1 to 3 short sentences>,',
    '  "errorCategoriesDetected": [<error category strings>],',
    '  "newVocab": [ { "en": <English word or phrase>, "id": <Bahasa Indonesia meaning> } ]',
    '}',
    'Constraints:',
    '- "replyText" MUST be in English and never empty.',
    '- "errorCategoriesDetected" MUST be a (possibly empty) array using ONLY these category strings: tense, subject_verb_agreement, article, preposition, word_choice, spelling, punctuation, sentence_structure, coherence, register.',
    '- "newVocab" MUST be a (possibly empty) array of {en, id} pairs; include at most 3 items per turn — only words or short phrases that are likely new for an Indonesian learner.',
    '- Do not include prose, markdown, or code fences. Return raw JSON only.',
  ].join('\n');
}

/**
 * Konversi satu {@link ConversationTurn} menjadi {@link ChatMessage}.
 * Speaker `learner` → `user`, `tutor` → `assistant`.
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
 * Hasilkan satu balasan tutor untuk turn Learner berikutnya.
 *
 * @param history     Riwayat percakapan sebelumnya (urutan kronologis).
 *                    Boleh kosong pada turn pertama.
 * @param transcript  Transkrip teks Learner untuk turn saat ini (hasil
 *                    ASR cloud, Req 8.5).
 * @param llm         Adapter LLM (Groq primary atau Gemini secondary).
 * @param config      Konfigurasi runtime (sudah didekripsi).
 * @param opts        Opsi runtime (`signal`, `scenario`).
 *
 * @returns
 *   - `Ok({replyText, errorCategoriesDetected, newVocab})` saat respons
 *     LLM valid sesuai {@link conversationReplySchema}.
 *   - `Err(AIError)` dari adapter (`auth`, `quota`, `timeout`,
 *     `network`, `schema`, `unknown`). Caller (orchestrator) memutuskan
 *     retry / failover sesuai design 4.6.
 */
export async function chatTurn(
  history: ConversationTurn[],
  transcript: string,
  llm: LLMAdapter,
  config: LLMProviderRuntimeConfig,
  opts: ChatTurnOptions = {},
): Promise<Result<ChatTurnResult, AIError>> {
  const messages: ChatMessage[] = [
    { role: 'system', content: buildSystemPrompt(opts.scenario, opts.personality) },
    ...history.map(turnToMessage),
    { role: 'user', content: transcript },
  ];

  const prompt: ChatPrompt = {
    messages,
    // Sedikit suhu agar reply terasa natural namun tetap konsisten.
    temperature: 0.4,
    responseFormat: 'json_object',
  };

  const generateOpts = {
    schema: conversationReplySchema,
    timeoutMs: CONVERSATION_TURN_TIMEOUT_MS,
    config,
    ...(opts.signal ? { signal: opts.signal } : {}),
  };

  return llm.generate<ChatTurnResult>(prompt, generateOpts);
}
