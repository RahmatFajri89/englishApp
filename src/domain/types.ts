/**
 * Tipe domain dan enum bersama untuk Personalized English Learning App.
 *
 * File ini berisi type alias dan konstanta runtime yang digunakan lintas
 * lapisan (domain, AI, storage, UI). Lapisan `domain/` harus tetap murni:
 * tidak ada DOM, fetch, atau IndexedDB API yang di-import dari sini.
 *
 * Sumber kebenaran: design.md > Data Models > Type Aliases.
 */

/**
 * Timestamp dalam format RFC3339 / ISO 8601 UTC.
 * Contoh: `'2025-01-15T08:30:00.000Z'`.
 */
export type ISODate = string;

/**
 * Enam dimensi Skill_Profile yang dievaluasi sistem.
 * Lihat Req 1.3, 5.2.
 */
export type Dimension =
  | 'pronunciation'
  | 'grammar'
  | 'vocabulary'
  | 'fluency'
  | 'writing_coherence'
  | 'writing_mechanics';

/**
 * Skala level kemampuan Bahasa Inggris standar Eropa (CEFR).
 * Lihat Req 1.2.
 */
export type CEFRLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

/**
 * Tujuan belajar yang dapat dipilih Learner pada onboarding atau Settings.
 * Lihat Req 1.4, 6.4, 6.5, 13.x.
 */
export type LearningGoal =
  | 'daily_conversation'
  | 'travel'
  | 'business'
  | 'academic'
  | 'exam_prep_IELTS'
  | 'exam_prep_TOEFL';

/**
 * Kategori kesalahan yang dapat dideteksi oleh Grammar_Evaluator.
 * Lihat Req 3.3.
 */
export type ErrorCategory =
  | 'tense'
  | 'subject_verb_agreement'
  | 'article'
  | 'preposition'
  | 'word_choice'
  | 'spelling'
  | 'punctuation'
  | 'sentence_structure'
  | 'coherence'
  | 'register';

/**
 * Daftar literal seluruh `Dimension`. Berguna untuk iterasi (mis. inisialisasi
 * Skill_Profile dengan skor default), validasi runtime, dan property-based
 * testing generator.
 */
export const DIMENSIONS = [
  'pronunciation',
  'grammar',
  'vocabulary',
  'fluency',
  'writing_coherence',
  'writing_mechanics',
] as const satisfies readonly Dimension[];

/**
 * Daftar literal seluruh `CEFRLevel`, terurut dari terendah ke tertinggi.
 */
export const CEFR_LEVELS = [
  'A1',
  'A2',
  'B1',
  'B2',
  'C1',
  'C2',
] as const satisfies readonly CEFRLevel[];

/**
 * Daftar literal seluruh `LearningGoal`. Urutan mengikuti tampilan default
 * pada UI onboarding/Settings.
 */
export const LEARNING_GOALS = [
  'daily_conversation',
  'travel',
  'business',
  'academic',
  'exam_prep_IELTS',
  'exam_prep_TOEFL',
] as const satisfies readonly LearningGoal[];

/**
 * Daftar literal seluruh `ErrorCategory`. Urutan stabil agar dapat dipakai
 * sebagai kunci cache dan untuk template fallback Theory_Explainer.
 */
export const ERROR_CATEGORIES = [
  'tense',
  'subject_verb_agreement',
  'article',
  'preposition',
  'word_choice',
  'spelling',
  'punctuation',
  'sentence_structure',
  'coherence',
  'register',
] as const satisfies readonly ErrorCategory[];
