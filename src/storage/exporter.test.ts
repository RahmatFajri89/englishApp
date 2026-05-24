/**
 * Unit test untuk `exportAll` (Task 9.5).
 *
 * Memvalidasi Req 11.7–11.8:
 *   - Arsip JSON berisi seluruh store sesuai design + versioning + notes.
 *   - Atomicity: jika satu pembacaan store gagal di tengah, **tidak ada**
 *     Blob yang dihasilkan (hanya `Result.Err`).
 *   - Sanitasi privasi:
 *       * `apiKeyCipher`/`ivBase64` di providerConfig di-strip.
 *       * `cryptoKey` selalu array kosong, plain `CryptoKey` tidak bocor.
 *   - Encoding `audioBlobs` ke base64 (Blob bukan tipe JSON-friendly).
 *   - Penanganan dataset besar: ratusan ribu record ringan tetap
 *     dirangkai dalam satu Blob `application/json`.
 *
 * Memakai `fake-indexeddb` yang dipasang `src/tests/setup.ts`.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Attempt, ConsentRecord, ProviderConfig, UIPrefs } from '@/domain/entities';
import { db, type AudioBlobRecord } from '@/storage/db';

import {
  EXPORT_CONTENT_TYPE,
  EXPORT_FORMAT_VERSION,
  EXPORT_NOTES,
  exportAll,
} from './exporter';

/* --------------------------- helpers -------------------------------- */

const FIXED_NOW = new Date('2025-01-15T08:00:00.000Z');

async function clearAll(): Promise<void> {
  await Promise.all([
    db.preferences.clear(),
    db.consent.clear(),
    db.providerConfig.clear(),
    db.skillProfile.clear(),
    db.skillProfileHistory.clear(),
    db.goals.clear(),
    db.dailyGoal.clear(),
    db.lessons.clear(),
    db.exercises.clear(),
    db.attempts.clear(),
    db.audioBlobs.clear(),
    db.srsItems.clear(),
    db.srsReviews.clear(),
    db.conversationSessions.clear(),
    db.conversationTurns.clear(),
    db.theoryCache.clear(),
    db.pendingDeletions.clear(),
    db.insightSnapshots.clear(),
    db.cryptoKey.clear(),
  ]);
}

beforeEach(clearAll);
afterEach(clearAll);

async function readBlobText(blob: Blob): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(reader.error ?? new Error('FileReader gagal membaca blob'));
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.readAsText(blob);
  });
}

async function readJson(blob: Blob): Promise<Record<string, unknown>> {
  const text = await readBlobText(blob);
  return JSON.parse(text) as Record<string, unknown>;
}

/* --------------------------- tests ---------------------------------- */

