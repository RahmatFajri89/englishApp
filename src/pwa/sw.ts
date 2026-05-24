/// <reference lib="webworker" />
/**
 * Service Worker (Workbox `injectManifest` strategy) — task 13.1.
 *
 * Sumber kebenaran:
 *   - design.md > Section 6 "Service Worker (PWA)":
 *     • Precache app shell HTML/CSS/JS, manifest, ikon, font.
 *     • Runtime cache:
 *         - `lessons-v1` (CacheFirst dengan revalidate) untuk
 *           lesson assets same-origin.
 *         - `asr-model-v1` (CacheFirst, opaque-allowed) untuk model
 *           Whisper on-device dari Hugging Face.
 *     • Navigation fallback → `index.html` (rute SPA offline).
 *     • TIDAK meng-cache request ke endpoint penyedia AI
 *       (`api.groq.com`, `generativelanguage.googleapis.com`).
 *     • TIDAK meng-cache audio Learner (audio hanya di IndexedDB).
 *   - tasks.md > 13.1 — daftar runtime cache, navigation fallback,
 *     enforcement `Cache-Control: no-store` di adapter fetch
 *     (sudah dilakukan di `openAiCompatBase.ts` dan
 *     `cloudAdapter.ts`).
 *
 * Validates Requirements 10.8, 11.1, 12.4.
 *
 * Strategi `injectManifest` dipilih (vs `generateSW`) supaya kontrol
 * runtime cache & filter URL di-implementasi eksplisit di TypeScript
 * — lebih mudah ditelusuri saat audit privasi (Req 11.x).
 *
 * Catatan implementasi:
 *   - File ini dieksekusi dalam konteks `ServiceWorkerGlobalScope`
 *     (lib `WebWorker` di tsconfig).
 *   - `self.__WB_MANIFEST` di-inject oleh `vite-plugin-pwa` saat build
 *     production; di unit test kita tidak meng-eksekusi modul ini
 *     (hanya memvalidasi konfigurasi cache & manifest).
 */

import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { CacheFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { createHandlerBoundToURL } from 'workbox-precaching';
import type { WorkboxPlugin } from 'workbox-core';

import {
  ASR_MODEL_CACHE,
  ASR_MODEL_CACHE_LIMITS,
  isASRModelUrl,
  isLessonAssetUrl,
  isNeverCacheUrl,
  LESSONS_CACHE,
  LESSON_CACHE_LIMITS,
  NAV_FALLBACK_DOCUMENT,
} from './cacheConfig';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<string | { url: string; revision: string | null }>;
};

/* ------------------------------------------------------------------ */
/* Lifecycle                                                          */
/* ------------------------------------------------------------------ */

// Precache app shell (HTML/CSS/JS/font/ikon) dari manifest yang di-inject
// `vite-plugin-pwa` saat build. Daftar entri ditentukan oleh
// `injectManifest.globPatterns` di vite.config.ts.
precacheAndRoute(self.__WB_MANIFEST ?? []);

// Hapus cache versi lama saat SW baru aktif → mencegah kebocoran storage
// pada update aplikasi berikutnya.
cleanupOutdatedCaches();

