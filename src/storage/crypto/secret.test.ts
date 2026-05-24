/**
 * Unit test untuk `storage/crypto/secret`.
 *
 * Memvalidasi:
 *  - Roundtrip encrypt/decrypt untuk berbagai bentuk plaintext (ASCII, unicode, kosong).
 *  - IV unik per panggilan; ciphertext berbeda meski plaintext sama.
 *  - Ciphertext tidak mengandung plaintext (smoke test confidentiality).
 *  - Tampering pada ciphertext atau IV → decrypt gagal (auth tag GCM).
 *  - Format base64 valid pada output.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';

import { db } from '@/storage/db';
import {
  __resetDeviceKeyMemoForTests,
  deleteDeviceKey,
} from './deviceKey';
import { decryptString, encryptString } from './secret';

async function resetState(): Promise<void> {
  __resetDeviceKeyMemoForTests();
  await db.cryptoKey.clear();
}

beforeEach(async () => {
  await resetState();
});

afterEach(async () => {
  await resetState();
});

const BASE64_RE = /^[A-Za-z0-9+/]+=*$/;

describe('secret.encryptString / decryptString', () => {
  it('roundtrip plaintext ASCII', async () => {
    const plain = 'sk-test-1234567890ABCDEFghij'; // mirip API key
    const encrypted = await encryptString(plain);

    expect(encrypted.cipher).toMatch(BASE64_RE);
    expect(encrypted.iv).toMatch(BASE64_RE);

    const decrypted = await decryptString(encrypted);
    expect(decrypted).toBe(plain);
  });

  it('roundtrip plaintext unicode dan karakter khusus', async () => {
    const plain = 'kunci-π-😀-řžŕ-中文';
    const encrypted = await encryptString(plain);
    const decrypted = await decryptString(encrypted);
    expect(decrypted).toBe(plain);
  });

  it('mendukung plaintext kosong (edge case)', async () => {
    const encrypted = await encryptString('');
    const decrypted = await decryptString(encrypted);
    expect(decrypted).toBe('');
  });

  it('IV fresh per panggilan: enkripsi sama menghasilkan ciphertext berbeda', async () => {
    const plain = 'sk-deterministic-input';
    const a = await encryptString(plain);
    const b = await encryptString(plain);

    expect(a.iv).not.toBe(b.iv);
    expect(a.cipher).not.toBe(b.cipher);

    expect(await decryptString(a)).toBe(plain);
    expect(await decryptString(b)).toBe(plain);
  });

  it('IV memiliki panjang 12 byte (96-bit, rekomendasi GCM)', async () => {
    const { iv } = await encryptString('plain');
    // base64 12 bytes → 16 char (= ceil(12/3)*4 = 16)
    expect(iv).toHaveLength(16);
  });

  it('ciphertext tidak memuat plaintext literal', async () => {
    const plain = 'SUPER_SECRET_API_KEY_ABCD1234';
    const { cipher } = await encryptString(plain);
    // Decode base64 -> bytes -> latin1 string supaya pencarian substring valid.
    const raw = atob(cipher);
    expect(raw).not.toContain(plain);
  });

  it('decrypt gagal ketika ciphertext di-tamper (auth tag GCM)', async () => {
    const encrypted = await encryptString('sk-tamper-target');
    const flippedBytes = atob(encrypted.cipher).split('');
    // Flip 1 byte di tengah → autentikasi GCM harus gagal.
    const mid = Math.floor(flippedBytes.length / 2);
    const code = flippedBytes[mid].charCodeAt(0) ^ 0x01;
    flippedBytes[mid] = String.fromCharCode(code);
    const tamperedCipher = btoa(flippedBytes.join(''));

    await expect(
      decryptString({ cipher: tamperedCipher, iv: encrypted.iv }),
    ).rejects.toBeDefined();
  });

  it('decrypt gagal ketika IV diganti (tag mismatch)', async () => {
    const encrypted = await encryptString('sk-iv-mismatch');
    const otherIv = (await encryptString('lain')).iv;
    expect(otherIv).not.toBe(encrypted.iv);

    await expect(
      decryptString({ cipher: encrypted.cipher, iv: otherIv }),
    ).rejects.toBeDefined();
  });

  it('decrypt gagal ketika device key telah diganti (rotasi)', async () => {
    const encrypted = await encryptString('sk-key-rotation');
    await deleteDeviceKey(); // panggilan encrypt berikutnya akan generate kunci baru
    await expect(decryptString(encrypted)).rejects.toBeDefined();
  });

  it('roundtrip property-based untuk plaintext acak', async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 256 }), async (s) => {
        const enc = await encryptString(s);
        const dec = await decryptString(enc);
        return dec === s;
      }),
      { numRuns: 25 },
    );
  });
});
