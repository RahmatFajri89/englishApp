/**
 * `<AudioRecorder>` — komponen perekam audio reusable untuk
 * Speaking_Module dan Conversation_Module (task 14.1).
 *
 * Tanggung jawab:
 *  1. Meminta izin mikrofon via `navigator.mediaDevices.getUserMedia` dan
 *     memulai `MediaRecorder` dalam waktu ≤2 detik (Req 2.1).
 *  2. Menghitung sampel RMS sederhana dari `AnalyserNode` selama
 *     perekaman untuk validasi aktivitas suara via
 *     {@link isValidAudioActivity} (Req 2.7).
 *  3. Auto-stop saat durasi mencapai `maxMs` (default 30000 ms,
 *     Req 2.9). Implementasi memakai `setTimeout` yang dijadwalkan saat
 *     `MediaRecorder` `onstart` agar timer mengikuti waktu rekam aktual
 *     (bukan waktu permintaan izin).
 *  4. Setelah berhenti, validasi durasi via {@link isValidAudioDuration}
 *     (Req 2.7) dan aktivitas via {@link isValidAudioActivity}. Bila
 *     valid → emit `onRecordingDone(blob, durationMs)`. Bila tidak →
 *     emit `onInvalid(reason)` dengan kode `'too_short' | 'no_audio'`.
 *  5. Saat izin ditolak atau perangkat tidak tersedia (Req 2.8):
 *     - Disable kontrol rekam.
 *     - Tampilkan instruksi pemulihan dalam Bahasa Indonesia (lihat
 *       i18n key `speaking.permissionRecovery`).
 *     - Emit `onInvalid('permission_denied')` agar caller dapat
 *       merespons (mis. menutup task speaking).
 *  6. Visualisasi tingkat suara sederhana via progress bar dari sampel
 *     RMS terakhir (opsional, membantu Learner memastikan mikrofon
 *     menangkap suara).
 *
 * Komponen ini tidak menyentuh storage atau jaringan — output blob
 * diteruskan ke caller untuk diproses oleh `ai/orchestrator` (task 10.11)
 * atau `audioRepo` (task 9.2) sesuai kebijakan `persistAudio`.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';

import {
  isValidAudioActivity,
  isValidAudioDuration,
  SPEAKING_MAX_MS,
  SPEAKING_MIN_MS,
} from '@/domain/validation/audio';

/** Alasan invalidasi rekaman yang dikomunikasikan ke caller. */
export type AudioRecorderInvalidReason =
  | 'too_short'
  | 'no_audio'
  | 'permission_denied';

/** Status internal komponen (lebih rinci daripada tampak ke caller). */
type RecorderStatus =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'processing'
  | 'permission_denied'
  | 'no_device'
  | 'unsupported';

/**
 * Ambang RMS (skala 0..1) di atas mana sampel dianggap aktif.
 *
 * Nilai default 0.02 dipilih konservatif: derau latar kantor biasanya
 * 0.005–0.015 RMS (skala normalisasi byte time-domain), sementara suara
 * percakapan ringan ≥0.05. Threshold ini memungkinkan Learner berbisik
 * lirih tetap terdeteksi tanpa memicu false-positive dari kipas/AC.
 */
const DEFAULT_RMS_THRESHOLD = 0.02;

/**
 * Interval polling sampel RMS (ms). 10 ms ≈ 100 Hz framing yang
 * konsisten dengan asumsi default `isValidAudioActivity`.
 */
const RMS_SAMPLE_INTERVAL_MS = 10;

export interface AudioRecorderProps {
  /**
   * Dipanggil saat perekaman selesai dan validasi durasi+aktivitas
   * terpenuhi. Caller bertanggung jawab membuang blob bila kebijakan
   * `persistAudio=false` (lihat Req 11.4).
   */
  onRecordingDone: (blob: Blob, durationMs: number) => void;
  /** Dipanggil saat rekaman ditolak atau izin/perangkat bermasalah. */
  onInvalid: (reason: AudioRecorderInvalidReason) => void;
  /** Durasi maksimum sebelum auto-stop (ms). Default 30000 (Req 2.9). */
  maxMs?: number;
  /** Durasi minimum agar rekaman dianggap valid (ms). Default 500 (Req 2.7). */
  minMs?: number;
  /**
   * Override untuk testing: factory pengganti `getUserMedia`,
   * `MediaRecorder`, dan `AudioContext`. Production memakai default
   * dari objek `window`.
   */
  mediaApi?: MediaApi;
  /**
   * Optional label tambahan yang ditempatkan di atas tombol (mis.
   * teks target speaking). Murni presentational.
   */
  children?: ReactNode;
}

