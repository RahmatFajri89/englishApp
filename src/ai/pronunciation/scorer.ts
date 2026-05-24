/**
 * Pronunciation Scorer adapter (tasks.md > 10.10).
 *
 * Bungkus fungsi murni `domain/scoring/alignAndScore` dengan timeout 8 detik.
 * Bila skoring gagal (exception sintetik) atau melewati budget waktu, adapter
 * mengembalikan `Result.Err({ kind: 'timeout' | 'unknown', ... })` agar UI
 * dapat menandai skor sebagai "tidak tersedia" sesuai Req 12.6.
 *
 * Catatan desain:
 *   - `alignAndScore` adalah pure function (sinkron, tanpa I/O), jadi pada
 *     praktiknya tidak akan timeout. Wrapper tetap memasang timer agar
 *     kontrak adapter konsisten dengan ASR/LLM/TTS dan agar implementasi
 *     berbasis worker di masa depan (mis. bila scoring dipindah ke Web
 *     Worker untuk dataset besar) tidak perlu mengubah call site.
 *   - Timer dijalankan via `setTimeout`/`AbortController` sehingga callers
 *     dapat membatalkan operasi lebih awal melalui `opts.signal`.
 *   - Adapter tidak melempar; semua jalur kegagalan dipetakan ke `AIError`.
 *
 * Validates: Requirements 2.4, 12.6.
 */
import { alignAndScore } from '@/domain/scoring';
import type { AlignAndScoreResult, WordToken } from '@/domain/scoring';
import type {
  PronunciationAdapter,
  ScoreOptions,
} from '@/ai/adapters/types';
import type { AIError, Result } from '@/ai/types';
import { err, ok } from '@/ai/types';

/** Timeout default sesuai Req 12.6: 8 detik. */
export const DEFAULT_SCORER_TIMEOUT_MS = 8000;

/**
 * Implementasi {@link PronunciationAdapter} berbasis fungsi murni
 * `alignAndScore`. Disediakan sebagai factory agar pengujian dapat
 * meng-inject `compute` palsu untuk mensimulasikan delay/throw.
 */
export function createPronunciationScorer(
  options: {
    /** Override fungsi scoring (default: `alignAndScore`). Untuk test. */
    compute?: (
      target: string,
      hypothesis: WordToken[],
    ) => AlignAndScoreResult | Promise<AlignAndScoreResult>;
    /** Timeout default jika `score()` tidak menerima `opts.timeoutMs`. */
    defaultTimeoutMs?: number;
  } = {},
): PronunciationAdapter {
  const compute = options.compute ?? alignAndScore;
  const defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_SCORER_TIMEOUT_MS;

  return {
    async score(
      target: string,
      hypothesis: WordToken[],
      opts: ScoreOptions = {},
    ): Promise<Result<AlignAndScoreResult, AIError>> {
      const timeoutMs = opts.timeoutMs ?? defaultTimeoutMs;
      return runWithTimeout(
        () => Promise.resolve().then(() => compute(target, hypothesis)),
        timeoutMs,
        opts.signal,
      );
    },
  };
}

/** Singleton default — production code menggunakan ini. */
export const pronunciationScorer: PronunciationAdapter =
  createPronunciationScorer();

/**
 * Jalankan thunk async dengan budget waktu `timeoutMs` dan signal opsional.
 *
 * Resolusi:
 *   - sukses sebelum timeout    → `Ok(value)`
 *   - timer habis lebih dulu    → `Err({ kind: 'timeout', ... })`
 *   - signal dibatalkan         → `Err({ kind: 'unknown', message: 'aborted' })`
 *   - thunk melempar / reject   → `Err({ kind: 'unknown', ... })`
 *
 * Catatan: kita tidak dapat benar-benar menghentikan thunk sinkron yang
 * sudah berjalan (JS single-threaded). Timer di sini melindungi adapter dari
 * thunk async lambat dan mensimulasikan kontrak timeout untuk implementasi
 * berbasis worker di masa depan.
 */
async function runWithTimeout<T>(
  thunk: () => Promise<T>,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<Result<T, AIError>> {
  // Jika signal eksternal sudah di-abort sebelum mulai, langsung kembalikan
  // error sehingga kita tidak menjalankan compute yang sia-sia.
  if (externalSignal?.aborted) {
    return err<AIError>({ kind: 'unknown', message: 'aborted' });
  }

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  try {
    const timeoutPromise = new Promise<Result<T, AIError>>((resolve) => {
      timeoutId = setTimeout(() => {
        resolve(
          err<AIError>({
            kind: 'timeout',
            message: `scorer_failed: timeout after ${timeoutMs}ms`,
          }),
        );
      }, timeoutMs);
    });

    const abortPromise = new Promise<Result<T, AIError>>((resolve) => {
      if (!externalSignal) return;
      onAbort = () =>
        resolve(err<AIError>({ kind: 'unknown', message: 'aborted' }));
      externalSignal.addEventListener('abort', onAbort, { once: true });
    });

    const workPromise: Promise<Result<T, AIError>> = thunk()
      .then((value) => ok(value))
      .catch((reason: unknown) =>
        err<AIError>({
          kind: 'unknown',
          message: `scorer_failed: ${describeReason(reason)}`,
        }),
      );

    const racers: Array<Promise<Result<T, AIError>>> = [
      workPromise,
      timeoutPromise,
    ];
    if (externalSignal) racers.push(abortPromise);

    return await Promise.race(racers);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
    if (externalSignal && onAbort) {
      externalSignal.removeEventListener('abort', onAbort);
    }
  }
}

/** Ekstrak pesan dari `unknown` reason tanpa melempar. */
function describeReason(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === 'string') return reason;
  try {
    return JSON.stringify(reason);
  } catch {
    return String(reason);
  }
}
