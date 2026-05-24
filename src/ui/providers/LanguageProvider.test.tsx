/**
 * Unit test `LanguageProvider` (task 12.1).
 *
 * Memvalidasi Req 10.3, 10.4, 10.9:
 *  - default bahasa `id`
 *  - hot-swap tanpa reload (i18n + atribut html lang)
 *  - persist via `preferencesRepo.mergePartial`
 *  - resources `id`/`en` resolvable via `useTranslation`
 *  - banner saveFailed aktif saat persistensi gagal
 */

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { useTranslation } from 'react-i18next';

import * as preferencesRepo from '@/storage/repos/preferencesRepo';
import type { UIPrefs } from '@/domain/entities';
import { createI18n } from '@/ui/i18n';

import {
  PreferencesPersistenceProvider,
  usePreferencesPersistence,
} from './PreferencesPersistenceProvider';
import { LanguageProvider, useLanguage } from './LanguageProvider';

function makePrefs(overrides: Partial<UIPrefs> = {}): UIPrefs {
  return {
    id: 'ui',
    theme: 'light',
    lang: 'id',
    fontScale: 1,
    bilingualTheory: false,
    persistAudio: false,
    updatedAt: new Date('2025-01-01T00:00:00.000Z').toISOString(),
    ...overrides,
  };
}

function LangProbe(): JSX.Element {
  const { language, setLanguage, available } = useLanguage();
  const { t } = useTranslation();
  const persistence = usePreferencesPersistence();
  return (
    <div>
      <span data-testid="lang">{language}</span>
      <span data-testid="dashboard-label">{t('nav.dashboard')}</span>
      <span data-testid="save-failed">{String(persistence.saveFailed)}</span>
      <span data-testid="available">{available.join(',')}</span>
      <button onClick={() => setLanguage('en')}>set-en</button>
      <button onClick={() => setLanguage('id')}>set-id</button>
    </div>
  );
}

beforeEach(() => {
  document.documentElement.setAttribute('lang', 'id');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LanguageProvider — defaults dan hidrasi', () => {
  it('default ke "id" saat preferencesRepo belum punya record', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });

    render(
      <PreferencesPersistenceProvider>
        <LanguageProvider i18n={createI18n('id')}>
          <LangProbe />
        </LanguageProvider>
      </PreferencesPersistenceProvider>,
    );

    expect(screen.getByTestId('lang').textContent).toBe('id');
    expect(screen.getByTestId('dashboard-label').textContent).toBe('Dasbor');
    expect(document.documentElement.getAttribute('lang')).toBe('id');
  });

  it('hidrasi bahasa "en" dari preferencesRepo dan render label EN', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: makePrefs({ lang: 'en' }),
    });

    render(
      <PreferencesPersistenceProvider>
        <LanguageProvider i18n={createI18n('id')}>
          <LangProbe />
        </LanguageProvider>
      </PreferencesPersistenceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('lang').textContent).toBe('en');
    });
    await waitFor(() => {
      expect(screen.getByTestId('dashboard-label').textContent).toBe(
        'Dashboard',
      );
    });
    expect(document.documentElement.getAttribute('lang')).toBe('en');
  });

  it('mengabaikan nilai lang yang tidak didukung dari storage', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      // Cast paksa: simulasi data korup di storage.
      value: makePrefs({ lang: 'fr' as UIPrefs['lang'] }),
    });

    render(
      <PreferencesPersistenceProvider>
        <LanguageProvider i18n={createI18n('id')}>
          <LangProbe />
        </LanguageProvider>
      </PreferencesPersistenceProvider>,
    );

    // Tetap pada default `id` karena `'fr'` tidak supported.
    await waitFor(() => {
      expect(screen.getByTestId('lang').textContent).toBe('id');
    });
    expect(screen.getByTestId('dashboard-label').textContent).toBe('Dasbor');
  });
});

describe('LanguageProvider — hot-swap tanpa reload (Req 10.4)', () => {
  it('mengubah bahasa render dan atribut <html lang> saat setLanguage', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });
    const mergeSpy = vi
      .spyOn(preferencesRepo, 'mergePartial')
      .mockResolvedValue({
        ok: true,
        value: makePrefs({ lang: 'en' }),
      });

    render(
      <PreferencesPersistenceProvider>
        <LanguageProvider i18n={createI18n('id')}>
          <LangProbe />
        </LanguageProvider>
      </PreferencesPersistenceProvider>,
    );

    expect(screen.getByTestId('dashboard-label').textContent).toBe('Dasbor');

    await act(async () => {
      screen.getByText('set-en').click();
    });

    await waitFor(() => {
      expect(screen.getByTestId('lang').textContent).toBe('en');
    });
    await waitFor(() => {
      expect(screen.getByTestId('dashboard-label').textContent).toBe(
        'Dashboard',
      );
    });
    expect(document.documentElement.getAttribute('lang')).toBe('en');
    expect(mergeSpy).toHaveBeenCalledWith({ lang: 'en' });
  });
});

describe('LanguageProvider — Req 10.9 banner persistensi gagal', () => {
  it('mengaktifkan saveFailed saat mergePartial gagal', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });
    vi.spyOn(preferencesRepo, 'mergePartial').mockResolvedValue({
      ok: false,
      error: { kind: 'unknown', message: 'idb closed' },
    });

    render(
      <PreferencesPersistenceProvider>
        <LanguageProvider i18n={createI18n('id')}>
          <LangProbe />
        </LanguageProvider>
      </PreferencesPersistenceProvider>,
    );

    await act(async () => {
      screen.getByText('set-en').click();
    });

    await waitFor(() => {
      expect(screen.getByTestId('save-failed').textContent).toBe('true');
    });

    // Bahasa tetap diterapkan untuk sesi aktif walau persistensi gagal.
    expect(screen.getByTestId('lang').textContent).toBe('en');
    expect(screen.getByTestId('dashboard-label').textContent).toBe('Dashboard');
  });
});

describe('LanguageProvider — guards', () => {
  it('useLanguage tanpa provider melempar error', () => {
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {
        /* silence */
      });

    function StandaloneProbe(): JSX.Element {
      useLanguage();
      return <div />;
    }

    expect(() => render(<StandaloneProbe />)).toThrow(
      /useLanguage must be used within a <LanguageProvider>/,
    );
    consoleErrorSpy.mockRestore();
  });

  it('mengekspos daftar bahasa yang didukung', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });

    render(
      <PreferencesPersistenceProvider>
        <LanguageProvider i18n={createI18n('id')}>
          <LangProbe />
        </LanguageProvider>
      </PreferencesPersistenceProvider>,
    );

    expect(screen.getByTestId('available').textContent).toBe('id,en');
  });
});
