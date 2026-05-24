/**
 * Database Dexie versi 1 untuk Personalized English Learning App.
 *
 * Schema mengikuti design.md > Section 5 Storage Layer. Seluruh data Learner
 * disimpan di sini (Req 11.1) — tidak ada data sensitif yang ditulis ke
 * `localStorage`/`sessionStorage`.
 *
 * Catatan implementasi:
 * - Singleton store memakai primary key string konstan (mis. `'ui'`,
 *   `'consent'`, `'providers'`, `'current'`).
 * - Stamping `createdAt`/`updatedAt` dilakukan pada repo (atau di Dexie hook
 *   ketika diperlukan) sehingga semua tulisan via repo terdokumentasi.
 * - Validasi via Zod akan ditambahkan di task 9.7; di sini schema sengaja
 *   minimal agar repo tetap dapat ditulis sebelum schema validation final.
 */

import Dexie from 'dexie';
import type { Table } from 'dexie';

import type {
  Attempt,
  ConsentRecord,
  ConversationSession,
  ConversationTurn,
  DailyGoal,
  Exercise,
  Goals,
  InsightSnapshot,
  Lesson,
  PendingDeletion,
  ProviderConfig,
  SkillProfile,
  SRSItem,
  SRSReview,
  TheoryExplanation,
  UIPrefs,
} from '@/domain/entities';

/**
 * Wrapper audio Blob agar dapat disimpan/diakses per `attemptId`.
 */
export interface AudioBlobRecord {
  attemptId: string;
  blob: Blob;
  /** Bytes panjang Blob saat di-save; berguna untuk telemetry lokal. */
  size: number;
  createdAt: string;
}

/**
 * Singleton penyimpanan `CryptoKey` device (non-extractable AES-GCM 256)
 * untuk enkripsi-at-rest API key Learner. Hanya satu entri dengan
 * `id: 'device'` (lihat task 9.3 + design.md > Privacy and Data Lifecycle
 * > 4. Encryption-at-Rest untuk API Key).
 *
 * Object `CryptoKey` itu sendiri yang disimpan ke IndexedDB melalui
 * structured-clone yang dipakai Dexie/IDB. Karena `extractable=false`,
 * material kunci tidak dapat di-export — meskipun store di-restore dari
 * backup, kunci tetap terikat origin & user agent setempat.
 */
export interface DeviceKeyRecord {
  id: 'device';
  key: CryptoKey;
  createdAt: string;
}

/**
 * Snapshot historis Skill_Profile untuk tracking perubahan
 * (mis. delta 7 hari di insight generator).
 */
export interface SkillProfileHistoryRecord {
  /** Auto-increment dari Dexie. */
  id?: number;
  recordedAt: string;
  scores: SkillProfile['scores'];
  evaluatedCount: SkillProfile['evaluatedCount'];
  cefr: SkillProfile['cefr'];
  verified: boolean;
  version: number;
}

/**
 * Cache hasil Theory_Explainer per `ErrorCategory`. Satu entri per kategori;
 * fallback template juga disimpan di sini dengan `isFallback=true`.
 */
export interface TheoryCacheRecord extends TheoryExplanation {
  // `category` sudah jadi primary key di store.
}

/**
 * Database utama. Single-user, single-origin → tidak ada multi-tenant key.
 */
export class EnglearnDB extends Dexie {
  preferences!: Table<UIPrefs, 'ui'>;
  consent!: Table<ConsentRecord, 'consent'>;
  providerConfig!: Table<ProviderConfig, 'providers'>;
  skillProfile!: Table<SkillProfile, 'current'>;
  skillProfileHistory!: Table<SkillProfileHistoryRecord, number>;
  goals!: Table<Goals, 'current'>;
  dailyGoal!: Table<DailyGoal, 'current'>;
  lessons!: Table<Lesson, string>;
  exercises!: Table<Exercise, string>;
  attempts!: Table<Attempt, string>;
  audioBlobs!: Table<AudioBlobRecord, string>;
  srsItems!: Table<SRSItem, string>;
  srsReviews!: Table<SRSReview, number>;
  conversationSessions!: Table<ConversationSession, string>;
  conversationTurns!: Table<ConversationTurn, number>;
  theoryCache!: Table<TheoryCacheRecord, string>;
  pendingDeletions!: Table<PendingDeletion, number>;
  insightSnapshots!: Table<InsightSnapshot, number>;
  cryptoKey!: Table<DeviceKeyRecord, 'device'>;

  constructor(name = 'englearn-db') {
    super(name);
    this.version(1).stores({
      preferences: '&id',
      consent: '&id',
      providerConfig: '&id',
      skillProfile: '&id, version',
      skillProfileHistory: '++id, recordedAt',
      goals: '&id',
      dailyGoal: '&id',
      lessons: '&id, type, themeTag',
      exercises: '&id, lessonId, type',
      attempts: '&id, exerciseId, completedAt, status',
      audioBlobs: '&attemptId',
      srsItems: '&id, dueAt, createdAt',
      srsReviews: '++id, itemId, reviewedAt, score',
      conversationSessions: '&id, startedAt, endedAt',
      conversationTurns: '++id, sessionId, turnIndex',
      theoryCache: '&category',
      pendingDeletions: '++id, providerId, createdAt, attempts, nextAttemptAt',
      insightSnapshots: '++id, generatedAt',
      cryptoKey: '&id',
    });
  }
}

/**
 * Singleton instance untuk produksi. Test memakai `new EnglearnDB(name)`
 * dengan database name unik per test (lihat task 9.7).
 */
export const db = new EnglearnDB();
