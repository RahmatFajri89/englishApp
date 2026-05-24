/**
 * Lesson offline downloader (task 13.2).
 *
 * Sumber kebenaran:
 *   - design.md > Section 6 "Service Worker (PWA)" — saat Learner
 *     "mengunduh" Lesson untuk offline, asset di-push ke cache
 *     `lessons-v1` (CacheFirst) sehingga rute Workbox di `sw.ts`
 *     dapat melayaninya tanpa network.
 *   - tasks.md > 13.2 — `lessonDownloader.ts` push asset Lesson ke
 *     cache `lessons-v1` saat Learner menekan "Unduh untuk offline".
 *
 * Validates Requirements 10.8, 12.4.
 *
 * Alur:
 *   1. Buka cache bernama `LESSONS_CACHE` (lihat `cacheConfig.ts`).
 *   2. Untuk setiap URL asset Lesson, lakukan `fetch` lalu
 *      `cache.put(request, response)`.
 *   3. Jika ada satu pun fetch gagal (network/HTTP error), hentikan
 *      dan kembalikan `Err({ kind: 'network', ... })`. Tidak menulis
 *      penanda offline-ready supaya Lesson tidak terlihat "siap
 *      offline" sebagian.
 *   4. Bila semua asset berhasil di-cache, panggil
 *      `lessonsRepo.markOfflineReady(lessonId, true)` agar UI Daftar
 *      Lesson dapat menampilkan badge "tersedia offline" (Req 12.4).
 *
 * Catatan privasi: modul ini hanya menggunakan URL asset yang dirilis
 * aplikasi (mis. `/lessons/...` same-origin atau CDN tepercaya). Tidak
 * meng-cache audio Learner atau request ke endpoint AI (Req 11.x).
 */

import { aiErr, ok, type AIError, type Result } from '@/ai/types';
import { markOfflineReady } from '@/storage/repos/lessonsRepo';

import { LESSONS_CACHE } from './cacheConfig';

/* ------------------------------------------------------------------ */
/* Public types                                                       */
/* ------------------------------------------------------------------ */

/**
 * Options untuk `downloadLessonAssets`. Default `fetchImpl` dan
 * `cachesImpl` mengikuti `globalThis.fetch` / `globalThis.caches`;
 * test dapat menyuntik mock untuk environment jsdom yang tidak
 * mendukung Cache API.
 */
