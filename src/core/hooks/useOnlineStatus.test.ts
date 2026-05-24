/**
 * Unit tests untuk `useOnlineStatus` (task 11.2).
 *
 * Memvalidasi:
 *   - Initial state mengikuti `navigator.onLine`.
 *   - Subscribe ke event `online`/`offline` browser dan men-trigger
 *     update state setelah debounce window habis.
 *   - Debounce 200ms meredam flapping (event berturutan dalam window).
 *   - Saat probe URL diset, transisi offline→online hanya melaju jika
 *     probe HEAD sukses (deteksi captive portal).
 *   - Probe yang melempar/timeout membuat status tetap offline.
 *   - Probe periodik berjalan saat `probeIntervalMs > 0`.
 *   - Cleanup pada unmount: listener dilepas, timer dibatalkan.
 *   - Total pipeline (debounce + probe) ≤5 detik untuk Req 12.5.
 *
 * **Validates: Requirements 12.5**
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useOnlineStatus } from './useOnlineStatus';

/** Helper: dispatch event `online`/`offline` ke window. */
function dispatchConnectivityEvent(name: 'online' | 'offline'): void {
  window.dispatchEvent(new Event(name));
}

/** Helper: set `navigator.onLine` flag. */
function setNavigatorOnline(value: boolean): void {
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    get: () => value,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  setNavigatorOnline(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useOnlineStatus — initial state', () => {
  it('mengembalikan isOnline=true saat navigator.onLine true', () => {
    setNavigatorOnline(true);
    const { result } = renderHook(() => useOnlineStatus());
    expect(result.current.isOnline).toBe(true);
    expect(result.current.lastChecked).toMatch(/^\d{4}-\d{2}-\d{2}T/u);
  });

  it('mengembalikan isOnline=false saat navigator.onLine false', () => {
    setNavigatorOnline(false);
    const { result } = renderHook(() => useOnlineStatus());
    expect(result.current.isOnline).toBe(false);
  });
});

describe('useOnlineStatus — event subscription tanpa probe', () => {
  it('men-update state saat event offline diterima setelah debounce', () => {
    setNavigatorOnline(true);
    const { result } = renderHook(() => useOnlineStatus({ debounceMs: 200 }));

    expect(result.current.isOnline).toBe(true);

    act(() => {
      setNavigatorOnline(false);
      dispatchConnectivityEvent('offline');
    });
    // Sebelum debounce habis, state belum berubah.
    expect(result.current.isOnline).toBe(true);

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(result.current.isOnline).toBe(false);
  });

  it('men-update state saat event online diterima (tanpa probeUrl)', () => {
    setNavigatorOnline(false);
    const { result } = renderHook(() => useOnlineStatus({ debounceMs: 200 }));
    expect(result.current.isOnline).toBe(false);

    act(() => {
      setNavigatorOnline(true);
      dispatchConnectivityEvent('online');
      vi.advanceTimersByTime(200);
    });

    expect(result.current.isOnline).toBe(true);
  });

  it('mendebounce burst event: hanya nilai akhir yang diterapkan', () => {
    setNavigatorOnline(true);
    const { result } = renderHook(() => useOnlineStatus({ debounceMs: 200 }));

    // Burst: offline → online → offline → online dalam 100ms.
    act(() => {
      dispatchConnectivityEvent('offline');
      vi.advanceTimersByTime(50);
      dispatchConnectivityEvent('online');
      vi.advanceTimersByTime(50);
      dispatchConnectivityEvent('offline');
      vi.advanceTimersByTime(50);
      dispatchConnectivityEvent('online');
    });
    // Sebelum debounce final habis, state belum berubah dari awal.
    expect(result.current.isOnline).toBe(true);

    act(() => {
      vi.advanceTimersByTime(200);
    });
    // Final = online, sama dengan state awal → tetap true.
    expect(result.current.isOnline).toBe(true);
  });
});

