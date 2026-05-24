/**
 * TTS adapter berbasis Web Speech API (`SpeechSynthesis`).
 *
 * Sumber kebenaran:
 *   - design.md > 4.1 Adapter Interfaces (TTSAdapter signature).
 *   - design.md > Section 4.5 Conversation Tutor (TTS dipanggil per turn).
 *   - requirements.md > 2.6 (audio referensi mulai diputar dalam ≤2 detik
 *     sejak Learner menekan "dengarkan model").
 *   - tasks.md > 10.9 (default `lang='en-US'`, latency target ≤2s sejak
 *     `speak()`, fallback pesan Bahasa Indonesia jika Web Speech tidak
 *     didukung).
 *
 * Catatan implementasi:
 *   - Resolve `speak()` ketika utterance memancarkan event `start` (audio
 *     mulai diputar di output device). Resolusi pada `end` akan melanggar
 *     anggaran 2 detik karena durasi sintesis tergantung panjang teks.
 *   - Memanggil `cancel()` di awal `speak()` untuk memastikan tidak ada
 *     utterance yang menumpuk (perilaku konsisten saat Learner menekan
 *     tombol berulang kali).
 *   - Tidak menyimpan teks Learner ke storage; modul ini stateless
 *     terhadap Persistence Layer (privacy: lihat design.md > 6.2).
 */

import type { SpeakOptions, TTSAdapter } from '@/ai/adapters/types';
import { type AIError, type Result, err, ok } from '@/ai/types';

/** Bahasa default audio referensi (Req 2.6 + design 4.5). */
export const DEFAULT_TTS_LANG = 'en-US';

/** Anggaran waktu hingga audio mulai diputar (Req 2.6). */
export const DEFAULT_START_TIMEOUT_MS = 2000;

/**
 * Pesan Bahasa Indonesia saat Web Speech tidak didukung.
 * Disimpan sebagai konstanta agar UI dapat menampilkannya langsung
 * (`AIError.message`) tanpa perlu lookup i18n tambahan untuk fallback ini.
 *
 * Lihat tasks.md > 10.9 ("Fallback: jika Web Speech tidak didukung →
 * tampilkan pesan ID").
 */
export const WEB_SPEECH_UNSUPPORTED_MESSAGE_ID =
  'Browser ini belum mendukung pemutaran audio referensi. Silakan gunakan ' +
  'browser desktop terbaru (Chrome, Edge, atau Safari) untuk mendengarkan model audio.';

/**
 * Cek dukungan Web Speech `SpeechSynthesis` dengan aman di lingkungan
 * non-browser (mis. SSR, jsdom yang tidak menyediakan API).
 *
 * Diekspor agar UI/feature gate bisa men-disable kontrol "dengarkan model"
 * sebelum `speak()` dipanggil.
 */
