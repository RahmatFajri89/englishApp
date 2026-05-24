/**
 * Antarmuka adapter AI/ML.
 *
 * Sumber kebenaran: design.md > 4.1 (Adapter Interfaces) dan tasks.md > 10.1.
 *
 * Empat kontrak adapter pada single-user PWA ini:
 *   - {@link ASRAdapter}            — Automatic Speech Recognition (cloud + on-device).
 *   - {@link LLMAdapter}            — Large Language Model (Grammar/Theory/Tutor).
 *   - {@link TTSAdapter}            — Text-to-Speech (Web Speech default + cloud opsional).
 *   - {@link PronunciationAdapter}  — Skoring pengucapan (alignment + score).
 *
 * Semua adapter wajib:
 *   1. Memvalidasi response dengan Zod (lihat `src/ai/schemas.ts`);
 *      schema mismatch → `AIError.kind='schema'` (Req 12.3).
 *   2. Menghormati `timeoutMs` via `AbortController` (atau equivalent
 *      pada lapisan on-device) — Req 2.2, 2.3, 2.6, 12.1.
 *   3. Tidak menulis API key ke storage maupun log; key dipasok per
 *      panggilan oleh caller (Req 14.2).
 *   4. Mengembalikan `Result<T, AIError>` alih-alih melempar exception keluar
 *      dari layer-nya (design.md > 4. Kontrak Antar Layer).
 */

import type { z } from 'zod';

import type { AlignAndScoreResult, WordToken } from '@/domain/scoring';
import type { AIError, Result } from '@/ai/types';

/* ------------------------------------------------------------------ */
/* ASR                                                                 */
/* ------------------------------------------------------------------ */

/**
 * Opsi pemanggilan transcribe. `lang` saat ini terbatas pada `'en'`
 * sesuai lingkup Learner (penutur ID belajar EN).
 */
export interface ASRTranscribeOptions {
  /** Bahasa target ASR; saat ini selalu `'en'`. */
  lang: 'en';
  /** Batas waktu total dalam milidetik; cloud=10000, on-device=15000. */
  timeoutMs: number;
  /**
   * Sinyal pembatalan eksternal opsional. Jika sudah aborted saat
   * dipanggil, adapter SHALL segera mengembalikan `aiErr('timeout', ...)`.
   */
  signal?: AbortSignal;
}

/**
 * Payload sukses transcribe. `words[]` adalah hipotesis ASR yang akan
 * di-feed ke `Pronunciation_Scorer.alignAndScore`. `text` opsional
 * untuk render transkripsi mentah (Req 2.10, 12.6).
 */
export interface ASRTranscriptionPayload {
  words: WordToken[];
  /** Teks lengkap hasil transkripsi (concat words). */
  text?: string;
}

/**
 * Antarmuka adapter ASR — diimplementasikan oleh `cloudAdapter` dan
 * `onDeviceAdapter`, lalu dikomposisi oleh `ai/orchestrator.ts`.
 */
export interface ASRAdapter {
  transcribe(
    audio: Blob,
    opts: ASRTranscribeOptions,
  ): Promise<Result<ASRTranscriptionPayload, AIError>>;
}

/* ------------------------------------------------------------------ */
/* Pronunciation                                                       */
/* ------------------------------------------------------------------ */

/** Opsi runtime untuk {@link PronunciationAdapter.score}. */
export interface ScoreOptions {
  /** Timeout dalam ms. Default 8000 (Req 12.6). */
  timeoutMs?: number;
  /** Sinyal pembatalan eksternal (mis. dari orchestrator). */
  signal?: AbortSignal;
}

/**
 * Pronunciation adapter membungkus fungsi murni `alignAndScore` dengan
 * timeout dan mapping error → {@link AIError} (tasks.md > 10.10).
 *
 * Kontrak (design.md > 4.2 ASR Orchestrator, requirements.md > 12.6):
 *   - Budget waktu maksimum 8 detik sejak `score()` dipanggil.
 *   - Bila timeout atau gagal, kembalikan `{ ok: false, error: AIError }`
 *     sehingga UI dapat menandai skor sebagai "tidak tersedia" dalam
 *     Bahasa Indonesia.
 */
