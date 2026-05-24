/**
 * `useOnlineStatus` — connectivity hook untuk App Core.
 *
 * Sumber kebenaran:
 *   - design.md > Section 2.2 (Connectivity).
 *   - tasks.md > 11.2.
 *   - requirements.md > Requirement 12 (Acceptance Criteria 12.5):
 *     "WHEN koneksi internet pulih kembali, THE System SHALL
 *      mengaktifkan kembali kontrol yang membutuhkan layanan online
 *      dalam waktu maksimum 5 detik tanpa interaksi tambahan dari
 *      Learner dan menghapus indikator status offline."
 *
 * Tugas hook:
 *   1. Subscribe ke event `online`/`offline` browser.
 *   2. Opsional: probe ringan ke endpoint LLM via `HEAD` (mode `no-cors`)
 *      untuk mendeteksi captive portal — browser melaporkan online tapi
 *      sebenarnya jaringan diblokir.
 *   3. Debounce transisi (default 200ms) agar tidak flapping di koneksi
 *      yang tidak stabil.
 *   4. Saat status pulih, terapkan dalam ≤5 detik (Req 12.5). Anggaran
 *      pipeline default: 200ms debounce + ≤3000ms probe = ≤3.2s.
 *
 * Hook ini **hanya menyediakan** `isOnline`. Konsumer (mis.
 * `useFeatureGate` di task 11.3) bertanggung jawab memanggil
 * `featureGate({ isOnline, ... })` ketika nilainya berubah; React
 * re-render otomatis menjadi mekanisme dispatch.
 *
 * _Requirements: 12.5_
 */

import { useEffect, useRef, useState } from 'react';

import type { ISODate } from '@/domain/types';

/**
 * Konfigurasi opsional untuk perilaku probe & debounce. Semua
 * parameter punya default yang aman; pemanggil hanya perlu meng-override
 * jika ingin men-tweak performa atau memasok `fetchImpl` di test.
 */
export interface UseOnlineStatusOptions {
  /**
   * URL yang diprobe via `HEAD` untuk verifikasi konektivitas penuh
   * (deteksi captive portal). Jika tidak diset, hook hanya bergantung
   * pada event browser `online`/`offline`.
   *
   * Disarankan diisi dengan endpoint penyedia LLM aktif (mis.
   * `https://api.groq.com/openai/v1`) sesuai design.md §2.2.
   */
  probeUrl?: string;

  /**
   * Timeout per probe (ms). Probe yang melebihi nilai ini di-abort
   * dan dianggap gagal (offline/captive portal).
   * @default 3000
   */
  probeTimeoutMs?: number;

  /**
   * Debounce window (ms) untuk meredam flapping. Setiap event
   * `online`/`offline` baru me-reset timer.
   * @default 200
   */
  debounceMs?: number;

  /**
   * Interval probe periodik (ms) saat `probeUrl` diset. Mendeteksi
   * captive portal yang muncul tanpa event browser. Set `0` untuk
   * mematikan probe periodik.
   * @default 30000
   */
  probeIntervalMs?: number;

  /**
   * Override `fetch` untuk testing. Default `globalThis.fetch`.
   */
  fetchImpl?: typeof fetch;
}

/**
 * Snapshot status konektivitas yang dikembalikan hook.
 */
export interface OnlineStatus {
  /** True jika browser online ATAU probe terakhir sukses (jika probeUrl diset). */
  isOnline: boolean;
  /** Timestamp ISO terakhir kali state diperbarui (event atau probe). */
  lastChecked: ISODate;
}

const DEFAULT_DEBOUNCE_MS = 200;
const DEFAULT_PROBE_TIMEOUT_MS = 3000;
const DEFAULT_PROBE_INTERVAL_MS = 30_000;

/** Snapshot awal `navigator.onLine`. Default `true` jika `navigator` tidak tersedia (SSR). */
function readNavigatorOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  // `navigator.onLine === false` baru menandakan offline; nilai `undefined`
  // di environment terbatas dianggap online agar tidak men-disable kontrol
  // tanpa alasan jelas.
  return navigator.onLine !== false;
}

function nowIso(): ISODate {
  return new Date().toISOString();
}

