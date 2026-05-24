/**
 * Validator audio murni untuk Speaking_Module dan Conversation_Module.
 *
 * Modul ini bersifat pure: tidak menyentuh `MediaRecorder`, DOM, atau
 * `Date.now`. UI/orchestrator bertanggung jawab menyiapkan input
 * (durasi rekaman dalam ms, sampel RMS) sebelum memanggil validator ini.
 *
 * Lihat Req 2.7, 2.9, 8.6.
 */

/**
 * Batas minimum durasi rekaman speaking (ms). Lihat Req 2.7.
 */
export const SPEAKING_MIN_MS = 500;

/**
 * Batas maksimum durasi rekaman speaking sebelum auto-stop (ms).
 * Lihat Req 2.9.
 */
export const SPEAKING_MAX_MS = 30_000;

/**
 * Batas minimum durasi audio per turn percakapan (ms). Lihat Req 8.6.
 */
export const CONVERSATION_MIN_MS = 1_000;

/**
 * Batas maksimum durasi audio per turn percakapan (ms). Lihat Req 8.6.
 */
export const CONVERSATION_MAX_MS = 30_000;

/**
 * Ambang minimum durasi kumulatif amplitudo di atas threshold RMS yang
 * dianggap sebagai aktivitas suara cukup. Lihat Req 2.7.
 */
export const MIN_ACTIVE_AUDIO_MS = 300;

/**
 * Default interval antar sampel RMS yang diasumsikan ketika caller tidak
 * memberi `sampleIntervalMs`. 10 ms ≈ 100 Hz framing yang umum dipakai
 * pada VAD ringan di browser.
 */
export const DEFAULT_RMS_SAMPLE_INTERVAL_MS = 10;

/**
 * Cek apakah durasi rekaman speaking valid (500–30000 ms inklusif).
 *
 * Nilai `NaN`, negatif, atau non-finite dianggap tidak valid.
 *
 * Lihat Req 2.7, 2.9.
 */
export function isValidAudioDuration(durationMs: number): boolean {
  if (!Number.isFinite(durationMs)) return false;
  return durationMs >= SPEAKING_MIN_MS && durationMs <= SPEAKING_MAX_MS;
}

/**
 * Cek apakah audio mengandung aktivitas suara cukup.
 *
 * **Asumsi sampling**: `rmsSamples` adalah deret nilai RMS audio yang
 * di-sampling dengan interval tetap (default 10 ms per sampel). Caller
 * dapat memberi `sampleIntervalMs` lain (mis. 20 ms) untuk framing VAD
 * berbeda. Total durasi aktif kumulatif dihitung sebagai
 * `count(samples > threshold) * sampleIntervalMs`. Audio dianggap valid
 * bila durasi aktif kumulatif `≥` {@link MIN_ACTIVE_AUDIO_MS} (300 ms),
 * yang pada interval default berarti minimal 30 sampel di atas ambang.
 *
 * Catatan:
 * - Perbandingan menggunakan **strict greater-than** terhadap `thresholdRMS`
 *   sehingga sampel yang persis sama dengan threshold tidak dihitung
 *   (konsisten dengan "di atas ambang minimum" pada Req 2.7).
 * - Sampel `NaN` atau non-finite diabaikan (tidak menambah aktivitas).
 * - `sampleIntervalMs` ≤ 0 dianggap tidak valid dan langsung mengembalikan
 *   `false`.
 *
 * Lihat Req 2.7.
 */
export function isValidAudioActivity(
  rmsSamples: readonly number[],
  thresholdRMS: number,
  sampleIntervalMs: number = DEFAULT_RMS_SAMPLE_INTERVAL_MS,
): boolean {
  if (!Array.isArray(rmsSamples) || rmsSamples.length === 0) return false;
  if (!Number.isFinite(thresholdRMS)) return false;
  if (!Number.isFinite(sampleIntervalMs) || sampleIntervalMs <= 0) return false;

  let activeSamples = 0;
  for (const sample of rmsSamples) {
    if (Number.isFinite(sample) && sample > thresholdRMS) {
      activeSamples++;
    }
  }
  const cumulativeMs = activeSamples * sampleIntervalMs;
  return cumulativeMs >= MIN_ACTIVE_AUDIO_MS;
}

/**
 * Clamp durasi rekaman ke rentang `[0, 30000]` ms untuk kepentingan auto-stop.
 *
 * Aturan:
 * - Nilai `NaN` atau non-finite → `0`.
 * - Nilai negatif → `0`.
 * - Nilai `> 30000` → `30000` (auto-stop sesuai Req 2.9).
 * - Selainnya, kembalikan nilai apa adanya.
 *
 * Catatan: fungsi ini tidak membulatkan ke integer agar caller dapat
 * memilih representasi (mis. `Math.round`) bila perlu.
 *
 * Lihat Req 2.9.
 */
export function clampRecordingDurationMs(ms: number): number {
  if (!Number.isFinite(ms)) return 0;
  if (ms < 0) return 0;
  if (ms > SPEAKING_MAX_MS) return SPEAKING_MAX_MS;
  return ms;
}

/**
 * Cek apakah durasi audio per turn percakapan valid (1000–30000 ms inklusif).
 *
 * Lihat Req 8.6.
 */
export function isValidConversationDuration(durationMs: number): boolean {
  if (!Number.isFinite(durationMs)) return false;
  return (
    durationMs >= CONVERSATION_MIN_MS && durationMs <= CONVERSATION_MAX_MS
  );
}
