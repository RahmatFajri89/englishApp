/**
 * Feature availability gate (pure).
 *
 * Mengevaluasi matriks ketersediaan fitur Learner berdasarkan kombinasi
 * status consent, konektivitas, konfigurasi provider, kesiapan ASR
 * on-device, dan ketersediaan aset Lesson terkache.
 *
 * Sumber kebenaran:
 * - Design Section 4.6 (Multi-Provider Fallback Strategy & gating).
 * - Property 10 di `design.md` (Feature availability gate, akan diuji di
 *   task 7.4 — `src/tests/property/feature-gate.spec.ts`).
 *
 * Aturan ringkas:
 * - `grammarEvaluator`  ⇔ consent ∧ online ∧ LLM
 * - `theoryExplainer`   ⇔ consent ∧ online ∧ LLM
 *   (template fallback ditangani di AI layer; gate ini merepresentasikan
 *   ketersediaan panggilan LLM live)
 * - `conversation`      ⇔ consent ∧ online ∧ LLM ∧ (ASR cloud ∨ on-device)
 * - `speakingOnDevice`  ⇔ consent ∧ ASR on-device siap (jalan offline)
 * - `srsReview`         = true (selalu, fully offline-capable)
 * - `lessonOffline`     = online ? true : lessonIsCached
 * - `defaultASR`        = cloud (jika online ∧ cloud) > onDevice > none
 *
 * Modul ini bagian dari `domain/` dan WAJIB tetap pure: tidak menyentuh
 * DOM, fetch, IndexedDB, atau `Date.now()`. Input dan output adalah objek
 * data biasa.
 *
 * _Requirements: 11.3, 12.4, 14.3, 14.4_
 */

/**
 * Input agregat untuk evaluasi gate fitur.
 *
 * Semua flag bersifat boolean tegas; pemanggil bertanggung jawab
 * memetakan state aplikasi (Zustand stores, hooks online status,
 * registry provider, status muat model Whisper, manifest cache Lesson)
 * ke struktur ini sebelum memanggil {@link featureGate}.
 */
export interface FeatureGateInput {
  /** Learner sudah memberikan consent eksplisit untuk pengiriman data ke layanan AI. */
  consentGranted: boolean;
  /** Browser sedang online (gabungan event browser + probe konektivitas). */
  isOnline: boolean;
  /**
   * Setidaknya satu provider LLM (primary ATAU secondary) telah
   * dikonfigurasi dengan kunci API valid (lihat Section 4.6).
   */
  hasLLMConfig: boolean;
  /** Provider ASR cloud telah dikonfigurasi (mis. Groq Whisper). */
  hasASRCloudConfig: boolean;
  /** Model Whisper-tiny on-device sudah termuat dan siap inferensi. */
  isOnDeviceASRReady: boolean;
  /** Aset Lesson aktif tersedia di cache (mendukung pemakaian offline). */
  lessonIsCached: boolean;
}

/**
 * Pilihan default ASR yang dipakai UI ketika Learner memulai sesi
 * speaking/conversation. `'none'` berarti tidak ada jalur ASR yang
 * tersedia; pemanggil harus men-disable kontrol terkait.
 */
export type DefaultASR = 'cloud' | 'onDevice' | 'none';

/**
 * Hasil evaluasi gate fitur. Setiap field boolean menjawab pertanyaan
 * "boleh ditampilkan/aktifkan?" untuk fitur yang bersangkutan; field
 * `defaultASR` memberi tahu jalur ASR mana yang dipilih sebagai default.
 */
export interface FeatureGateOutput {
  /** Evaluator grammar (LLM live) — butuh consent, online, dan LLM. */
  grammarEvaluator: boolean;
  /**
   * Penjelasan teori via LLM live — butuh consent, online, dan LLM.
   * Catatan: ketika gate `false`, AI layer dapat menampilkan template
   * fallback lokal (Req 4.5); gate ini hanya menyatakan ketersediaan
   * panggilan LLM live.
   */
  theoryExplainer: boolean;
  /**
   * Conversation Tutor — butuh consent, online, LLM, dan setidaknya satu
   * jalur ASR (cloud atau on-device).
   */
  conversation: boolean;
  /**
   * Speaking dengan ASR on-device — bekerja offline; butuh consent dan
   * model on-device sudah siap.
   */
  speakingOnDevice: boolean;
  /** Review SRS — selalu tersedia (fully offline). */
  srsReview: boolean;
  /**
   * Akses Lesson — selalu tersedia saat online; saat offline hanya
   * tersedia jika aset Lesson aktif sudah di-cache.
   */
  lessonOffline: boolean;
  /** Pilihan default jalur ASR untuk sesi baru. */
  defaultASR: DefaultASR;
}

/**
 * Evaluasi matriks ketersediaan fitur dari kombinasi flag input.
 *
 * Fungsi ini deterministik dan murni: untuk input yang sama, output
 * selalu sama. Tidak ada efek samping, tidak ada akses ke waktu
 * sistem, jaringan, atau storage.
 *
 * Contoh:
 *   featureGate({
 *     consentGranted: true,
 *     isOnline: true,
 *     hasLLMConfig: true,
 *     hasASRCloudConfig: true,
 *     isOnDeviceASRReady: false,
 *     lessonIsCached: false,
 *   })
 *   // => {
 *   //      grammarEvaluator: true,
 *   //      theoryExplainer: true,
 *   //      conversation: true,
 *   //      speakingOnDevice: false,
 *   //      srsReview: true,
 *   //      lessonOffline: true,
 *   //      defaultASR: 'cloud',
 *   //    }
 */
export function featureGate(input: FeatureGateInput): FeatureGateOutput {
  const {
    consentGranted,
    isOnline,
    hasLLMConfig,
    hasASRCloudConfig,
    isOnDeviceASRReady,
    lessonIsCached,
  } = input;

  const llmAvailable = consentGranted && isOnline && hasLLMConfig;
  const anyASR = hasASRCloudConfig || isOnDeviceASRReady;

  const grammarEvaluator = llmAvailable;
  const theoryExplainer = llmAvailable;
  const conversation = llmAvailable && anyASR;
  const speakingOnDevice = consentGranted && isOnDeviceASRReady;
  const srsReview = true;
  const lessonOffline = isOnline ? true : lessonIsCached;

  let defaultASR: DefaultASR;
  if (isOnline && hasASRCloudConfig) {
    defaultASR = 'cloud';
  } else if (isOnDeviceASRReady) {
    defaultASR = 'onDevice';
  } else {
    defaultASR = 'none';
  }

  return {
    grammarEvaluator,
    theoryExplainer,
    conversation,
    speakingOnDevice,
    srsReview,
    lessonOffline,
    defaultASR,
  };
}
