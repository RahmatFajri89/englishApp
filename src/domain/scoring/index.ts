/**
 * Barrel re-export untuk `domain/scoring`.
 *
 * Hanya mengekspor permukaan publik yang dipakai di luar modul:
 *   - `alignAndScore` (entry-point utama untuk Pronunciation_Scorer).
 *   - `tokenize` (digunakan saat memvalidasi panjang target di UI).
 *   - `normalizedLevenshtein` (digunakan property test).
 *   - Tipe `WordToken`, `PerWordScore`, `AlignAndScoreResult`.
 */
export { alignAndScore } from './alignAndScore';
export type {
  AlignAndScoreResult,
  PerWordScore,
} from './alignAndScore';
export { tokenize } from './tokenize';
export { normalizedLevenshtein } from './levenshtein';
export type { WordToken } from './types';
