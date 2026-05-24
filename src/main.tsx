/* eslint-disable react-refresh/only-export-components -- entry file is not a component module */
import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';

import {
  PreferencesPersistenceProvider,
  ThemeProvider,
  LanguageProvider,
  FontScaleProvider,
} from '@/ui/providers';
import { AppRouter } from '@/core/router';
import { registerServiceWorker } from '@/pwa/registerSW';
import { runScheduler as runDeletionScheduler } from '@/storage/pendingDeletionScheduler';
import { scheduleRetention } from '@/storage/retention/scheduleRetention';
import { seedLessonsIfEmpty } from '@/storage/seed/seedLessons';

/**
 * Root composition (task 11.4 + task 12.1).
 *
 * Urutan provider:
 *  1. `PreferencesPersistenceProvider` — di paling luar, supaya
 *     Theme/Language/FontScale dapat memanggil
 *     `markSaveResult()` saat persist gagal (Req 10.9).
 *  2. `ThemeProvider`, `LanguageProvider`, `FontScaleProvider` —
 *     hidrasi awal dari `preferencesRepo` dan menerapkan preferensi
 *     ke DOM (`<html class>`, `<html lang>`, CSS var `--font-scale`).
 *  3. `AppRouter` — `BrowserRouter` + `<Routes>` lengkap dengan guard
 *     onboarding. AppShell hanya dipasang pada route post-onboarding.
 */
function Root(): JSX.Element {
  return (
    <PreferencesPersistenceProvider>
      <ThemeProvider>
        <LanguageProvider>
          <FontScaleProvider>
            <AppRouter />
          </FontScaleProvider>
        </LanguageProvider>
      </ThemeProvider>
    </PreferencesPersistenceProvider>
  );
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found in index.html');
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);

// Registrasi service worker (task 13.1) setelah React mount.
// `registerServiceWorker` sudah no-op di environment tanpa
// `navigator.serviceWorker` (jsdom test) maupun mode `test`.
// Fail-soft: aplikasi tetap berjalan meskipun PWA install ditolak.
void registerServiceWorker();

// Background jobs startup (task 9.4 retention + task 19.4 pending deletion).
// Keduanya fail-soft: kegagalan tidak memblokir startup UI.
//
// Scheduler dipanggil tanpa `resolveUrl` resolver di sini — request akan
// di-`reschedule` dengan reason `provider_unresolved`. Settings/UI yang
// memiliki akses ke providerStore dapat memanggil ulang `runScheduler`
// dengan resolver lengkap saat Learner aktif.
if (import.meta.env.MODE !== 'test') {
  // Seed lesson catalog kalau belum ada (first-time user).
  void seedLessonsIfEmpty()
    .then((result) => {
      if (result.seeded) {
        console.info(`[EngLearn] ${result.message}`);
      }
    })
    .catch((err) => {
      console.warn('[EngLearn] Lesson seed gagal:', err);
    });

  void scheduleRetention();
  void runDeletionScheduler();

  // Coba ulang antrian saat online pulih (Req 11.11 + 12.5).
  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      void runDeletionScheduler();
    });
  }
}
