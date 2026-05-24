/**
 * Exporter arsip JSON lengkap (Task 9.5).
 *
 * Memenuhi Req 11.7–11.8 dan design.md > Privacy and Data Lifecycle >
 * 5. Export & Hapus.
 *
 * Kontrak utama:
 *   - `exportAll()` membaca seluruh object stores Dexie satu per satu,
 *     menyusun JSON archive di memori, dan **hanya** mengembalikan Blob
 *     final ketika seluruh pembacaan sukses (atomic).
 *   - Jika ada satu pembacaan store yang gagal di tengah jalan, tidak ada
 *     Blob parsial yang dihasilkan; pemanggil mendapatkan
 *     `Result.Err(StorageError)` dan UI dapat menampilkan pesan kesalahan
 *     dalam Bahasa Indonesia (Req 11.8) tanpa file diunduh.
 *   - Blob memakai `type: 'application/json'` dengan UTF-8 encoding.
 *
 * Catatan privasi (penting untuk dipahami pengguna sebelum men-import):
 *   1. `cryptoKey` di store tidak ikut ter-export karena `CryptoKey`
 *      AES-GCM 256 di-bootstrap dengan `extractable: false`
 *      (lihat `storage/crypto/deviceKey`). Kunci ini terikat origin +
 *      user agent perangkat saat ini, dan WebCrypto **tidak dapat**
 *      mengekspor material kunci-nya.
 *   2. Sebagai konsekuensi (1), `apiKeyCipher` + `ivBase64` pada
 *      `providerConfig` **sengaja diekslusi** dari output. Walaupun
 *      ciphertext dapat di-serialize, ia takkan dapat didekripsi pada
 *      perangkat lain karena tidak ada akses ke device key. Field
 *      lain pada provider (mis. `providerId`, `baseUrl`, `model`) tetap
 *      di-export agar konfigurasi penyedia dapat dikenali ulang;
 *      Learner harus memasukkan kembali API key plaintext setelah
 *      mengimpor arsip (Req 14.2).
 *   Catatan ini juga ditulis di field `notes` arsip agar siapa pun yang
 *   membaca file mengetahui keterbatasan tersebut.
 *
 * Streaming semantics:
 *   Implementasi memakai pendekatan "memory stream JSON": membangun
 *   string JSON satu store demi satu store ke dalam array potongan
 *   (chunks), kemudian baru `new Blob(chunks)` setelah seluruh proses
 *   sukses. Ini memenuhi spesifikasi design.md ("ditulis ke memory
 *   stream JSON") sekaligus menjamin atomicity: error pada langkah
 *   tengah membuat array dibuang oleh garbage collector tanpa pernah
 *   menghasilkan Blob.
 */

import { db, type EnglearnDB } from '@/storage/db';
import {
  classifyError,
  Err,
  Ok,
  type Result,
  type StorageError,
} from '@/storage/types';

/** Versi format archive saat ini. Bertambah saat ada breaking change schema. */
export const EXPORT_FORMAT_VERSION = 1 as const;

/** Konten-tipe Blob hasil ekspor (sesuai Req 11.7 — arsip JSON). */
export const EXPORT_CONTENT_TYPE = 'application/json' as const;

/**
 * Catatan eksplisit yang ditulis di field `notes` arsip. Memberi tahu
 * pengguna mengapa kunci kripto dan ciphertext API key tidak ikut
 * ter-export, sehingga ekspektasi soal portability tetap akurat.
 */
export const EXPORT_NOTES = {
  cryptoKey:
    'Device key AES-GCM 256 dibuat dengan extractable=false. Material kunci tidak dapat di-export oleh WebCrypto, sehingga store cryptoKey diisi array kosong dan kunci tidak akan ada di arsip ini.',
  apiKeys:
    'Field apiKeyCipher/ivBase64 pada providerConfig sengaja diekslusi karena tanpa device key (lihat catatan cryptoKey) ciphertext tidak dapat didekripsi pada perangkat lain. Setelah mengimpor arsip, Learner perlu memasukkan kembali API key plaintext lewat Pengaturan.',
} as const;

/* ------------------------------------------------------------------ */
/* Internal types                                                      */
/* ------------------------------------------------------------------ */

/**
 * Daftar store yang ikut diekspor, dalam urutan deterministik. Urutan
 * sengaja stabil agar diff antar arsip mudah dibaca dan tes snapshot
 * predictable.
 *
 * Tipe `keyof EnglearnDB` hanya berfungsi sebagai dokumentasi runtime;
 * pemanggilan `database[storeName]` di-cast karena Dexie mengetik
 * setiap Table dengan generic berbeda.
 */
