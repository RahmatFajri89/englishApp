/**
 * Unit tests untuk {@link WebSpeechTTSAdapter}.
 *
 * Cakupan:
 *   - Detection: `isWebSpeechSupported()` dengan/atau tanpa
 *     `window.speechSynthesis`.
 *   - Speak path: resolve `Ok` saat utterance memancarkan `start`.
 *   - Default `lang` = 'en-US' (Req 2.6 / tasks.md > 10.9).
 *   - Timeout 2s saat `start` tidak pernah dipancarkan (Req 2.6).
 *   - Error path: `onerror` → `Err`.
 *   - Fallback: tidak didukung → `Err` dengan pesan Bahasa Indonesia.
 *   - Cancel: membatalkan utterance yang sedang berjalan.
 *   - Speak beruntun membatalkan utterance sebelumnya.
 *
 * Strategi mocking:
 *   - jsdom tidak menyediakan `SpeechSynthesis`/`SpeechSynthesisUtterance`,
 *     jadi kita menambal `window` dengan stub minimal yang merefleksikan
 *     kontrak yang dipakai adapter (event handler `onstart`/`onerror`/
 *     `onend`, properti `lang`/`rate`/`pitch`/`volume`).
 *   - `vi.useFakeTimers()` untuk kontrol presisi atas timeout 2 detik.
 */

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';

import {
  DEFAULT_TTS_LANG,
  WEB_SPEECH_UNSUPPORTED_MESSAGE_ID,
  WebSpeechTTSAdapter,
  createWebSpeechTTSAdapter,
  isWebSpeechSupported,
  unsupportedError,
} from './webSpeechAdapter';

/* ------------------------------------------------------------------ */
/* Test doubles untuk Web Speech API                                   */
/* ------------------------------------------------------------------ */

/**
 * Stub `SpeechSynthesisUtterance` yang menyimpan handler agar test bisa
 * memicu event sintetis (`triggerStart`/`triggerError`/`triggerEnd`).
 */
interface StubUtterance {
  text: string;
  lang: string;
  rate?: number;
  pitch?: number;
  volume?: number;
  onstart: ((this: StubUtterance, ev: Event) => unknown) | null;
  onerror:
    | ((this: StubUtterance, ev: { error: string }) => unknown)
    | null;
  onend: ((this: StubUtterance, ev: Event) => unknown) | null;
}

interface StubSynth {
  speak: MockInstance<(u: StubUtterance) => void>;
  cancel: MockInstance<() => void>;
  /** Utterance yang antri (terakhir yang di-pass ke `speak`). */
  queued: StubUtterance | null;
}

function createUtteranceStub(text: string): StubUtterance {
  return {
    text,
    lang: '',
    onstart: null,
    onerror: null,
    onend: null,
  };
}

function installSpeechSynthesisStubs(): {
  synth: StubSynth;
  uninstall: () => void;
} {
  const synth: StubSynth = {
    speak: vi.fn((u: StubUtterance) => {
      synth.queued = u;
    }),
    cancel: vi.fn(() => {
      synth.queued = null;
    }),
    queued: null,
  };

  const win = window as unknown as {
    speechSynthesis?: StubSynth;
    SpeechSynthesisUtterance?: (text: string) => StubUtterance;
  };
  const originalSynth = win.speechSynthesis;
  const originalUtter = win.SpeechSynthesisUtterance;

  win.speechSynthesis = synth;
  // Constructor function: dipanggil dengan `new` di adapter.
  win.SpeechSynthesisUtterance = function (
    this: StubUtterance,
    text: string,
  ): StubUtterance {
    const u = createUtteranceStub(text);
    Object.assign(this, u);
    return this;
  } as unknown as (text: string) => StubUtterance;

  return {
    synth,
    uninstall: () => {
      if (originalSynth === undefined) {
        delete win.speechSynthesis;
      } else {
        win.speechSynthesis = originalSynth;
      }
      if (originalUtter === undefined) {
        delete win.SpeechSynthesisUtterance;
      } else {
        win.SpeechSynthesisUtterance = originalUtter;
      }
    },
  };
}

function getActiveUtterance(synth: StubSynth): StubUtterance {
  if (!synth.queued) {
    throw new Error('Tidak ada utterance yang antri di stub speechSynthesis');
  }
  return synth.queued;
}

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

