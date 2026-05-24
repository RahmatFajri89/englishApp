/**
 * Tipe domain untuk pronunciation alignment & scoring.
 *
 * Sumber kebenaran: design.md > Domain Services > 3.6 `domain/scoring`.
 *
 *   ```ts
 *   type WordToken = {
 *     text: string;
 *     startMs?: number;
 *     endMs?: number;
 *     asrConfidence?: number;
 *   };
 *   ```
 *
 * `WordToken` mewakili satu kata hipotesis dari ASR_Engine. `text` selalu
 * hadir; `startMs`/`endMs`/`asrConfidence` opsional karena pada jalur
 * fallback ASR_OnDevice atau payload yang dipangkas, timestamp/probability
 * dapat absen. Saat dipakai oleh `alignAndScore`, `asrConfidence` yang
 * tidak hadir diperlakukan sebagai `0` (lihat formula skor di task 5.1).
 */
export type WordToken = {
  text: string;
  startMs?: number;
  endMs?: number;
  asrConfidence?: number;
};