// Pakai `registerType: 'prompt'` (default vite-plugin-pwa) → SW menunggu
// `skipWaiting` dipanggil dari registrasi UI. Tidak panggil `self.skipWaiting()`
// di sini supaya UX update mengikuti tombol "Reload" pada Settings (task 13.2).
self.addEventListener('message', (event) => {
  if (event.data && (event.data as { type?: string }).type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

/* ------------------------------------------------------------------ */
/* Navigation fallback (SPA offline)                                  */
/* ------------------------------------------------------------------ */

// Saat browser melakukan navigasi (mis. mengetik URL internal,
// reload), respons fallback-nya adalah `index.html` yang sudah di-precache.
// `NavigationRoute` Workbox menjamin hanya request `mode === 'navigate'`
// yang dialihkan ke fallback ini.
const navigationHandler = createHandlerBoundToURL(NAV_FALLBACK_DOCUMENT);
const navigationRoute = new NavigationRoute(navigationHandler, {
  // Hindari fallback untuk path yang jelas-jelas asset (mengandung dot di
  // segmen terakhir, kecuali jika path memang `/` — tetap fallback).
  denylist: [/\/[^/?]+\.[^/]+$/u],
});
registerRoute(navigationRoute);

/* ------------------------------------------------------------------ */
/* Privacy guard: jangan cache endpoint AI                            */
/* ------------------------------------------------------------------ */

// Defense-in-depth: meskipun adapter memasang `Cache-Control: no-store`,
// kita tegaskan bahwa SW tidak meng-handle request ke endpoint provider
// AI dengan strategi cache apa pun — selalu network-only.
registerRoute(
  ({ url }) => isNeverCacheUrl(url),
  new NetworkOnly(),
);

/* ------------------------------------------------------------------ */
/* Runtime cache: lessons-v1 (CacheFirst + revalidate)                */
/* ------------------------------------------------------------------ */

// Plugin set bersama untuk cache `lessons-v1`: izinkan respons opaque
// (status 0) bila lesson asset disajikan dari proxy CDN, dan terapkan
// kuota agar IndexedDB tidak membengkak.
//
// Cast `as WorkboxPlugin[]` diperlukan karena `exactOptionalPropertyTypes`
// menolak instance plugin Workbox yang mendeklarasikan optional callback
// (`cacheWillUpdate?`, `cacheDidUpdate?`) tanpa nilai default; struktur
// runtime tetap valid.
const lessonCachePlugins: WorkboxPlugin[] = [
  new CacheableResponsePlugin({ statuses: [0, 200] }) as unknown as WorkboxPlugin,
  new ExpirationPlugin({
    maxEntries: LESSON_CACHE_LIMITS.maxEntries,
    maxAgeSeconds: LESSON_CACHE_LIMITS.maxAgeSeconds,
    purgeOnQuotaError: true,
  }) as unknown as WorkboxPlugin,
];

// Index lesson (`/lessons/index.json`) — metadata yang sering berubah.
// `StaleWhileRevalidate` memberi UX cepat sambil refresh latar.
registerRoute(
  ({ url, request }) =>
    isLessonAssetUrl(url) &&
    request.destination !== 'document' &&
    url.pathname.endsWith('/index.json'),
  new StaleWhileRevalidate({
    cacheName: LESSONS_CACHE,
    plugins: lessonCachePlugins,
  }),
);

// Lesson asset lainnya (JSON Lesson, audio model, gambar pelajaran) —
// `CacheFirst` agar offline-first. Asset ini di-pre-push ke cache saat
// Learner menekan "Unduh untuk offline" (lihat task 13.2).
registerRoute(
  ({ url, request }) =>
    isLessonAssetUrl(url) &&
    request.destination !== 'document' &&
    !url.pathname.endsWith('/index.json'),
  new CacheFirst({
    cacheName: LESSONS_CACHE,
    plugins: lessonCachePlugins,
  }),
);

/* ------------------------------------------------------------------ */
/* Runtime cache: asr-model-v1 (CacheFirst, opaque-allowed)           */
/* ------------------------------------------------------------------ */

// Model Whisper on-device dari Hugging Face. Karena CDN HF kerap
// menjawab tanpa CORS, request `no-cors` menghasilkan opaque response
// (status 0). Kita izinkan caching status 0 supaya bobot model tetap
// tersimpan untuk offline (Req 12.4) — model tidak mengandung data
// Learner pribadi.
registerRoute(
  ({ url }) => isASRModelUrl(url),
  new CacheFirst({
    cacheName: ASR_MODEL_CACHE,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }) as unknown as WorkboxPlugin,
      new ExpirationPlugin({
        maxEntries: ASR_MODEL_CACHE_LIMITS.maxEntries,
        maxAgeSeconds: ASR_MODEL_CACHE_LIMITS.maxAgeSeconds,
        purgeOnQuotaError: true,
      }) as unknown as WorkboxPlugin,
    ],
  }),
);

/* ------------------------------------------------------------------ */
/* Cross-origin static assets (fonts, images dari CDN aman)           */
/* ------------------------------------------------------------------ */

// Selain dari di atas, fallback runtime tidak diaktifkan: SW akan
// membiarkan browser network langsung. Ini memastikan tidak ada
// caching tak terduga untuk audio Learner (audio Blob diunggah langsung
// ke endpoint cloud yang sudah masuk daftar `NEVER_CACHE_HOSTS`).
//
// Jika perlu menambah cache cross-origin di task 13.2 (mis. font CDN),
// tambahkan `registerRoute` baru di sini dengan strategi yang sesuai.

// Ekspor untuk test sintaksis (test smoke memastikan modul dapat
// diimpor dalam konteks WebWorker types).
export {};