export function isWebSpeechSupported(): boolean {
  if (typeof window === 'undefined') return false;
  // `SpeechSynthesisUtterance` cek penting karena beberapa polyfill
  // menambahkan `speechSynthesis` saja tanpa konstruktor utterance.
  return (
    'speechSynthesis' in window &&
    typeof window.speechSynthesis === 'object' &&
    window.speechSynthesis !== null &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

/**
 * Konstruksi `AIError` untuk skenario "Web Speech tidak didukung".
 * Diekspor untuk dipakai oleh UI dan unit tests.
 */
export function unsupportedError(): AIError {
  return {
    kind: 'unknown',
    message: WEB_SPEECH_UNSUPPORTED_MESSAGE_ID,
  };
}

/**
 * Adapter Web Speech yang mengimplementasi {@link TTSAdapter}.
 *
 * Lifecycle:
 *   1. `speak(text)` → batalkan utterance lama, buat
 *      `SpeechSynthesisUtterance(text)` dengan opsi default `lang='en-US'`.
 *   2. Daftarkan handler `onstart`, `onerror`, `onend`. Resolve `Ok` saat
 *      `onstart` (≤2s anggaran). `onerror` → `Err`. `onend` sebelum
 *      `onstart` → diabaikan (utterance dibatalkan oleh sistem).
 *   3. Panggil `synth.speak(utterance)`. Pasang timer 2s; jika tidak ada
 *      `start`, `cancel()` lalu resolve `Err({kind:'timeout'})`.
 *   4. `cancel()` membatalkan timer & memanggil `synth.cancel()`. Aman
 *      dipanggil idempotent.
 */
export class WebSpeechTTSAdapter implements TTSAdapter {
  /** Settle function untuk utterance yang sedang menunggu start/error/end. */
  private currentSettle:
    | ((result: Result<void, AIError>) => void)
    | null = null;
  /** Timer "audio belum mulai" yang dibatalkan saat `start`/`cancel`. */
  private startTimeoutId: ReturnType<typeof setTimeout> | null = null;
  /** Listener AbortSignal yang perlu di-detach. */
  private abortListener: (() => void) | null = null;
  /** Sinyal AbortSignal yang sedang dipantau. */
  private abortSignal: AbortSignal | null = null;

  speak(text: string, opts: SpeakOptions = {}): Promise<Result<void, AIError>> {
    if (!isWebSpeechSupported()) {
      return Promise.resolve(err(unsupportedError()));
    }

    // Pre-check AbortSignal: jika sudah dibatalkan sebelum kita memulai,
    // jangan pernah mengantrekan utterance ke synth.
    if (opts.signal?.aborted) {
      return Promise.resolve(
        err<AIError>({ kind: 'unknown', message: 'aborted' }),
      );
    }

    const synth = window.speechSynthesis;
    const utterance = new window.SpeechSynthesisUtterance(text);
    utterance.lang = opts.lang ?? DEFAULT_TTS_LANG;
    if (typeof opts.rate === 'number') utterance.rate = opts.rate;
    if (typeof opts.pitch === 'number') utterance.pitch = opts.pitch;
    if (typeof opts.volume === 'number') utterance.volume = opts.volume;

    const timeoutMs = opts.timeoutMs ?? DEFAULT_START_TIMEOUT_MS;

    // Batalkan utterance lama agar kontrol "dengarkan model" yang ditekan
    // berulang kali tidak menumpuk audio. `abortPending` menyelesaikan
    // promise sebelumnya dengan Err('aborted') sehingga caller tidak
    // menggantung — penting karena `synth.cancel()` tidak menjamin event
    // `onend`/`onerror` dipancarkan secara konsisten lintas browser.
    this.abortPending('superseded');
    synth.cancel();

    return new Promise<Result<void, AIError>>((resolve) => {
      let settled = false;
      const settle = (result: Result<void, AIError>) => {
        if (settled) return;
        settled = true;
        this.cleanup();
        resolve(result);
      };
      // Daftarkan settle ke instance agar `abortPending`/`cancel()` dapat
      // memaksa resolusi promise saat utterance disuperseded oleh panggilan
      // berikutnya atau dibatalkan eksplisit.
      this.currentSettle = settle;

      utterance.onstart = () => {
        // Audio mulai diputar — kontrak Req 2.6 terpenuhi.
        settle(ok(undefined));
      };

      utterance.onerror = (event: SpeechSynthesisErrorEvent) => {
        // `'canceled'`/`'interrupted'` dianggap pembatalan eksplisit, bukan
        // kegagalan sistem. Tetap kembalikan Err agar caller tahu audio
        // tidak diputar, tapi gunakan kind 'unknown' (bukan 'network').
        settle(
          err<AIError>({
            kind: 'unknown',
            message: `speech_error:${event.error ?? 'unknown'}`,
          }),
        );
      };

      // Jika utterance berakhir tanpa pernah `start` (mis. dibatalkan
      // sistem), perlakukan sebagai timeout/cancel agar caller tidak
      // menggantung. `onend` setelah `onstart` akan ditangani oleh
      // `settled` flag (no-op).
      utterance.onend = () => {
        settle(
          err<AIError>({
            kind: 'unknown',
            message: 'ended_before_start',
          }),
        );
      };

      // Timer ≤2s untuk Req 2.6.
      this.startTimeoutId = setTimeout(() => {
        synth.cancel();
        settle(err<AIError>({ kind: 'timeout', message: 'tts_start_timeout' }));
      }, timeoutMs);

      // Pantau AbortSignal eksternal.
      if (opts.signal) {
        this.abortSignal = opts.signal;
        const onAbort = () => {
          synth.cancel();
          settle(err<AIError>({ kind: 'unknown', message: 'aborted' }));
        };
        this.abortListener = onAbort;
        opts.signal.addEventListener('abort', onAbort, { once: true });
      }

      synth.speak(utterance);
    });
  }

  cancel(): void {
    this.abortPending('aborted');
    if (isWebSpeechSupported()) {
      window.speechSynthesis.cancel();
    }
  }

  /**
   * Selesaikan promise yang sedang menunggu (jika ada) dengan Err.
   * Dipakai oleh `cancel()` dan oleh `speak()` ketika utterance baru
   * mensupersede utterance yang masih menunggu. Idempotent.
   */
  private abortPending(reason: 'aborted' | 'superseded'): void {
    const pending = this.currentSettle;
    if (pending) {
      // `pending` akan memanggil `cleanup()` sendiri; cukup invoke sekali.
      pending(err<AIError>({ kind: 'unknown', message: reason }));
    } else {
      // Tidak ada promise menunggu — tetap bersihkan sumber daya.
      this.cleanup();
    }
  }

  /** Bersihkan timer dan listener AbortSignal. Idempotent. */
  private cleanup(): void {
    if (this.startTimeoutId !== null) {
      clearTimeout(this.startTimeoutId);
      this.startTimeoutId = null;
    }
    if (this.abortSignal && this.abortListener) {
      this.abortSignal.removeEventListener('abort', this.abortListener);
    }
    this.abortListener = null;
    this.abortSignal = null;
    this.currentSettle = null;
  }
}

/**
 * Factory ringkas untuk penggunaan di app core / orchestrator.
 *
 * Selalu mengembalikan instance baru karena adapter memegang state
 * `currentUtterance`/timer per panggilan. Untuk shared instance (mis. di
 * Zustand store), simpan hasil pemanggilan ini ke variable modul.
 */
export function createWebSpeechTTSAdapter(): TTSAdapter {
  return new WebSpeechTTSAdapter();
}
