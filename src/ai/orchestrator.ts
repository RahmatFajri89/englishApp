/**
 * AI Orchestrator (tasks.md > 10.11).
 *
 * Sumber kebenaran:
 *   - design.md > 4.2 (ASR Orchestrator) — cloud→onDevice fallback +
 *     komposisi `Pronunciation_Scorer`.
 *   - design.md > 4.6 (Multi-Provider Fallback Strategy) — routing
 *     `primary` (Groq) → `secondary` (Gemini) sekuensial, cooldown
 *     60 detik untuk 429, permanent skip 401/403, dual health-check.
 *   - design.md > Property 11 (orchestrator fallback & retry bounds).
 *   - design.md > Property 18 (multi-provider invariants).
 *
 * Validates Requirements 3.7, 12.1, 12.2, 12.3, 12.6, 14.5, 14.6.
 *
 * Modul ini tidak menyentuh DOM, IndexedDB, atau encryption secara
 * langsung. Semua dependency (adapter ASR/LLM/Scorer, repo persisten
 * draft Grammar) diinjeksi melalui {@link createOrchestrator}; ini
 * memudahkan property test (Property 11 & 18) untuk men-stub adapter
 * dan timer.
 *
 * Public API:
 *   - {@link createOrchestrator} — factory yang mengembalikan instance
 *     `Orchestrator` dengan session memory privat (cooldown,
 *     `primaryAuthFailed`).
 *   - `Orchestrator.transcribe(audio, opts)` — ASR dengan fallback
 *     cloud → onDevice + retry policy bila onDevice tidak tersedia.
 *   - `Orchestrator.transcribeAndScore(audio, target, opts)` —
 *     komposisi ASR + Pronunciation_Scorer; bila scorer gagal,
 *     `pronunciationOverall = null` agar UI menandai "tidak tersedia"
 *     (Req 12.6).
 *   - `Orchestrator.generateLLM(prompt, opts)` — multi-provider routing
 *     primary → secondary dengan cooldown 60 s pada 429, permanent
 *     skip 401/403 per sesi, sekuensial (no concurrency).
 *   - `Orchestrator.evaluateGrammarWithRetry(attemptId, text, opts)` —
 *     wrapper Grammar_Evaluator dengan retry 3× jeda ≥30 s; persist
 *     draft via `attemptsRepo.markPending` sebelum tiap retry
 *     (Req 3.7, 12.3).
 *   - `Orchestrator.pingProvider(slot, config)` — health check ringan
 *     dipakai Settings (Req 14.6); sukses mereset cooldown +
 *     `primaryAuthFailed` untuk slot tersebut.
 *
 * Catatan privasi:
 *   - Audio mentah dipertahankan di parameter pemanggil (closure),
 *     tidak disalin ke storage selama fallback.
 *   - API key tidak pernah dilog; orchestrator menerima
 *     `LLMProviderRuntimeConfig` yang sudah didekripsi caller.
 */

import type {
  ASRAdapter,
  ASRTranscribeOptions,
  ASRTranscriptionPayload,
  ChatMessage,
  ChatPrompt,
  LLMAdapter,
  LLMGenerateOptions,
  LLMProviderRuntimeConfig,
  PronunciationAdapter,
} from '@/ai/adapters/types';
import { evaluate, type GrammarEvaluation } from '@/ai/llm/grammarEvaluator';
import { aiErr, ok, err, type AIError, type Result } from '@/ai/types';
import type { AlignAndScoreResult, PerWordScore, WordToken } from '@/domain/scoring';
import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Public types                                                        */
/* ------------------------------------------------------------------ */

/** Slot konfigurasi LLM. */
export type LLMSlot = 'primary' | 'secondary';

/**
 * Pasangan adapter + config runtime untuk satu slot LLM. Adapter dan
 * config dipisah agar caller dapat mengganti `apiKey` (mis. setelah
 * Settings save) tanpa rebuild adapter.
 */
export interface LLMSlotBinding {
  adapter: LLMAdapter;
  config: LLMProviderRuntimeConfig;
}

/**
 * Ringkasan kontrak `attemptsRepo.markPending` yang dipakai
 * orchestrator. Dideklarasikan secara struktural (bukan import
 * langsung) agar orchestrator mudah di-test tanpa IndexedDB.
 */
export interface AttemptsRepoLike {
  markPending(
    id: string,
    patch?: Record<string, unknown>,
  ): Promise<unknown>;
}