/**
 * Tipis adapter untuk dependensi browser-only agar mudah diganti pada test.
 */
export interface MediaApi {
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  createRecorder: (stream: MediaStream) => MediaRecorder;
  /**
   * Membuat analyser yang dapat memberikan sampel RMS sinkron via
   * `getRms()`. Implementasi default memakai `AudioContext` +
   * `AnalyserNode`; test dapat mengganti dengan stub deterministik.
   */
  createAnalyser: (stream: MediaStream) => RmsAnalyser;
  /** True jika browser mendukung MediaRecorder + getUserMedia. */
  isSupported: () => boolean;
}

export interface RmsAnalyser {
  /** Ambil sampel RMS pada skala [0, 1]. */
  getRms: () => number;
  /** Lepas resource (audio context, source node, dll). */
  close: () => void;
}

/* -------------------------------------------------------------------------- */
/* Implementasi default `MediaApi` (browser asli)                             */
/* -------------------------------------------------------------------------- */

function defaultIsSupported(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return false;
  }
  if (!navigator.mediaDevices?.getUserMedia) return false;
  if (typeof window.MediaRecorder === 'undefined') return false;
  return true;
}

function defaultGetUserMedia(
  constraints: MediaStreamConstraints,
): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia(constraints);
}

function defaultCreateRecorder(stream: MediaStream): MediaRecorder {
  return new MediaRecorder(stream);
}

function defaultCreateAnalyser(stream: MediaStream): RmsAnalyser {
  // `webkitAudioContext` tidak ada lagi di browser modern, namun beberapa
  // jsdom/test runner memberi `undefined` — kita biarkan throw alami
  // sehingga komponen jatuh ke state "unsupported".
  const Ctx: typeof AudioContext = window.AudioContext;
  const audioCtx = new Ctx();
  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);
  const buf = new Uint8Array(analyser.fftSize);

  return {
    getRms(): number {
      analyser.getByteTimeDomainData(buf);
      // Time-domain byte data center di 128 (silence). Hitung RMS yang
      // dinormalisasi ke [0,1].
      let sumSq = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i]! - 128) / 128;
        sumSq += v * v;
      }
      return Math.sqrt(sumSq / buf.length);
    },
    close(): void {
      try {
        source.disconnect();
      } catch {
        /* noop */
      }
      try {
        analyser.disconnect();
      } catch {
        /* noop */
      }
      void audioCtx.close().catch(() => {
        /* noop */
      });
    },
  };
}

const defaultMediaApi: MediaApi = {
  isSupported: defaultIsSupported,
  getUserMedia: defaultGetUserMedia,
  createRecorder: defaultCreateRecorder,
  createAnalyser: defaultCreateAnalyser,
};

/* -------------------------------------------------------------------------- */
/* Komponen                                                                    */
/* -------------------------------------------------------------------------- */

