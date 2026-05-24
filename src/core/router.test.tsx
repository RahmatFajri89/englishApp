/**
 * Unit test untuk router dan onboarding guard (task 11.4).
 *
 * Memvalidasi:
 *  - Profile `null` post-hidrasi → redirect ke `/onboarding`.
 *  - Profile non-null post-hidrasi → render halaman post-onboarding.
 *  - Sebelum hidrasi selesai, guard tidak ter-flash redirect.
 *  - Route placeholder lengkap (speaking/writing dengan param id,
 *    conversation, history, settings) reachable.
 *  - Onboarding route tidak dibungkus AppShell (tidak ada bottom nav).
 *  - Path tidak dikenal di-redirect ke `/`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import * as profileRepo from '@/storage/repos/profileRepo';
import * as goalsRepo from '@/storage/repos/goalsRepo';
import * as attemptsRepo from '@/storage/repos/attemptsRepo';
import * as lessonsRepo from '@/storage/repos/lessonsRepo';
import * as srsRepo from '@/storage/repos/srsRepo';
import * as dailyGoalRepo from '@/storage/repos/dailyGoalRepo';
import * as consentRepo from '@/storage/repos/consentRepo';
import * as providerRepo from '@/storage/repos/providerRepo';
import { useProfileStore } from '@/core/stores/profileStore';

import { AppRoutes } from './router';
import {
  PreferencesPersistenceProvider,
  ThemeProvider,
  LanguageProvider,
  FontScaleProvider,
} from '@/ui/providers';
import * as preferencesRepo from '@/storage/repos/preferencesRepo';
import type { SkillProfile } from '@/domain/entities';

function makeProfile(overrides: Partial<SkillProfile> = {}): SkillProfile {
  return {
    id: 'current',
    scores: {
      pronunciation: 50,
      grammar: 50,
      vocabulary: 50,
      fluency: 50,
      writing_coherence: 50,
      writing_mechanics: 50,
    },
    evaluatedCount: {
      pronunciation: 0,
      grammar: 0,
      vocabulary: 0,
      fluency: 0,
      writing_coherence: 0,
      writing_mechanics: 0,
    },
    cefr: 'B1',
    verified: false,
    version: 1,
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** Reset store antar test agar state tidak bocor. */
function resetProfileStore(): void {
  useProfileStore.setState({
    profile: null,
    cefr: null,
    goals: [],
    verified: false,
    hydrated: false,
    lastSaveError: null,
  });
}

/** Bungkus tree dengan provider minimum agar `useTranslation` dkk berfungsi. */
function renderWithProviders(initialEntries: string[]): void {
  // Bungkus dengan act() — hidrasi store profile akan trigger setState
  // setelah Promise resolve, sehingga tanpa act() RTL warning muncul.
  // `waitFor` di dalam test tetap diperlukan untuk menunggu state final.
  act(() => {
    render(
      <PreferencesPersistenceProvider>
        <ThemeProvider initialTheme="light">
          <LanguageProvider initialLanguage="id">
            <FontScaleProvider initialFontScale={1}>
              <MemoryRouter initialEntries={initialEntries}>
                <AppRoutes />
              </MemoryRouter>
            </FontScaleProvider>
          </LanguageProvider>
        </ThemeProvider>
      </PreferencesPersistenceProvider>,
    );
  });
}

beforeEach(() => {
  resetProfileStore();
  // Default mocks: tidak ada record preferences/profile/goals.
  vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
    ok: true,
    value: undefined,
  });
  // Mock repo bantuan yang halaman konkret panggil saat mount agar test
  // tidak menyentuh fake-indexeddb dan render selesai cepat.
  vi.spyOn(attemptsRepo, 'listByDateRange').mockResolvedValue({
    ok: true,
    value: [],
  });
  vi.spyOn(lessonsRepo, 'getCatalog').mockResolvedValue({
    ok: true,
    value: [],
  });
  vi.spyOn(lessonsRepo, 'getById').mockResolvedValue({
    ok: true,
    value: undefined,
  });
  vi.spyOn(srsRepo, 'listAll').mockResolvedValue({ ok: true, value: [] });
  vi.spyOn(srsRepo, 'countDue').mockResolvedValue({ ok: true, value: 0 });
  vi.spyOn(dailyGoalRepo, 'get').mockResolvedValue({
    ok: true,
    value: undefined,
  });
  vi.spyOn(consentRepo, 'get').mockResolvedValue({
    ok: true,
    value: undefined,
  });
  vi.spyOn(providerRepo, 'get').mockResolvedValue({
    ok: true,
    value: undefined,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  resetProfileStore();
});

