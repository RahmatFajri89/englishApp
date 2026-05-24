/**
 * Repositori konfigurasi penyedia AI (singleton `id: 'providers'`).
 *
 * Memenuhi Req 14.1–14.6 dan Req 11.1. API key Learner **tidak pernah**
 * disimpan dalam bentuk plaintext: pemanggil bertanggung jawab
 * mengenkripsi sebelum memanggil `setLLM`/`setASRCloud`/`setTTSCloud`.
 *
 * Slot LLM mendukung dua entri: `'primary'` (default Groq) dan
 * `'secondary'` (default Gemini) sesuai design.md > 4.6 multi-provider.
 */

import { db } from '@/storage/db';
import { wrap, type Result, type StorageError } from '@/storage/types';
import type { LLMProviderEntry, ProviderConfig } from '@/domain/entities';
import { encryptString, decryptString } from '@/storage/crypto/secret';

const ID = 'providers' as const;

export type LLMSlot = 'primary' | 'secondary';

export type ASRCloudConfigInput = NonNullable<ProviderConfig['asrCloud']>;
export type TTSCloudConfigInput = NonNullable<ProviderConfig['ttsCloud']>;

/**
 * Field plaintext untuk wrapper `*Plaintext` yang mengenkripsi API key
 * sebelum delegasi ke setter ciphertext. `apiKey` tidak pernah disentuh
 * oleh layer storage di luar fungsi-fungsi ini.
 */
export type LLMPlaintextInput = Omit<LLMProviderEntry, 'apiKeyCipher' | 'ivBase64'> & {
  apiKey: string;
};
export type ASRCloudPlaintextInput = Omit<ASRCloudConfigInput, 'apiKeyCipher' | 'ivBase64'> & {
  apiKey: string;
};
export type TTSCloudPlaintextInput = Omit<TTSCloudConfigInput, 'apiKeyCipher' | 'ivBase64'> & {
  apiKey: string;
};

function emptyConfig(): ProviderConfig {
  return { id: ID, updatedAt: new Date().toISOString() };
}

/** Snapshot konfigurasi penyedia, atau `undefined` jika belum pernah disimpan. */
export function get(): Promise<Result<ProviderConfig | undefined, StorageError>> {
  return wrap(() => db.providerConfig.get(ID));
}

/**
 * Set konfigurasi LLM untuk slot tertentu (`'primary'` atau `'secondary'`).
 *
 * `entry.apiKeyCipher` dan `entry.ivBase64` diasumsikan sudah dihasilkan
 * oleh `storage/crypto/secret` (task 9.3). Repo tidak mendekripsi.
 */
export function setLLM(
  slot: LLMSlot,
  entry: LLMProviderEntry,
): Promise<Result<ProviderConfig, StorageError>> {
  return wrap(async () => {
    const existing = (await db.providerConfig.get(ID)) ?? emptyConfig();
    const next: ProviderConfig = {
      ...existing,
      id: ID,
      llm: { ...(existing.llm ?? {}), [slot]: entry },
      updatedAt: new Date().toISOString(),
    };
    await db.providerConfig.put(next);
    return next;
  });
}

/** Set konfigurasi ASR cloud (default: Groq Whisper). */
export function setASRCloud(
  entry: ASRCloudConfigInput,
): Promise<Result<ProviderConfig, StorageError>> {
  return wrap(async () => {
    const existing = (await db.providerConfig.get(ID)) ?? emptyConfig();
    const next: ProviderConfig = {
      ...existing,
      id: ID,
      asrCloud: entry,
      updatedAt: new Date().toISOString(),
    };
    await db.providerConfig.put(next);
    return next;
  });
}

/** Set konfigurasi TTS cloud (opsional). */
export function setTTSCloud(
  entry: TTSCloudConfigInput,
): Promise<Result<ProviderConfig, StorageError>> {
  return wrap(async () => {
    const existing = (await db.providerConfig.get(ID)) ?? emptyConfig();
    const next: ProviderConfig = {
      ...existing,
      id: ID,
      ttsCloud: entry,
      updatedAt: new Date().toISOString(),
    };
    await db.providerConfig.put(next);
    return next;
  });
}

