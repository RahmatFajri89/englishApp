/**
 * `useFeatureGate` — agregator gate ketersediaan fitur untuk App Core.
 *
 * Sumber kebenaran:
 *   - design.md > Section 4.6 (Multi-Provider Fallback Strategy & gating).
 *   - design.md > Section 2.1 (`consentStore`, `providerStore`).
 *   - design.md > Section 2.2 (Connectivity / `useOnlineStatus`).
 *   - tasks.md > 7.3 (`domain/featureGate/gate.ts` pure function).
 *   - tasks.md > 11.3 (this hook).
 *   - requirements.md > 11.3, 12.4, 14.3, 14.4.
 *
 * Tugas hook:
 *   1. Subscribe ke `consentStore.granted`, `providerStore.llm.primary`,
 *      `providerStore.llm.secondary`, `providerStore.asrCloud`, dan
 *      status konektivitas dari `useOnlineStatus()`.
 *   2. Terima flag `onDeviceASRReady` (status muat model Whisper-tiny)
 *      dan `lessonIsCached` (manifest cache Lesson aktif) yang belum
 *      memiliki store sendiri di task ini — sesuai instruksi task 11.3
 *      keduanya disuplai oleh pemanggil sebagai parameter.
 *   3. Memoize hasil `featureGate(state)` dari domain layer (task 7.3)
 *      agar konsumer hanya re-render saat salah satu input benar-benar
 *      berubah. Setiap selektor store dipakai granular sehingga store
 *      Zustand tidak men-trigger re-render di luar kebutuhan gate.
 *
 * Hook ini juga **mengekspos helper UI** `<DisabledControlTooltip>`
 * (Req 12.4) yang membungkus children dengan tooltip Bahasa Indonesia
 * "Fitur memerlukan koneksi internet" saat fitur dinonaktifkan oleh
 * gate. Helper ini idiomatik untuk dipakai di tombol/kontrol yang
 * di-disable secara visual saat `featureGate.* === false` tanpa
 * Learner perlu menebak alasan kontrol tersebut nonaktif.
 *
 * _Requirements: 11.3, 12.4, 14.3, 14.4_
 */

import { useId, useMemo, type ReactNode } from 'react';

import { featureGate, type FeatureGateOutput } from '@/domain/featureGate';
import { useConsentStore } from '@/core/stores/consentStore';
import { useProviderStore } from '@/core/stores/providerStore';

import {
  useOnlineStatus,
  type UseOnlineStatusOptions,
} from './useOnlineStatus';

/**
 * Pesan default tooltip untuk kontrol yang dinonaktifkan akibat gate
 * (offline / consent dicabut / provider belum terkonfigurasi).
 *
 * Nilai persis seperti diharapkan Req 12.4: "menyertakan keterangan
 * dalam Bahasa Indonesia bahwa fitur memerlukan koneksi internet".
 */
export const DEFAULT_DISABLED_MESSAGE_ID =
  'Fitur memerlukan koneksi internet';

/**
 * Opsi opsional untuk `useFeatureGate`. Semua field punya default yang
 * aman; kebanyakan layar UI cukup memanggil `useFeatureGate()` tanpa
 * argumen.
 */
export interface UseFeatureGateOptions {
  /**
   * Status muat model ASR on-device (Whisper-tiny lewat
   * `@xenova/transformers`). Sebelum task 16.x mempersiapkan loader
   * yang mengisi flag ini, pemanggil men-default ke `false` (model
   * belum siap → speakingOnDevice/ defaultASR mengikuti gate offline).
   *
   * @default false
   */
  onDeviceASRReady?: boolean;

  /**
   * Apakah aset Lesson aktif sudah tersedia di service worker cache
   * (`lessons-v1`). Hanya berdampak saat `isOnline === false`.
   *
   * @default false
   */
  lessonIsCached?: boolean;

  /**
   * Forward ke `useOnlineStatus`. Berguna mis. men-set `probeUrl` ke
   * endpoint LLM aktif untuk deteksi captive portal (Req 12.5).
   */
  onlineStatusOptions?: UseOnlineStatusOptions;
}

/**
 * Subscribe ke matriks ketersediaan fitur agregat. Output dimemoize
 * berdasarkan kombinasi input minimal:
 *
 *   - `consent.granted`
 *   - `useOnlineStatus().isOnline`
 *   - `providerStore.llm.primary != null` ATAU `secondary != null`
 *   - `providerStore.asrCloud != null`
 *   - `onDeviceASRReady` (parameter)
 *   - `lessonIsCached` (parameter)
 *
 * Kontrak: dua pemanggilan dengan input identik mengembalikan referensi
 * objek yang sama. Konsumer dapat melakukan `=== ` comparison untuk
 * memilih `useEffect` deps yang stabil.
 */
