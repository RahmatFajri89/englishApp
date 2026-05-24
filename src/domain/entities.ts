/**
 * Interface entitas inti untuk Personalized English Learning App.
 *
 * Semua entitas di sini bersifat data-only (tanpa method) sehingga aman
 * di-serialize ke IndexedDB / file ekspor JSON dan dipakai sebagai input
 * domain services murni.
 *
 * Sumber kebenaran: design.md > Data Models > Core Entities.
 */

import type {
  CEFRLevel,
  Dimension,
  ErrorCategory,
  ISODate,
  LearningGoal,
} from './types';

/* ------------------------------------------------------------------ */
/* Profile, preferences, consent, providers                            */
/* ------------------------------------------------------------------ */

/**
 * Skill_Profile Learner saat ini. Disimpan sebagai singleton dengan
 * `id: 'current'`; revisi historis disimpan di store terpisah
 * (`skillProfileHistory`).
 *
 * Lihat Req 1.3, 5.1, 5.4.
 */
export interface SkillProfile {
  id: 'current';
  /** Skor 0.0–100.0 dengan 1 angka desimal per dimensi. */
  scores: Record<Dimension, number>;
  /** Jumlah Exercise terevaluasi per dimensi (untuk verifikasi ≥5). */
  evaluatedCount: Record<Dimension, number>;
  cefr: CEFRLevel;
  /** `false` jika onboarding di-skip atau profil masih estimasi sementara. */
  verified: boolean;
  updatedAt: ISODate;
  version: number;
}

/**
 * Preferensi UI singleton (`id: 'ui'`).
 *
 * Lihat Req 10.1–10.5, 11.4.
 */
export interface UIPrefs {
  id: 'ui';
  theme: 'light' | 'dark';
  lang: 'id' | 'en';
  fontScale: 0.75 | 1.0 | 1.25 | 1.5 | 1.75 | 2.0;
  bilingualTheory: boolean;
  /** Default `false` (privacy by default). */
  persistAudio: boolean;
  /**
   * Apakah Learner sudah menyelesaikan onboarding tour spotlight.
   * Default `false`. Saat `false`, Dashboard menampilkan tour sequence
   * pertama kali Learner masuk. Setelah finish/skip, di-set `true`
   * dan tidak muncul lagi.
   */
  tourCompleted?: boolean;
  /**
   * Personality untuk Conversation Tutor. Default `'friendly'`.
   * Mempengaruhi tone dan strategi koreksi LLM tanpa mengubah schema.
   */
  conversationPersonality?: 'friendly' | 'professional' | 'exam_coach';
  updatedAt: ISODate;
}

/**
 * Catatan persetujuan privasi singleton (`id: 'consent'`).
 *
 * Lihat Req 11.2, 11.3.
 */
export interface ConsentRecord {
  id: 'consent';
  granted: boolean;
  grantedAt?: ISODate;
  revokedAt?: ISODate;
  policyVersion: string;
}

/**
 * Entry konfigurasi provider LLM (primary atau secondary). API key
 * disimpan dalam bentuk ciphertext WebCrypto AES-GCM beserta IV.
 */
export interface LLMProviderEntry {
  /** `'groq'` (primary default) | `'gemini'` (secondary default) | `'openai_compat'` | string lain BYOK. */
  providerId: 'groq' | 'gemini' | 'openai_compat' | string;
  /** Base URL OpenAI-compatible. */
  baseUrl: string;
  /** Model id, mis. `llama-3.3-70b-versatile`, `gemini-2.0-flash`. */
  model: string;
  /** Ciphertext API key (base64). Plaintext tidak pernah dipersistensi. */
  apiKeyCipher: string;
  /** Initialization vector base64 untuk AES-GCM. */
  ivBase64: string;
}

/**
 * Konfigurasi provider singleton (`id: 'providers'`).
 *
 * Lihat Req 14.1–14.6.
 */
export interface ProviderConfig {
  id: 'providers';
  llm?: {
    primary?: LLMProviderEntry;
    secondary?: LLMProviderEntry;
  };
  asrCloud?: {
    providerId: string;
    baseUrl: string;
    apiKeyCipher: string;
    ivBase64: string;
    model?: string;
  };
  ttsCloud?: {
    providerId: string;
    baseUrl: string;
    apiKeyCipher: string;
    ivBase64: string;
  };
  updatedAt: ISODate;
}

