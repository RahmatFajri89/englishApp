/**
 * Theory Explainer (LLM) — task 10.6.
 *
 * Sumber kebenaran:
 *   - design.md > 4.4 (Theory Explainer).
 *   - design.md > 4.6 (Multi-Provider Fallback Strategy).
 *   - design.md > Section 9 timeout & retry budget — "Theory_Explainer
 *     5 s, retry 1, fallback template per kategori".
 *   - tasks.md > 10.6.
 *
 * Validates Requirements 4.1, 4.2, 4.4, 4.5, 4.6, 4.7.
 *
 * Modul ini ekspos satu fungsi {@link explainTheory} yang:
 *
 *   1. Mencoba membaca cache `theoryCacheRepo` per `ErrorCategory`. Jika
 *      ada entri sebelumnya (baik hasil LLM nyata maupun fallback), nilai
 *      tersebut langsung dikembalikan agar latensi UI tetap rendah dan
 *      Learner offline tetap mendapat penjelasan (Req 4.5, Req 12.4).
 *
 *   2. Membangun prompt sistem + user yang meminta penjelasan utama
 *      Bahasa Indonesia 50..200 kata + 1..3 contoh dwibahasa ≤25 kata
 *      (Req 4.1, 4.2, 4.4), lalu memanggil `LLMAdapter.generate` dengan
 *      `responseFormat='json_object'` dan `timeoutMs=5000` (Req 4.1).
 *
 *   3. Memvalidasi panjang `idText` pasca-respons dengan
 *      {@link enforceTheoryLength}. Jika di luar [50, 200] kata, kirim
 *      satu retry korektif yang menyebut jumlah kata aktual sehingga
 *      model dapat menyesuaikan; setelah itu, bila masih gagal,
 *      orchestrator jatuh ke {@link resolveTheoryFallback} (Req 4.5).
 *
 *   4. Kegagalan transport (auth/quota/timeout/network/schema) atau
 *      retry yang tetap di luar rentang juga diarahkan ke fallback
 *      template — orchestrator level di atas modul ini (multi-provider
 *      failover) tetap dapat memanggil ulang dengan adapter sekunder
 *      sebelum benar-benar memutuskan fallback final, namun di sini
 *      kontrak "satu adapter, satu kategori" sudah memiliki jaring
 *      pengaman lokal.
 *
 *   5. Setiap penjelasan yang sukses (LLM nyata ataupun fallback)
 *      dipersistensi ke `theoryCacheRepo` agar tap-koreksi berikutnya
 *      pada kategori yang sama instan (Req 4.5).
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
import { theoryResponseSchema, type TheoryResponse } from '@/ai/schemas';
import { ok, type AIError, type Result } from '@/ai/types';
import type { TheoryExplanation } from '@/domain/entities';
import type { ErrorCategory } from '@/domain/types';
import { countWords, enforceTheoryLength } from '@/domain/validation/text';

import { resolveTheoryFallback } from './theoryFallbackResolver';

/* ------------------------------------------------------------------ */
/* Public types                                                        */
/* ------------------------------------------------------------------ */

/**
 * Antarmuka cache yang dibutuhkan {@link explainTheory}. Tetap minimal
 * (`get` + `set`) sehingga modul tidak terikat pada implementasi Dexie
 * konkret di `storage/repos/theoryCacheRepo` — caller dapat menyuntik
 * stub in-memory pada test, atau adaptor yang membungkus `Result`
 * untuk pemakaian produksi.
 *
 * Kontrak:
 *   - `get(category)` mengembalikan entri sebelumnya jika ada, atau
 *     `undefined` bila belum ada. Implementasi storage MUST menelan
 *     error baca (mis. IndexedDB tidak tersedia) sebagai `undefined`
 *     agar fitur tetap berfungsi tanpa cache.
 *   - `set(explanation)` melakukan upsert; kegagalan tulis tidak
 *     boleh mengganggu hasil yang sudah dihitung — caller MAY menelan
 *     error tulis menjadi `undefined`.
 */
export interface TheoryCacheLike {
  get(category: ErrorCategory): Promise<TheoryExplanation | undefined>;
  set(explanation: TheoryExplanation): Promise<void>;
}

