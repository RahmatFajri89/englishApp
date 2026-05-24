/**
 * Unit test untuk `storage/crypto/deviceKey`.
 *
 * Memvalidasi:
 *  - Bootstrap pertama kali menulis ke IndexedDB satu kali.
 *  - Pemanggilan berikutnya idempotent dan mengembalikan kunci yang sama.
 *  - Pemanggilan konkuren tidak menghasilkan dua kunci berbeda.
 *  - `extractable=false` (sehingga tidak dapat di-export).
 *  - Hapus + re-create menghasilkan kunci baru yang berbeda.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/storage/db';
import {
  __resetDeviceKeyMemoForTests,
  deleteDeviceKey,
  getOrCreateDeviceKey,
} from './deviceKey';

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

describe('deviceKey.getOrCreateDeviceKey', () => {
  it('membuat CryptoKey AES-GCM 256 non-extractable saat first launch', async () => {
    const key = await getOrCreateDeviceKey();

    expect(key).toBeDefined();
    expect(key.type).toBe('secret');
    expect(key.extractable).toBe(false);
    // Algorithm dapat dilaporkan sebagai object di browser; di Node webcrypto
    // bentuknya `{ name: 'AES-GCM', length: 256 }`. Kita uji dua field utama.
    const algo = key.algorithm as { name?: string; length?: number };
    expect(algo.name).toBe('AES-GCM');
    expect(algo.length).toBe(256);
    expect(key.usages).toEqual(expect.arrayContaining(['encrypt', 'decrypt']));
  });

  it('mempersist kunci ke store cryptoKey dengan id "device"', async () => {
    await getOrCreateDeviceKey();

    const record = await db.cryptoKey.get('device');
    expect(record).toBeDefined();
    expect(record?.id).toBe('device');
    expect(record?.key).toBeDefined();
    expect(typeof record?.createdAt).toBe('string');
  });

  it('idempotent: panggilan kedua memuat kunci yang sama dari IndexedDB tanpa generate ulang', async () => {
    await getOrCreateDeviceKey();

    // Reset memoization agar branch "load dari IDB" yang dieksekusi.
    __resetDeviceKeyMemoForTests();
    const second = await getOrCreateDeviceKey();

    // Tetap satu record di store (tidak ada generate kedua).
    const records = await db.cryptoKey.toArray();
    expect(records).toHaveLength(1);

    // Properti fungsional: kunci hasil reload masih AES-GCM 256 non-extractable
    // dan dapat melakukan encrypt/decrypt roundtrip secara konsisten.
    expect(second.extractable).toBe(false);
    const algo = second.algorithm as { name?: string; length?: number };
    expect(algo.name).toBe('AES-GCM');
    expect(algo.length).toBe(256);

    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new TextEncoder().encode('roundtrip');
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      second,
      data,
    );
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      second,
      cipher,
    );
    expect(new TextDecoder().decode(plain)).toBe('roundtrip');
  });

  it('panggilan konkuren menghasilkan satu kunci tunggal', async () => {
    const [a, b, c] = await Promise.all([
      getOrCreateDeviceKey(),
      getOrCreateDeviceKey(),
      getOrCreateDeviceKey(),
    ]);

    expect(a).toBe(b);
    expect(b).toBe(c);

    const records = await db.cryptoKey.toArray();
    expect(records).toHaveLength(1);
  });

  it('kunci tidak dapat di-export (extractable=false enforced)', async () => {
    const key = await getOrCreateDeviceKey();
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toBeDefined();
  });
});

describe('deviceKey.deleteDeviceKey', () => {
  it('menghapus record dan menggenerate kunci baru pada panggilan berikutnya', async () => {
    // Encrypt sesuatu dengan kunci asli untuk membuktikan kunci baru
    // berbeda secara material (auth tag GCM tidak akan match).
    const originalKey = await getOrCreateDeviceKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipherBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      originalKey,
      new TextEncoder().encode('canary'),
    );

    await deleteDeviceKey();
    const after = await db.cryptoKey.get('device');
    expect(after).toBeUndefined();

    const fresh = await getOrCreateDeviceKey();
    // Decrypt dengan kunci baru harus gagal — bukti kunci material berbeda.
    await expect(
      crypto.subtle.decrypt({ name: 'AES-GCM', iv }, fresh, cipherBuf),
    ).rejects.toBeDefined();
  });

  it('idempotent ketika record sudah tidak ada', async () => {
    await deleteDeviceKey();
    await expect(deleteDeviceKey()).resolves.toBeUndefined();
  });
});
