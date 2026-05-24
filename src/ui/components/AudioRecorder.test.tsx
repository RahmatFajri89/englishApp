/**
 * Unit test `<AudioRecorder>` (task 14.1).
 *
 * Memvalidasi:
 *  - Req 2.1: tombol mulai memicu `getUserMedia` dan `MediaRecorder.start`.
 *  - Req 2.7: durasi <500 ms → `onInvalid('too_short')`; tanpa aktivitas
 *    suara → `onInvalid('no_audio')`.
 *  - Req 2.8: izin ditolak → kontrol disabled + instruksi pemulihan +
 *    emit `onInvalid('permission_denied')`. Perangkat tidak ditemukan →
 *    pesan terpisah, tetap emit `permission_denied`.
 *  - Req 2.9: auto-stop saat durasi mencapai `maxMs`.
 *  - Path sukses: emit `onRecordingDone(blob, durationMs)`.
 *
 * Pendekatan:
 *  - Kita menyuntikkan `mediaApi` palsu (`MediaApi`) ke komponen, jadi
 *    tidak perlu mem-polyfill `MediaRecorder`/`AudioContext` di jsdom.
 *  - Sampel RMS dikontrol via stub `RmsAnalyser`.
 *  - Waktu (`Date.now`, timer) dipalsukan via `vi.useFakeTimers()`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import type { ReactNode } from 'react';

import { createI18n } from '@/ui/i18n';

import {
  AudioRecorder,
  type AudioRecorderInvalidReason,
  type MediaApi,
  type RmsAnalyser,
} from './AudioRecorder';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

interface FakeRecorder extends MediaRecorder {
  __triggerData: (chunk: Blob) => void;
  __triggerStop: () => void;
  __triggerError: () => void;
}

function makeFakeRecorder(): FakeRecorder {
  // Recorder palsu yang cukup untuk komponen: kita hanya memanggil
  // `start`, `stop`, dan men-set handler. State internal disimpan di
  // closure agar test dapat memicu lifecycle event manual.
  const handlers = {
    data: undefined as ((ev: BlobEvent) => void) | undefined,
    stop: undefined as (() => void) | undefined,
    error: undefined as (() => void) | undefined,
  };
  let state: 'inactive' | 'recording' = 'inactive';

  const rec = {
    get state() {
      return state;
    },
    mimeType: 'audio/webm',
    start(): void {
      state = 'recording';
    },
    stop(): void {
      state = 'inactive';
      handlers.stop?.();
    },
    set ondataavailable(fn: ((ev: BlobEvent) => void) | null) {
      handlers.data = fn ?? undefined;
    },
    set onstop(fn: (() => void) | null) {
      handlers.stop = fn ?? undefined;
    },
    set onerror(fn: (() => void) | null) {
      handlers.error = fn ?? undefined;
    },
    __triggerData(chunk: Blob): void {
      handlers.data?.({ data: chunk } as BlobEvent);
    },
    __triggerStop(): void {
      handlers.stop?.();
    },
    __triggerError(): void {
      handlers.error?.();
    },
  } as unknown as FakeRecorder;
  return rec;
}

interface FakeAnalyser extends RmsAnalyser {
  __setRms: (next: number) => void;
}

function makeFakeAnalyser(initial = 0): FakeAnalyser {
  let current = initial;
  return {
    getRms(): number {
      return current;
    },
    close(): void {
      /* noop */
    },
    __setRms(next: number): void {
      current = next;
    },
  };
}

interface BuildArgs {
  isSupported?: boolean;
  getUserMedia?: MediaApi['getUserMedia'];
  recorder?: FakeRecorder;
  analyser?: FakeAnalyser;
}

function buildMediaApi(args: BuildArgs = {}): {
  api: MediaApi;
  recorder: FakeRecorder;
  analyser: FakeAnalyser;
  stream: MediaStream;
} {
  const recorder = args.recorder ?? makeFakeRecorder();
  const analyser = args.analyser ?? makeFakeAnalyser();
  const stream = { getTracks: () => [{ stop: () => undefined }] } as
    unknown as MediaStream;
  const api: MediaApi = {
    isSupported: () => args.isSupported ?? true,
    getUserMedia:
      args.getUserMedia ??
      vi.fn(() => Promise.resolve(stream)),
    createRecorder: vi.fn(() => recorder),
    createAnalyser: vi.fn(() => analyser),
  };
  return { api, recorder, analyser, stream };
}

function withI18n(node: ReactNode): JSX.Element {
  return <I18nextProvider i18n={createI18n('id')}>{node}</I18nextProvider>;
}

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

/**
 * Konfigurasi fake-timers selektif: hanya `setTimeout`/`setInterval`
 * dan `Date` yang dipalsukan, sehingga microtask (`Promise.then`) tetap
 * berjalan natural. Ini penting karena `startRecording` `await`
 * `getUserMedia`; jika microtask-nya juga di-fake, `await` tidak akan
 * resume hingga timer runner dijalankan, yang akan ikut memicu auto-stop
 * dan mengacaukan urutan event lifecycle yang ingin diuji.
 */