/** Opsi runtime untuk {@link explainTheory}. */
export interface ExplainTheoryOptions {
  /** Sinyal pembatalan eksternal (mis. dari orchestrator). */
  signal?: AbortSignal;
  /**
   * Cache penjelasan per kategori. Bila tidak disediakan, modul tetap
   * berjalan tetapi tidak melakukan cache hit/miss — berguna untuk
   * konteks test atau pemanggilan ad-hoc.
   */
  cache?: TheoryCacheLike;
  /** Override stempel waktu untuk `generatedAt` (mempermudah test). */
  now?: () => Date;
}

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

/**
 * Anggaran waktu Theory_Explainer per panggilan adapter. Req 4.1 +
 * design Section 9 ("Theory_Explainer 5 s"). Catatan: dengan satu
 * retry korektif total budget yang dilihat orchestrator dapat
 * mencapai ~10 detik, namun setiap leg tetap ≤ 5 s; orchestrator
 * level multi-provider memilih untuk membagi sisa budget bila perlu.
 */
export const THEORY_TIMEOUT_MS = 5_000;

/** Rentang jumlah kata `idText` (Req 4.4). */
export const THEORY_WORD_RANGE: readonly [number, number] = [50, 200];

/** Batas maksimum kata per kalimat contoh (Req 4.2). */
export const THEORY_EXAMPLE_MAX_WORDS = 25;

/** Maksimum jumlah contoh per penjelasan (Req 4.2). */
export const THEORY_MAX_EXAMPLES = 3;

/* ------------------------------------------------------------------ */
/* Prompt builders                                                     */
/* ------------------------------------------------------------------ */

/**
 * System prompt: instruksi LLM untuk menghasilkan JSON ketat sesuai
 * skema design.md > 4.4. Bahasa Inggris untuk instruksi struktural
 * (lebih stabil pada model OpenAI-compat) namun mewajibkan output
 * `idText` berbahasa Indonesia.
 */
function buildSystemPrompt(): string {
  return [
    'You are an English language theory explainer for an Indonesian learner.',
    'Given an error category and a learner mistake, return ONLY a JSON object that exactly matches this schema:',
    '{',
    '  "idText": <string in Bahasa Indonesia, 50 to 200 words>,',
    '  "enText": <optional English version of the same explanation>,',
    '  "examples": [',
    '    { "en": <English example sentence>, "id": <Bahasa Indonesia translation> }',
    '  ]',
    '}',
    'Constraints:',
    '- "idText" MUST be written in Bahasa Indonesia and be between 50 and 200 words inclusive.',
    '- "examples" MUST contain between 1 and 3 items; each "en" and "id" sentence MUST be 25 words or fewer.',
    '- "enText" is optional. Include it only if it is a faithful translation of "idText".',
    '- Do not include prose, markdown, or code fences. Return raw JSON only.',
  ].join('\n');
}

/**
 * User prompt: kategori kesalahan + teks asli Learner + saran perbaikan
 * (jika tersedia). Bagian-bagian dibungkus tag agar model tidak
 * mencampur instruksi dengan konten Learner.
 */
function buildUserPrompt(
  category: ErrorCategory,
  originalText: string,
  suggestion: string,
): string {
  return [
    `Error category: ${category}`,
    'Learner original text (between <original> tags):',
    '<original>',
    originalText,
    '</original>',
    'Suggested correction (between <suggestion> tags):',
    '<suggestion>',
    suggestion,
    '</suggestion>',
    'Explain the underlying rule and why the correction is needed in Bahasa Indonesia, then give 1 to 3 bilingual examples.',
  ].join('\n');
}

/**
 * Prompt korektif untuk retry: model diberi tahu jumlah kata aktual
 * sehingga dapat menyesuaikan ke rentang 50..200.
 */
function buildLengthCorrectionMessage(actualWords: number): string {
  const [min, max] = THEORY_WORD_RANGE;
  return [
    `Your previous "idText" was ${actualWords} words, which is outside the required range of ${min} to ${max} words.`,
    `Regenerate the JSON object with "idText" between ${min} and ${max} words inclusive.`,
    'Keep "examples" valid (1 to 3 items, each sentence 25 words or fewer).',
    'Return raw JSON only, no prose or code fences.',
  ].join('\n');
}