/** Konfigurasi untuk {@link createOrchestrator}. */
export interface OrchestratorConfig {
  /** Adapter ASR cloud (Groq Whisper). `null` ⇒ langsung pakai onDevice. */
  asrCloud: ASRAdapter | null;
  /** Adapter ASR on-device (transformers.js Whisper). Wajib. */
  asrOnDevice: ASRAdapter;
  /**
   * Flag apakah on-device tersedia (model warm-up sukses + izin mic).
   * Default `true`. Property 11: jika `cloudFails ∧ ¬onDeviceAvailable`
   * → ASR retry policy (≤3 attempts, ≥2 s gap).
   */
  asrOnDeviceAvailable?: () => boolean;
  /** Adapter Pronunciation_Scorer (task 10.10). */
  scorer: PronunciationAdapter;

  /** Slot LLM primary (Groq). `null` ⇒ langsung pakai secondary. */
  primaryLLM: LLMSlotBinding | null;
  /** Slot LLM secondary (Gemini). `null` ⇒ tidak ada failover. */
  secondaryLLM: LLMSlotBinding | null;

  /**
   * Persistensi draft tulisan untuk Grammar retry (Req 3.7, 12.3).
   * Boleh `null` di lingkungan test sederhana atau saat caller
   * menangani persistence sendiri.
   */
  attemptsRepo?: AttemptsRepoLike | null;

  /* ------------ tunables (test hooks) ------------ */

  /** Sumber waktu monotonik. Default `Date.now`. */
  now?: () => number;
  /** Promise delay; default berbasis `setTimeout`. Diganti di test. */
  delay?: (ms: number) => Promise<void>;

  /**
   * Timeout cloud ASR (ms). Default 10 000 (Req 12.1, design 4.2).
   */
  asrCloudTimeoutMs?: number;
  /**
   * Timeout on-device ASR (ms). Default 15 000 (Req 2.3, design 4.2).
   */
  asrOnDeviceTimeoutMs?: number;
  /**
   * Konfigurasi retry ASR ketika cloud gagal dan on-device tidak
   * tersedia (Req 12.2). Default `{ maxAttempts: 3, gapMs: 2000 }`.
   */
  asrRetry?: { maxAttempts: number; gapMs: number };
  /**
   * Konfigurasi retry Grammar (Req 3.7, 12.3). Default
   * `{ maxAttempts: 3, gapMs: 30_000 }`.
   */
  grammarRetry?: { maxAttempts: number; gapMs: number };
  /**
   * Cooldown 429 (ms). Default 60 000 (design 4.6).
   */
  quotaCooldownMs?: number;
}

/** Hasil sukses {@link Orchestrator.transcribe}. */
export interface TranscribeResult {
  words: WordToken[];
  /** Teks lengkap hasil ASR (jika provider menyediakan). */
  text?: string;
  /**
   * `true` saat hasil berasal dari ASR_OnDevice setelah ASR_Cloud
   * gagal (Req 12.1). UI menampilkan badge "Mode Offline".
   */
  offlineFallback?: boolean;
}

/** Hasil sukses {@link Orchestrator.transcribeAndScore}. */
export interface TranscribeAndScoreResult extends TranscribeResult {
  /**
   * Overall pronunciation 0..100, atau `null` saat scorer gagal /
   * timeout (Req 12.6) — UI menandai "tidak tersedia".
   */
  pronunciationOverall: number | null;
  /** Skor per kata; kosong saat scorer gagal. */
  perWord: PerWordScore[];
  /** `true` ⇔ `pronunciationOverall === null`. */
  scorerUnavailable?: boolean;
}

/**
 * Error gabungan untuk {@link Orchestrator.generateLLM}: baik
 * `AIError` dari adapter (saat hanya satu slot terkonfigurasi) maupun
 * `all_providers_failed` saat kedua slot gagal.
 */
export type AllProvidersFailedError = {
  reason: 'all_providers_failed';
  primary: AIError | null;
  secondary: AIError | null;
};

export type LLMOrchestrationError = AIError | AllProvidersFailedError;

/** Discriminator helper untuk {@link AllProvidersFailedError}. */
export function isAllProvidersFailed(
  e: LLMOrchestrationError,
): e is AllProvidersFailedError {
  return (
    typeof e === 'object' &&
    e !== null &&
    'reason' in e &&
    (e as { reason?: unknown }).reason === 'all_providers_failed'
  );
}

