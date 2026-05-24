/**
 * Install prompt PWA capture (task 13.2).
 *
 * Sumber kebenaran:
 *   - design.md > 1.3 "Tema, i18n, Aksesibilitas" dan
 *     design.md > Section 6 "Service Worker (PWA)" — manifest +
 *     service worker memenuhi kriteria install PWA (Req 10.8).
 *   - tasks.md > 13.2 — tangkap event `beforeinstallprompt`,
 *     tampilkan tombol "Install" di Settings.
 *
 * Validates Requirements 10.8, 12.4.
 *
 * Tugas modul:
 *   1. Mendaftar listener `beforeinstallprompt` se-dini mungkin (saat
 *      modul di-import) supaya event tidak terlewat — Chromium
 *      memunculkan event ini hanya sekali per kunjungan, sebelum
 *      komponen UI Settings sempat di-mount.
 *   2. Menyimpan `BeforeInstallPromptEvent` ke state modul-level dan
 *      menotifikasi subscriber (hook React, panggilan async lainnya).
 *   3. Membersihkan state saat browser memunculkan event `appinstalled`
 *      sehingga UI menyembunyikan tombol "Install".
 *   4. Menyediakan API imperatif (`getInstallPromptHandle`) untuk
 *      konteks non-React, dan hook `useInstallPrompt` untuk UI.
 *
 * Catatan tipe: `BeforeInstallPromptEvent` belum standar (Chromium
 * proposal); kita mendeklarasikan shape minimal yang dipakai sesuai
 * dokumentasi MDN/Chromium.
 */

import { useCallback, useEffect, useState } from 'react';

/* ------------------------------------------------------------------ */
/* Types                                                              */
/* ------------------------------------------------------------------ */

/** Outcome dari prompt install — sama untuk semua platform. */
export type InstallOutcome = 'accepted' | 'dismissed';

/**
 * Subset event `beforeinstallprompt` yang kita pakai. Field opsional di
 * spec asli (`platforms`, `userChoice`, `prompt()`) seluruhnya
 * diperlukan untuk memunculkan dialog install dan menunggu hasilnya.
 *
 * Spec referensi:
 *   https://developer.mozilla.org/en-US/docs/Web/API/BeforeInstallPromptEvent
 */
export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: ReadonlyArray<string>;
  readonly userChoice: Promise<{
    outcome: InstallOutcome;
    platform: string;
  }>;
  prompt(): Promise<void>;
}

/**
 * Kontrak handle yang dipakai UI untuk men-trigger dialog install.
 *
 * - `canInstall` benar bila browser sudah memunculkan event
 *   `beforeinstallprompt` dan event tersebut belum dikonsumsi.
 * - `prompt()` memunculkan dialog. Setelah dialog ditutup, event
 *   tidak dapat dipakai ulang (W3C spec); hook akan menyetel
 *   `canInstall=false`.
 */
export interface InstallPromptHandle {
  canInstall: boolean;
  prompt: () => Promise<InstallOutcome>;
}

/* ------------------------------------------------------------------ */
/* Module-level state                                                 */
/* ------------------------------------------------------------------ */

/**
 * Event yang ditahan untuk dipakai nanti. `null` saat:
 *   - Browser belum memunculkan event (mis. PWA sudah ter-install,
 *     kriteria install belum terpenuhi, atau user agent tidak
 *     mendukung — Safari).
 *   - Event sudah dikonsumsi via `prompt()`.
 *   - Browser memberi tahu bahwa aplikasi telah ter-install (event
 *     `appinstalled`).
 */
let deferredEvent: BeforeInstallPromptEvent | null = null;

/** Idempotency: jangan attach listener dua kali. */
let listenersAttached = false;

/** Subscriber callback yang dipanggil setiap state berubah. */
const subscribers = new Set<() => void>();

/* ------------------------------------------------------------------ */
/* Internal helpers                                                   */
/* ------------------------------------------------------------------ */

function notifySubscribers(): void {
  for (const fn of subscribers) {
    try {
      fn();
    } catch {
      // Subscriber yang salah tidak boleh menghentikan yang lain.
    }
  }
}

function handleBeforeInstallPrompt(event: Event): void {
  // Cegah Chromium memunculkan mini-banner default — kita ingin
  // memunculkan dialog hanya ketika Learner menekan tombol "Install"
  // di Settings.
  event.preventDefault();
  deferredEvent = event as BeforeInstallPromptEvent;
  notifySubscribers();
}

