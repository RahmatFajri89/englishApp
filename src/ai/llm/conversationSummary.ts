/**
 * Conversation Summary (LLM) — task 10.8.
 *
 * Sumber kebenaran:
 *   - design.md > 4.5 (Conversation Tutor — ringkasan akhir).
 *   - tasks.md > 10.8.
 *
 * Validates Requirements 8.3, 8.7.
 *
 * Modul ini ekspos satu fungsi {@link summarize} yang dipanggil
 * orchestrator ketika sebuah {@link ConversationSession} berakhir
 * (Learner mengakhiri sesi atau mencapai 20 giliran). Summary
 * mengandung (Req 8.3):
 *   - jumlah giliran (turns),
 *   - sampai 3 kategori kesalahan grammar dengan kemunculan terbanyak,
 *   - sampai 10 kosakata baru beserta arti Bahasa Indonesia,
 *   - minimum 3 saran perbaikan yang dapat ditindaklanjuti.
 *
 * Implementasi:
 *
 *   1. Riwayat percakapan diserialisasi sebagai pesan `user` /
 *      `assistant`. Selain itu kami melampirkan ringkasan agregasi
 *      yang sudah dihitung Tutor per-turn (`errorCategoriesDetected`
 *      dan `newVocab`) sebagai pesan `user` final, sehingga LLM tidak
 *      perlu menebak — ia hanya perlu meringkas.
 *
 *   2. Memanggil `LLMAdapter.generate` dengan
 *      `responseFormat='json_object'`. Schema
 *      {@link conversationSummarySchema} menegakkan bounds
 *      (`topErrorCategories ≤ 3`, `newVocab ≤ 10`,
 *      `suggestions ≥ 3`).
 *
 *   3. Timeout 8 detik — summary adalah output end-of-session
 *      (bukan per-turn) sehingga budget lebih longgar dibanding
 *      `chatTurn` (4 s). Caller dapat menampilkan spinner selama
 *      pemrosesan tanpa melanggar Req 8.2 (yang berlaku per-turn).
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
  conversationSummarySchema,
  type ConversationSummaryResponse,
} from '@/ai/schemas';
import type { AIError, Result } from '@/ai/types';
import type {
  ConversationSession,
  ConversationSummary,
  ConversationTurn,
} from '@/domain/entities';
import type { ErrorCategory } from '@/domain/types';

/* ------------------------------------------------------------------ */
/* Public types                                                        */
/* ------------------------------------------------------------------ */

/** Opsi runtime untuk {@link summarize}. */
export interface SummarizeOptions {
  /** Sinyal pembatalan eksternal. */
  signal?: AbortSignal;
}

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/**
 * Anggaran waktu summary percakapan. End-of-session ⇒ 8 detik wajar
 * (lebih longgar dari `chatTurn` 4 s/turn). Tidak ada constraint Req
 * eksplisit untuk latensi summary, tetapi UI menampilkan spinner agar
 * Learner tidak terblokir.
 */
export const CONVERSATION_SUMMARY_TIMEOUT_MS = 8_000;

/** Maks 3 kategori kesalahan tertampil di summary (Req 8.3). */
export const SUMMARY_MAX_TOP_ERROR_CATEGORIES = 3;

/** Maks 10 kosakata baru tertampil di summary (Req 8.3). */
export const SUMMARY_MAX_NEW_VOCAB = 10;

/** Minimum 3 saran perbaikan (Req 8.3). */
export const SUMMARY_MIN_SUGGESTIONS = 3;

/* ------------------------------------------------------------------ */
/* Aggregation helpers                                                 */
/* ------------------------------------------------------------------ */

/** Hitungan kemunculan satu {@link ErrorCategory}. */
interface CategoryCount {
  category: ErrorCategory;
  count: number;
}

/**
 * Akumulasi `errorCategoriesDetected[]` dari seluruh turn Learner
 * menjadi histogram. Tutor sudah menetapkan kategori per turn
 * (`conversationTutor.chatTurn`); di sini kami menjumlahkannya agar
 * LLM tinggal memilih top-3 (atau bisa juga melakukan agregasi
 * sendiri — kami tetap mengirim hitungan agar lebih deterministik).
 */
function aggregateCategoryCounts(turns: ConversationTurn[]): CategoryCount[] {
  const counts = new Map<ErrorCategory, number>();
  for (const t of turns) {
    if (!t.errorCategoriesDetected) continue;
    for (const cat of t.errorCategoriesDetected) {
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);
}

/**
 * Kumpulkan kandidat kosakata baru dari seluruh turn (deduplikasi
 * berdasar `en` lower-case). LLM akan memilih ≤10 yang paling relevan.
 */
function aggregateNewVocab(
  turns: ConversationTurn[],
): { en: string; id: string }[] {
  const seen = new Map<string, { en: string; id: string }>();
  for (const t of turns) {
    if (!t.newVocab) continue;
    for (const v of t.newVocab) {
      const key = v.en.trim().toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, { en: v.en, id: v.id });
      }
    }
  }
  return Array.from(seen.values());
}

/* ------------------------------------------------------------------ */
/* Prompt builders                                                     */
/* ------------------------------------------------------------------ */

