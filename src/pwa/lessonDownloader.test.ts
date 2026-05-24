/**
 * Unit tests untuk `lessonDownloader.ts` (task 13.2).
 *
 * Validates Requirements 10.8, 12.4.
 *
 * Test ini memvalidasi:
 *   1. Setiap URL asset di-fetch dengan `cache: 'no-store'` dan
 *      `credentials: 'omit'`, lalu disimpan ke cache `lessons-v1`
 *      via `cache.put`.
 *   2. Setelah seluruh asset ter-cache, `markOfflineReady(id, true)`
 *      dipanggil sekali dengan id yang benar.
 *   3. Bila salah satu fetch gagal (network error atau status non-2xx),
 *      kembalikan `Err({ kind: 'network' })` dan TIDAK memanggil
 *      `markOfflineReady`.
 *   4. Bila Cache API tidak tersedia di environment, kembalikan
 *      `Err({ kind: 'network' })`.
 *   5. Bila `markOfflineReady` mengembalikan storage error,
 *      kembalikan `Err({ kind: 'unknown' })` (cache sudah terisi).
 *   6. Implementasi sekuensial fail-fast: fetch ke-N+1 tidak dijalankan
 *      ketika fetch ke-N gagal.
 *   7. Daftar asset kosong → tetap menandai siap-offline (idempotent).
 */

import { describe, expect, it, vi } from 'vitest';

import { ok, type Result } from '@/ai/types';
import type { Lesson } from '@/domain/entities';
import type { StorageError } from '@/storage/types';

import { LESSONS_CACHE } from './cacheConfig';
import { downloadLessonAssets } from './lessonDownloader';

/* ------------------------------------------------------------------ */
/* Mock CacheStorage                                                  */
/* ------------------------------------------------------------------ */

interface FakeCache {
  put: ReturnType<typeof vi.fn>;
  // Hanya `put` yang dipanggil downloader; `match` & lainnya tidak
  // perlu di-mock secara default.
}

interface FakeCacheStorage extends CacheStorage {
  __cache: FakeCache;
  __openCalls: string[];
}

function makeFakeCacheStorage(opts?: {
  putShouldFail?: boolean;
  openShouldFail?: boolean;
}): FakeCacheStorage {
  const putMock = vi.fn(async () => {
    if (opts?.putShouldFail) throw new Error('put failed');
  });
  const fake = {
    put: putMock,
  } satisfies FakeCache;

  const openCalls: string[] = [];

  const storage: Partial<CacheStorage> = {
    open: vi.fn(async (cacheName: string) => {
      openCalls.push(cacheName);
      if (opts?.openShouldFail) throw new Error('open failed');
      return fake as unknown as Cache;
    }),
    has: vi.fn(),
    delete: vi.fn(),
    keys: vi.fn(),
    match: vi.fn(),
  };

  return Object.assign(storage as CacheStorage, {
    __cache: fake,
    __openCalls: openCalls,
  });
}

/** Buat fetch mock yang mengembalikan response 200 untuk URL apa pun. */
function makeOkFetch(): typeof fetch {
  return vi.fn(async () => new Response('ok', { status: 200 })) as unknown as typeof fetch;
}

/** Sukses default untuk markOfflineReady mock. */
function makeMarkerOk(): (
  id: string,
  ready?: boolean,
) => Promise<Result<Lesson, StorageError>> {
  return vi.fn(async (id: string, ready = true) =>
    ok({
      id,
      title: { id: 'Pelajaran', en: 'Lesson' },
      description: { id: 'desc', en: 'desc' },
      type: 'mixed',
      themeTag: 'daily_conversation',
      estimatedMinutes: 5,
      targetDimensions: ['grammar'],
      exerciseIds: [],
      cefrLevel: 'A1',
      contentVersion: 1,
      isOfflineReady: ready,
    } satisfies Lesson),
  );
}