/**
 * Hapus seluruh konfigurasi penyedia AI (Req 11.10 — bagian dari "hapus
 * semua data" Learner). Idempotent: aman dipanggil ketika record tidak ada.
 */
export function removeAll(): Promise<Result<void, StorageError>> {
  return wrap(async () => {
    await db.providerConfig.delete(ID);
  });
}

/* ------------------------------------------------------------------ */
/* Plaintext convenience wrappers (task 9.3)                           */
/*                                                                      */
/* Pemanggil yang ingin menyimpan API key dari form UI memakai wrapper   */
/* ini agar enkripsi WebCrypto AES-GCM otomatis terjadi sebelum tulis.   */
/* Plaintext API key tidak pernah dipersist (Req 14.2). Kunci enkripsi   */
/* di-bootstrap on-demand oleh `storage/crypto/deviceKey`.               */
/* ------------------------------------------------------------------ */

/**
 * Set konfigurasi LLM dari plaintext API key. Mengenkripsi `apiKey`
 * dengan device key sebelum memanggil {@link setLLM}.
 */
export async function setLLMPlaintext(
  slot: LLMSlot,
  input: LLMPlaintextInput,
): Promise<Result<ProviderConfig, StorageError>> {
  const { apiKey, ...rest } = input;
  let cipher: string;
  let iv: string;
  try {
    const encrypted = await encryptString(apiKey);
    cipher = encrypted.cipher;
    iv = encrypted.iv;
  } catch (err) {
    return {
      ok: false,
      error: {
        kind: 'unknown',
        message: err instanceof Error ? err.message : String(err),
        cause: err,
      },
    };
  }
  return setLLM(slot, { ...rest, apiKeyCipher: cipher, ivBase64: iv });
}

/**
 * Set konfigurasi ASR cloud dari plaintext API key.
 */
export async function setASRCloudPlaintext(
  input: ASRCloudPlaintextInput,
): Promise<Result<ProviderConfig, StorageError>> {
  const { apiKey, ...rest } = input;
  let cipher: string;
  let iv: string;
  try {
    const encrypted = await encryptString(apiKey);
    cipher = encrypted.cipher;
    iv = encrypted.iv;
  } catch (err) {
    return {
      ok: false,
      error: {
        kind: 'unknown',
        message: err instanceof Error ? err.message : String(err),
        cause: err,
      },
    };
  }
  return setASRCloud({ ...rest, apiKeyCipher: cipher, ivBase64: iv });
}

/**
 * Set konfigurasi TTS cloud dari plaintext API key.
 */
export async function setTTSCloudPlaintext(
  input: TTSCloudPlaintextInput,
): Promise<Result<ProviderConfig, StorageError>> {
  const { apiKey, ...rest } = input;
  let cipher: string;
  let iv: string;
  try {
    const encrypted = await encryptString(apiKey);
    cipher = encrypted.cipher;
    iv = encrypted.iv;
  } catch (err) {
    return {
      ok: false,
      error: {
        kind: 'unknown',
        message: err instanceof Error ? err.message : String(err),
        cause: err,
      },
    };
  }
  return setTTSCloud({ ...rest, apiKeyCipher: cipher, ivBase64: iv });
}

/**
 * Dekripsi `apiKeyCipher`/`ivBase64` pada satu entri provider menjadi
 * plaintext API key untuk dipakai header `Authorization` runtime. Hasil
 * dekripsi **tidak** disimpan kembali ke storage — pemanggil
 * (`ai/orchestrator`, adapters) wajib membuangnya setelah satu request.
 */
export async function decryptApiKey(entry: {
  apiKeyCipher: string;
  ivBase64: string;
}): Promise<Result<string, StorageError>> {
  try {
    const plain = await decryptString({
      cipher: entry.apiKeyCipher,
      iv: entry.ivBase64,
    });
    return { ok: true, value: plain };
  } catch (err) {
    return {
      ok: false,
      error: {
        kind: 'corrupted',
        message:
          err instanceof Error
            ? `Gagal mendekripsi API key: ${err.message}`
            : 'Gagal mendekripsi API key',
        cause: err,
      },
    };
  }
}