const FAKE_TIMERS_CONFIG = {
  toFake: [
    'setTimeout',
    'clearTimeout',
    'setInterval',
    'clearInterval',
    'Date',
  ] as const,
};

/** Flush pending microtasks tanpa memajukan fake timer. */
async function flushMicrotasks(): Promise<void> {
  // Beberapa siklus cukup untuk menyelesaikan rantai
  // `await getUserMedia` → state update → re-render.
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('<AudioRecorder> — interaksi dasar', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: [...FAKE_TIMERS_CONFIG.toFake] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('Req 2.1: tombol "Mulai rekam" memanggil getUserMedia dan recorder.start', async () => {
    const { api, recorder } = buildMediaApi();
    const onDone = vi.fn();
    const onInvalid = vi.fn();
    const startSpy = vi.spyOn(recorder, 'start');

    render(
      withI18n(
        <AudioRecorder
          onRecordingDone={onDone}
          onInvalid={onInvalid}
          mediaApi={api}
        />,
      ),
    );

    const startBtn = screen.getByTestId('audio-recorder-start');
    await act(async () => {
      startBtn.click();
      await flushMicrotasks();
    });

    expect(api.getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('audio-recorder-stop')).toBeInTheDocument();
    expect(screen.getByTestId('audio-recorder-status')).toBeInTheDocument();
  });

  it('jalur sukses: emit onRecordingDone dengan blob dan durasi', async () => {
    const { api, recorder, analyser } = buildMediaApi();
    const onDone = vi.fn();
    const onInvalid = vi.fn();

    vi.setSystemTime(new Date('2025-01-01T00:00:00.000Z'));

    render(
      withI18n(
        <AudioRecorder
          onRecordingDone={onDone}
          onInvalid={onInvalid}
          mediaApi={api}
        />,
      ),
    );

    await act(async () => {
      screen.getByTestId('audio-recorder-start').click();
      await flushMicrotasks();
    });

    // Set RMS di atas threshold 0.02 dan biarkan sampler berjalan ≥300 ms.
    analyser.__setRms(0.5);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });

    // Data chunk masuk via `dataavailable`.
    const chunk = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' });
    recorder.__triggerData(chunk);

    await act(async () => {
      screen.getByTestId('audio-recorder-stop').click();
      // `recorder.stop()` palsu memanggil onstop sinkron → finalize.
      await flushMicrotasks();
    });

    expect(onInvalid).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledTimes(1);
    const [blob, durationMs] = onDone.mock.calls[0]!;
    expect(blob).toBeInstanceOf(Blob);
    expect((blob as Blob).size).toBe(3);
    expect(typeof durationMs).toBe('number');
    expect(durationMs as number).toBeGreaterThanOrEqual(500);
  });
});

describe('<AudioRecorder> — Req 2.7 validator', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: [...FAKE_TIMERS_CONFIG.toFake] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('durasi <500 ms → onInvalid("too_short") dan pesan ID', async () => {
    const { api } = buildMediaApi();
    const onDone = vi.fn();
    const onInvalid = vi.fn<(r: AudioRecorderInvalidReason) => void>();

    vi.setSystemTime(new Date('2025-01-01T00:00:00.000Z'));

    render(
      withI18n(
        <AudioRecorder
          onRecordingDone={onDone}
          onInvalid={onInvalid}
          mediaApi={api}
        />,
      ),
    );

    await act(async () => {
      screen.getByTestId('audio-recorder-start').click();
      await flushMicrotasks();
    });

    // Hanya 100 ms berlalu sebelum stop → durasi <500 ms.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    await act(async () => {
      screen.getByTestId('audio-recorder-stop').click();
      await flushMicrotasks();
    });

    expect(onDone).not.toHaveBeenCalled();
    expect(onInvalid).toHaveBeenCalledWith('too_short');
    expect(screen.getByTestId('audio-recorder-error').textContent).toMatch(
      /terlalu pendek/i,
    );
  });

  it('aktivitas RMS di bawah threshold → onInvalid("no_audio")', async () => {
    const { api, analyser } = buildMediaApi();
    const onDone = vi.fn();
    const onInvalid = vi.fn<(r: AudioRecorderInvalidReason) => void>();

    vi.setSystemTime(new Date('2025-01-01T00:00:00.000Z'));

    render(
      withI18n(
        <AudioRecorder
          onRecordingDone={onDone}
          onInvalid={onInvalid}
          mediaApi={api}
        />,
      ),
    );

    await act(async () => {
      screen.getByTestId('audio-recorder-start').click();
      await flushMicrotasks();
    });

    // RMS tetap pada nilai default 0 (silent) selama >500 ms.
    analyser.__setRms(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    await act(async () => {
      screen.getByTestId('audio-recorder-stop').click();
      await flushMicrotasks();
    });

    expect(onDone).not.toHaveBeenCalled();
    expect(onInvalid).toHaveBeenCalledWith('no_audio');
    expect(screen.getByTestId('audio-recorder-error').textContent).toMatch(
      /tidak terdeteksi/i,
    );
  });
});