export interface PronunciationAdapter {
  /**
   * Hitung skor pengucapan untuk teks `target` terhadap hipotesis ASR.
   *
   * @param target     Teks referensi (akan ditokenisasi).
   * @param hypothesis Token kata hasil ASR.
   * @param opts       Opsi runtime (mis. `timeoutMs`, `signal` eksternal).
   */
  score(
    target: string,
    hypothesis: WordToken[],
    opts?: ScoreOptions,
  ): Promise<Result<AlignAndScoreResult, AIError>>;
}

/* ------------------------------------------------------------------ */
/* TTS                                                                 */
/* ------------------------------------------------------------------ */

/**
 * Opsi runtime untuk {@link TTSAdapter.speak}.
 *
 * Default selaras dengan design.md > 4.5 dan requirements.md > 2.6:
 *   - `lang` default `'en-US'` (audio referensi Inggris).
 *   - `timeoutMs` default 2000 (Req 2.6: audio harus mulai diputar
 *     dalam ≤2 detik sejak `speak()` dipanggil).
 */
export interface SpeakOptions {
  /** Tag bahasa BCP-47 untuk Web Speech `utterance.lang`. Default `'en-US'`. */
  lang?: string;
  /** Kecepatan bicara 0.1–10. Default 1. */
  rate?: number;
  /** Pitch 0–2. Default 1. */
  pitch?: number;
  /** Volume 0–1. Default 1. */
  volume?: number;
  /**
   * Anggaran waktu (ms) hingga audio benar-benar mulai diputar.
   * Default 2000 (Req 2.6). Jika `start` event tidak dipancarkan dalam
   * jendela ini, adapter membatalkan utterance dan mengembalikan
   * `Err({kind:'timeout'})`.
   */
  timeoutMs?: number;
  /** Sinyal pembatalan eksternal (mis. dari orchestrator atau UI). */
  signal?: AbortSignal;
}

/**
 * Adapter Text-to-Speech (design.md > 4.1, tasks.md > 10.9).
 *
 * Implementasi default memakai Web Speech API (`webSpeechAdapter.ts`);
 * adapter cloud opsional (`cloudAdapter.ts`) di-scaffold untuk
 * provider seperti OpenAI TTS / ElevenLabs ketika
 * `providerStore.ttsCloud` tersedia.
 *
 * Kontrak:
 *   - `speak()` resolve ketika audio mulai diputar (`start` event), bukan
 *     ketika selesai. Latency target ≤2 detik (Req 2.6).
 *   - Bila Web Speech tidak didukung → `Err({kind:'unknown',
 *     message:'web_speech_not_supported'})` agar UI dapat menampilkan
 *     pesan Bahasa Indonesia (Req 2.6).
 *   - `speak()` MUST membatalkan utterance yang sedang berjalan sebelum
 *     mengantrekan utterance baru, sehingga panggilan beruntun tidak
 *     menumpuk audio.
 */
export interface TTSAdapter {
  /**
   * Putar `text` sebagai audio TTS.
   *
   * @returns `Ok(undefined)` saat audio mulai diputar dalam batas waktu.
   *          `Err(AIError)` saat tidak didukung, timeout, dibatalkan,
   *          atau terjadi error sintesis.
   */
  speak(text: string, opts?: SpeakOptions): Promise<Result<void, AIError>>;
  /**
   * Hentikan utterance yang sedang berjalan / antri. Idempotent dan
   * aman dipanggil meski Web Speech tidak didukung.
   */
  cancel(): void;
}

/* ------------------------------------------------------------------ */
/* LLM (task 10.3)                                                      */
/* ------------------------------------------------------------------ */

/**
 * Peran satu pesan dalam percakapan OpenAI-compatible. `system` untuk
 * instruksi global, `user` untuk input Learner / prompt fitur, dan
 * `assistant` untuk balasan model sebelumnya saat orchestrator perlu
 * membangun riwayat (mis. Conversation Tutor).
 */
export type ChatRole = 'system' | 'user' | 'assistant';

/** Satu pesan dalam payload `chat/completions`. */
export interface ChatMessage {
  role: ChatRole;
  content: string;
}

