/**
 * Scaffold TTS adapter cloud (OpenAI TTS / ElevenLabs).
 *
 * Sumber kebenaran:
 *   - design.md > Design Decisions Highlight: TTS — "Web Speech API
 *     `SpeechSynthesis` + fallback ke TTS cloud opsional".
 *   - design.md > 8.x Open Questions: TTS kualitas native (cloud opsional
 *     untuk konsistensi suara).
 *   - tasks.md > 10.9 (opsional: scaffold untuk OpenAI/ElevenLabs bila
 *     `providerStore.ttsCloud` ada).
 *
 * Status: SCAFFOLD. Implementasi penuh ditangguhkan hingga Settings (task
 * 19.3) menambahkan input `ttsCloud` provider config + endpoint health
 * check. Untuk sekarang `speak()` mengembalikan
 * `Err({kind:'unknown', message:'cloud_tts_not_implemented'})` agar
 * orchestrator/UI dapat dengan eksplisit jatuh ke
 * {@link createWebSpeechTTSAdapter}.
 *
 * Saat dilengkapi, implementasi nyata harus:
 *   1. Mengambil `ttsCloud.apiKeyCipher` + `ivBase64` dari `providerStore`,
 *      mendekripsi via `storage/crypto/secret.ts`, **tidak** menyimpan
 *      plaintext key di luar memori call (Req 14.2).
 *   2. POST `text` ke endpoint provider dengan `AbortController` timeout
 *      ≤2 detik untuk byte pertama (Req 2.6) dan total ≤8 detik untuk
 *      audio penuh.
 *   3. Streaming response → `MediaSource` / `Audio` element. Resolve `Ok`
 *      pada event `play` pertama (sejalan dengan kontrak Web Speech).
 *   4. Memetakan status HTTP ke {@link AIError}: 401/403→`auth`,
 *      429→`quota`, 5xx/network→`network`, schema invalid→`schema`,
 *      timeout→`timeout`.
 *   5. Header `Cache-Control: no-store` agar audio Learner tidak
 *      ter-cache di service worker (design.md > 13.1).
 */

import type { SpeakOptions, TTSAdapter } from '@/ai/adapters/types';
import { type AIError, type Result, err } from '@/ai/types';

/**
 * Konfigurasi minimum yang dibutuhkan adapter cloud nanti.
 *
 * Mirror struktur `ProviderConfig['ttsCloud']` di `domain/entities.ts`
 * tanpa menyertakan medan ciphertext—decryption dilakukan di lapisan
 * pemanggil agar adapter tidak menyentuh `storage/crypto`.
 */
export interface CloudTTSConfig {
  /** Mis. `'openai_tts'`, `'elevenlabs'`. */
  providerId: string;
  /** Base URL endpoint provider. */
  baseUrl: string;
  /** Plaintext API key (sudah didekripsi). Tidak boleh dipersist. */
  apiKey: string;
  /** Voice id provider-specific (opsional). */
  voiceId?: string;
}

/**
 * Adapter cloud TTS (scaffold). Implementasi penuh akan dipasang saat
 * `providerStore.ttsCloud` siap di-wire ke Settings.
 */
export class CloudTTSAdapter implements TTSAdapter {
  /**
   * Konfigurasi disimpan untuk dipakai implementasi nyata; saat ini
   * hanya divalidasi keberadaannya. Diberi `readonly` agar tidak diubah
   * setelah konstruksi (rotasi kunci → buat instance baru).
   *
   * Diekspos `protected` (bukan `private`) agar kompiler tidak menandai
   * sebagai "declared but never read" pada scaffold; pada implementasi
   * nyata field ini akan dibaca oleh `speak()`.
   */
  protected readonly config: CloudTTSConfig;

  constructor(config: CloudTTSConfig) {
    this.config = config;
  }

  speak(_text: string, _opts: SpeakOptions = {}): Promise<Result<void, AIError>> {
    return Promise.resolve(
      err<AIError>({
        kind: 'unknown',
        message: 'cloud_tts_not_implemented',
      }),
    );
  }

  cancel(): void {
    // No-op pada scaffold. Implementasi nyata akan membatalkan
    // `AbortController` request fetch + menghentikan playback `Audio`.
  }
}

/** Factory selaras dengan `createWebSpeechTTSAdapter`. */
export function createCloudTTSAdapter(config: CloudTTSConfig): TTSAdapter {
  return new CloudTTSAdapter(config);
}
