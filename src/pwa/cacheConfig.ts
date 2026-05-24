/**
 * Konstanta runtime cache dan rute untuk service worker (task 13.1).
 *
 * Sumber kebenaran:
 *   - design.md > Section 6 "Service Worker (PWA)" —
 *     • `lessons-v1` (CacheFirst) untuk lesson assets;
 *     • `asr-model-v1` (CacheFirst, opaque-allowed) untuk model
 *       on-device Whisper dari `huggingface.co` / mirror Xenova;
 *     • Navigation fallback `index.html`;
 *     • SW TIDAK meng-cache request ke endpoint penyedia AI dan
 *       audio Learner (audio hanya di IndexedDB).
 *   - tasks.md > 13.1 — runtime cache `lessons-v1` (CacheFirst),
 *     `asr-model-v1` (CacheFirst opaque-allowed), navigation
 *     fallback `index.html`; `Cache-Control: no-store` di adapter
 *     fetch.
 *
 * Validates Requirements 10.8, 11.1, 12.4.
 *
 * Modul ini murni data: tidak mengimpor `workbox-*` agar bisa
 * diuji di lingkungan Vitest (jsdom) tanpa polyfill ServiceWorker.
 * Layer SW (`sw.ts`) menerjemahkan konstanta ini ke registrasi
 * `registerRoute(...)` Workbox.
 */

/* ------------------------------------------------------------------ */
/* Cache names (versioned)                                            */
/* ------------------------------------------------------------------ */

/**
 * Nama cache untuk runtime fetching lesson asset (JSON katalog dan
 * media pembelajaran). Suffix `-v1` mengikuti konvensi design Section
 * 6 sehingga cache lama dapat di-invalidate manual saat schema lesson
 * berubah (task 13.2 lesson downloader).
 */
export const LESSONS_CACHE = 'lessons-v1';

/**
 * Nama cache untuk model ASR on-device. Mendukung opaque response
 * karena CDN `huggingface.co` umumnya tidak mengirim CORS yang
 * cocok dan request `no-cors` menghasilkan opaque response.
 */
export const ASR_MODEL_CACHE = 'asr-model-v1';

/**
 * Nama cache untuk shell SPA dipakai sebagai navigation fallback.
 * Workbox mengisinya otomatis dari hasil `precacheAndRoute(self.__WB_MANIFEST)`.
 */
export const NAV_FALLBACK_DOCUMENT = '/index.html';

/* ------------------------------------------------------------------ */
/* URL pattern matchers                                               */
/* ------------------------------------------------------------------ */

/**
 * Match path lesson asset same-origin yang dirilis aplikasi.
 *
 * Aturan:
 *   - Diawali `/lessons/` (folder asset lesson, mis. `/lessons/a1/intro.json`).
 *   - Same-origin only — Lesson asset cloud (jika ada) di-fetch via
 *     adapter berbeda dengan kontrak privasi tersendiri.
 */
export function isLessonAssetUrl(url: URL): boolean {
  return url.origin === self.location.origin && url.pathname.startsWith('/lessons/');
}

/**
 * Domains tempat model Whisper on-device dihosting. `xenova` adalah
 * organisasi pemilik bobot Whisper-tiny INT8 di Hugging Face.
 *
 * `cdn-lfs.huggingface.co` melayani file LFS besar (model bins).
 */
const ASR_MODEL_HOSTS: ReadonlySet<string> = new Set([
  'huggingface.co',
  'cdn-lfs.huggingface.co',
  'cdn-lfs-us-1.huggingface.co',
]);

/**
 * Match URL model ASR on-device. Cocok bila host Hugging Face dan
 * path mengandung `Xenova/` (organisasi pemilik bobot Whisper INT8).
 *
 * Catatan: pemeriksaan path `Xenova/` opsional — sebagian mirror
 * mengubah strukturnya. Match bersifat permissive: cukup host HF
 * dan ekstensi file model umum.
 */
export function isASRModelUrl(url: URL): boolean {
  if (!ASR_MODEL_HOSTS.has(url.host)) return false;
  // Ekstensi file model bobot/tokenizer Hugging Face yang lazim.
  return /\.(?:bin|onnx|json|safetensors|tokenizer|vocab|spiece)(?:$|\?)/u.test(
    url.pathname,
  );
}

/* ------------------------------------------------------------------ */
/* Hosts that MUST NEVER be cached (privacy)                          */
/* ------------------------------------------------------------------ */

/**
 * Daftar host endpoint penyedia AI yang dipanggil adapter fetch.
 * Service worker memastikan request ke host ini tidak melewati
 * runtime cache mana pun. Adapter sudah memasang header
 * `Cache-Control: no-store` (lihat `openAiCompatBase.ts` dan
 * `cloudAdapter.ts`); SW di sini berperan sebagai defense-in-depth.
 */
export const NEVER_CACHE_HOSTS: ReadonlySet<string> = new Set([
  'api.groq.com',
  'generativelanguage.googleapis.com',
  // ASR cloud sama dengan LLM (Groq), sudah ter-cover di atas.
]);

/**
 * Cek apakah URL termasuk endpoint AI yang harus selalu network
 * tanpa caching apa pun. Dipakai SW untuk early-return di
 * `fetch` handler.
 */
export function isNeverCacheUrl(url: URL): boolean {
  return NEVER_CACHE_HOSTS.has(url.host);
}

/* ------------------------------------------------------------------ */
/* Cache expiration policy                                            */
/* ------------------------------------------------------------------ */

/**
 * Maks entri & umur untuk cache lesson — menjaga IndexedDB tidak
 * membengkak jika Learner mengunduh banyak lesson.
 */
export const LESSON_CACHE_LIMITS = Object.freeze({
  maxEntries: 200,
  // 60 hari (Req 12.4 / 11.1 — offline-first; dibatasi agar
  // konten lesson tetap fresh setelah revisi).
  maxAgeSeconds: 60 * 24 * 60 * 60,
});

/**
 * Batas cache model Whisper. Model besar (puluhan MB) → entri
 * sedikit, masa hidup panjang.
 */
export const ASR_MODEL_CACHE_LIMITS = Object.freeze({
  maxEntries: 20,
  // 180 hari — bobot model jarang berubah, biarkan offline-first
  // jangka panjang.
  maxAgeSeconds: 180 * 24 * 60 * 60,
});