describe('isWebSpeechSupported', () => {
  it('returns false saat speechSynthesis tidak ada di window', () => {
    const win = window as unknown as { speechSynthesis?: unknown };
    const original = win.speechSynthesis;
    delete win.speechSynthesis;

    expect(isWebSpeechSupported()).toBe(false);

    if (original !== undefined) win.speechSynthesis = original;
  });

  it('returns true saat speechSynthesis dan SpeechSynthesisUtterance ada', () => {
    const { uninstall } = installSpeechSynthesisStubs();
    expect(isWebSpeechSupported()).toBe(true);
    uninstall();
  });
});

describe('unsupportedError', () => {
  it('mengembalikan AIError dengan pesan Bahasa Indonesia', () => {
    const e = unsupportedError();
    expect(e.kind).toBe('unknown');
    expect(e.message).toBe(WEB_SPEECH_UNSUPPORTED_MESSAGE_ID);
    // Sanity check: pesan dalam Bahasa Indonesia (mengandung kata kunci ID).
    expect(e.message.toLowerCase()).toContain('browser');
  });
});

describe('WebSpeechTTSAdapter.speak — fallback tidak didukung', () => {
  it('mengembalikan Err dengan pesan ID saat speechSynthesis tidak ada', async () => {
    const win = window as unknown as { speechSynthesis?: unknown };
    const original = win.speechSynthesis;
    delete win.speechSynthesis;

    const adapter = new WebSpeechTTSAdapter();
    const result = await adapter.speak('Hello world');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('unknown');
      expect(result.error.message).toBe(WEB_SPEECH_UNSUPPORTED_MESSAGE_ID);
    }

    if (original !== undefined) win.speechSynthesis = original;
  });
});

describe('WebSpeechTTSAdapter.speak — happy path', () => {
  let adapter: WebSpeechTTSAdapter;
  let synth: StubSynth;
  let uninstall: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    ({ synth, uninstall } = installSpeechSynthesisStubs());
    adapter = new WebSpeechTTSAdapter();
  });

  afterEach(() => {
    adapter.cancel();
    uninstall();
    vi.useRealTimers();
  });

  it('resolve Ok saat utterance memancarkan start (≤2s)', async () => {
    const promise = adapter.speak('Hello world');

    // Simulasikan engine TTS mulai memutar audio dalam 1 detik.
    vi.advanceTimersByTime(1000);
    const utter = getActiveUtterance(synth);
    utter.onstart?.call(utter, new Event('start'));

    const result = await promise;
    expect(result.ok).toBe(true);
  });

  it('default lang = en-US bila opts.lang tidak diset', async () => {
    const promise = adapter.speak('Hello world');
    const utter = getActiveUtterance(synth);
    expect(utter.lang).toBe(DEFAULT_TTS_LANG);

    utter.onstart?.call(utter, new Event('start'));
    await promise;
  });

  it('meneruskan opts.lang/rate/pitch/volume ke utterance', async () => {
    const promise = adapter.speak('Hi', {
      lang: 'en-GB',
      rate: 0.9,
      pitch: 1.1,
      volume: 0.8,
    });
    const utter = getActiveUtterance(synth);
    expect(utter.lang).toBe('en-GB');
    expect(utter.rate).toBe(0.9);
    expect(utter.pitch).toBe(1.1);
    expect(utter.volume).toBe(0.8);

    utter.onstart?.call(utter, new Event('start'));
    await promise;
  });

  it('memanggil synth.cancel() sebelum mengantrekan utterance baru', async () => {
    const promise = adapter.speak('Hi');
    const utter = getActiveUtterance(synth);
    expect(synth.cancel).toHaveBeenCalledTimes(1);

    utter.onstart?.call(utter, new Event('start'));
    await promise;
  });
});

describe('WebSpeechTTSAdapter.speak — timeout (Req 2.6 ≤2s)', () => {
  let adapter: WebSpeechTTSAdapter;
  let synth: StubSynth;
  let uninstall: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    ({ synth, uninstall } = installSpeechSynthesisStubs());
    adapter = new WebSpeechTTSAdapter();
  });

  afterEach(() => {
    adapter.cancel();
    uninstall();
    vi.useRealTimers();
  });

  it('Err({kind:"timeout"}) saat onstart tidak dipancarkan dalam 2s default', async () => {
    const promise = adapter.speak('Hello');

    // Lewati anggaran waktu 2 detik tanpa memicu onstart.
    vi.advanceTimersByTime(2000);

    const result = await promise;
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('timeout');
    }
    // Adapter harus membatalkan utterance saat timeout untuk membersihkan antrian.
    expect(synth.cancel).toHaveBeenCalled();
  });

  it('menghormati opts.timeoutMs khusus', async () => {
    const promise = adapter.speak('Hi', { timeoutMs: 500 });
    vi.advanceTimersByTime(500);

    const result = await promise;
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('timeout');
    }
  });

  it('tidak resolve sebelum batas waktu jika belum ada event', async () => {
    const promise = adapter.speak('Hi');
    let settled = false;
    void promise.then(() => {
      settled = true;
    });

    vi.advanceTimersByTime(1500);
    // Berikan kesempatan microtask diproses.
    await Promise.resolve();
    expect(settled).toBe(false);

    // Selesaikan path timeout agar test ini tidak meninggalkan promise menggantung.
    vi.advanceTimersByTime(1000);
    await promise;
  });
});

