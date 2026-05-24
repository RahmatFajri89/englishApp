import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { APP_MANIFEST } from './src/pwa/manifest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Konfigurasi Vite + PWA.
 *
 * Sumber kebenaran:
 *   - design.md > Section 6 "Service Worker (PWA)" — daftar runtime
 *     cache dan navigation fallback.
 *   - tasks.md > 13.1 — `vite-plugin-pwa` + manifest + service worker.
 *
 * Validates Requirements 10.8, 11.1, 12.4.
 *
 * Strategi `injectManifest`: SW kustom di `src/pwa/sw.ts` dieksekusi
 * sebagai modul TS — Workbox melakukan inject `__WB_MANIFEST` ke
 * dalamnya saat build. Ini memberi kontrol penuh atas runtime cache
 * (`lessons-v1`, `asr-model-v1`) dan whitelist privacy (endpoint AI
 * tidak pernah masuk cache; lihat `src/pwa/cacheConfig.ts`).
 */
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      strategies: 'injectManifest',
      registerType: 'prompt',
      // Registrasi SW dilakukan manual via `registerServiceWorker()`
      // di `src/main.tsx` (memakai `workbox-window`); plugin tidak
      // perlu menyuntik script registrasi di index.html.
      injectRegister: false,
      srcDir: 'src/pwa',
      filename: 'sw.ts',
      includeAssets: ['favicon.svg', 'robots.txt'],
      // Cast ke `Partial<ManifestOptions>` Workbox: `APP_MANIFEST`
      // mendeklarasikan field readonly untuk imutabilitas runtime,
      // tetapi vite-plugin-pwa menerima objek yang dapat ditulis
      // saat build. JSON.parse(JSON.stringify(...)) mengembalikan
      // salinan plain (tanpa readonly) tanpa kehilangan field.
      manifest: JSON.parse(JSON.stringify(APP_MANIFEST)),
      injectManifest: {
        // App shell yang otomatis di-precache: HTML, JS, CSS, font,
        // ikon, manifest. Audio Learner tidak termasuk karena hanya
        // ada di IndexedDB, di luar bundle Vite.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff,woff2}'],
        // Default Workbox membatasi 2 MB per file precache; naikkan
        // ke 5 MB untuk akomodasi bundle Recharts + Whisper helpers.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
      devOptions: {
        // Aktifkan SW di dev hanya jika dibutuhkan untuk debugging.
        // Default false agar HMR tidak terganggu.
        enabled: false,
        type: 'module',
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    strictPort: false,
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