/**
 * System prompt: instruksi LLM untuk meringkas percakapan menjadi
 * struktur {@link conversationSummarySchema}.
 */
function buildSystemPrompt(): string {
  return [
    'You are an English coach summarising a conversation session for an Indonesian learner.',
    'You will be given the conversation transcript and pre-aggregated error categories and new vocabulary candidates.',
    'Return ONLY a JSON object that exactly matches this schema:',
    '{',
    '  "turns": <integer total turns in the session>,',
    '  "topErrorCategories": [ { "category": <one of the 10 category strings>, "count": <int> } ],',
    '  "newVocab": [ { "en": <English word/phrase>, "id": <Bahasa Indonesia meaning> } ],',
    '  "suggestions": [ <Bahasa Indonesia actionable suggestion>, ... ]',
    '}',
    'Constraints:',
    '- "topErrorCategories" MUST contain at most 3 items, sorted by descending count.',
    '- "topErrorCategories[].category" MUST be one of: tense, subject_verb_agreement, article, preposition, word_choice, spelling, punctuation, sentence_structure, coherence, register.',
    '- "newVocab" MUST contain at most 10 items.',
    '- "suggestions" MUST contain at least 3 items, each written in Bahasa Indonesia and actionable.',
    '- "turns" MUST be a non-negative integer equal to the total number of turns provided.',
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

/**
 * User prompt akhir berisi metadata sesi + agregasi pra-hitung agar
 * LLM tinggal meringkas.
 */
function buildAggregationMessage(
  session: ConversationSession,
  turnCount: number,
  histogram: CategoryCount[],
  vocabCandidates: { en: string; id: string }[],
): string {
  return [
    `Session metadata:`,
    `- scenario: ${session.scenario}`,
    `- total turns: ${turnCount}`,
    '',
    'Pre-aggregated error category counts (use these to pick top 3, sorted by count descending):',
    histogram.length > 0
      ? JSON.stringify(histogram)
      : '[] (no errors detected)',
    '',
    'Pre-aggregated new vocabulary candidates (deduplicated, choose at most 10):',
    vocabCandidates.length > 0
      ? JSON.stringify(vocabCandidates)
      : '[] (no new vocabulary detected)',
    '',
    'Now produce the summary JSON.',
  ].join('\n');
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Hasilkan {@link ConversationSummary} untuk sesi yang berakhir.
 *
 * @param session Sesi percakapan yang berakhir (`endedAt` boleh sudah
 *                terisi atau belum — modul tidak memutasinya).
 * @param turns   Daftar turn berurutan untuk sesi ini.
 * @param llm     Adapter LLM.
 * @param config  Konfigurasi runtime (sudah didekripsi).
 * @param opts    Opsi runtime (`signal`).
 *
 * @returns
 *   - `Ok(ConversationSummary)` ketika respons LLM valid sesuai
 *     {@link conversationSummarySchema}. `topErrorCategories` ≤3,
 *     `newVocab` ≤10, `suggestions` ≥3 dijamin oleh schema.
 *   - `Err(AIError)` dari adapter (`auth`, `quota`, `timeout`,
 *     `network`, `schema`, `unknown`).
 */
export async function summarize(
  session: ConversationSession,
  turns: ConversationTurn[],
  llm: LLMAdapter,
  config: LLMProviderRuntimeConfig,
  opts: SummarizeOptions = {},
): Promise<Result<ConversationSummary, AIError>> {
  const histogram = aggregateCategoryCounts(turns);
  const vocabCandidates = aggregateNewVocab(turns);

  const messages: ChatMessage[] = [
    { role: 'system', content: buildSystemPrompt() },
    ...turns.map(turnToMessage),
    {
      role: 'user',
      content: buildAggregationMessage(
        session,
        turns.length,
        histogram,
        vocabCandidates,
      ),
    },
  ];

  const prompt: ChatPrompt = {
    messages,
    // Suhu rendah agar struktur stabil dan saran konsisten.
    temperature: 0.2,
    responseFormat: 'json_object',
  };

  const generateOpts = {
    schema: conversationSummarySchema,
    timeoutMs: CONVERSATION_SUMMARY_TIMEOUT_MS,
    config,
    ...(opts.signal ? { signal: opts.signal } : {}),
  };

  const res = await llm.generate<ConversationSummaryResponse>(
    prompt,
    generateOpts,
  );
  if (!res.ok) return res;

  // Schema sudah memvalidasi bounds. Bentuk DTO Zod bertipe identik
  // dengan {@link ConversationSummary} entitas domain (struktur sama),
  // sehingga aman dikembalikan apa adanya. Kami tetap melakukan
  // konstruksi eksplisit agar perubahan struktur DTO/entity di masa
  // depan menghasilkan compile error, bukan runtime drift.
  const summary: ConversationSummary = {
    turns: res.value.turns,
    topErrorCategories: res.value.topErrorCategories.map((c) => ({
      category: c.category,
      count: c.count,
    })),
    newVocab: res.value.newVocab.map((v) => ({ en: v.en, id: v.id })),
    suggestions: [...res.value.suggestions],
  };
  return { ok: true, value: summary };
}