/* ------------------------------------------------------------------ */
/* Tests                                                              */
/* ------------------------------------------------------------------ */

describe('downloadLessonAssets — happy path', () => {
  it('fetch setiap URL dan simpan ke cache lessons-v1', async () => {
    const cachesImpl = makeFakeCacheStorage();
    const fetchImpl = makeOkFetch();
    const markerImpl = makeMarkerOk();

    const urls = [
      '/lessons/a1/intro.json',
      '/lessons/a1/audio/hello.mp3',
      '/lessons/a1/img/cover.png',
    ];

    const result = await downloadLessonAssets('a1-intro', urls, {
      cachesImpl,
      fetchImpl,
      markOfflineReadyImpl: markerImpl,
    });

    expect(result.ok).toBe(true);
    expect(cachesImpl.__openCalls).toEqual([LESSONS_CACHE]);
    expect(fetchImpl).toHaveBeenCalledTimes(urls.length);
    for (const url of urls) {
      expect(fetchImpl).toHaveBeenCalledWith(
        url,
        expect.objectContaining({
          cache: 'no-store',
          credentials: 'omit',
        }),
      );
    }
    expect(cachesImpl.__cache.put).toHaveBeenCalledTimes(urls.length);
    const firstPutArgs = cachesImpl.__cache.put.mock.calls[0]!;
    expect(firstPutArgs[0]).toBe(urls[0]);
    expect(firstPutArgs[1]).toBeInstanceOf(Response);
  });

  it('memanggil markOfflineReady(id, true) sekali setelah semua asset cached', async () => {
    const cachesImpl = makeFakeCacheStorage();
    const fetchImpl = makeOkFetch();
    const markerImpl = makeMarkerOk();

    const result = await downloadLessonAssets(
      'a1-intro',
      ['/lessons/a1/intro.json'],
      { cachesImpl, fetchImpl, markOfflineReadyImpl: markerImpl },
    );

    expect(result.ok).toBe(true);
    expect(markerImpl).toHaveBeenCalledTimes(1);
    expect(markerImpl).toHaveBeenCalledWith('a1-intro', true);
  });

  it('idempotent: assetUrls kosong tetap menandai siap-offline', async () => {
    const cachesImpl = makeFakeCacheStorage();
    const fetchImpl = makeOkFetch();
    const markerImpl = makeMarkerOk();

    const result = await downloadLessonAssets('lesson-x', [], {
      cachesImpl,
      fetchImpl,
      markOfflineReadyImpl: markerImpl,
    });

    expect(result.ok).toBe(true);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(cachesImpl.open).not.toHaveBeenCalled();
    expect(markerImpl).toHaveBeenCalledWith('lesson-x', true);
  });
});