/* ------------------------------------------------------------------ */
/* Internals                                                           */
/* ------------------------------------------------------------------ */

/**
 * Periksa kelayakan respons LLM terhadap aturan domain pasca-Zod:
 *   - `idText` 50..200 kata (Req 4.4).
 *   - tiap kalimat contoh ≤ 25 kata (Req 4.2).
 *
 * Schema Zod sudah menjamin `examples.length` 1..3 dan struktur
 * dasar; di sini kita menegakkan constraint kata yang membutuhkan
 * tokenisasi domain.
 */
function validateLengths(
  resp: TheoryResponse,
): { ok: true } | { ok: false; reason: 'idText' | 'example'; words: number } {
  const idCheck = enforceTheoryLength(resp.idText, THEORY_WORD_RANGE);
  if (!idCheck.ok) {
    return { ok: false, reason: 'idText', words: idCheck.words };
  }
  for (const ex of resp.examples) {
    const enWords = countWords(ex.en);
    const idWords = countWords(ex.id);
    if (
      enWords > THEORY_EXAMPLE_MAX_WORDS ||
      idWords > THEORY_EXAMPLE_MAX_WORDS
    ) {
      return {
        ok: false,
        reason: 'example',
        words: Math.max(enWords, idWords),
      };
    }
  }
  return { ok: true };
}

/**
 * Konversi {@link TheoryResponse} (DTO Zod) menjadi
 * {@link TheoryExplanation} (entitas domain). `isFallback=false`
 * karena nilai berasal dari LLM nyata. `category` dan `generatedAt`
 * disuplai oleh caller agar deterministik di test.
 */
function toExplanation(
  resp: TheoryResponse,
  category: ErrorCategory,
  now: () => Date,
): TheoryExplanation {
  const explanation: TheoryExplanation = {
    category,
    idText: resp.idText,
    examples: resp.examples.map((e) => ({ en: e.en, id: e.id })),
    isFallback: false,
    generatedAt: now().toISOString(),
  };
  if (resp.enText !== undefined && resp.enText.length > 0) {
    explanation.enText = resp.enText;
  }
  return explanation;
}

/**
 * Tutup transaksi: simpan ke cache (best-effort) lalu kembalikan
 * `Ok(explanation)`. Kegagalan tulis cache tidak mengubah hasil agar
 * Theory_Explainer tidak gagal hanya karena IndexedDB.
 */
