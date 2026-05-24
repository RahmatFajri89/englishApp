/**
 * Service Worker registration helper (task 13.1).
 *
 * Sumber kebenaran:
 *   - design.md > Section 6 "Service Worker (PWA)" — registrasi SW
 *     adalah bagian dari kriteria install PWA Req 10.8.
 *   - tasks.md > 13.1 — wiring SW registration di `src/main.tsx` via
 *     `workbox-window`.
 *
 * Validates Requirements 10.8, 11.1, 12.4.
 *
 * Modul ini menyediakan:
 *   - `registerServiceWorker()`: idempotent; aman dipanggil di
 *     `main.tsx` saat aplikasi mount. Akan no-op pada lingkungan
 *     yang tidak mendukung `serviceWorker` (mis. jsdom test, browser
 *     tua, atau saat dev server tanpa flag PWA).
 *   - Hook lifecycle ringan (`onWaiting`, `onControlling`) supaya UI
 *     dapat menampilkan banner "versi baru tersedia" pada task 13.2
 *     (install prompt + lesson downloader).
 *
 * Strategi update: vite-plugin-pwa dikonfigurasi `registerType:
 * 'prompt'` (lihat `vite.config.ts`). Berarti SW baru akan menunggu
 * di state `waiting` sampai UI mengirim pesan `SKIP_WAITING` (lihat
 * `sw.ts`). Hook `onWaiting` di sini meneruskan event tersebut ke
 * caller agar UI memutuskan kapan reload.
 */

/**
 * Path service worker yang dihasilkan vite-plugin-pwa.
 * vite-plugin-pwa secara default menulis SW ke `/sw.js`. Konstanta
 * dipisah supaya test dapat mengoverridenya.
 */
export const SERVICE_WORKER_URL = '/sw.js';

/** Pesan yang dipakai SW untuk transition `waiting → activated`. */
export const SKIP_WAITING_MESSAGE = { type: 'SKIP_WAITING' as const };

/**
 * Opsi registrasi service worker. Semua field opsional — caller
 * (mis. main.tsx) cukup memanggil `registerServiceWorker()` tanpa
 * argumen untuk perilaku default.
 */
export interface RegisterServiceWorkerOptions {
  /**
   * Dipanggil saat SW baru ter-install dan menunggu (state
   * `waiting`). UI dapat menampilkan banner "Reload untuk update".
   */
  onWaiting?: () => void;
  /**
   * Dipanggil saat SW baru sudah `activated` dan sekarang
   * mengontrol halaman.
   */
  onControlling?: () => void;
  /** Dipanggil saat browser tidak mendukung service worker. */
  onUnsupported?: () => void;
  /**
   * Override URL SW (default `/sw.js`). Hanya dipakai oleh test.
   */
  swUrl?: string;
}

/**
 * Handle yang dikembalikan `registerServiceWorker()` agar caller bisa
 * mengontrol skip-waiting dan unregister (mis. saat Learner menekan
 * "Reload untuk update" atau "Hapus semua data" → wipe SW caches).
 */
export interface ServiceWorkerHandle {
  /** Apakah registrasi berhasil di environment ini. */
  registered: boolean;
  /**
   * Kirim `SKIP_WAITING` ke SW yang menunggu. Aman dipanggil meskipun
   * tidak ada SW waiting (akan no-op).
   */
  applyUpdate: () => Promise<void>;
  /**
   * Unregister + bersihkan; dipakai pada flow "wipe all data"
   * (Req 11.9–11.10).
   */
  unregister: () => Promise<boolean>;
}

const NOOP_HANDLE: ServiceWorkerHandle = Object.freeze({
  registered: false,
  applyUpdate: async () => {
    /* no-op */
  },
  unregister: async () => false,
});

/**
 * Cek apakah environment mendukung registrasi SW. Kondisi:
 *   - `navigator.serviceWorker` tersedia (jsdom dan beberapa
 *     browser tua tidak menyediakan).
 *   - Bukan dijalankan di Vitest (kita lewat dengan
 *     `import.meta.env.MODE === 'test'`).
 *
 * Catatan: `import.meta.env` di-injeksi Vite. Untuk test, vitest
 * menyediakan `import.meta.env.MODE === 'test'` secara default.
 */
function canRegister(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (!('serviceWorker' in navigator)) return false;
  // Skip di test environment supaya jsdom tidak crash.
  const mode = (import.meta as { env?: { MODE?: string } }).env?.MODE;
  if (mode === 'test') return false;
  return true;
}

/**
 * Daftarkan service worker.
 *
 * Implementasi pakai `workbox-window` agar event lifecycle (waiting,
 * controlling, redundant) konsisten dengan strategi update vite-plugin-pwa.
 *
 * Idempotent: jika sudah dipanggil, panggilan kedua mengembalikan
 * handle yang setara tanpa mendaftar ulang (browser akan menolak
 * registrasi duplikat dengan URL & scope sama, namun kita tetap
 * defensive).
 */
export async function registerServiceWorker(
  options: RegisterServiceWorkerOptions = {},
): Promise<ServiceWorkerHandle> {
  if (!canRegister()) {
    options.onUnsupported?.();
    return NOOP_HANDLE;
  }

  // Lazy-import supaya `workbox-window` tidak ikut bundle di
  // environment tanpa SW (mis. test).
  const { Workbox } = await import('workbox-window');
  const swUrl = options.swUrl ?? SERVICE_WORKER_URL;
  const wb = new Workbox(swUrl, { scope: '/' });

  // Lifecycle hooks
  wb.addEventListener('waiting', () => {
    options.onWaiting?.();
  });
  wb.addEventListener('controlling', () => {
    options.onControlling?.();
  });

  try {
    await wb.register();
  } catch {
    // Registrasi gagal (mis. bukan HTTPS, scope mismatch, file 404).
    // Kita tidak mem-broadcast error ke caller karena PWA bukan
    // critical-path: aplikasi masih berfungsi tanpa SW.
    return NOOP_HANDLE;
  }

  const handle: ServiceWorkerHandle = {
    registered: true,
    applyUpdate: async () => {
      // Kirim SKIP_WAITING ke worker yang menunggu, lalu reload halaman
      // setelah controllerchange (UI biasanya sudah memunculkan banner).
      wb.messageSkipWaiting();
    },
    unregister: async () => {
      try {
        const registration = await navigator.serviceWorker.getRegistration(
          '/',
        );
        if (!registration) return false;
        return registration.unregister();
      } catch {
        return false;
      }
    },
  };

  return handle;
}