/** Hasil {@link Orchestrator.pingProvider}. */
export interface PingResult {
  status: 'ok' | 'auth_failed' | 'unreachable';
  error?: AIError;
}

/** State kesehatan satu slot LLM (visibility untuk debugging/UI). */
export interface SlotHealthSnapshot {
  permanentlySkipped: boolean;
  cooldownUntil: number;
  lastQuotaAt: number | null;
}

/** Snapshot health gabungan kedua slot. */
export interface ProviderHealthSnapshot {
  primary: SlotHealthSnapshot;
  secondary: SlotHealthSnapshot;
}

/** Antarmuka publik orchestrator. */
export interface Orchestrator {
  transcribe(
    audio: Blob,
    opts?: { signal?: AbortSignal },
  ): Promise<Result<TranscribeResult, AIError>>;
  transcribeAndScore(
    audio: Blob,
    target: string,
    opts?: { signal?: AbortSignal },
  ): Promise<Result<TranscribeAndScoreResult, AIError>>;
  generateLLM<T>(
    prompt: ChatPrompt,
    opts: { schema: z.ZodType<T>; timeoutMs: number; signal?: AbortSignal },
  ): Promise<Result<T, LLMOrchestrationError>>;
  evaluateGrammarWithRetry(
    attemptId: string,
    text: string,
    opts?: { signal?: AbortSignal },
  ): Promise<Result<GrammarEvaluation, LLMOrchestrationError>>;
  pingProvider(
    slot: LLMSlot,
    binding: LLMSlotBinding,
  ): Promise<PingResult>;
  /** Hapus state cooldown + permanent skip pada slot tertentu (Req 14.6). */
  resetSlotHealth(slot: LLMSlot): void;
  /** Snapshot read-only (test/debug). */
  getHealth(): ProviderHealthSnapshot;
}

/* ------------------------------------------------------------------ */
/* Defaults                                                             */
/* ------------------------------------------------------------------ */

const DEFAULT_ASR_CLOUD_TIMEOUT_MS = 10_000;
const DEFAULT_ASR_ON_DEVICE_TIMEOUT_MS = 15_000;
const DEFAULT_ASR_RETRY = { maxAttempts: 3, gapMs: 2_000 };
const DEFAULT_GRAMMAR_RETRY = { maxAttempts: 3, gapMs: 30_000 };
const DEFAULT_QUOTA_COOLDOWN_MS = 60_000;

/** Skema ping minimal — hanya butuh string dari `choices[0].message.content`. */
const pingSchema = z.string().min(1);

/* ------------------------------------------------------------------ */
/* Internal session state                                              */
/* ------------------------------------------------------------------ */

interface SlotHealth {
  permanentlySkipped: boolean;
  cooldownUntil: number;
  lastQuotaAt: number | null;
}

function freshSlotHealth(): SlotHealth {
  return { permanentlySkipped: false, cooldownUntil: 0, lastQuotaAt: null };
}

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

function defaultDelay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Trigger failover transient (Property 18.1). */
function isTransientFailover(kind: AIError['kind']): boolean {
  return (
    kind === 'timeout' ||
    kind === 'network' ||
    kind === 'quota' ||
    kind === 'schema'
  );
}

/** Apakah error adapter sebaiknya dianggap "5xx-like" → failover. */
function isFailoverable(kind: AIError['kind']): boolean {
  // Auth ditangani terpisah (permanent skip; tetap memanggil secondary
  // pada panggilan saat ini). Kategori `unknown` dianggap non-failoverable
  // agar tidak meledakkan kuota sekunder pada bug logika.
  return isTransientFailover(kind) || kind === 'auth';
}

/** Apakah adapter mengindikasikan rate-limit (HTTP 429). */
function isQuota(kind: AIError['kind']): boolean {
  return kind === 'quota';
}

/** Apakah adapter mengindikasikan auth fail (HTTP 401/403). */
function isAuth(kind: AIError['kind']): boolean {
  return kind === 'auth';
}

/* ------------------------------------------------------------------ */
/* Factory                                                              */
/* ------------------------------------------------------------------ */

