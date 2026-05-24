/**
 * Router aplikasi (task 11.4) — peta route lengkap untuk PWA.
 *
 * Route yang didukung:
 *  - `/onboarding`               → Onboarding_Assessment (task 15)
 *  - `/`                         → Dashboard (task 19/20)
 *  - `/exercise/speaking/:id`    → SpeakingPage (task 16)
 *  - `/exercise/writing/:id`     → WritingPage (task 17)
 *  - `/conversation`             → ConversationPage (task 18)
 *  - `/history`                  → HistoryPage (task 9.x UI)
 *  - `/settings`                 → SettingsPage (task 21)
 *
 * Halaman konkret datang di task berikutnya; di sini setiap target
 * route dirender oleh komponen placeholder ringan agar shell + nav +
 * guard onboarding sudah dapat dipakai end-to-end. Placeholder
 * memakai i18n key `nav.*` yang sudah didefinisikan di task 12.4.
 *
 * Onboarding guard (`<RequireOnboarded>`):
 *  - Membungkus seluruh route post-onboarding.
 *  - Jika `profileStore.profile` masih `null` (belum onboarding dan
 *    belum di-skip → keduanya menulis ke `profileRepo`/store), maka
 *    redirect ke `/onboarding`.
 *  - Sebelum hidrasi store selesai (`hydrated === false`), guard
 *    tidak boleh redirect — ia menampilkan placeholder ringan, supaya
 *    Learner yang sudah onboarding tidak ter-flash ke `/onboarding`.
 *
 * `BrowserRouter` di-wrap pada `<AppRouter>` ini agar pemanggil
 * (`main.tsx`) cukup memasang satu komponen di bawah pohon provider.
 */

import { useEffect, type ReactNode } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
} from 'react-router-dom';

import { AppShell } from '@/ui/layout/AppShell';
import { useProfileStore } from '@/core/stores/profileStore';
import { OnboardingPage } from '@/ui/pages/Onboarding';
import { SpeakingPage } from '@/ui/pages/Speaking';
import { WritingPage } from '@/ui/pages/Writing';
import { ConversationPage } from '@/ui/pages/Conversation';
import { DashboardPage } from '@/ui/pages/Dashboard';
import { HistoryPage } from '@/ui/pages/History';
import { SettingsPage } from '@/ui/pages/Settings';
import { TheoryPage } from '@/ui/pages/Theory';

/* ------------------------------------------------------------------ */
/* Onboarding guard                                                    */
/* ------------------------------------------------------------------ */

export interface RequireOnboardedProps {
  children: ReactNode;
}

/**
 * Guard route post-onboarding. Tidak menggunakan flag eksplisit
 * `onboarded`: kondisi "sudah onboarding atau di-skip" diturunkan
 * dari kehadiran Skill_Profile di store. Hidrasi store dipicu di
 * sini (idempotent) agar guard berfungsi tanpa mengandalkan caller
 * untuk memanggil `hydrate()` lebih dulu.
 */
export function RequireOnboarded({
  children,
}: RequireOnboardedProps): JSX.Element {
  const profile = useProfileStore((s) => s.profile);
  const hydrated = useProfileStore((s) => s.hydrated);
  const hydrate = useProfileStore((s) => s.hydrate);

  useEffect(() => {
    if (!hydrated) {
      void hydrate();
    }
  }, [hydrated, hydrate]);

  // Sebelum hidrasi selesai, jangan redirect — Learner yang sudah
  // onboarding tidak boleh ter-flash ke /onboarding.
  if (!hydrated) {
    return (
      <div
        className="min-h-screen flex items-center justify-center p-6"
        data-testid="route-loading"
        aria-busy="true"
      >
        <span className="text-sm opacity-70">…</span>
      </div>
    );
  }

  if (profile === null) {
    return <Navigate to="/onboarding" replace />;
  }

  return <>{children}</>;
}

/* ------------------------------------------------------------------ */
/* Routes                                                              */
/* ------------------------------------------------------------------ */

/**
 * Definisi `<Routes>` aplikasi. Diekspos terpisah dari `<AppRouter>`
 * agar test dapat membungkusnya dengan `MemoryRouter` tanpa konflik
 * dengan `BrowserRouter`.
 */
export function AppRoutes(): JSX.Element {
  return (
    <Routes>
      {/* Onboarding tidak dibungkus AppShell maupun guard. */}
      <Route path="/onboarding" element={<OnboardingPage />} />

      <Route
        path="/"
        element={
          <RequireOnboarded>
            <AppShell>
              <DashboardPage />
            </AppShell>
          </RequireOnboarded>
        }
      />
      <Route
        path="/exercise/speaking/:id"
        element={
          <RequireOnboarded>
            <AppShell>
              <SpeakingPage />
            </AppShell>
          </RequireOnboarded>
        }
      />
      <Route
        path="/exercise/writing/:id"
        element={
          <RequireOnboarded>
            <AppShell>
              <WritingPage />
            </AppShell>
          </RequireOnboarded>
        }
      />
      <Route
        path="/conversation"
        element={
          <RequireOnboarded>
            <AppShell>
              <ConversationPage />
            </AppShell>
          </RequireOnboarded>
        }
      />
      <Route
        path="/history"
        element={
          <RequireOnboarded>
            <AppShell>
              <HistoryPage />
            </AppShell>
          </RequireOnboarded>
        }
      />
      <Route
        path="/theory"
        element={
          <RequireOnboarded>
            <AppShell>
              <TheoryPage />
            </AppShell>
          </RequireOnboarded>
        }
      />
      <Route
        path="/settings"
        element={
          <RequireOnboarded>
            <AppShell>
              <SettingsPage />
            </AppShell>
          </RequireOnboarded>
        }
      />

      {/* Fallback: rute tidak dikenal → kembali ke dashboard. */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

/**
 * Root router untuk produksi (`main.tsx`). Menggunakan `BrowserRouter`
 * sehingga URL aktual sinkron dengan history browser dan kompatibel
 * dengan navigasi PWA standalone (`navigateFallback: '/index.html'`).
 */
export function AppRouter(): JSX.Element {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
