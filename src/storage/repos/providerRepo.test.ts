/**
 * Unit test untuk wrapper `providerRepo.*Plaintext` (task 9.3).
 *
 * Memvalidasi Req 14.2 / Req 11.1: plaintext API key tidak pernah ditulis ke
 * IndexedDB; yang tersimpan hanyalah `apiKeyCipher` + `ivBase64`. Roundtrip
 * via `decryptApiKey` mengembalikan plaintext yang sama.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/storage/db';
import {
  __resetDeviceKeyMemoForTests,
} from '@/storage/crypto/deviceKey';
import {
  decryptApiKey,
  get,
  removeAll,
  setASRCloudPlaintext,
  setLLMPlaintext,
  setTTSCloudPlaintext,
} from './providerRepo';

async function resetState(): Promise<void> {
  __resetDeviceKeyMemoForTests();
  await db.cryptoKey.clear();
  await db.providerConfig.clear();
}

beforeEach(async () => {
  await resetState();
});

afterEach(async () => {
  await resetState();
});

describe('providerRepo.setLLMPlaintext', () => {
  it('mengenkripsi plaintext API key sebelum tulis ke IndexedDB', async () => {
    const plainKey = 'gsk_test_PLAINTEXT_must_not_appear_in_storage';

    const result = await setLLMPlaintext('primary', {
      providerId: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      model: 'llama-3.3-70b-versatile',
      apiKey: plainKey,
    });

    expect(result.ok).toBe(true);

    const raw = await db.providerConfig.get('providers');
    expect(raw).toBeDefined();
    const llmEntry = raw?.llm?.primary;
    expect(llmEntry).toBeDefined();
    expect(llmEntry?.apiKeyCipher).toBeDefined();
    expect(llmEntry?.ivBase64).toBeDefined();

    // Tidak ada field "apiKey" plaintext yang bocor ke storage.
    expect((llmEntry as unknown as { apiKey?: string }).apiKey).toBeUndefined();

    // Ciphertext bukan kebetulan sama dengan plaintext, dan plaintext tidak
    // muncul di seluruh JSON serialization record.
    expect(llmEntry?.apiKeyCipher).not.toBe(plainKey);
    expect(JSON.stringify(raw)).not.toContain(plainKey);
  });

  it('roundtrip via decryptApiKey mengembalikan plaintext yang sama', async () => {
    const plainKey = 'sk-secondary-ABC123';

    await setLLMPlaintext('secondary', {
      providerId: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-2.0-flash',
      apiKey: plainKey,
    });

    const snapshot = await get();
    expect(snapshot.ok).toBe(true);
    if (!snapshot.ok || !snapshot.value?.llm?.secondary) {
      throw new Error('expected secondary entry to exist');
    }
    const decrypted = await decryptApiKey(snapshot.value.llm.secondary);
    expect(decrypted.ok).toBe(true);
    if (decrypted.ok) {
      expect(decrypted.value).toBe(plainKey);
    }
  });

  it('menyimpan slot primary dan secondary secara independen', async () => {
    await setLLMPlaintext('primary', {
      providerId: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      model: 'llama-3.3-70b-versatile',
      apiKey: 'gsk-primary-key',
    });
    await setLLMPlaintext('secondary', {
      providerId: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-2.0-flash',
      apiKey: 'gemini-secondary-key',
    });

    const snapshot = await get();
    expect(snapshot.ok).toBe(true);
    if (!snapshot.ok) return;
    expect(snapshot.value?.llm?.primary?.providerId).toBe('groq');
    expect(snapshot.value?.llm?.secondary?.providerId).toBe('gemini');

    const p = await decryptApiKey(snapshot.value!.llm!.primary!);
    const s = await decryptApiKey(snapshot.value!.llm!.secondary!);
    expect(p.ok && p.value).toBe('gsk-primary-key');
    expect(s.ok && s.value).toBe('gemini-secondary-key');
  });
});

describe('providerRepo.setASRCloudPlaintext / setTTSCloudPlaintext', () => {
  it('mengenkripsi API key ASR cloud', async () => {
    const plainKey = 'sk-asr-cloud-key';
    const res = await setASRCloudPlaintext({
      providerId: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: plainKey,
      model: 'whisper-large-v3-turbo',
    });
    expect(res.ok).toBe(true);

    const raw = await db.providerConfig.get('providers');
    expect(raw?.asrCloud?.apiKeyCipher).toBeDefined();
    expect(raw?.asrCloud?.ivBase64).toBeDefined();
    expect(JSON.stringify(raw)).not.toContain(plainKey);

    const decrypted = await decryptApiKey(raw!.asrCloud!);
    expect(decrypted.ok && decrypted.value).toBe(plainKey);
  });

  it('mengenkripsi API key TTS cloud', async () => {
    const plainKey = 'tts-cloud-secret-XYZ';
    const res = await setTTSCloudPlaintext({
      providerId: 'openai_compat',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: plainKey,
    });
    expect(res.ok).toBe(true);

    const raw = await db.providerConfig.get('providers');
    expect(raw?.ttsCloud?.apiKeyCipher).toBeDefined();
    expect(JSON.stringify(raw)).not.toContain(plainKey);
  });
});

describe('providerRepo.removeAll integrasi dengan setLLMPlaintext', () => {
  it('menghapus seluruh konfigurasi termasuk ciphertext', async () => {
    await setLLMPlaintext('primary', {
      providerId: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      model: 'llama-3.3-70b-versatile',
      apiKey: 'gsk-key',
    });

    const removed = await removeAll();
    expect(removed.ok).toBe(true);

    const after = await get();
    expect(after.ok).toBe(true);
    if (after.ok) {
      expect(after.value).toBeUndefined();
    }
  });
});