/* ------------------------------------------------------------------ */
/* Goals                                                               */
/* ------------------------------------------------------------------ */

/**
 * Target harian belajar singleton (`id: 'current'`).
 *
 * Lihat Req 13.1, 13.3.
 */
export interface DailyGoal {
  id: 'current';
  minutesPerDay: 5 | 10 | 15 | 30;
  /** Persentase, masing-masing kelipatan 5, total 100. */
  ratio: { speaking: number; writing: number };
  updatedAt: ISODate;
}

/**
 * Tujuan belajar Learner singleton (`id: 'current'`).
 *
 * Lihat Req 1.4.
 */
export interface Goals {
  id: 'current';
  /** 1..6 entri, default `['daily_conversation']`. */
  goals: LearningGoal[];
  updatedAt: ISODate;
}

/* ------------------------------------------------------------------ */
/* Curriculum: Lesson & Exercise                                       */
/* ------------------------------------------------------------------ */

/**
 * Satu unit aktivitas belajar 5–15 menit yang berisi satu atau lebih Exercise.
 *
 * Lihat Req 6.x.
 */
export interface Lesson {
  id: string;
  title: { id: string; en: string };
  description: { id: string; en: string };
  type: 'speaking' | 'writing' | 'mixed' | 'srs_review';
  /** Tag tema, mis. `'daily_conversation'`, `'exam_prep_IELTS'`. */
  themeTag: string;
  estimatedMinutes: number;
  targetDimensions: Dimension[];
  exerciseIds: string[];
  cefrLevel: CEFRLevel;
  contentVersion: number;
  isOfflineReady: boolean;
}

/**
 * Tugas tunggal di dalam Lesson.
 */
export interface Exercise {
  id: string;
  lessonId: string;
  type:
    | 'read_aloud'
    | 'shadowing'
    | 'monologue'
    | 'essay'
    | 'email'
    | 'journal'
    | 'sentence_rewrite'
    | 'grammar_drill'
    | 'vocab_drill';
  prompt: { id: string; en: string };
  /** Untuk Exercise speaking. */
  targetText?: string;
  /** Untuk Exercise writing. */
  wordRange?: { min: number; max: number };
  rubricDimensions: Dimension[];
}

/* ------------------------------------------------------------------ */
/* Attempts, corrections, theory                                       */
/* ------------------------------------------------------------------ */

/**
 * Catatan satu kali pengerjaan Exercise oleh Learner.
 *
 * Lihat Req 1.7, 2.x, 3.x, 9.3–9.6, 11.4.
 */
export interface Attempt {
  id: string;
  exerciseId: string;
  status: 'in_progress' | 'completed' | 'pending_evaluation' | 'failed';
  startedAt: ISODate;
  completedAt?: ISODate;

  /* Speaking */
  transcription?: string;
  perWordScores?: { word: string; score: number; mispronounced: boolean }[];
  /** 0..100 atau `undefined` saat scorer mengembalikan "tidak tersedia". */
  pronunciationOverall?: number;

  /* Writing */
  text?: string;
  corrections?: Correction[];

  /* Common */
  /** Skor integer 0..100 per dimensi yang dievaluasi. */
  scores?: Partial<Record<Dimension, number>>;
  /** `true` bila ada blob audio terkait di store `audioBlobs`. */
  hasAudio: boolean;
  fallbackFlags?: { asrOnDevice?: boolean; theoryFallback?: boolean };
}

/**
 * Satu item koreksi grammar/style untuk sebuah Attempt writing.
 *
 * Lihat Req 3.2, 3.3.
 */
export interface Correction {
  /** Indeks karakter pada `Attempt.text`; `start < end`. */
  span: { start: number; end: number };
  original: string;
  suggestion: string;
  category: ErrorCategory;
  severity: 'minor' | 'major';
  /** Penjelasan teori, di-fetch lazily saat Learner mengetuk koreksi. */
  explanation?: TheoryExplanation;
}

/**
 * Penjelasan teori dwibahasa per koreksi.
 *
 * Lihat Req 4.1–4.6.
 */