describe('WebSpeechTTSAdapter.speak — error & cancel', () => {
  let adapter: WebSpeechTTSAdapter;
  let synth: StubSynth;
  let uninstall: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    ({ synth, uninstall } = installSpeechSynthesisStubs());
    adapter = new WebSpeechTTSAdapter();
  });

  afterEach(() => {
    adapter.cancel();
    uninstall();
    vi.useRealTimers();
  });

  it('onerror → Err({kind:"unknown"}) memuat error code dari event', async () => {
    const promise = adapter.speak('Hi');
    const utter = getActiveUtterance(synth);
    utter.onerror?.call(utter, { error: 'audio-busy' });

    const result = await promise;
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('unknown');
      expect(result.error.message).toContain('audio-busy');
    }
  });

  it('onend tanpa onstart → Err("ended_before_start")', async () => {
    const promise = adapter.speak('Hi');
    const utter = getActiveUtterance(synth);
    utter.onend?.call(utter, new Event('end'));

    const result = await promise;
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toBe('ended_before_start');
    }
  });

  it('onend setelah onstart adalah no-op (Result sudah Ok)', async () => {
    const promise = adapter.speak('Hi');
    const utter = getActiveUtterance(synth);

    utter.onstart?.call(utter, new Event('start'));
    const result = await promise;
    expect(result.ok).toBe(true);

    // Memicu onend setelah resolve harus aman (tidak melempar atau
    // mempengaruhi hasil promise).
    expect(() => utter.onend?.call(utter, new Event('end'))).not.toThrow();
  });

  it('cancel() membatalkan timer dan memanggil synth.cancel()', () => {
    void adapter.speak('Hi');
    synth.cancel.mockClear();

    adapter.cancel();
    expect(synth.cancel).toHaveBeenCalled();
  });

  it('speak() beruntun: utterance pertama resolve Err("superseded") dan synth.cancel() dipanggil ulang', async () => {
    const first = adapter.speak('First');
    expect(synth.cancel).toHaveBeenCalledTimes(1);

    // Tanpa memicu onstart pada utterance pertama, panggil speak lagi.
    const second = adapter.speak('Second');
    expect(synth.cancel).toHaveBeenCalledTimes(2);

    // Promise pertama harus resolve segera dengan Err('superseded') agar
    // caller tidak menggantung — `synth.cancel()` di browser nyata tidak
    // selalu memancarkan onend/onerror untuk utterance yang masih di antrian.
    const firstResult = await first;
    expect(firstResult.ok).toBe(false);
    if (!firstResult.ok) {
      expect(firstResult.error.message).toBe('superseded');
    }

    // Selesaikan utterance kedua agar promise tidak menggantung.
    const utter2 = getActiveUtterance(synth);
    utter2.onstart?.call(utter2, new Event('start'));
    const secondResult = await second;
    expect(secondResult.ok).toBe(true);
  });

  it('AbortSignal yang sudah aborted → Err tanpa memanggil speechSynthesis.speak', async () => {
    const controller = new AbortController();
    controller.abort();

    const result = await adapter.speak('Hi', { signal: controller.signal });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toBe('aborted');
    }
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it('AbortSignal yang dibatalkan setelah speak → Err("aborted")', async () => {
    const controller = new AbortController();
    const promise = adapter.speak('Hi', { signal: controller.signal });

    controller.abort();
    const result = await promise;
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toBe('aborted');
    }
  });
});

describe('createWebSpeechTTSAdapter factory', () => {
  it('mengembalikan instance baru tiap pemanggilan', () => {
    const a = createWebSpeechTTSAdapter();
    const b = createWebSpeechTTSAdapter();
    expect(a).not.toBe(b);
  });
});