const EXPORT_STORE_ORDER = [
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
] as const;

type ExportStoreName = (typeof EXPORT_STORE_ORDER)[number];

/**
 * Header arsip yang ditulis di awal Blob. Dipisahkan agar implementasi
 * tetap "streaming-friendly" (tidak membangun objek root tunggal dalam
 * memori sebelum di-serialize).
 */
interface ExportHeader {
  version: typeof EXPORT_FORMAT_VERSION;
  exportedAt: string;
  notes: typeof EXPORT_NOTES;
}

/** Opsi internal untuk testability (injeksi `database` saat unit test). */
export interface ExportAllOptions {
  /** Override database singleton (default: `db`). */
  database?: EnglearnDB;
  /** Override timestamp `exportedAt` (default: `new Date().toISOString()`). */
  now?: () => Date;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/**
 * Baca seluruh isi `Blob` ke `Uint8Array`. Memakai `FileReader` agar
 * bekerja konsisten di Node/jsdom (test environment) maupun browser:
 * sejumlah engine non-browser belum mengimplementasikan
 * `Blob.arrayBuffer()` walaupun `FileReader` sudah ada.
 */
function readBlobAsBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(reader.error ?? new Error('FileReader gagal membaca blob'));
    reader.onload = () => {
      const result = reader.result as ArrayBuffer | null;
      resolve(new Uint8Array(result ?? new ArrayBuffer(0)));
    };
    reader.readAsArrayBuffer(blob);
  });
}

/**
 * Encode `Blob` ke base64 (ASCII-safe, JSON-serializable). Memproses
 * dalam chunk 32 KiB agar `String.fromCharCode(...)` tidak meledakkan
 * stack pada blob besar (limit V8 ≈ 65k argumen).
 *
 * Return string base64 padded standar, tanpa prefix `data:`.
 */
async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = await readBlobAsBytes(blob);
  const chunkSize = 0x8000; // 32 KiB
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    // `Array.from` agar sesuai signature `apply` (ReadonlyArray<number>).
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

/** Hapus field ciphertext API key dari satu LLM provider entry. */
function stripLLMEntry<T extends { apiKeyCipher?: string; ivBase64?: string }>(
  entry: T,
): Omit<T, 'apiKeyCipher' | 'ivBase64'> {
  // Discard via destructuring — eslint dimatikan untuk pola "drop fields".
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { apiKeyCipher, ivBase64, ...rest } = entry;
  return rest;
}

/**
 * Bersihkan `providerConfig` untuk dimasukkan ke arsip:
 *   - Hapus `apiKeyCipher` / `ivBase64` di entri LLM (primary & secondary),
 *     ASR cloud, dan TTS cloud.
 *   - Pertahankan `providerId`, `baseUrl`, `model` agar pengguna mengenali
 *     konfigurasi setelah impor.
 */
function sanitizeProviderConfig(record: unknown): unknown {
  if (!record || typeof record !== 'object') return record;
  const r = record as Record<string, unknown>;
  const out: Record<string, unknown> = { ...r };

  const llm = r['llm'] as
    | { primary?: Record<string, unknown>; secondary?: Record<string, unknown> }
    | undefined;
  if (llm && typeof llm === 'object') {
    const sanitizedLlm: Record<string, unknown> = {};
    if (llm.primary) sanitizedLlm['primary'] = stripLLMEntry(llm.primary);
    if (llm.secondary) sanitizedLlm['secondary'] = stripLLMEntry(llm.secondary);
    out['llm'] = sanitizedLlm;
  }
  if (r['asrCloud'] && typeof r['asrCloud'] === 'object') {
    out['asrCloud'] = stripLLMEntry(r['asrCloud'] as Record<string, unknown>);
  }
  if (r['ttsCloud'] && typeof r['ttsCloud'] === 'object') {
    out['ttsCloud'] = stripLLMEntry(r['ttsCloud'] as Record<string, unknown>);
  }
  return out;
}

/**
 * Transform satu record sebelum di-serialize, sesuai store-spesifik:
 *   - `audioBlobs`     : Blob → base64.
 *   - `providerConfig` : strip ciphertext API key.
 *   - `cryptoKey`      : tidak pernah di-emit (lihat `readStoreRecords`).
 */
async function transformRecord(
  store: ExportStoreName,
  record: unknown,
): Promise<unknown> {
  if (store === 'audioBlobs' && record && typeof record === 'object') {
    const r = record as { attemptId: string; blob: Blob; size: number; createdAt: string };
    const base64 = await blobToBase64(r.blob);
    return {
      attemptId: r.attemptId,
      size: r.size,
      createdAt: r.createdAt,
      mimeType: r.blob.type || 'application/octet-stream',
      blobBase64: base64,
    };
  }
  if (store === 'providerConfig') {
    return sanitizeProviderConfig(record);
  }
  return record;
}