describe('<AudioRecorder> — Req 2.8 izin/perangkat', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: [...FAKE_TIMERS_CONFIG.toFake] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('NotAllowedError → emit onInvalid("permission_denied"), tampilkan pemulihan, disable kontrol', async () => {
    const err = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    const getUserMedia = vi.fn(() => Promise.reject(err));
    const { api } = buildMediaApi({ getUserMedia });
    const onDone = vi.fn();
    const onInvalid = vi.fn<(r: AudioRecorderInvalidReason) => void>();

    render(
      withI18n(
        <AudioRecorder
          onRecordingDone={onDone}
          onInvalid={onInvalid}
          mediaApi={api}
        />,
      ),
    );

    await act(async () => {
      screen.getByTestId('audio-recorder-start').click();
      await flushMicrotasks();
    });

    expect(onInvalid).toHaveBeenCalledWith('permission_denied');
    const start = screen.getByTestId('audio-recorder-start') as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    expect(screen.getByTestId('audio-recorder-error').textContent).toMatch(
      /izin mikrofon ditolak/i,
    );
    expect(screen.getByTestId('audio-recorder-recovery').textContent).toMatch(
      /pengaturan situs|izinkan akses mikrofon/i,
    );
  });

  it('NotFoundError → onInvalid("permission_denied") dan pesan "tidak ditemukan"', async () => {
    const err = Object.assign(new Error('no device'), { name: 'NotFoundError' });
    const getUserMedia = vi.fn(() => Promise.reject(err));
    const { api } = buildMediaApi({ getUserMedia });
    const onDone = vi.fn();
    const onInvalid = vi.fn<(r: AudioRecorderInvalidReason) => void>();

    render(
      withI18n(
        <AudioRecorder
          onRecordingDone={onDone}
          onInvalid={onInvalid}
          mediaApi={api}
        />,
      ),
    );

    await act(async () => {
      screen.getByTestId('audio-recorder-start').click();
      await flushMicrotasks();
    });

    expect(onInvalid).toHaveBeenCalledWith('permission_denied');
    expect(screen.getByTestId('audio-recorder-error').textContent).toMatch(
      /mikrofon tidak ditemukan/i,
    );
    expect(screen.getByTestId('audio-recorder-recovery')).toBeInTheDocument();
  });

  it('isSupported=false → tombol disabled tanpa memanggil getUserMedia', async () => {
    const { api } = buildMediaApi({ isSupported: false });
    const onDone = vi.fn();
    const onInvalid = vi.fn<(r: AudioRecorderInvalidReason) => void>();

    render(
      withI18n(
        <AudioRecorder
          onRecordingDone={onDone}
          onInvalid={onInvalid}
          mediaApi={api}
        />,
      ),
    );

    const start = screen.getByTestId('audio-recorder-start') as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    expect(api.getUserMedia).not.toHaveBeenCalled();
    expect(screen.getByTestId('audio-recorder-error').textContent).toMatch(
      /tidak mendukung perekaman/i,
    );
  });
});

describe('<AudioRecorder> — Req 2.9 auto-stop', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: [...FAKE_TIMERS_CONFIG.toFake] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('auto-stop pada batas maxMs (default 30s) memicu finalize', async () => {
    const { api, recorder, analyser } = buildMediaApi();
    const stopSpy = vi.spyOn(recorder, 'stop');
    const onDone = vi.fn();
    const onInvalid = vi.fn();

    vi.setSystemTime(new Date('2025-01-01T00:00:00.000Z'));

    render(
      withI18n(
        <AudioRecorder
          onRecordingDone={onDone}
          onInvalid={onInvalid}
          mediaApi={api}
        />,
      ),
    );

    await act(async () => {
      screen.getByTestId('audio-recorder-start').click();
      await flushMicrotasks();
    });

    analyser.__setRms(0.4);

    // Maju waktu 30s → auto-stop harus aktif.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    const [, durationMs] = onDone.mock.calls[0]!;
    expect(durationMs as number).toBeGreaterThanOrEqual(30_000);
    expect(durationMs as number).toBeLessThanOrEqual(30_500);
  });

  it('maxMs custom dihormati', async () => {
    const { api, recorder, analyser } = buildMediaApi();
    const stopSpy = vi.spyOn(recorder, 'stop');
    const onDone = vi.fn();
    const onInvalid = vi.fn();

    vi.setSystemTime(new Date('2025-01-01T00:00:00.000Z'));

    render(
      withI18n(
        <AudioRecorder
          onRecordingDone={onDone}
          onInvalid={onInvalid}
          mediaApi={api}
          maxMs={5_000}
        />,
      ),
    );

    await act(async () => {
      screen.getByTestId('audio-recorder-start').click();
      await flushMicrotasks();
    });

    analyser.__setRms(0.4);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_999);
    });
    expect(stopSpy).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