export interface DownloadLessonAssetsOptions {
  /** Override fetch (untuk test). */
  fetchImpl?: typeof fetch;
  /**
   * Override `CacheStorage` (untuk test). Default `globalThis.caches`.
   * Service Worker menyediakan `caches` di window context juga.
   */
  cachesImpl?: CacheStorage;
  /**
   * Optional callback `markOfflineReady` (untuk test). Default
   * memanggil repositori sebenarnya — di test dapat di-mock supaya
   * tidak butuh Dexie/IndexedDB.
   */
  markOfflineReadyImpl?: typeof markOfflineReady;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

/**
 * Resolve `CacheStorage` dari options atau global. Kembalikan `null`
 * bila environment tidak mendukung Cache API (mis. browser sangat
 * tua, atau jsdom tanpa polyfill).
 */
function resolveCaches(
  override?: CacheStorage,
): CacheStorage | null {
  if (override) return override;
  const g = globalThis as { caches?: CacheStorage };
  return g.caches ?? null;
}

/**
 * Verifikasi response layak di-cache. Aturan:
 *   - `response.ok` true (status 2xx). Status non-2xx menandakan
 *     error server / 404 / 5xx — tidak boleh disimpan agar offline
 *     read tidak mengembalikan halaman error.
 *   - Response opaque (status 0, mis. `mode: 'no-cors'`) ditolak
 *     untuk lesson asset karena lesson selalu disajikan same-origin
 *     atau dari CDN dengan CORS yang benar (lihat design Section 6).
 */
function isResponseCacheable(response: Response): boolean {
  return response.ok && response.status >= 200 && response.status < 300;
}

/* ------------------------------------------------------------------ */
/* Public API                                                         */
/* ------------------------------------------------------------------ */

/**
 * Download seluruh `assetUrls` untuk `lessonId` ke cache `lessons-v1`
 * dan tandai Lesson sebagai siap-offline.
 *
 * @returns
 *   - `Ok(undefined)` bila semua asset berhasil di-cache dan
 *     `markOfflineReady(true)` sukses.
 *   - `Err({ kind: 'network', ... })` bila salah satu fetch gagal
 *     (network error, HTTP non-2xx, atau Cache API tidak tersedia).
 *   - `Err({ kind: 'unknown', ... })` bila `markOfflineReady` gagal
 *     pasca-cache (mis. Lesson tidak ditemukan di Dexie). Cache tetap
 *     terisi — caller boleh memutuskan retry penanda saja.
 *
 * Implementasi sengaja **sekuensial** (bukan `Promise.all`) untuk:
 *   - Membatasi tekanan jaringan saat menyimpan beberapa Lesson
 *     besar berturut-turut.
 *   - Memberi efek "fail-fast": fetch berikutnya tidak dijalankan
 *     setelah satu kegagalan, menghemat kuota dan baterai Learner.
 */
export async function downloadLessonAssets(
  lessonId: string,
  assetUrls: ReadonlyArray<string>,
  options: DownloadLessonAssetsOptions = {},
): Promise<Result<void, AIError>> {
  const cachesApi = resolveCaches(options.cachesImpl);
  if (!cachesApi) {
    return aiErr(
      'network',
      'Cache API tidak tersedia di environment ini',
    );
  }

  const fetcher = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const marker = options.markOfflineReadyImpl ?? markOfflineReady;

  // Edge case: tidak ada asset → tetap tandai siap-offline supaya
  // panggilan idempotent. Lesson tanpa asset eksternal (mis. teks
  // murni) tetap valid untuk dipakai offline.
  if (assetUrls.length === 0) {
    return finalizeMarker(lessonId, marker);
  }

  let cache: Cache;
  try {
    cache = await cachesApi.open(LESSONS_CACHE);
  } catch (cause) {
    return aiErr('network', `Gagal membuka cache ${LESSONS_CACHE}`, cause);
  }

  for (const url of assetUrls) {
    let response: Response;
    try {
      response = await fetcher(url, {
        // Cache disimpan oleh kita sendiri via Cache API; jangan
        // gunakan HTTP cache browser supaya selalu fresh saat Learner
        // menekan "Unduh untuk offline".
        cache: 'no-store',
        credentials: 'omit',
      });
    } catch (cause) {
      return aiErr('network', `Gagal mengunduh asset ${url}`, cause);
    }

    if (!isResponseCacheable(response)) {
      return aiErr(
        'network',
        `Asset ${url} mengembalikan HTTP ${response.status}`,
      );
    }

    try {
      // `cache.put` mengonsumsi body response, jadi simpan klon dulu
      // bila caller di masa depan butuh body asli. Saat ini caller
      // tidak memakai body, sehingga `put` langsung cukup.
      await cache.put(url, response);
    } catch (cause) {
      return aiErr('network', `Gagal menyimpan ${url} ke cache`, cause);
    }
  }

  return finalizeMarker(lessonId, marker);
}

/**
 * Tandai Lesson sebagai offline-ready dan terjemahkan
 * `StorageError` (jika ada) menjadi `AIError` agar caller cukup
 * menangani satu jenis Result.
 */
async function finalizeMarker(
  lessonId: string,
  marker: typeof markOfflineReady,
): Promise<Result<void, AIError>> {
  const result = await marker(lessonId, true);
  if (!result.ok) {
    return aiErr(
      'unknown',
      `Gagal menandai Lesson ${lessonId} siap-offline: ${result.error.message}`,
      result.error,
    );
  }
  return ok(undefined);
}