export function AudioRecorder(props: AudioRecorderProps): JSX.Element {
  const {
    onRecordingDone,
    onInvalid,
    maxMs = SPEAKING_MAX_MS,
    minMs = SPEAKING_MIN_MS,
    mediaApi = defaultMediaApi,
    children,
  } = props;

  const { t } = useTranslation();

  const [status, setStatus] = useState<RecorderStatus>(() =>
    mediaApi.isSupported() ? 'idle' : 'unsupported',
  );
  const [errorKey, setErrorKey] = useState<string | null>(() =>
    mediaApi.isSupported() ? null : 'speaking.errors.unsupported',
  );
  /** Level 0..1 untuk progress bar visual. */
  const [level, setLevel] = useState<number>(0);

  // Refs untuk resource sesi rekaman aktif. `useRef` menjaga identitas
  // lintas render tanpa memicu re-render setiap update.
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const analyserRef = useRef<RmsAnalyser | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rmsSamplesRef = useRef<number[]>([]);
  const samplerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(
    null,
  );
  const autoStopTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startTsRef = useRef<number>(0);
  const stopTsRef = useRef<number>(0);

  /** Bersihkan seluruh resource sesi rekam (idempoten). */
  const cleanup = useCallback((): void => {
    if (samplerIntervalRef.current !== null) {
      clearInterval(samplerIntervalRef.current);
      samplerIntervalRef.current = null;
    }
    if (autoStopTimeoutRef.current !== null) {
      clearTimeout(autoStopTimeoutRef.current);
      autoStopTimeoutRef.current = null;
    }
    if (analyserRef.current) {
      analyserRef.current.close();
      analyserRef.current = null;
    }
    if (streamRef.current) {
      // `getTracks().forEach(stop)` melepas indikator mic browser segera.
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
  }, []);

  // Pastikan resource dibersihkan saat unmount.
  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

  /** Klasifikasi error dari `getUserMedia` ke status komponen. */
  const handleGumError = useCallback(
    (err: unknown): void => {
      // DOMException name spesifik untuk WebRTC permissions:
      //   - 'NotAllowedError' / 'SecurityError' → user/policy denial
      //   - 'NotFoundError'  / 'OverconstrainedError' → no device
      //   - 'NotReadableError' → device busy (perlakukan sebagai no_device)
      const name =
        typeof err === 'object' && err !== null && 'name' in err
          ? String((err as { name?: unknown }).name)
          : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        setStatus('permission_denied');
        setErrorKey('speaking.errors.permissionDenied');
        onInvalid('permission_denied');
        return;
      }
      if (
        name === 'NotFoundError' ||
        name === 'OverconstrainedError' ||
        name === 'NotReadableError'
      ) {
        setStatus('no_device');
        setErrorKey('speaking.errors.noDevice');
        onInvalid('permission_denied');
        return;
      }
      // Fallback: anggap permission denied agar caller mendapat sinyal.
      setStatus('permission_denied');
      setErrorKey('speaking.errors.permissionDenied');
      onInvalid('permission_denied');
    },
    [onInvalid],
  );

  /** Selesaikan sesi rekaman dan emit hasil ke caller. */
  const finalizeRecording = useCallback((): void => {
    const recorder = recorderRef.current;
    const blob = new Blob(chunksRef.current, {
      type: recorder?.mimeType || 'audio/webm',
    });
    const samples = rmsSamplesRef.current.slice();
    const durationMs = Math.max(0, stopTsRef.current - startTsRef.current);

    cleanup();
    chunksRef.current = [];
    rmsSamplesRef.current = [];
    setLevel(0);

    // Durasi harus memenuhi:
    //   1. Bounds absolut Req 2.7 (500..30000 ms) via `isValidAudioDuration`.
    //   2. Bounds yang diminta caller (`minMs`/`maxMs`).
    // Jika tidak terpenuhi, kategori invalidasi seragam `too_short`
    // karena `maxMs` di-enforce via auto-stop sehingga overflow tidak
    // realistis dan pesan untuk Learner identik.
    const withinAbsolute = isValidAudioDuration(durationMs);
    const withinCaller = durationMs >= minMs && durationMs <= maxMs;
    if (!withinAbsolute || !withinCaller) {
      setStatus('idle');
      setErrorKey('speaking.errors.tooShort');
      onInvalid('too_short');
      return;
    }
    if (
      !isValidAudioActivity(
        samples,
        DEFAULT_RMS_THRESHOLD,
        RMS_SAMPLE_INTERVAL_MS,
      )
    ) {
      setStatus('idle');
      setErrorKey('speaking.errors.noAudio');
      onInvalid('no_audio');
      return;
    }

    setStatus('idle');
    setErrorKey(null);
    onRecordingDone(blob, durationMs);
  }, [cleanup, maxMs, minMs, onInvalid, onRecordingDone]);

  /** Hentikan perekaman secara manual atau via auto-stop. */
  const stopRecording = useCallback((): void => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    if (recorder.state === 'inactive') return;
    setStatus('processing');
    stopTsRef.current = Date.now();
    try {
      recorder.stop();
    } catch {
      // Beberapa implementasi melempar bila state tak konsisten.
      // Jalankan finalize manual sebagai best-effort.
      finalizeRecording();
    }
  }, [finalizeRecording]);

  /** Mulai sesi perekaman: minta izin → MediaRecorder → analyser → timer. */
  const startRecording = useCallback(async (): Promise<void> => {
    if (!mediaApi.isSupported()) {
      setStatus('unsupported');
      setErrorKey('speaking.errors.unsupported');
      return;
    }
    if (status === 'recording' || status === 'requesting') return;

    setStatus('requesting');
    setErrorKey(null);
    chunksRef.current = [];
    rmsSamplesRef.current = [];

    let stream: MediaStream;
    try {
      stream = await mediaApi.getUserMedia({ audio: true });
    } catch (err) {
      handleGumError(err);
      return;
    }
    streamRef.current = stream;

    let recorder: MediaRecorder;
    let analyser: RmsAnalyser;
    try {
      recorder = mediaApi.createRecorder(stream);
      analyser = mediaApi.createAnalyser(stream);
    } catch {
      cleanup();
      setStatus('unsupported');
      setErrorKey('speaking.errors.unsupported');
      return;
    }
    recorderRef.current = recorder;
    analyserRef.current = analyser;

    recorder.ondataavailable = (ev: BlobEvent): void => {
      if (ev.data && ev.data.size > 0) {
        chunksRef.current.push(ev.data);
      }
    };
    recorder.onstop = (): void => {
      finalizeRecording();
    };
    recorder.onerror = (): void => {
      cleanup();
      setStatus('idle');
      setErrorKey('speaking.errors.unsupported');
    };

    // Mulai sebelum schedule timer; `start()` adalah operasi sinkron yang
    // memicu fire-and-forget `onstart` di event loop. Auto-stop dipasang
    // setelahnya agar window 30s bertepatan dengan rekaman aktif.
    try {
      recorder.start();
    } catch {
      cleanup();
      setStatus('idle');
      setErrorKey('speaking.errors.unsupported');
      return;
    }

    startTsRef.current = Date.now();
    setStatus('recording');

    // Sampler RMS — dipanggil sinkron via interval. Pemilihan
    // `setInterval` daripada `requestAnimationFrame` dipilih karena
    // analyser memberi snapshot deterministik dan rAF terjeda saat tab
    // di-background; `setInterval` tetap berjalan walau lebih lambat,
    // dan akumulasi sampel digunakan untuk validasi pasca-stop saja.
    samplerIntervalRef.current = setInterval(() => {
      const a = analyserRef.current;
      if (!a) return;
      const rms = a.getRms();
      if (Number.isFinite(rms)) {
        rmsSamplesRef.current.push(rms);
        // Kapasitas terbatas: pada 30s × 100Hz = 3000 sampel; biarkan
        // tumbuh — memori ≈ 24 KB worst case.
        setLevel(Math.min(1, rms * 6));
      }
    }, RMS_SAMPLE_INTERVAL_MS);

    autoStopTimeoutRef.current = setTimeout(() => {
      // Auto-stop pada batas maxMs (Req 2.9).
      stopRecording();
    }, maxMs);
  }, [
    cleanup,
    finalizeRecording,
    handleGumError,
    maxMs,
    mediaApi,
    status,
    stopRecording,
  ]);

  const isRecording = status === 'recording';
  const isBusy = status === 'requesting' || status === 'processing';
  const isBlocked =
    status === 'permission_denied' ||
    status === 'no_device' ||
    status === 'unsupported';
  const showRecovery = status === 'permission_denied' || status === 'no_device';

  const errorText = useMemo<string>(
    () => (errorKey ? t(errorKey) : ''),
    [errorKey, t],
  );

  return (
    <div className="audio-recorder flex flex-col gap-2" data-testid="audio-recorder">
      {children ? <div className="audio-recorder__label">{children}</div> : null}

      <div className="flex items-center gap-2">
        {isRecording ? (
          <button
            type="button"
            onClick={stopRecording}
            data-testid="audio-recorder-stop"
            aria-label={t('speaking.stopButton')}
            className="rounded px-3 py-2 text-sm bg-red-600 text-white"
          >
            {t('speaking.stopButton')}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              void startRecording();
            }}
            disabled={isBlocked || isBusy}
            data-testid="audio-recorder-start"
            aria-label={t('speaking.recordButton')}
            className="rounded px-3 py-2 text-sm bg-blue-600 text-white disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {t('speaking.recordButton')}
          </button>
        )}

        {isRecording ? (
          <span
            role="status"
            aria-live="polite"
            data-testid="audio-recorder-status"
            className="text-sm text-slate-600 dark:text-slate-300"
          >
            {t('speaking.recordingStatus')}
          </span>
        ) : null}
      </div>

      <div
        className="audio-recorder__level h-2 w-full bg-slate-200 dark:bg-slate-700 rounded overflow-hidden"
        role="progressbar"
        aria-label={t('speaking.level')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(level * 100)}
        data-testid="audio-recorder-level"
      >
        <div
          className="h-full bg-emerald-500 transition-[width]"
          style={{ width: `${Math.round(level * 100)}%` }}
        />
      </div>

      {errorText ? (
        <p
          role="alert"
          data-testid="audio-recorder-error"
          className="text-sm text-red-700 dark:text-red-300"
        >
          {errorText}
        </p>
      ) : null}

      {showRecovery ? (
        <p
          data-testid="audio-recorder-recovery"
          className="text-sm text-slate-700 dark:text-slate-300"
        >
          {t('speaking.permissionRecovery')}
        </p>
      ) : null}
    </div>
  );
}

export default AudioRecorder;