function handleAppInstalled(): void {
  deferredEvent = null;
  notifySubscribers();
}

/**
 * Pasang listener pada `window` jika belum terpasang. Aman dipanggil
 * berulang kali (idempotent). No-op di environment tanpa `window`
 * (mis. SSR; jsdom tetap menyediakan `window`).
 */
function ensureListenersAttached(): void {
  if (listenersAttached) return;
  if (typeof window === 'undefined') return;
  window.addEventListener(
    'beforeinstallprompt',
    handleBeforeInstallPrompt as EventListener,
  );
  window.addEventListener('appinstalled', handleAppInstalled);
  listenersAttached = true;
}

// Attach segera saat modul dimuat sehingga event yang dikirim browser
// SEBELUM React mount tetap tertangkap. Idempotent — aman dipanggil
// ulang oleh hook/getter.
ensureListenersAttached();

/**
 * Konsumsi `deferredEvent`: panggil `prompt()`, tunggu `userChoice`,
 * dan reset state ke `null`. Membersihkan handle baik pada hasil
 * `accepted` maupun `dismissed` karena spec melarang reuse event.
 */
async function consumeDeferredEvent(): Promise<InstallOutcome> {
  const ev = deferredEvent;
  if (!ev) return 'dismissed';
  try {
    await ev.prompt();
    const choice = await ev.userChoice;
    return choice.outcome;
  } catch {
    // Browser bisa melempar bila event sudah pernah dipakai atau
    // dialog ditolak oleh kebijakan agent — perlakukan sebagai
    // dismissed agar UI tidak nge-hang.
    return 'dismissed';
  } finally {
    deferredEvent = null;
    notifySubscribers();
  }
}

/* ------------------------------------------------------------------ */
/* Public API                                                         */
/* ------------------------------------------------------------------ */

/**
 * Mengembalikan handle install prompt jika browser sudah menyiapkan
 * event, atau `null` bila belum (atau sudah dikonsumsi).
 *
 * Async (Promise) supaya konsisten dengan kontrak modul lain di
 * `src/pwa` dan supaya caller dapat melakukan `await` tanpa
 * branching ekstra. State sudah tersedia secara sinkron di memori,
 * sehingga Promise teresolve pada microtask berikutnya.
 */
export async function getInstallPromptHandle(): Promise<InstallPromptHandle | null> {
  ensureListenersAttached();
  if (!deferredEvent) return null;
  return {
    canInstall: true,
    prompt: () => consumeDeferredEvent(),
  };
}

/**
 * Hook React: mengembalikan `{ canInstall, prompt }` yang reaktif
 * terhadap event `beforeinstallprompt` / `appinstalled`.
 *
 * Penggunaan tipikal di Settings:
 *   ```tsx
 *   const { canInstall, prompt } = useInstallPrompt();
 *   <button disabled={!canInstall} onClick={() => prompt()}>
 *     Install aplikasi
 *   </button>
 *   ```
 */
export function useInstallPrompt(): InstallPromptHandle {
  ensureListenersAttached();
  const [canInstall, setCanInstall] = useState<boolean>(
    () => deferredEvent !== null,
  );

  useEffect(() => {
    const update = (): void => setCanInstall(deferredEvent !== null);
    subscribers.add(update);
    // Sinkronkan dengan state terkini — event mungkin sudah dipancarkan
    // antara render pertama (yang membaca initial state via lazy init)
    // dan effect ini terpasang.
    update();
    return () => {
      subscribers.delete(update);
    };
  }, []);

  const prompt = useCallback(
    (): Promise<InstallOutcome> => consumeDeferredEvent(),
    [],
  );

  return { canInstall, prompt };
}

/* ------------------------------------------------------------------ */
/* Test seam                                                          */
/* ------------------------------------------------------------------ */

/**
 * Reset state modul untuk test. Tidak boleh dipakai di kode produksi.
 * Membersihkan event yang ditahan dan subscriber list, namun
 * mempertahankan listener `window` agar test berikutnya tetap dapat
 * menerima event yang dipancarkan ulang ke instance modul yang sama.
 */
export function __resetInstallPromptForTests(): void {
  deferredEvent = null;
  subscribers.clear();
  // Sengaja tidak melepas listener `window`: test re-import modul dapat
  // berakibat listener ganda. Cukup reset state internal.
}