describe('downloadLessonAssets — failure paths', () => {
  it('fetch melempar → Err network dan markOfflineReady tidak dipanggil', async () => {
    const cachesImpl = makeFakeCacheStorage();
    const fetchImpl = vi
      .fn()
      .mockRejectedValue(new TypeError('NetworkError'));
    const markerImpl = makeMarkerOk();

    const result = await downloadLessonAssets(
      'a1-intro',
      ['/lessons/a1/intro.json'],
      {
        cachesImpl,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        markOfflineReadyImpl: markerImpl,
      },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('network');
    }
    expect(markerImpl).not.toHaveBeenCalled();
  });

  it('HTTP 404 → Err network, tidak menulis cache untuk asset itu', async () => {
    const cachesImpl = makeFakeCacheStorage();
    const fetchImpl = vi.fn(async (input: string) => {
      if (input.includes('missing')) {
        return new Response('not found', { status: 404 });
      }
      return new Response('ok', { status: 200 });
    });
    const markerImpl = makeMarkerOk();

    const result = await downloadLessonAssets(
      'a1-intro',
      ['/lessons/a1/missing.json'],
      {
        cachesImpl,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        markOfflineReadyImpl: markerImpl,
      },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('network');
      expect(result.error.message).toMatch(/404/u);
    }
    expect(cachesImpl.__cache.put).not.toHaveBeenCalled();
    expect(markerImpl).not.toHaveBeenCalled();
  });

  it('fail-fast: kegagalan asset ke-2 menghentikan fetch ke-3', async () => {
    const cachesImpl = makeFakeCacheStorage();
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      calls.push(url);
      if (url.endsWith('b.json')) {
        throw new TypeError('NetworkError');
      }
      return new Response('ok', { status: 200 });
    });
    const markerImpl = makeMarkerOk();

    const result = await downloadLessonAssets(
      'lesson-x',
      ['/lessons/x/a.json', '/lessons/x/b.json', '/lessons/x/c.json'],
      {
        cachesImpl,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        markOfflineReadyImpl: markerImpl,
      },
    );

    expect(result.ok).toBe(false);
    expect(calls).toEqual(['/lessons/x/a.json', '/lessons/x/b.json']);
    expect(cachesImpl.__cache.put).toHaveBeenCalledTimes(1); // hanya a.json
    expect(markerImpl).not.toHaveBeenCalled();
  });

  it('Cache API tidak tersedia → Err network', async () => {
    const fetchImpl = makeOkFetch();
    const markerImpl = makeMarkerOk();

    // Simulasikan environment tanpa Cache API dengan menyuntik
    // override `cachesImpl` undefined dan memastikan globalThis.caches
    // juga tidak ada untuk durasi test.
    const original = (globalThis as { caches?: CacheStorage }).caches;
    delete (globalThis as { caches?: CacheStorage }).caches;

    try {
      const result = await downloadLessonAssets(
        'lesson-x',
        ['/lessons/x/a.json'],
        { fetchImpl, markOfflineReadyImpl: markerImpl },
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.kind).toBe('network');
      }
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(markerImpl).not.toHaveBeenCalled();
    } finally {
      if (original) {
        (globalThis as { caches?: CacheStorage }).caches = original;
      }
    }
  });

  it('markOfflineReady gagal → Err unknown setelah cache terisi', async () => {
    const cachesImpl = makeFakeCacheStorage();
    const fetchImpl = makeOkFetch();
    const markerImpl = vi.fn(
      async (): Promise<Result<Lesson, StorageError>> => ({
        ok: false,
        error: {
          kind: 'not_found',
          message: 'Lesson tidak ditemukan',
        },
      }),
    );

    const result = await downloadLessonAssets(
      'lesson-x',
      ['/lessons/x/a.json'],
      {
        cachesImpl,
        fetchImpl,
        markOfflineReadyImpl: markerImpl,
      },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('unknown');
    }
    // Cache tetap terisi → caller boleh retry hanya marker.
    expect(cachesImpl.__cache.put).toHaveBeenCalledTimes(1);
  });

  it('cache.put melempar → Err network', async () => {
    const cachesImpl = makeFakeCacheStorage({ putShouldFail: true });
    const fetchImpl = makeOkFetch();
    const markerImpl = makeMarkerOk();

    const result = await downloadLessonAssets(
      'lesson-x',
      ['/lessons/x/a.json'],
      { cachesImpl, fetchImpl, markOfflineReadyImpl: markerImpl },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('network');
    }
    expect(markerImpl).not.toHaveBeenCalled();
  });

  it('caches.open melempar → Err network sebelum fetch dimulai', async () => {
    const cachesImpl = makeFakeCacheStorage({ openShouldFail: true });
    const fetchImpl = makeOkFetch();
    const markerImpl = makeMarkerOk();

    const result = await downloadLessonAssets(
      'lesson-x',
      ['/lessons/x/a.json'],
      { cachesImpl, fetchImpl, markOfflineReadyImpl: markerImpl },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('network');
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(markerImpl).not.toHaveBeenCalled();
  });
});