export interface TheoryExplanation {
  category: ErrorCategory;
  /** Bahasa Indonesia, panjang kata 50..200. */
  idText: string;
  /** Bahasa Inggris, opsional untuk mode dwibahasa. */
  enText?: string;
  /** 1..3 contoh; tiap kalimat ≤25 kata. */
  examples: { en: string; id: string }[];
  /** `true` bila berasal dari template lokal/cache fallback. */
  isFallback: boolean;
  generatedAt: ISODate;
}

/* ------------------------------------------------------------------ */
/* SRS                                                                 */
/* ------------------------------------------------------------------ */

/**
 * Item antrian Spaced Repetition.
 *
 * Lihat Req 7.1, 7.2, 7.4.
 */
export interface SRSItem {
  id: string;
  itemType: 'vocab' | 'pattern';
  payload: { en: string; id?: string; example?: string };
  /** 1..365. */
  intervalDays: number;
  /** Minimum 1.3 sesuai SM-2. */
  easeFactor: number;
  repetition: number;
  dueAt: ISODate;
  createdAt: ISODate;
}

/**
 * Catatan satu kali review SRS oleh Learner.
 *
 * Lihat Req 7.2, 7.6.
 */
export interface SRSReview {
  /** Auto-increment dari Dexie. */
  id: number;
  itemId: string;
  /** Skor review 0..100. */
  score: number;
  reviewedAt: ISODate;
  /** Diisi setelah sinkronisasi sukses (offline-first). */
  syncedAt?: ISODate;
}

/* ------------------------------------------------------------------ */
/* Conversation                                                        */
/* ------------------------------------------------------------------ */

/**
 * Sesi percakapan dengan tutor AI.
 *
 * Lihat Req 8.x.
 */
export interface ConversationSession {
  id: string;
  /** Mis. `'ordering_food'`, `'small_talk'`. */
  scenario: string;
  startedAt: ISODate;
  endedAt?: ISODate;
  turns: number;
  summary?: ConversationSummary;
}

/**
 * Satu giliran (turn) dalam ConversationSession.
 */
export interface ConversationTurn {
  /** Auto-increment dari Dexie. */
  id: number;
  sessionId: string;
  turnIndex: number;
  speaker: 'learner' | 'tutor';
  text: string;
  /** ID Attempt yang menampung audio learner (jika ada). */
  audioRef?: string;
  errorCategoriesDetected?: ErrorCategory[];
  newVocab?: { en: string; id: string }[];
  createdAt: ISODate;
}

/**
 * Ringkasan akhir sebuah ConversationSession.
 *
 * Lihat Req 8.3.
 */
export interface ConversationSummary {
  /** ≤20 sesuai Req 8.3. */
  turns: number;
  /** Maks 3 kategori dengan jumlah kemunculan terbanyak. */
  topErrorCategories: { category: ErrorCategory; count: number }[];
  /** Maks 10 kosakata baru. */
  newVocab: { en: string; id: string }[];
  /** Minimum 3 saran perbaikan. */
  suggestions: string[];
}

/* ------------------------------------------------------------------ */
/* Privacy & insights                                                  */
/* ------------------------------------------------------------------ */

/**
 * Permintaan penghapusan data ke penyedia AI yang masih tertunda.
 *
 * Lihat Req 11.10, 11.11.
 */
export interface PendingDeletion {
  /** Auto-increment dari Dexie. */
  id: number;
  providerId: string;
  /** Referensi ke data yang ingin dihapus pada sisi penyedia. */
  payloadRef: string;
  /** 0..10. */
  attempts: number;
  nextAttemptAt: ISODate;
  lastError?: string;
}

/**
 * Snapshot Insight_Card yang telah digenerate untuk sebuah waktu rendering
 * dashboard. Disimpan agar dashboard offline tetap memiliki insight terakhir.
 */
export interface InsightSnapshot {
  /** Auto-increment dari Dexie. */
  id: number;
  generatedAt: ISODate;
  /** 1..3 kartu. */
  cards: InsightCard[];
}

/**
 * Kartu insight tekstual dalam Bahasa Indonesia.
 *
 * Lihat Req 9.2, 13.5.
 */
export interface InsightCard {
  /** Bahasa Indonesia, panjang karakter 50..280. */
  text: string;
  variant: 'progress' | 'weakness' | 'goal_completed' | 'streak';
}
