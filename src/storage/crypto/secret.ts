/**
 * Helper enkripsi/dekripsi string pendek (mis. API key Learner) memakai
 * `CryptoKey` device dari `deviceKey.ts`.
 *
 * Sumber kebenaran: design.md > Privacy and Data Lifecycle > 4.
 * Encryption-at-Rest untuk API Key. Memenuhi Req 11.1 dan Req 14.2.
 *
 * Output `encryptString`:
 * - `cipher`: ciphertext base64 (termasuk auth tag AES-GCM 16 byte di akhir,
 *   sesuai semantik WebCrypto).
 * - `iv`: 12-byte nonce base64 yang fresh untuk setiap pemanggilan
 *   (`crypto.getRandomValues`). Tidak boleh digunakan ulang dengan kunci
 *   yang sama; generate baru per panggilan.
 *
 * `decryptString({cipher, iv})` memvalidasi tag GCM secara implisit melalui
 * SubtleCrypto: tampering apapun terhadap `cipher` menghasilkan exception.
 */

import { getOrCreateDeviceKey } from './deviceKey';

/** Panjang nonce GCM 96-bit (rekomendasi NIST SP 800-38D). */
const IV_BYTE_LENGTH = 12;

export interface EncryptedSecret {
  /** Ciphertext base64. */
  cipher: string;
  /** Nonce 96-bit base64. */
  iv: string;
}

function getCryptoGlobal(): Crypto {
  const c = globalThis.crypto;
  if (!c?.subtle || typeof c.getRandomValues !== 'function') {
    throw new Error(
      'WebCrypto tidak tersedia di environment ini; tidak dapat ' +
        'mengenkripsi/mendekripsi rahasia.',
    );
  }
  return c;
}

function bytesToBase64(bytes: Uint8Array): string {
  // Konversi via String.fromCharCode aman untuk Uint8Array berukuran kecil
  // (≤ beberapa KB) yang menjadi use-case API key.
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  // `btoa` tersedia di browser dan di Node 18+ via global.
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/**
 * Enkripsi string plaintext menjadi `{cipher, iv}` base64.
 * Plaintext dibungkus UTF-8 sebelum dienkripsi.
 *
 * @throws Error bila WebCrypto tidak tersedia atau device key gagal di-bootstrap.
 */
export async function encryptString(plain: string): Promise<EncryptedSecret> {
  const c = getCryptoGlobal();
  const key = await getOrCreateDeviceKey();

  const iv = c.getRandomValues(new Uint8Array(IV_BYTE_LENGTH));
  const data = new TextEncoder().encode(plain);

  const cipherBuf = await c.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);

  return {
    cipher: bytesToBase64(new Uint8Array(cipherBuf)),
    iv: bytesToBase64(iv),
  };
}

/**
 * Dekripsi pasangan `{cipher, iv}` base64 menjadi plaintext string. Validasi
 * tag GCM dilakukan oleh SubtleCrypto — tampering / kunci salah menghasilkan
 * `OperationError`.
 *
 * @throws Error bila WebCrypto tidak tersedia, device key tidak ada, atau
 *         autentikasi GCM gagal.
 */
export async function decryptString(input: EncryptedSecret): Promise<string> {
  const c = getCryptoGlobal();
  const key = await getOrCreateDeviceKey();

  const iv = base64ToBytes(input.iv);
  const cipher = base64ToBytes(input.cipher);

  const plainBuf = await c.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    cipher,
  );

  return new TextDecoder().decode(plainBuf);
}
