/**
 * Bootstrap dan retrieval `CryptoKey` device (non-extractable AES-GCM 256)
 * untuk enkripsi-at-rest API key Learner.
 *
 * Sumber kebenaran: design.md > Privacy and Data Lifecycle > 4.
 * Encryption-at-Rest untuk API Key. Memenuhi Req 11.1 (penyimpanan lokal di
 * IndexedDB) dan Req 14.2 (kunci dienkripsi WebCrypto AES-GCM lokal,
 * plaintext API key tidak pernah dipersist).
 *
 * Properti penting:
 *
 * - Kunci dihasilkan satu kali via `crypto.subtle.generateKey(...,
 *   extractable=false, ...)`. Sekali tersimpan, material kunci tidak dapat
 *   di-export ke JS bahkan oleh kode aplikasi sendiri.
 * - Object `CryptoKey` dipersist ke IndexedDB store `cryptoKey` (singleton
 *   `id: 'device'`). Structured clone yang dipakai IndexedDB mendukung
 *   `CryptoKey` sehingga kunci dapat di-restore di session berikutnya tanpa
 *   pernah keluar dari sandbox WebCrypto.
 * - `getOrCreateDeviceKey()` idempotent dan thread-safe per tab — pemanggil
 *   konkuren akan menerima `CryptoKey` yang sama (lewat memoized in-flight
 *   promise) sehingga tidak ada race rotasi kunci.
 */

import { db } from '@/storage/db';

const DEVICE_KEY_ID = 'device' as const;

const ALGORITHM = { name: 'AES-GCM', length: 256 } as const;
const KEY_USAGES: KeyUsage[] = ['encrypt', 'decrypt'];

/**
 * Memoized in-flight promise agar pemanggilan konkuren saat first-launch
 * tidak menghasilkan dua `CryptoKey` berbeda. Dibersihkan via `__resetForTests`.
 */
let inFlight: Promise<CryptoKey> | null = null;

function getSubtle(): SubtleCrypto {
  // `globalThis.crypto.subtle` tersedia di browser modern dan di Node 20+
  // (yang dipakai Vitest jsdom env via polyfill node:crypto.webcrypto).
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error(
      'WebCrypto SubtleCrypto tidak tersedia di environment ini; ' +
        'enkripsi API key tidak dapat dijalankan.',
    );
  }
  return subtle;
}

/**
 * Ambil `CryptoKey` device. Jika belum ada, generate sekali dan persist ke
 * IndexedDB. Idempotent untuk pemanggilan berikutnya.
 *
 * @throws Error bila SubtleCrypto tidak tersedia atau IndexedDB write gagal.
 */
export function getOrCreateDeviceKey(): Promise<CryptoKey> {
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const existing = await db.cryptoKey.get(DEVICE_KEY_ID);
      if (existing?.key) return existing.key;

      const subtle = getSubtle();
      const key = await subtle.generateKey(ALGORITHM, false, KEY_USAGES);

      // Defensive: pastikan benar-benar non-extractable. Jika environment
      // mengembalikan extractable key (mis. polyfill custom), tolak agar
      // invariant Property `extractable=false` tidak diam-diam dilanggar.
      if (key.extractable) {
        throw new Error(
          'CryptoKey hasil generate tidak non-extractable; menolak persist.',
        );
      }

      await db.cryptoKey.put({
        id: DEVICE_KEY_ID,
        key,
        createdAt: new Date().toISOString(),
      });
      return key;
    } catch (err) {
      // Reset agar pemanggilan berikutnya bisa retry (mis. quota error
      // sementara). Tanpa reset, semua call subsequent akan menerima error
      // yang sama meskipun root cause sudah hilang.
      inFlight = null;
      throw err;
    }
  })();

  return inFlight;
}

/**
 * Hapus device key dari storage. Hanya dipakai oleh alur "hapus semua data"
 * (Req 11.10) dan oleh test helper. Setelah dipanggil, panggilan
 * `getOrCreateDeviceKey()` berikutnya akan generate kunci baru — sehingga
 * seluruh ciphertext API key lama menjadi tidak dapat didekripsi lagi.
 */
export async function deleteDeviceKey(): Promise<void> {
  await db.cryptoKey.delete(DEVICE_KEY_ID);
  inFlight = null;
}

/**
 * Reset state in-flight memoization. Hanya untuk pemakaian test (mis.
 * setelah `db.delete()` di setup test).
 *
 * @internal
 */
export function __resetDeviceKeyMemoForTests(): void {
  inFlight = null;
}
