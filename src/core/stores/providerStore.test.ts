/**
 * Unit test `providerStore` (task 11.1).
 *
 * Memvalidasi Req 14.1–14.6 dan Req 11.1:
 * - Setter LLM/ASR/TTS mengenkripsi plaintext API key sebelum persist.
 * - State in-memory hanya berisi ciphertext + metadata; `apiKey` plaintext
 *   tidak pernah masuk state.
 * - `removeAll` membersihkan state dan storage.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/storage/db';
import { __resetDeviceKeyMemoForTests } from '@/storage/crypto/deviceKey';
import { decryptApiKey } from '@/storage/repos/providerRepo';
import { useProviderStore } from './providerStore';

async function resetDb(): Promise<void> {
  __resetDeviceKeyMemoForTests();
  await Promise.all([db.providerConfig.clear(), db.cryptoKey.clear()]);
}

function resetStore(): void {
  useProviderStore.setState({
    llm: { primary: null, secondary: null },
    asrCloud: null,
    ttsCloud: null,
    hydrated: false,
    lastError: null,
  });
}

beforeEach(async () => {
  resetStore();
  await resetDb();
});

afterEach(async () => {
  await resetDb();
});

describe('providerStore.setLLM', () => {
  it('mengenkripsi plaintext API key sebelum persist', async () => {
    const plain = 'gsk_super_secret_PLAINTEXT_key';

    const ok = await useProviderStore.getState().setLLM('primary', {
      providerId: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      model: 'llama-3.3-70b-versatile',
      apiKey: plain,
    });
    expect(ok).toBe(true);

    const s = useProviderStore.getState();
    expect(s.llm.primary?.providerId).toBe('groq');
    expect(s.llm.primary?.apiKeyCipher).toBeTruthy();
    expect(s.llm.primary?.ivBase64).toBeTruthy();
    // State tidak pernah berisi plaintext.
    expect((s.llm.primary as unknown as { apiKey?: string }).apiKey).toBeUndefined();
    expect(JSON.stringify(s)).not.toContain(plain);

    // Storage juga tidak menyimpan plaintext.
    const persisted = await db.providerConfig.get('providers');
    expect(JSON.stringify(persisted)).not.toContain(plain);

    // Roundtrip dekripsi mengembalikan plaintext yang sama.
    const round = await decryptApiKey(persisted!.llm!.primary!);
    expect(round.ok && round.value).toBe(plain);
  });

  it('menyimpan slot primary dan secondary independen', async () => {
    await useProviderStore.getState().setLLM('primary', {
      providerId: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      model: 'llama-3.3-70b-versatile',
      apiKey: 'plaintext-primary',
    });
    await useProviderStore.getState().setLLM('secondary', {
      providerId: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-2.0-flash',
      apiKey: 'plaintext-secondary',
    });

    const s = useProviderStore.getState();
    expect(s.llm.primary?.providerId).toBe('groq');
    expect(s.llm.secondary?.providerId).toBe('gemini');
  });
});

describe('providerStore.setASRCloud / setTTSCloud', () => {
  it('mengenkripsi API key ASR cloud', async () => {
    const plain = 'asr-secret';
    const ok = await useProviderStore.getState().setASRCloud({
      providerId: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: plain,
      model: 'whisper-large-v3-turbo',
    });
    expect(ok).toBe(true);

    const s = useProviderStore.getState();
    expect(s.asrCloud?.apiKeyCipher).toBeTruthy();
    expect(JSON.stringify(s.asrCloud)).not.toContain(plain);
  });

  it('mengenkripsi API key TTS cloud', async () => {
    const plain = 'tts-secret';
    const ok = await useProviderStore.getState().setTTSCloud({
      providerId: 'openai_compat',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: plain,
    });
    expect(ok).toBe(true);

    const s = useProviderStore.getState();
    expect(s.ttsCloud?.apiKeyCipher).toBeTruthy();
    expect(JSON.stringify(s.ttsCloud)).not.toContain(plain);
  });
});

describe('providerStore.removeAll', () => {
  it('menghapus state dan storage', async () => {
    await useProviderStore.getState().setLLM('primary', {
      providerId: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      model: 'llama-3.3-70b-versatile',
      apiKey: 'k',
    });

    const ok = await useProviderStore.getState().removeAll();
    expect(ok).toBe(true);

    const s = useProviderStore.getState();
    expect(s.llm.primary).toBeNull();
    expect(s.llm.secondary).toBeNull();

    const persisted = await db.providerConfig.get('providers');
    expect(persisted).toBeUndefined();
  });
});

describe('providerStore.hydrate', () => {
  it('memuat ciphertext yang sudah ada di IndexedDB', async () => {
    await useProviderStore.getState().setLLM('primary', {
      providerId: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      model: 'llama-3.3-70b-versatile',
      apiKey: 'k1',
    });
    resetStore();

    await useProviderStore.getState().hydrate();

    const s = useProviderStore.getState();
    expect(s.hydrated).toBe(true);
    expect(s.llm.primary?.providerId).toBe('groq');
  });
});