async function persistAndReturn(
  explanation: TheoryExplanation,
  cache: TheoryCacheLike | undefined,
): Promise<Result<TheoryExplanation, AIError>> {
  if (cache) {
    try {
      await cache.set(explanation);
    } catch {
      /* ignore cache write failures (Req 4.5: cache is best-effort) */
    }
  }
  return ok(explanation);
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Hasilkan {@link TheoryExplanation} untuk satu koreksi grammar.
 *
 * @param category     Kategori kesalahan (10 nilai sesuai
 *                     `ERROR_CATEGORIES`).
 * @param originalText Cuplikan teks asli Learner yang mengandung
 *                     kesalahan; aman dipotong oleh caller (mis. ke
 *                     ±60 karakter di sekitar span) untuk mengurangi
 *                     ukuran prompt.
 * @param suggestion   Saran perbaikan dari Grammar_Evaluator.
 * @param llm          Adapter LLM (Groq primary atau Gemini secondary).
 * @param config       Konfigurasi runtime (sudah didekripsi).
 * @param opts         Opsi runtime (`signal`, `cache`, `now`).
 *
 * @returns
 *   - `Ok(explanation)` saat respons LLM valid (atau setelah satu
 *     retry korektif) atau cache hit. `explanation.isFallback === true`
 *     bila berasal dari template lokal.
 *   - Tidak pernah mengembalikan `Err` selama transport dapat
 *     diselamatkan oleh fallback. Hanya mengembalikan `Err` ketika
 *     bahkan stempel waktu fallback gagal — kondisi ini secara
 *     praktis tidak terjadi karena fallback sepenuhnya offline.
 */
export async function explainTheory(
  category: ErrorCategory,
  originalText: string,
  suggestion: string,
  llm: LLMAdapter,
  config: LLMProviderRuntimeConfig,
  opts: ExplainTheoryOptions = {},
): Promise<Result<TheoryExplanation, AIError>> {
  const { cache, signal, now = () => new Date() } = opts;

  /* -------- Cache hit short-circuit (Req 4.5, Req 12.4) ------------ */
  if (cache) {
    try {
      const cached = await cache.get(category);
      if (cached) {
        return ok(cached);
      }
    } catch {
      /* baca cache bersifat best-effort; abaikan dan lanjut ke LLM */
    }
  }

  /* -------- Bangun prompt awal ------------------------------------- */
  const systemMessage: ChatMessage = {
    role: 'system',
    content: buildSystemPrompt(),
  };
  const userMessage: ChatMessage = {
    role: 'user',
    content: buildUserPrompt(category, originalText, suggestion),
  };

  const firstPrompt: ChatPrompt = {
    messages: [systemMessage, userMessage],
    temperature: 0.2,
    responseFormat: 'json_object',
  };

  const baseGenOpts = {
    schema: theoryResponseSchema,
    timeoutMs: THEORY_TIMEOUT_MS,
    config,
    ...(signal ? { signal } : {}),
  };

  /* -------- Panggilan pertama -------------------------------------- */
  const first = await llm.generate<TheoryResponse>(firstPrompt, baseGenOpts);

  if (first.ok) {
    const lengthCheck = validateLengths(first.value);
    if (lengthCheck.ok) {
      return persistAndReturn(toExplanation(first.value, category, now), cache);
    }
    // Hanya retry sekali bila masalahnya adalah panjang `idText` di
    // luar rentang. Pelanggaran panjang contoh tidak dapat dengan
    // mudah dipandu via prompt korektif singkat → langsung fallback.
    if (lengthCheck.reason === 'idText') {
      const retryPrompt: ChatPrompt = {
        messages: [
          systemMessage,
          userMessage,
          {
            role: 'assistant',
            // Ulangi respons sebelumnya agar model memiliki konteks
            // yang akan dikoreksi (sederhana: serialisasi kembali).
            content: JSON.stringify(first.value),
          },
          {
            role: 'user',
            content: buildLengthCorrectionMessage(lengthCheck.words),
          },
        ],
        temperature: 0.2,
        responseFormat: 'json_object',
      };
      const second = await llm.generate<TheoryResponse>(retryPrompt, baseGenOpts);
      if (second.ok) {
        const recheck = validateLengths(second.value);
        if (recheck.ok) {
          return persistAndReturn(
            toExplanation(second.value, category, now),
            cache,
          );
        }
      }
    }
  }

  /* -------- Fallback template lokal (Req 4.5) ---------------------- */
  // Untuk transport error (auth/quota/timeout/network/schema) ATAU
  // pelanggaran panjang yang tidak dapat dikoreksi, jatuhkan ke
  // template per kategori. Hasil tetap di-cache agar tap berikutnya
  // pada kategori yang sama langsung instan.
  const fallback = resolveTheoryFallback(category, { now });
  return persistAndReturn(fallback, cache);
}

/* ------------------------------------------------------------------ */
/* Helper untuk integrasi `theoryCacheRepo` (storage `Result` API)     */
/* ------------------------------------------------------------------ */

/**
 * Adaptor opsional yang membungkus `theoryCacheRepo` (mengembalikan
 * `Result<…, StorageError>`) menjadi {@link TheoryCacheLike} yang
 * dipakai oleh {@link explainTheory}. Caller di `ai/orchestrator.ts`
 * dapat memakai helper ini saat memanggil Theory_Explainer dari fitur
 * UI; test menggunakan stub in-memory langsung.
 */
export function adaptTheoryCacheRepo(repo: {
  get: (
    category: ErrorCategory,
  ) => Promise<{ ok: true; value: TheoryExplanation | undefined } | { ok: false; error: unknown }>;
  set: (
    explanation: TheoryExplanation,
  ) => Promise<{ ok: true; value: TheoryExplanation } | { ok: false; error: unknown }>;
}): TheoryCacheLike {
  return {
    async get(category) {
      const res = await repo.get(category);
      if (res.ok) return res.value;
      return undefined;
    },
    async set(explanation) {
      await repo.set(explanation);
    },
  };
}