/**
 * Bangun instance {@link Orchestrator}. Session state (cooldown +
 * `primaryAuthFailed`) bersifat per-instance dan tidak dipersistensi
 * (per design 4.6: reset pada reload tab; reset eksplisit via
 * {@link Orchestrator.resetSlotHealth} setelah Settings save).
 */
export function createOrchestrator(config: OrchestratorConfig): Orchestrator {
  const now = config.now ?? Date.now;
  const delay = config.delay ?? defaultDelay;
  const asrCloudTimeoutMs =
    config.asrCloudTimeoutMs ?? DEFAULT_ASR_CLOUD_TIMEOUT_MS;
  const asrOnDeviceTimeoutMs =
    config.asrOnDeviceTimeoutMs ?? DEFAULT_ASR_ON_DEVICE_TIMEOUT_MS;
  const asrRetry = config.asrRetry ?? DEFAULT_ASR_RETRY;
  const grammarRetry = config.grammarRetry ?? DEFAULT_GRAMMAR_RETRY;
  const quotaCooldownMs = config.quotaCooldownMs ?? DEFAULT_QUOTA_COOLDOWN_MS;
  const onDeviceAvailable = config.asrOnDeviceAvailable ?? (() => true);

  const health: { primary: SlotHealth; secondary: SlotHealth } = {
    primary: freshSlotHealth(),
    secondary: freshSlotHealth(),
  };

  /* ---------------- ASR ---------------- */

  /**
   * Jalankan satu kali transcribe ke adapter target dengan timeout
   * yang sesuai. `signal` eksternal di-passthrough untuk pembatalan UI.
   */
  async function transcribeOnce(
    adapter: ASRAdapter,
    audio: Blob,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<Result<ASRTranscriptionPayload, AIError>> {
    const opts: ASRTranscribeOptions = {
      lang: 'en',
      timeoutMs,
      ...(signal ? { signal } : {}),
    };
    return adapter.transcribe(audio, opts);
  }

  async function transcribe(
    audio: Blob,
    opts: { signal?: AbortSignal } = {},
  ): Promise<Result<TranscribeResult, AIError>> {
    const signal = opts.signal;

    // Jalur 1: cloud (jika terkonfigurasi) → on-device fallback.
    if (config.asrCloud) {
      const cloudResult = await transcribeOnce(
        config.asrCloud,
        audio,
        asrCloudTimeoutMs,
        signal,
      );
      if (cloudResult.ok) {
        const value: TranscribeResult = { words: cloudResult.value.words };
        if (cloudResult.value.text !== undefined) value.text = cloudResult.value.text;
        return ok(value);
      }

      // Cloud gagal → fallback. Property 11: cloudFails ∧ onDeviceAvailable
      // → hasil on-device + offlineFallback=true; audio mentah tetap
      // tersedia karena `audio: Blob` masih dipegang closure pemanggil.
      if (onDeviceAvailable()) {
        const onDeviceResult = await transcribeOnce(
          config.asrOnDevice,
          audio,
          asrOnDeviceTimeoutMs,
          signal,
        );
        if (onDeviceResult.ok) {
          const value: TranscribeResult = {
            words: onDeviceResult.value.words,
            offlineFallback: true,
          };
          if (onDeviceResult.value.text !== undefined) {
            value.text = onDeviceResult.value.text;
          }
          return ok(value);
        }
        return onDeviceResult;
      }

      // On-device tidak tersedia → retry cloud ≤ 3× dengan jeda ≥ 2 s
      // (Req 12.2). Caller (UI) memutuskan kapan menampilkan tombol
      // "coba lagi"; orchestrator tetap mengeksekusi kebijakan secara
      // konservatif untuk men-throttle panggilan lanjutan agar tidak
      // membakar kuota Learner.
      return retryASR(audio, signal, cloudResult.error);
    }

    // Jalur 2: cloud tidak terkonfigurasi → langsung on-device.
    const onDeviceResult = await transcribeOnce(
      config.asrOnDevice,
      audio,
      asrOnDeviceTimeoutMs,
      signal,
    );
    if (onDeviceResult.ok) {
      const value: TranscribeResult = { words: onDeviceResult.value.words };
      if (onDeviceResult.value.text !== undefined) value.text = onDeviceResult.value.text;
      // Tidak ada cloud → tidak menandai offlineFallback (bukan fallback;
      // ini default mode tanpa cloud).
      return ok(value);
    }
    return onDeviceResult;
  }

  async function retryASR(
    audio: Blob,
    signal: AbortSignal | undefined,
    initialError: AIError,
  ): Promise<Result<TranscribeResult, AIError>> {
    let lastError: AIError = initialError;
    // Initial call sudah dihitung sebagai attempt 1; lanjutkan hingga
    // total attempts ≤ maxAttempts.
    for (let attempt = 2; attempt <= asrRetry.maxAttempts; attempt++) {
      if (signal?.aborted) {
        return aiErr('timeout', 'transcribe aborted by caller');
      }
      await delay(asrRetry.gapMs);
      if (signal?.aborted) {
        return aiErr('timeout', 'transcribe aborted by caller');
      }
      const res = await transcribeOnce(
        config.asrCloud!,
        audio,
        asrCloudTimeoutMs,
        signal,
      );
      if (res.ok) {
        const value: TranscribeResult = { words: res.value.words };
        if (res.value.text !== undefined) value.text = res.value.text;
        return ok(value);
      }
      lastError = res.error;
    }
    return err(lastError);
  }

  async function transcribeAndScore(
    audio: Blob,
    target: string,
    opts: { signal?: AbortSignal } = {},
  ): Promise<Result<TranscribeAndScoreResult, AIError>> {
    const asr = await transcribe(audio, opts);
    if (!asr.ok) return asr;

    const signalOpt = opts.signal ? { signal: opts.signal } : {};
    const scoreRes: Result<AlignAndScoreResult, AIError> = await config.scorer.score(
      target,
      asr.value.words,
      signalOpt,
    );

    // Bila scorer gagal/timeout: tetap kembalikan `Ok` dengan
    // `pronunciationOverall=null` agar UI dapat menampilkan transkripsi
    // dan menandai skor "tidak tersedia" (Req 12.6).
    if (!scoreRes.ok) {
      const value: TranscribeAndScoreResult = {
        words: asr.value.words,
        pronunciationOverall: null,
        perWord: [],
        scorerUnavailable: true,
      };
      if (asr.value.text !== undefined) value.text = asr.value.text;
      if (asr.value.offlineFallback) value.offlineFallback = true;
      return ok(value);
    }

    const value: TranscribeAndScoreResult = {
      words: asr.value.words,
      pronunciationOverall: scoreRes.value.overall,
      perWord: scoreRes.value.perWord,
    };
    if (asr.value.text !== undefined) value.text = asr.value.text;
    if (asr.value.offlineFallback) value.offlineFallback = true;
    return ok(value);
  }

  /* ---------------- LLM ---------------- */

  /**
   * Hitung urutan slot untuk panggilan berikutnya berdasarkan health.
   * Memenuhi Property 18 invariant 5 (cooldown 429 → secondary first).
   */
  function pickOrder(): LLMSlot[] {
    const t = now();
    const primarySkip =
      health.primary.permanentlySkipped || !config.primaryLLM;
    const primaryCooldown =
      !primarySkip && health.primary.cooldownUntil > t;
    const secondarySkip =
      health.secondary.permanentlySkipped || !config.secondaryLLM;

    // Daftar slot yang masih dapat dicoba (urutan default primary→secondary).
    const usable: LLMSlot[] = [];
    if (!primarySkip) usable.push('primary');
    if (!secondarySkip) usable.push('secondary');

    // Aturan cooldown: jika primary sedang cooldown DAN secondary
    // tersedia, secondary diutamakan; primary tetap dicoba terakhir
    // sebagai best-effort (cooldown bersifat "prefer", bukan hard ban).
    if (primaryCooldown && !secondarySkip) {
      return usable.slice().reverse();
    }
    return usable;
  }

  function getBinding(slot: LLMSlot): LLMSlotBinding | null {
    return slot === 'primary' ? config.primaryLLM : config.secondaryLLM;
  }

  /** Update health setelah satu panggilan slot. */
  function updateHealth(slot: LLMSlot, e: AIError): void {
    const slotState = health[slot];
    if (isAuth(e.kind)) {
      slotState.permanentlySkipped = true;
      return;
    }
    if (isQuota(e.kind)) {
      slotState.lastQuotaAt = now();
      slotState.cooldownUntil = now() + quotaCooldownMs;
    }
  }

  async function generateLLM<T>(
    prompt: ChatPrompt,
    opts: { schema: z.ZodType<T>; timeoutMs: number; signal?: AbortSignal },
  ): Promise<Result<T, LLMOrchestrationError>> {
    const order = pickOrder();
    if (order.length === 0) {
      return err({
        reason: 'all_providers_failed',
        primary: null,
        secondary: null,
      });
    }

    let primaryError: AIError | null = null;
    let secondaryError: AIError | null = null;

    for (const slot of order) {
      const binding = getBinding(slot);
      if (!binding) continue;

      // No concurrency (Property 18 invariant 3): kita `await` setiap
      // leg sebelum memanggil leg berikutnya. Tidak ada `Promise.all`
      // antara primary dan secondary untuk request logis yang sama.
      const generateOpts: LLMGenerateOptions<T> = {
        schema: opts.schema,
        timeoutMs: opts.timeoutMs,
        config: binding.config,
        ...(opts.signal ? { signal: opts.signal } : {}),
      };
      const res = await binding.adapter.generate<T>(prompt, generateOpts);
      if (res.ok) return res;

      // Catat error untuk slot, lalu update health.
      if (slot === 'primary') primaryError = res.error;
      else secondaryError = res.error;
      updateHealth(slot, res.error);

      // Property 18 invariant 1 (transient failover ≤ 2000 ms):
      // tidak ada delay buatan antara deteksi kegagalan dan panggilan
      // ke slot berikutnya — loop langsung lanjut ke iterasi berikut.

      // Untuk error non-failoverable (mis. `unknown`), kita tetap
      // mencoba slot berikut karena sudah masuk daftar `order` —
      // kebijakan paling konservatif untuk single-user PWA gratis.
      // (Catatan: `auth` dianggap failoverable agar request saat ini
      // tetap berhasil bila secondary OK.)
      if (!isFailoverable(res.error.kind)) {
        // Tetap lanjut tetapi tidak akan mengupdate health negatif lagi
        // di luar yang sudah dilakukan.
      }
    }

    return err({
      reason: 'all_providers_failed',
      primary: primaryError,
      secondary: secondaryError,
    });
  }

  /* ---------------- Grammar retry ---------------- */

  /**
   * Wrapper Grammar_Evaluator dengan retry policy 3× jeda ≥30 s
   * (Req 3.7, 12.3). Sebelum tiap retry, draft tulisan ditandai
   * `pending_evaluation` via `attemptsRepo.markPending` agar tidak
   * hilang bila tab ditutup (Property 11 invariant Grammar).
   *
   * Setiap percobaan menggunakan {@link generateLLM} sehingga
   * fallback multi-provider primary→secondary tetap berlaku per
   * percobaan; retry hanya diaktifkan saat kedua slot gagal
   * (`all_providers_failed`) atau saat `evaluate` mengembalikan
   * error retry-friendly (`timeout`/`network`/`quota`/`schema`).
   */
  async function evaluateGrammarWithRetry(
    attemptId: string,
    text: string,
    opts: { signal?: AbortSignal } = {},
  ): Promise<Result<GrammarEvaluation, LLMOrchestrationError>> {
    let lastError: LLMOrchestrationError | null = null;

    for (let attempt = 1; attempt <= grammarRetry.maxAttempts; attempt++) {
      if (opts.signal?.aborted) {
        return err<AIError>({
          kind: 'timeout',
          message: 'grammar evaluation aborted by caller',
        });
      }

      // Persist draft sebelum percobaan yang akan dipanggil. Pada
      // percobaan pertama tetap dipersist (agar UI bisa menampilkan
      // status "pending" jika halaman direfresh). Repo yang gagal
      // tidak menghentikan evaluasi — orchestrator melanjutkan agar
      // Learner tetap mendapat hasil bila LLM sukses.
      if (config.attemptsRepo) {
        try {
          await config.attemptsRepo.markPending(attemptId, { text });
        } catch {
          /* tetap lanjut — repo failure tidak boleh memblokir LLM */
        }
      }

      // Panggil melalui `generateLLM` agar invariant multi-provider
      // (Property 18) berlaku per percobaan. Wrapper di bawah men-shim
      // signature `LLMAdapter` ke orchestrator agar `evaluate`
      // menerima fallback otomatis.
      const adapter = wrapLLMAsAdapter(opts.signal);
      const config0 = (config.primaryLLM ?? config.secondaryLLM)!.config;
      const res = await evaluate(text, adapter, config0, opts);

      if (res.ok) return res;

      // `evaluate` melaporkan `AIError`. Untuk membedakan
      // `all_providers_failed` dari `AIError`, wrapper menempatkan
      // payload aslinya pada `cause` saat keduanya gagal.
      const cause = (res.error as AIError).cause;
      if (
        cause &&
        typeof cause === 'object' &&
        'reason' in (cause as object) &&
        (cause as { reason?: unknown }).reason === 'all_providers_failed'
      ) {
        lastError = cause as AllProvidersFailedError;
      } else {
        lastError = res.error;
      }

      // Hanya retry untuk error retry-friendly. Pre-flight schema
      // (panjang teks 20–2000 kata) tidak retry-friendly → langsung
      // kembalikan agar Learner mengoreksi input.
      const errKind = (res.error as AIError).kind;
      if (
        errKind === 'schema' &&
        typeof res.error.message === 'string' &&
        res.error.message.startsWith('text length out of range')
      ) {
        return err<AIError>(res.error);
      }

      // Jika masih ada percobaan tersisa, jeda lalu retry.
      if (attempt < grammarRetry.maxAttempts) {
        await delay(grammarRetry.gapMs);
      }
    }

    return err(lastError ?? {
      reason: 'all_providers_failed',
      primary: null,
      secondary: null,
    });
  }

  /**
   * Bungkus `generateLLM` orchestrator menjadi `LLMAdapter` agar
   * fungsi feature-level seperti `evaluate` dapat memanfaatkan
   * fallback tanpa mengetahui detail multi-provider.
   *
   * Konvensi: bila kedua provider gagal, wrapper mengembalikan
   * `AIError` dengan `cause = AllProvidersFailedError` sehingga
   * `evaluateGrammarWithRetry` dapat mengangkatnya kembali ke
   * `LLMOrchestrationError`.
   */
  function wrapLLMAsAdapter(signal: AbortSignal | undefined): LLMAdapter {
    return {
      async generate<T>(
        prompt: ChatPrompt,
        genOpts: LLMGenerateOptions<T>,
      ): Promise<Result<T, AIError>> {
        const res = await generateLLM<T>(prompt, {
          schema: genOpts.schema,
          timeoutMs: genOpts.timeoutMs,
          ...(signal ? { signal } : genOpts.signal ? { signal: genOpts.signal } : {}),
        });
        if (res.ok) return res;
        if (isAllProvidersFailed(res.error)) {
          // Pilih AIError representatif (secondary bila ada) dan sisipkan
          // payload `all_providers_failed` di `cause` untuk caller yang
          // butuh detail (mis. `evaluateGrammarWithRetry`).
          const repr =
            res.error.secondary ??
            res.error.primary ??
            ({ kind: 'unknown', message: 'all providers failed' } as AIError);
          return err<AIError>({
            kind: repr.kind,
            message: repr.message,
            cause: res.error,
          });
        }
        return err<AIError>(res.error);
      },
    };
  }

  /* ---------------- Health check ---------------- */

  async function pingProvider(
    slot: LLMSlot,
    binding: LLMSlotBinding,
  ): Promise<PingResult> {
    const messages: ChatMessage[] = [
      { role: 'user', content: 'ping' },
    ];
    const prompt: ChatPrompt = { messages, temperature: 0, responseFormat: 'text' };
    const res = await binding.adapter.generate<string>(prompt, {
      schema: pingSchema,
      timeoutMs: 5_000,
      config: binding.config,
    });

    if (res.ok) {
      // Reset cooldown + permanent skip untuk slot ini (design 4.6:
      // health check juga dipakai untuk mereset state cooldown).
      health[slot] = freshSlotHealth();
      return { status: 'ok' };
    }

    if (isAuth(res.error.kind)) {
      // Tandai permanent skip jika auth fail (Req 14.6).
      health[slot].permanentlySkipped = true;
      return { status: 'auth_failed', error: res.error };
    }
    return { status: 'unreachable', error: res.error };
  }

  function resetSlotHealth(slot: LLMSlot): void {
    health[slot] = freshSlotHealth();
  }

  function getHealth(): ProviderHealthSnapshot {
    return {
      primary: { ...health.primary },
      secondary: { ...health.secondary },
    };
  }

  return {
    transcribe,
    transcribeAndScore,
    generateLLM,
    evaluateGrammarWithRetry,
    pingProvider,
    resetSlotHealth,
    getHealth,
  };
}