export function useFeatureGate(
  opts: UseFeatureGateOptions = {},
): FeatureGateOutput {
  const {
    onDeviceASRReady = false,
    lessonIsCached = false,
    onlineStatusOptions,
  } = opts;

  // Selektor granular agar perubahan field lain (mis. `hydrated`,
  // `lastError`) tidak men-trigger recompute gate.
  const consentGranted = useConsentStore((s) => s.granted);
  const llmPrimary = useProviderStore((s) => s.llm.primary);
  const llmSecondary = useProviderStore((s) => s.llm.secondary);
  const asrCloud = useProviderStore((s) => s.asrCloud);

  const { isOnline } = useOnlineStatus(onlineStatusOptions);

  // Reduce ke flag boolean stabil sebelum dimasukkan ke memo deps:
  // entry provider direpresentasikan oleh referensi objek yang dapat
  // berubah saat re-hydrate, padahal yang relevan untuk gate hanyalah
  // "ada/tidak ada".
  const hasLLMConfig = llmPrimary != null || llmSecondary != null;
  const hasASRCloudConfig = asrCloud != null;

  return useMemo(
    () =>
      featureGate({
        consentGranted,
        isOnline,
        hasLLMConfig,
        hasASRCloudConfig,
        isOnDeviceASRReady: onDeviceASRReady,
        lessonIsCached,
      }),
    [
      consentGranted,
      isOnline,
      hasLLMConfig,
      hasASRCloudConfig,
      onDeviceASRReady,
      lessonIsCached,
    ],
  );
}

/* ------------------------------------------------------------------ */
/* <DisabledControlTooltip> helper                                     */
/* ------------------------------------------------------------------ */

/**
 * Props untuk {@link DisabledControlTooltip}.
 *
 * Komponen ini sengaja **tidak** memanggil `useFeatureGate` sendiri:
 * pemanggil men-derive `disabled` dari field gate manapun yang relevan
 * (`grammarEvaluator`, `theoryExplainer`, `conversation`, dst.) sehingga
 * helper tetap reusable di luar konteks online/offline murni.
 */
export interface DisabledControlTooltipProps {
  /**
   * `true` saat kontrol harus tampak nonaktif dan menampilkan tooltip.
   * Biasanya `disabled = !featureGate.something`.
   */
  disabled: boolean;
  /**
   * Pesan tooltip dalam Bahasa Indonesia. Default mengikuti Req 12.4
   * ("Fitur memerlukan koneksi internet"). Pemanggil dapat menyesuaikan
   * untuk kasus consent (mis. "Setujui kebijakan privasi terlebih
   * dahulu") atau konfigurasi (mis. "Tambahkan kunci API LLM").
   */
  message?: string;
  /** Class tambahan untuk wrapper `<span>`. */
  className?: string;
  /** Konten kontrol yang dibungkus (button, input, dsb.). */
  children: ReactNode;
}

/**
 * Bungkus children dengan tooltip aksesibel saat `disabled=true`.
 *
 * Implementasi:
 *  - Wrapper selalu di-render sebagai `<span>` agar tidak ada layout
 *    shift saat flag berubah.
 *  - Saat `disabled=true`:
 *    - `aria-disabled="true"` diset di wrapper untuk memberi tahu
 *      pembaca layar status nonaktif (Req 12.4 menuntut keterangan
 *      yang dapat diakses).
 *    - `aria-describedby` mengikat ke node `role="tooltip"` yang berisi
 *      pesan; tooltip selalu hadir di DOM agar dibaca AT walau secara
 *      visual disembunyikan sampai hover/focus.
 *  - Saat `disabled=false`: wrapper hanya passthrough, tooltip tidak
 *    di-render sama sekali.
 *
 * Komponen ini intentionally minimal — styling tooltip diserahkan ke
 * Tailwind utility classes di task 14.3 (`<DisabledControl>`). Kontrak
 * ARIA dan teks pesan default-nya kanonik, sehingga test 11.3 dan task
 * 14.4 dapat memvalidasi konsistensinya.
 */
export function DisabledControlTooltip({
  disabled,
  message = DEFAULT_DISABLED_MESSAGE_ID,
  className,
  children,
}: DisabledControlTooltipProps): JSX.Element {
  const tooltipId = useId();
  const wrapperClass = ['relative', 'inline-block', className]
    .filter((s): s is string => Boolean(s && s.length))
    .join(' ');

  if (!disabled) {
    return <span className={wrapperClass}>{children}</span>;
  }

  return (
    <span
      className={wrapperClass}
      data-disabled="true"
      aria-disabled="true"
      aria-describedby={tooltipId}
    >
      {children}
      <span
        id={tooltipId}
        role="tooltip"
        // `pointer-events-none` agar tooltip tidak menelan klik;
        // visibility default disembunyikan dengan helper Tailwind yang
        // dipakai layer task 14.3, namun tetap accessible bagi AT.
        className="pointer-events-none absolute left-1/2 top-full z-10 mt-1 -translate-x-1/2 whitespace-nowrap rounded bg-neutral-900 px-2 py-1 text-xs text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {message}
      </span>
    </span>
  );
}