/**
 * Subscribe ke status konektivitas perangkat dengan debouncing dan
 * deteksi captive portal opsional.
 */
export function useOnlineStatus(
  opts: UseOnlineStatusOptions = {},
): OnlineStatus {
  const {
    probeUrl,
    probeTimeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
    debounceMs = DEFAULT_DEBOUNCE_MS,
    probeIntervalMs = DEFAULT_PROBE_INTERVAL_MS,
    fetchImpl,
  } = opts;

  const [status, setStatus] = useState<OnlineStatus>(() => ({
    isOnline: readNavigatorOnline(),
    lastChecked: nowIso(),
  }));

  // Ref ke `fetchImpl` agar perubahan referensi (mis. mock berubah di
  // test) tidak men-trigger re-subscribe efek utama.
  const fetchRef = useRef<typeof fetch | undefined>(fetchImpl);
  fetchRef.current = fetchImpl;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let mounted = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let intervalTimer: ReturnType<typeof setInterval> | null = null;
    let activeProbe: AbortController | null = null;

    const apply = (next: boolean): void => {
      if (!mounted) return;
      setStatus((prev) =>
        prev.isOnline === next
          ? { ...prev, lastChecked: nowIso() }
          : { isOnline: next, lastChecked: nowIso() },
      );
    };

    /**
     * Jalankan probe HEAD ke `probeUrl`. Mengembalikan `true` jika
     * fetch tidak throw (response apa pun, termasuk opaque dari
     * `mode: 'no-cors'`, dianggap sebagai bukti konektivitas).
     *
     * Captive portal yang memblokir/redirect cross-origin biasanya
     * akan membuat fetch melempar (CORS / network error) atau ter-abort
     * via timeout.
     */
    const runProbe = async (): Promise<boolean> => {
      if (!probeUrl) return true;
      // Batalkan probe sebelumnya jika masih in-flight.
      activeProbe?.abort();
      const controller = new AbortController();
      activeProbe = controller;
      const timeoutId = setTimeout(
        () => controller.abort(),
        probeTimeoutMs > 0 ? probeTimeoutMs : 1,
      );
      const fetcher = fetchRef.current ?? globalThis.fetch;
      try {
        await fetcher(probeUrl, {
          method: 'HEAD',
          // `no-cors` agar endpoint LLM lintas origin tetap dapat
          // dijangkau tanpa memerlukan header CORS khusus. Response
          // opaque sudah cukup untuk verifikasi konektivitas (Req 12.5).
          mode: 'no-cors',
          cache: 'no-store',
          // Jangan kirim cookie/credentials apa pun — probe tidak butuh
          // autentikasi dan ini menjaga privasi sesi Learner.
          credentials: 'omit',
          signal: controller.signal,
        });
        return true;
      } catch {
        return false;
      } finally {
        clearTimeout(timeoutId);
        if (activeProbe === controller) activeProbe = null;
      }
    };

    /**
     * Jadwalkan transisi state dengan debounce. Saat target `true` dan
     * `probeUrl` tersedia, lakukan probe dulu — gagalnya probe artinya
     * kita masih di balik captive portal walau browser bilang online.
     */
    const scheduleTransition = (target: boolean): void => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        if (!mounted) return;
        if (target) {
          if (probeUrl) {
            void runProbe().then((reachable) => apply(reachable));
          } else {
            apply(true);
          }
        } else {
          apply(false);
        }
      }, debounceMs);
    };

    const onOnline = (): void => scheduleTransition(true);
    const onOffline = (): void => scheduleTransition(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    // Probe periodik mendeteksi captive portal yang muncul tanpa event
    // browser (mis. token Wi-Fi hotspot baru saja kedaluwarsa).
    if (probeUrl && probeIntervalMs > 0) {
      intervalTimer = setInterval(() => {
        void runProbe().then((reachable) => apply(reachable));
      }, probeIntervalMs);
    }

    return () => {
      mounted = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (debounceTimer) clearTimeout(debounceTimer);
      if (intervalTimer) clearInterval(intervalTimer);
      activeProbe?.abort();
    };
  }, [probeUrl, probeTimeoutMs, debounceMs, probeIntervalMs]);

  return status;
}
