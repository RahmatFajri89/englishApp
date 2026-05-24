/**
 * Unit test `ThemeProvider` (task 12.1).
 *
 * Memvalidasi Req 10.1, 10.2, 10.9 dan invarian DOM:
 *  - default tema `light`
 *  - toggle class `light`/`dark` di `<html>` saat berubah
 *  - persist via `preferencesRepo.mergePartial`
 *  - hidrasi nilai dari `preferencesRepo.get()` saat mount
 *  - banner "preferensi belum tersimpan" aktif bila save gagal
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

import * as preferencesRepo from '@/storage/repos/preferencesRepo';
import type { UIPrefs } from '@/domain/entities';

import {
  PreferencesPersistenceProvider,
  usePreferencesPersistence,
} from './PreferencesPersistenceProvider';
import { ThemeProvider, useTheme } from './ThemeProvider';

/** Helper: nilai UIPrefs lengkap untuk mock `get()`. */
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

/** Komponen kecil untuk membaca context di dalam test. */
function ThemeProbe(): JSX.Element {
  const { theme, setTheme, toggle } = useTheme();
  const persistence = usePreferencesPersistence();
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <span data-testid="save-failed">{String(persistence.saveFailed)}</span>
      <button onClick={() => setTheme('dark')}>set-dark</button>
      <button onClick={() => setTheme('light')}>set-light</button>
      <button onClick={toggle}>toggle</button>
    </div>
  );
}

beforeEach(() => {
  // Reset DOM state antar test.
  document.documentElement.classList.remove('light', 'dark');
});

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.classList.remove('light', 'dark');
});

describe('ThemeProvider — defaults dan hidrasi', () => {
  it('default ke "light" saat preferencesRepo belum punya record', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });

    render(
      <PreferencesPersistenceProvider>
        <ThemeProvider>
          <ThemeProbe />
        </ThemeProvider>
      </PreferencesPersistenceProvider>,
    );

    expect(screen.getByTestId('theme').textContent).toBe('light');
    // Class default segera diterapkan ke <html>.
    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    // Tunggu hidrasi async selesai untuk memastikan tidak ada late update.
    await waitFor(() => {
      expect(screen.getByTestId('theme').textContent).toBe('light');
    });
  });

  it('hidrasi tema "dark" dari preferencesRepo dan menerapkan class', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: makePrefs({ theme: 'dark' }),
    });

    render(
      <PreferencesPersistenceProvider>
        <ThemeProvider>
          <ThemeProbe />
        </ThemeProvider>
      </PreferencesPersistenceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('theme').textContent).toBe('dark');
    });
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.classList.contains('light')).toBe(false);
  });

  it('jatuh ke default light saat preferencesRepo.get() error', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: false,
      error: { kind: 'unknown', message: 'boom' },
    });

    render(
      <PreferencesPersistenceProvider>
        <ThemeProvider>
          <ThemeProbe />
        </ThemeProvider>
      </PreferencesPersistenceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('theme').textContent).toBe('light');
    });
    expect(document.documentElement.classList.contains('light')).toBe(true);
  });
});

describe('ThemeProvider — setTheme dan toggle', () => {
  it('memperbarui class <html> dan memanggil mergePartial saat setTheme', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });
    const mergeSpy = vi
      .spyOn(preferencesRepo, 'mergePartial')
      .mockResolvedValue({
        ok: true,
        value: makePrefs({ theme: 'dark' }),
      });

    render(
      <PreferencesPersistenceProvider>
        <ThemeProvider>
          <ThemeProbe />
        </ThemeProvider>
      </PreferencesPersistenceProvider>,
    );

    await act(async () => {
      screen.getByText('set-dark').click();
    });

    expect(screen.getByTestId('theme').textContent).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.classList.contains('light')).toBe(false);
    expect(mergeSpy).toHaveBeenCalledWith({ theme: 'dark' });

    await waitFor(() => {
      expect(screen.getByTestId('save-failed').textContent).toBe('false');
    });
  });

  it('toggle membalik tema antara light dan dark', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });
    vi.spyOn(preferencesRepo, 'mergePartial').mockResolvedValue({
      ok: true,
      value: makePrefs({ theme: 'dark' }),
    });

    render(
      <PreferencesPersistenceProvider>
        <ThemeProvider>
          <ThemeProbe />
        </ThemeProvider>
      </PreferencesPersistenceProvider>,
    );

    await act(async () => {
      screen.getByText('toggle').click();
    });
    expect(screen.getByTestId('theme').textContent).toBe('dark');

    await act(async () => {
      screen.getByText('toggle').click();
    });
    expect(screen.getByTestId('theme').textContent).toBe('light');
  });
});

describe('ThemeProvider — Req 10.9 banner persistensi gagal', () => {
  it('mengaktifkan saveFailed saat mergePartial gagal', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });
    vi.spyOn(preferencesRepo, 'mergePartial').mockResolvedValue({
      ok: false,
      error: { kind: 'quota_exceeded', message: 'no space' },
    });

    render(
      <PreferencesPersistenceProvider>
        <ThemeProvider>
          <ThemeProbe />
        </ThemeProvider>
      </PreferencesPersistenceProvider>,
    );

    await act(async () => {
      screen.getByText('set-dark').click();
    });

    await waitFor(() => {
      expect(screen.getByTestId('save-failed').textContent).toBe('true');
    });

    // Tema tetap diterapkan pada sesi aktif walau persistensi gagal (Req 10.9).
    expect(screen.getByTestId('theme').textContent).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });
});

describe('ThemeProvider — guards', () => {
  it('useTheme tanpa provider melempar error', () => {
    // Suppress React error boundary log noise di test ini.
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {
        /* silence */
      });

    function StandaloneProbe(): JSX.Element {
      useTheme();
      return <div />;
    }

    expect(() => render(<StandaloneProbe />)).toThrow(
      /useTheme must be used within a <ThemeProvider>/,
    );

    consoleErrorSpy.mockRestore();
  });
});