describe('Router — onboarding guard', () => {
  it('redirect ke /onboarding ketika profile masih null setelah hidrasi', async () => {
    vi.spyOn(profileRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });
    vi.spyOn(goalsRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });

    renderWithProviders(['/']);

    await waitFor(() => {
      expect(screen.getByTestId('page-onboarding')).toBeInTheDocument();
    });
    // Tidak ada AppShell di onboarding.
    expect(screen.queryByTestId('app-shell')).not.toBeInTheDocument();
  });

  it('render dashboard ketika profile sudah ada', async () => {
    vi.spyOn(profileRepo, 'get').mockResolvedValue({
      ok: true,
      value: makeProfile(),
    });
    vi.spyOn(goalsRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });

    renderWithProviders(['/']);

    await waitFor(() => {
      expect(screen.getByTestId('app-shell')).toBeInTheDocument();
    });
    expect(screen.getByTestId('dashboard-page')).toBeInTheDocument();
  });

  it('menampilkan loading sebelum hidrasi (tidak ter-flash redirect)', async () => {
    // Bikin promise yang tertahan agar hydrate tidak segera selesai.
    let resolveProfile: (v: {
      ok: true;
      value: SkillProfile;
    }) => void = () => {};
    vi.spyOn(profileRepo, 'get').mockReturnValue(
      new Promise((resolve) => {
        resolveProfile = resolve as typeof resolveProfile;
      }),
    );
    vi.spyOn(goalsRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });

    renderWithProviders(['/history']);

    // Selama pending, guard menampilkan placeholder loading; tidak ada
    // redirect ke onboarding.
    expect(screen.getByTestId('route-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('page-onboarding')).not.toBeInTheDocument();

    // Resolve hidrasi dengan profile valid → render halaman target.
    resolveProfile({ ok: true, value: makeProfile() });
    await waitFor(() => {
      expect(screen.getByTestId('history-page')).toBeInTheDocument();
    });
  });
});

describe('Router — peta route', () => {
  beforeEach(() => {
    vi.spyOn(profileRepo, 'get').mockResolvedValue({
      ok: true,
      value: makeProfile(),
    });
    vi.spyOn(goalsRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });
  });

  it('rute speaking exercise dengan param :id reachable', async () => {
    renderWithProviders(['/exercise/speaking/lesson-42']);
    await waitFor(() => {
      expect(screen.getByTestId('speaking-page')).toBeInTheDocument();
    });
  });

  it('rute writing exercise dengan param :id reachable', async () => {
    renderWithProviders(['/exercise/writing/abc']);
    await waitFor(() => {
      expect(screen.getByTestId('writing-page')).toBeInTheDocument();
    });
  });

  it('rute conversation, history, settings ditampilkan dalam AppShell', async () => {
    for (const path of ['/conversation', '/history', '/settings']) {
      resetProfileStore();
      const { unmount } = render(
        <PreferencesPersistenceProvider>
          <ThemeProvider initialTheme="light">
            <LanguageProvider initialLanguage="id">
              <FontScaleProvider initialFontScale={1}>
                <MemoryRouter initialEntries={[path]}>
                  <AppRoutes />
                </MemoryRouter>
              </FontScaleProvider>
            </LanguageProvider>
          </ThemeProvider>
        </PreferencesPersistenceProvider>,
      );
      await waitFor(() => {
        expect(screen.getByTestId('app-shell')).toBeInTheDocument();
      });
      unmount();
    }
  });

  it('path yang tidak dikenal di-redirect ke /', async () => {
    renderWithProviders(['/this/does/not/exist']);
    await waitFor(() => {
      expect(screen.getByTestId('dashboard-page')).toBeInTheDocument();
    });
  });

  it('rute /onboarding accessible secara langsung tanpa guard', async () => {
    // Walau profile sudah ada, /onboarding tetap dapat diakses (mis. untuk
    // re-do asesmen di Settings task 21). Tidak ada redirect-loop.
    renderWithProviders(['/onboarding']);
    await waitFor(() => {
      expect(screen.getByTestId('page-onboarding')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('app-shell')).not.toBeInTheDocument();
  });
});