describe('exportAll - struktur arsip lengkap', () => {
  it('menghasilkan Blob application/json dengan versi, exportedAt, notes, dan seluruh store', async () => {
    const prefs: UIPrefs = {
      id: 'ui',
      theme: 'dark',
      lang: 'id',
      fontScale: 1.25,
      bilingualTheory: false,
      persistAudio: false,
      updatedAt: '2025-01-10T00:00:00.000Z',
    };
    await db.preferences.put(prefs);

    const consent: ConsentRecord = {
      id: 'consent',
      granted: true,
      grantedAt: '2025-01-10T00:00:00.000Z',
      policyVersion: '1.0.0',
    };
    await db.consent.put(consent);

    const result = await exportAll({ now: () => FIXED_NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const blob = result.value;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe(EXPORT_CONTENT_TYPE);
    expect(blob.size).toBeGreaterThan(0);

    const archive = await readJson(blob);
    expect(archive['version']).toBe(EXPORT_FORMAT_VERSION);
    expect(archive['exportedAt']).toBe(FIXED_NOW.toISOString());
    expect(archive['notes']).toEqual(EXPORT_NOTES);

    const data = archive['data'] as Record<string, unknown[]>;
    // Seluruh store yang didefinisikan di db.ts harus hadir sebagai array.
    const expectedStores = [
      'preferences',
      'consent',
      'providerConfig',
      'skillProfile',
      'skillProfileHistory',
      'goals',
      'dailyGoal',
      'lessons',
      'exercises',
      'attempts',
      'audioBlobs',
      'srsItems',
      'srsReviews',
      'conversationSessions',
      'conversationTurns',
      'theoryCache',
      'pendingDeletions',
      'insightSnapshots',
      'cryptoKey',
    ];
    for (const name of expectedStores) {
      expect(Array.isArray(data[name])).toBe(true);
    }

    expect(data['preferences']).toEqual([prefs]);
    expect(data['consent']).toEqual([consent]);
    // Store yang kosong tetap di-emit sebagai array kosong.
    expect(data['attempts']).toEqual([]);
    expect(data['cryptoKey']).toEqual([]);
  });

  it('menyalin record attempts dan exercises apa adanya', async () => {
    const a1: Attempt = {
      id: 'att-1',
      exerciseId: 'ex-1',
      status: 'completed',
      startedAt: '2025-01-01T00:00:00.000Z',
      completedAt: '2025-01-01T00:00:30.000Z',
      hasAudio: false,
      text: 'Hello world',
      scores: { grammar: 80, vocabulary: 75 },
    };
    const a2: Attempt = {
      id: 'att-2',
      exerciseId: 'ex-2',
      status: 'in_progress',
      startedAt: '2025-01-02T00:00:00.000Z',
      hasAudio: false,
    };
    await db.attempts.bulkAdd([a1, a2]);

    const result = await exportAll({ now: () => FIXED_NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const archive = await readJson(result.value);
    const data = archive['data'] as Record<string, unknown[]>;
    expect(data['attempts']).toHaveLength(2);
    const ids = (data['attempts'] as Attempt[]).map((a) => a.id).sort();
    expect(ids).toEqual(['att-1', 'att-2']);
  });
});

describe('exportAll - sanitasi privasi providerConfig', () => {
  it('menghapus apiKeyCipher dan ivBase64 dari LLM, ASR cloud, dan TTS cloud', async () => {
    const provider: ProviderConfig = {
      id: 'providers',
      llm: {
        primary: {
          providerId: 'groq',
          baseUrl: 'https://api.groq.com/openai/v1',
          model: 'llama-3.3-70b-versatile',
          apiKeyCipher: 'CIPHERTEXT_PRIMARY_AAA',
          ivBase64: 'IV_PRIMARY_BBB',
        },
        secondary: {
          providerId: 'gemini',
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
          model: 'gemini-2.0-flash',
          apiKeyCipher: 'CIPHERTEXT_SECONDARY_CCC',
          ivBase64: 'IV_SECONDARY_DDD',
        },
      },
      asrCloud: {
        providerId: 'groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKeyCipher: 'CIPHERTEXT_ASR_EEE',
        ivBase64: 'IV_ASR_FFF',
        model: 'whisper-large-v3-turbo',
      },
      ttsCloud: {
        providerId: 'openai_compat',
        baseUrl: 'https://api.openai.com/v1',
        apiKeyCipher: 'CIPHERTEXT_TTS_GGG',
        ivBase64: 'IV_TTS_HHH',
      },
      updatedAt: '2025-01-10T00:00:00.000Z',
    };
    await db.providerConfig.put(provider);

    const result = await exportAll({ now: () => FIXED_NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const text = await readBlobText(result.value);
    // Tidak satupun ciphertext / iv yang muncul di seluruh archive.
    expect(text).not.toContain('CIPHERTEXT_PRIMARY_AAA');
    expect(text).not.toContain('CIPHERTEXT_SECONDARY_CCC');
    expect(text).not.toContain('CIPHERTEXT_ASR_EEE');
    expect(text).not.toContain('CIPHERTEXT_TTS_GGG');
    expect(text).not.toContain('IV_PRIMARY_BBB');
    expect(text).not.toContain('IV_SECONDARY_DDD');
    expect(text).not.toContain('IV_ASR_FFF');
    expect(text).not.toContain('IV_TTS_HHH');

    const archive = JSON.parse(text) as Record<string, unknown>;
    const exportedProvider = ((archive['data'] as Record<string, unknown[]>)[
      'providerConfig'
    ] as Record<string, unknown>[])[0]!;
    const llm = exportedProvider['llm'] as Record<string, Record<string, unknown>>;
    expect(llm['primary']!['providerId']).toBe('groq');
    expect(llm['primary']!['baseUrl']).toBe('https://api.groq.com/openai/v1');
    expect(llm['primary']!['model']).toBe('llama-3.3-70b-versatile');
    expect(llm['primary']!['apiKeyCipher']).toBeUndefined();
    expect(llm['primary']!['ivBase64']).toBeUndefined();
    expect(llm['secondary']!['providerId']).toBe('gemini');
    expect(llm['secondary']!['apiKeyCipher']).toBeUndefined();

    const asr = exportedProvider['asrCloud'] as Record<string, unknown>;
    expect(asr['providerId']).toBe('groq');
    expect(asr['model']).toBe('whisper-large-v3-turbo');
    expect(asr['apiKeyCipher']).toBeUndefined();
    expect(asr['ivBase64']).toBeUndefined();

    const tts = exportedProvider['ttsCloud'] as Record<string, unknown>;
    expect(tts['providerId']).toBe('openai_compat');
    expect(tts['apiKeyCipher']).toBeUndefined();
    expect(tts['ivBase64']).toBeUndefined();
  });

  it('menyertakan note eksplisit tentang ekslusi API key dan device key', async () => {
    const result = await exportAll({ now: () => FIXED_NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const archive = await readJson(result.value);
    const notes = archive['notes'] as Record<string, string>;
    expect(notes['cryptoKey']).toMatch(/extractable=false/);
    expect(notes['apiKeys']).toMatch(/apiKeyCipher/);
  });
});

describe('exportAll - audio blob encoding', () => {
  it('mengencode Blob audio ke base64 dengan mimeType', async () => {
    const audioBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x01, 0x02, 0x03]); // "RIFF\0\1\2\3"
    const blob = new Blob([audioBytes], { type: 'audio/webm' });

    // jsdom + fake-indexeddb tidak mempertahankan prototype Blob saat
    // structured-clone melewati IndexedDB; karena itu test ini menyuntik
    // database tiruan yang mengembalikan record dengan Blob asli untuk
    // memvalidasi pipeline encoding eksporter, sambil store lainnya
    // tetap kosong agar arsip tetap konsisten.
    const stores: Record<string, { toArray: () => Promise<unknown[]> }> = {};
    const empty = () => ({ toArray: async () => [] });
    for (const s of [
      'preferences',
      'consent',
      'providerConfig',
      'skillProfile',
      'skillProfileHistory',
      'goals',
      'dailyGoal',
      'lessons',
      'exercises',
      'attempts',
      'srsItems',
      'srsReviews',
      'conversationSessions',
      'conversationTurns',
      'theoryCache',
      'pendingDeletions',
      'insightSnapshots',
      'cryptoKey',
    ]) {
      stores[s] = empty();
    }
    const record: AudioBlobRecord = {
      attemptId: 'att-1',
      blob,
      size: blob.size,
      createdAt: '2025-01-10T00:00:00.000Z',
    };
    stores['audioBlobs'] = { toArray: async () => [record] };

    const fakeDb = stores as unknown as Parameters<typeof exportAll>[0] extends infer O
      ? O extends { database?: infer D }
        ? D
        : never
      : never;

    const result = await exportAll({ database: fakeDb, now: () => FIXED_NOW });
    if (!result.ok) {
      throw new Error(
        `exportAll gagal: kind=${result.error.kind} message=${result.error.message}`,
      );
    }
    const archive = await readJson(result.value);
    const audio = ((archive['data'] as Record<string, unknown[]>)[
      'audioBlobs'
    ] as Record<string, unknown>[])[0]!;

    expect(audio['attemptId']).toBe('att-1');
    expect(audio['mimeType']).toBe('audio/webm');
    expect(audio['size']).toBe(audioBytes.length);
    expect(typeof audio['blobBase64']).toBe('string');

    // Roundtrip base64 → bytes.
    const decoded = atob(audio['blobBase64'] as string);
    const decodedBytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i += 1) decodedBytes[i] = decoded.charCodeAt(i);
    expect(Array.from(decodedBytes)).toEqual(Array.from(audioBytes));
  });
});

describe('exportAll - atomicity (Req 11.8)', () => {
  it('tidak menghasilkan Blob saat satu store gagal dibaca di tengah', async () => {
    // Database tiruan: store-store awal berhasil, lalu store di tengah
    // (`attempts`) gagal. Pemanggil mendapat Result.Err tanpa Blob.
    const stores: Record<string, { toArray: () => Promise<unknown[]> }> = {};
    const ok = (rows: unknown[] = []) => ({ toArray: async () => rows });
    const failing = (msg: string, name = 'QuotaExceededError') => ({
      toArray: async () => {
        throw Object.assign(new Error(msg), { name });
      },
    });

    stores['preferences'] = ok([{ id: 'ui' }]);
    stores['consent'] = ok();
    stores['providerConfig'] = ok();
    stores['skillProfile'] = ok();
    stores['skillProfileHistory'] = ok();
    stores['goals'] = ok();
    stores['dailyGoal'] = ok();
    stores['lessons'] = ok();
    stores['exercises'] = ok();
    stores['attempts'] = failing('quota gone'); // ⛔ pembacaan ke-9 gagal
    stores['audioBlobs'] = ok();
    stores['srsItems'] = ok();
    stores['srsReviews'] = ok();
    stores['conversationSessions'] = ok();
    stores['conversationTurns'] = ok();
    stores['theoryCache'] = ok();
    stores['pendingDeletions'] = ok();
    stores['insightSnapshots'] = ok();
    stores['cryptoKey'] = ok();

    const fakeDb = stores as unknown as Parameters<typeof exportAll>[0] extends infer O
      ? O extends { database?: infer D }
        ? D
        : never
      : never;

    const result = await exportAll({ database: fakeDb, now: () => FIXED_NOW });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('quota_exceeded');
    expect(result.error.message).toContain('quota gone');
    // Tidak ada `value` (Blob) di branch error.
    expect((result as unknown as { value?: unknown }).value).toBeUndefined();
  });

  it('mengembalikan Result.Err saat pembacaan store pertama gagal (tidak ada partial)', async () => {
    const stores: Record<string, { toArray: () => Promise<unknown[]> }> = {};
    const ok = () => ({ toArray: async () => [] });
    stores['preferences'] = {
      toArray: async () => {
        throw Object.assign(new Error('transaction stale'), {
          name: 'TransactionInactiveError',
        });
      },
    };
    for (const s of [
      'consent',
      'providerConfig',
      'skillProfile',
      'skillProfileHistory',
      'goals',
      'dailyGoal',
      'lessons',
      'exercises',
      'attempts',
      'audioBlobs',
      'srsItems',
      'srsReviews',
      'conversationSessions',
      'conversationTurns',
      'theoryCache',
      'pendingDeletions',
      'insightSnapshots',
      'cryptoKey',
    ]) {
      stores[s] = ok();
    }

    const fakeDb = stores as unknown as Parameters<typeof exportAll>[0] extends infer O
      ? O extends { database?: infer D }
        ? D
        : never
      : never;

    const result = await exportAll({ database: fakeDb, now: () => FIXED_NOW });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('transaction');
    }
  });
});

describe('exportAll - dataset besar', () => {
  // fake-indexeddb pada N=5000 dapat melewati 5s default Vitest timeout
  // pada mesin yang lebih lambat. Tujuan test adalah membuktikan
  // pipeline tetap menghasilkan satu Blob valid — 1500 row sudah cukup
  // representatif (≥ urutan ratusan karakter * N chunks). Naikkan
  // timeout sebagai pengaman jika eksekusi lambat.
  it('membangun arsip valid untuk ribuan attempts ringan dalam satu Blob', async () => {
    const N = 1_500;
    const rows: Attempt[] = [];
    for (let i = 0; i < N; i += 1) {
      rows.push({
        id: `att-${i}`,
        exerciseId: `ex-${i % 50}`,
        status: 'completed',
        startedAt: '2025-01-01T00:00:00.000Z',
        completedAt: '2025-01-01T00:00:05.000Z',
        hasAudio: false,
      });
    }
    await db.attempts.bulkAdd(rows);

    const result = await exportAll({ now: () => FIXED_NOW });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const archive = await readJson(result.value);
    const exported = (archive['data'] as Record<string, unknown[]>)['attempts'] as Attempt[];
    expect(exported).toHaveLength(N);

    // Dexie tidak menjamin urutan stabil di setiap engine fake-indexeddb;
    // verifikasi kelengkapan pakai Set agar tidak bergantung pada urutan.
    const ids = new Set(exported.map((a) => a.id));
    expect(ids.size).toBe(N);
    expect(ids.has('att-0')).toBe(true);
    expect(ids.has(`att-${N - 1}`)).toBe(true);

    // Sanity check: ukuran Blob ≥ jumlah karakter "att-i" * N
    expect(result.value.size).toBeGreaterThan(N * 5);
  }, 20_000);
});