/**
 * Prompt chat lengkap yang diberikan ke {@link LLMAdapter.generate}.
 *
 * `responseFormat='json_object'` memberi tahu provider OpenAI-compat
 * untuk memaksa output berupa JSON valid (didukung Groq dan endpoint
 * OpenAI-compat Gemini); orchestrator tetap memvalidasi shape via
 * Zod (Req 12.3).
 */
export interface ChatPrompt {
  /** Daftar pesan, urutan kronologis (system → user → assistant → user …). */
  messages: ChatMessage[];
  /** Sampling temperature 0–2; default ditentukan caller. */
  temperature?: number;
  /** Maksimum token yang boleh dihasilkan (output). */
  maxTokens?: number;
  /**
   * Hint format respons. `'json_object'` mengaktifkan mode JSON pada
   * provider yang mendukung; default `'text'`.
   */
  responseFormat?: 'json_object' | 'text';
}

/**
 * Konfigurasi runtime per panggilan LLM. Diturunkan dari
 * `LLMProviderEntry` (`providerStore.llm.primary` / `secondary`)
 * setelah API key didekripsi oleh layer pemanggil — adapter LLM tidak
 * pernah menyentuh ciphertext atau `storage/crypto`.
 *
 * Lihat design.md > 4.6 (Multi-Provider Fallback Strategy).
 */
export interface LLMProviderRuntimeConfig {
  /** `'groq'` (primary default) | `'gemini'` (secondary default) | string lain BYOK. */
  providerId: string;
  /**
   * Base URL OpenAI-compatible. Mis.:
   *   - Groq: `https://api.groq.com/openai/v1`
   *   - Gemini: `https://generativelanguage.googleapis.com/v1beta/openai`
   */
  baseUrl: string;
  /** Model id, mis. `llama-3.3-70b-versatile`, `gemini-2.0-flash`. */
  model: string;
  /**
   * Plaintext API key untuk satu panggilan. Adapter MUST tidak
   * mempersistensi atau mencatatnya (Req 14.2).
   */
  apiKey: string;
}

/**
 * Opsi runtime untuk {@link LLMAdapter.generate}. `schema` adalah Zod
 * schema yang digunakan adapter untuk memvalidasi JSON respons sebelum
 * mengembalikan ke caller; mismatch → `AIError.kind='schema'` (Req
 * 12.3). `config` dipasok eksplisit per panggilan agar adapter tetap
 * stateless & decoupled dari `providerStore` (rotasi key/baseUrl tidak
 * memerlukan rebuild adapter).
 */
export interface LLMGenerateOptions<T> {
  /** Zod schema untuk respons; harus paralel dengan instruksi prompt. */
  schema: z.ZodType<T>;
  /** Anggaran waktu total (ms). Default ditentukan caller. */
  timeoutMs: number;
  /** Konfigurasi provider untuk panggilan ini (sudah didekripsi). */
  config: LLMProviderRuntimeConfig;
  /** Sinyal pembatalan eksternal opsional (mis. dari orchestrator). */
  signal?: AbortSignal;
}

/**
 * Antarmuka adapter LLM — diimplementasikan oleh `groqAdapter` dan
 * `geminiAdapter`, lalu dikomposisi oleh `ai/orchestrator.ts` untuk
 * Grammar Evaluator (4.3), Theory Explainer (4.4), Conversation
 * Tutor/Hint/Summary (4.5).
 *
 * Kontrak (lihat juga design.md > 4.6):
 *   - Sukses: `Ok(value)` dengan `value` hasil parse Zod sesuai
 *     `opts.schema`.
 *   - Gagal: `Err(AIError)` dengan `kind` ∈ {`auth`, `quota`,
 *     `timeout`, `network`, `schema`, `unknown`}.
 *   - Tidak melempar exception keluar; orchestrator melakukan
 *     keputusan failover berdasar `kind`.
 *   - Tidak mempersistensi atau melog API key Learner (Req 14.2).
 *   - Header `Cache-Control: no-store` agar service worker / proxy
 *     tidak meng-cache panggilan AI (design 4.6, 13.1).
 */
export interface LLMAdapter {
  generate<T>(
    prompt: ChatPrompt,
    opts: LLMGenerateOptions<T>,
  ): Promise<Result<T, AIError>>;
}