/**
 * Baca seluruh record store yang diberikan dan kembalikan sebagai array.
 *
 * Untuk `cryptoKey`: selalu kembalikan array kosong tanpa mengakses
 * tabel; `CryptoKey` tidak dapat diserialisasi ke JSON dan tidak boleh
 * di-export (lihat catatan privasi di kepala file).
 */
async function readStoreRecords(
  database: EnglearnDB,
  store: ExportStoreName,
): Promise<unknown[]> {
  if (store === 'cryptoKey') return [];
  // Cast aman karena `EXPORT_STORE_ORDER` hanya berisi nama store milik
  // `EnglearnDB` dan setiap store mengekspor `toArray()`.
  const table = (database as unknown as Record<string, { toArray: () => Promise<unknown[]> }>)[
    store
  ];
  return await table.toArray();
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Export seluruh data Learner ke satu Blob arsip JSON.
 *
 * Format payload (versi 1):
 * ```
 * {
 *   "version": 1,
 *   "exportedAt": "<ISO>",
 *   "notes": { "cryptoKey": "...", "apiKeys": "..." },
 *   "data": {
 *     "preferences":          [...],
 *     "consent":              [...],
 *     "providerConfig":       [...],   // ciphertext API key di-strip
 *     "skillProfile":         [...],
 *     "skillProfileHistory":  [...],
 *     "goals":                [...],
 *     "dailyGoal":            [...],
 *     "lessons":              [...],
 *     "exercises":            [...],
 *     "attempts":             [...],
 *     "audioBlobs":           [...],   // blob → base64 (mimeType disertakan)
 *     "srsItems":             [...],
 *     "srsReviews":           [...],
 *     "conversationSessions": [...],
 *     "conversationTurns":    [...],
 *     "theoryCache":          [...],
 *     "pendingDeletions":     [...],
 *     "insightSnapshots":     [...],
 *     "cryptoKey":            []       // sengaja kosong; lihat notes.cryptoKey
 *   }
 * }
 * ```
 *
 * Atomicity: Blob hanya dibangun setelah seluruh `toArray()` sukses dan
 * seluruh transform record selesai. Error apa pun (Dexie / encoding)
 * mengembalikan `Result.Err` dan **tidak** menghasilkan Blob parsial.
 */
export async function exportAll(
  opts: ExportAllOptions = {},
): Promise<Result<Blob, StorageError>> {
  const database = opts.database ?? db;
  const now = opts.now ?? (() => new Date());

  // Akumulasi potongan JSON selama proses berlangsung. Hanya jika
  // seluruh proses sukses, potongan ini di-bungkus menjadi Blob.
  const chunks: string[] = [];

  try {
    const header: ExportHeader = {
      version: EXPORT_FORMAT_VERSION,
      exportedAt: now().toISOString(),
      notes: EXPORT_NOTES,
    };

    chunks.push('{');
    chunks.push(`"version":${JSON.stringify(header.version)},`);
    chunks.push(`"exportedAt":${JSON.stringify(header.exportedAt)},`);
    chunks.push(`"notes":${JSON.stringify(header.notes)},`);
    chunks.push('"data":{');

    for (let i = 0; i < EXPORT_STORE_ORDER.length; i += 1) {
      const store = EXPORT_STORE_ORDER[i]!;
      const records = await readStoreRecords(database, store);

      // Stream tiap record ke string JSON satu per satu agar puncak
      // memori tidak menampung dua salinan struktur (raw + serialized).
      chunks.push(`${JSON.stringify(store)}:[`);
      for (let j = 0; j < records.length; j += 1) {
        const transformed = await transformRecord(store, records[j]);
        if (j > 0) chunks.push(',');
        chunks.push(JSON.stringify(transformed));
      }
      chunks.push(']');
      if (i < EXPORT_STORE_ORDER.length - 1) chunks.push(',');
    }

    chunks.push('}'); // close data
    chunks.push('}'); // close root

    // Hanya pada titik ini Blob final dirakit. Sebelum baris ini,
    // tidak pernah ada Blob yang ada-keberadaannya bocor ke pemanggil.
    const blob = new Blob(chunks, { type: EXPORT_CONTENT_TYPE });
    return Ok(blob);
  } catch (err) {
    // Kontrak atomicity: buang seluruh akumulasi, jangan kembalikan Blob.
    chunks.length = 0;
    return Err({
      kind: classifyError(err),
      message: err instanceof Error ? err.message : String(err),
      cause: err,
    });
  }
}