describe('useOnlineStatus — probe captive portal', () => {
  it('saat online event diterima dan probe sukses → isOnline=true', async () => {
    setNavigatorOnline(false);
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));

    const { result } = renderHook(() =>
      useOnlineStatus({
        probeUrl: 'https://api.groq.com/openai/v1',
        debounceMs: 200,
        probeTimeoutMs: 3000,
        probeIntervalMs: 0,
        fetchImpl: fetchMock,
      }),
    );
    expect(result.current.isOnline).toBe(false);

    await act(async () => {
      setNavigatorOnline(true);
      dispatchConnectivityEvent('online');
      vi.advanceTimersByTime(200);
      // Lepas microtask agar probe Promise teresolve.
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const call = fetchMock.mock.calls[0]!;
    expect(call[0]).toBe('https://api.groq.com/openai/v1');
    expect(call[1]).toMatchObject({
      method: 'HEAD',
      mode: 'no-cors',
      cache: 'no-store',
      credentials: 'omit',
    });
    expect(result.current.isOnline).toBe(true);
  });

  it('saat probe melempar → isOnline tetap false (captive portal)', async () => {
    setNavigatorOnline(false);
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    const { result } = renderHook(() =>
      useOnlineStatus({
        probeUrl: 'https://api.groq.com/openai/v1',
        debounceMs: 200,
        probeTimeoutMs: 3000,
        probeIntervalMs: 0,
        fetchImpl: fetchMock,
      }),
    );

    await act(async () => {
      setNavigatorOnline(true);
      dispatchConnectivityEvent('online');
      vi.advanceTimersByTime(200);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.isOnline).toBe(false);
  });

  it('probe yang ter-abort oleh timeout → isOnline tetap false', async () => {
    setNavigatorOnline(false);
    // Fetch yang menghormati AbortSignal: tolak saat di-abort.
    const fetchMock: typeof fetch = vi.fn((_input, init) => {
      const reqInit = init as RequestInit | undefined;
      return new Promise<Response>((_resolve, reject) => {
        reqInit?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    }) as unknown as typeof fetch;

    const { result } = renderHook(() =>
      useOnlineStatus({
        probeUrl: 'https://api.groq.com/openai/v1',
        debounceMs: 200,
        probeTimeoutMs: 1000,
        probeIntervalMs: 0,
        fetchImpl: fetchMock,
      }),
    );

    await act(async () => {
      setNavigatorOnline(true);
      dispatchConnectivityEvent('online');
      // Selesaikan debounce window
      vi.advanceTimersByTime(200);
      // Selesaikan probe timeout
      vi.advanceTimersByTime(1000);
      // Drain microtasks
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.isOnline).toBe(false);
  });

  it('total pipeline reconnect (debounce + probe) selesai dalam ≤5 detik (Req 12.5)', async () => {
    setNavigatorOnline(false);
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));

    const { result } = renderHook(() =>
      useOnlineStatus({
        probeUrl: 'https://api.groq.com/openai/v1',
        // Default debounce 200ms + default probe timeout 3000ms = 3.2s,
        // jauh di bawah anggaran 5 detik dari Req 12.5.
        probeIntervalMs: 0,
        fetchImpl: fetchMock,
      }),
    );

    expect(result.current.isOnline).toBe(false);

    const t0 = Date.now();
    await act(async () => {
      setNavigatorOnline(true);
      dispatchConnectivityEvent('online');
      // Total budget yang kita simulasikan: 200ms + 3000ms.
      vi.advanceTimersByTime(200 + 3000);
      await Promise.resolve();
      await Promise.resolve();
    });
    const elapsed = Date.now() - t0;

    expect(result.current.isOnline).toBe(true);
    expect(elapsed).toBeLessThanOrEqual(5000);
  });
});

describe('useOnlineStatus — probe periodik', () => {
  it('menjalankan probe pada interval saat probeIntervalMs > 0', async () => {
    setNavigatorOnline(true);
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));

    renderHook(() =>
      useOnlineStatus({
        probeUrl: 'https://api.groq.com/openai/v1',
        probeIntervalMs: 1000,
        debounceMs: 200,
        probeTimeoutMs: 3000,
        fetchImpl: fetchMock,
      }),
    );

    // Belum ada probe sebelum interval tick pertama.
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('men-flip state ke offline ketika probe periodik gagal (captive portal muncul)', async () => {
    setNavigatorOnline(true);
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('blocked'));

    const { result } = renderHook(() =>
      useOnlineStatus({
        probeUrl: 'https://api.groq.com/openai/v1',
        probeIntervalMs: 500,
        debounceMs: 200,
        probeTimeoutMs: 3000,
        fetchImpl: fetchMock,
      }),
    );
    expect(result.current.isOnline).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.isOnline).toBe(false);
  });
});

describe('useOnlineStatus — cleanup', () => {
  it('melepas listener dan menghentikan interval saat unmount', async () => {
    setNavigatorOnline(true);
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');

    const { unmount } = renderHook(() =>
      useOnlineStatus({
        probeUrl: 'https://api.groq.com/openai/v1',
        probeIntervalMs: 500,
        fetchImpl: fetchMock,
      }),
    );

    expect(addSpy).toHaveBeenCalledWith('online', expect.any(Function));
    expect(addSpy).toHaveBeenCalledWith('offline', expect.any(Function));

    unmount();

    expect(removeSpy).toHaveBeenCalledWith('online', expect.any(Function));
    expect(removeSpy).toHaveBeenCalledWith('offline', expect.any(Function));

    // Interval setelah unmount tidak boleh menambah panggilan probe.
    const beforeCount = fetchMock.mock.calls.length;
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });
    expect(fetchMock.mock.calls.length).toBe(beforeCount);
  });
});
