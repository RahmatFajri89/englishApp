/**
 * Unit test `FontScaleProvider` (task 12.1).
 *
 * Memvalidasi Req 10.5, 10.9:
 *  - default 1.0 saat preferencesRepo kosong
 *  - CSS variable `--font-scale` di `<html>` selalu sinkron dengan state
 *  - input numerik bebas di-snap ke {0.75, 1, 1.25, 1.5, 1.75, 2}
 *  - persist via `preferencesRepo.mergePartial`
 *  - saveFailed aktif saat mergePartial gagal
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
import {
  FontScaleProvider,
  useFontScale,
  type FontScale,
} from './FontScaleProvider';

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

function FontScaleProbe({
  onSet,
}: {
  onSet?: (returned: FontScale) => void;
} = {}): JSX.Element {
  const { fontScale, setFontScale, available } = useFontScale();
  const persistence = usePreferencesPersistence();
  return (
    <div>
      <span data-testid="scale">{String(fontScale)}</span>
      <span data-testid="save-failed">{String(persistence.saveFailed)}</span>
      <span data-testid="available">{available.join(',')}</span>
      <button
        onClick={() => {
          const r = setFontScale(1.5);
          onSet?.(r);
        }}
      >
        set-1.5
      </button>
      <button
        onClick={() => {
          // Nilai tidak dalam daftar diskret — harus disnap ke 1.5.
          const r = setFontScale(1.6);
          onSet?.(r);
        }}
      >
        set-1.6-snap-to-1.5
      </button>
      <button
        onClick={() => {
          // Nilai tidak dalam daftar diskret — harus disnap ke 1.75.
          const r = setFontScale(1.7);
          onSet?.(r);
        }}
      >
        set-1.7-snap-to-1.75
      </button>
      <button
        onClick={() => {
          // Nilai di luar rentang — harus disnap ke 2 (terdekat).
          const r = setFontScale(3);
          onSet?.(r);
        }}
      >
        set-3-snap-to-2
      </button>
    </div>
  );
}

beforeEach(() => {
  document.documentElement.style.removeProperty('--font-scale');
});

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.style.removeProperty('--font-scale');
});

describe('FontScaleProvider — defaults dan hidrasi', () => {
  it('default ke 1.0 saat preferencesRepo belum punya record', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });

    render(
      <PreferencesPersistenceProvider>
        <FontScaleProvider>
          <FontScaleProbe />
        </FontScaleProvider>
      </PreferencesPersistenceProvider>,
    );

    expect(screen.getByTestId('scale').textContent).toBe('1');
    expect(
      document.documentElement.style.getPropertyValue('--font-scale'),
    ).toBe('1');
  });

  it('hidrasi nilai dari preferencesRepo dan menerapkan CSS variable', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: makePrefs({ fontScale: 1.5 }),
    });

    render(
      <PreferencesPersistenceProvider>
        <FontScaleProvider>
          <FontScaleProbe />
        </FontScaleProvider>
      </PreferencesPersistenceProvider>,
    );

    // Tunggu hidrasi async + useEffect commit; CSS variable di-update
    // dalam useEffect yang men-trigger setelah render commit.
    await waitFor(() => {
      expect(screen.getByTestId('scale').textContent).toBe('1.5');
      expect(
        document.documentElement.style.getPropertyValue('--font-scale'),
      ).toBe('1.5');
    });
  });
});

describe('FontScaleProvider — snap dan persist (Req 10.5)', () => {
  it('men-set nilai diskret dan menulis ke preferencesRepo', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });
    const mergeSpy = vi
      .spyOn(preferencesRepo, 'mergePartial')
      .mockResolvedValue({
        ok: true,
        value: makePrefs({ fontScale: 1.5 }),
      });

    let returned: FontScale | undefined;
    render(
      <PreferencesPersistenceProvider>
        <FontScaleProvider>
          <FontScaleProbe
            onSet={(r) => {
              returned = r;
            }}
          />
        </FontScaleProvider>
      </PreferencesPersistenceProvider>,
    );

    await act(async () => {
      screen.getByText('set-1.5').click();
    });

    expect(returned).toBe(1.5);
    expect(screen.getByTestId('scale').textContent).toBe('1.5');
    expect(
      document.documentElement.style.getPropertyValue('--font-scale'),
    ).toBe('1.5');
    expect(mergeSpy).toHaveBeenCalledWith({ fontScale: 1.5 });
  });

  it('snap input non-diskret ke nilai terdekat sesuai FONT_SCALES', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });
    vi.spyOn(preferencesRepo, 'mergePartial').mockResolvedValue({
      ok: true,
      value: makePrefs({ fontScale: 1.5 }),
    });

    let returned: FontScale | undefined;
    render(
      <PreferencesPersistenceProvider>
        <FontScaleProvider>
          <FontScaleProbe
            onSet={(r) => {
              returned = r;
            }}
          />
        </FontScaleProvider>
      </PreferencesPersistenceProvider>,
    );

    // 1.6 → terdekat ke 1.5 (jarak 0.1) vs 1.75 (jarak 0.15).
    await act(async () => {
      screen.getByText('set-1.6-snap-to-1.5').click();
    });
    expect(returned).toBe(1.5);
    expect(screen.getByTestId('scale').textContent).toBe('1.5');
  });

  it('snap input non-diskret ke 1.75 saat lebih dekat ke 1.75', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });
    vi.spyOn(preferencesRepo, 'mergePartial').mockResolvedValue({
      ok: true,
      value: makePrefs({ fontScale: 1.75 }),
    });

    let returned: FontScale | undefined;
    render(
      <PreferencesPersistenceProvider>
        <FontScaleProvider>
          <FontScaleProbe
            onSet={(r) => {
              returned = r;
            }}
          />
        </FontScaleProvider>
      </PreferencesPersistenceProvider>,
    );

    // 1.7 → terdekat ke 1.75 (jarak 0.05) vs 1.5 (jarak 0.2).
    await act(async () => {
      screen.getByText('set-1.7-snap-to-1.75').click();
    });
    expect(returned).toBe(1.75);
    expect(screen.getByTestId('scale').textContent).toBe('1.75');
  });

  it('snap input di luar rentang ke ujung terdekat (2.0)', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });
    vi.spyOn(preferencesRepo, 'mergePartial').mockResolvedValue({
      ok: true,
      value: makePrefs({ fontScale: 2 }),
    });

    let returned: FontScale | undefined;
    render(
      <PreferencesPersistenceProvider>
        <FontScaleProvider>
          <FontScaleProbe
            onSet={(r) => {
              returned = r;
            }}
          />
        </FontScaleProvider>
      </PreferencesPersistenceProvider>,
    );

    await act(async () => {
      screen.getByText('set-3-snap-to-2').click();
    });
    expect(returned).toBe(2);
    expect(screen.getByTestId('scale').textContent).toBe('2');
    expect(
      document.documentElement.style.getPropertyValue('--font-scale'),
    ).toBe('2');
  });
});

describe('FontScaleProvider — Req 10.9 banner persistensi gagal', () => {
  it('mengaktifkan saveFailed saat mergePartial gagal', async () => {
    vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
      ok: true,
      value: undefined,
    });
    vi.spyOn(preferencesRepo, 'mergePartial').mockResolvedValue({
      ok: false,
      error: { kind: 'transaction', message: 'aborted' },
    });

    render(
      <PreferencesPersistenceProvider>
        <FontScaleProvider>
          <FontScaleProbe />
        </FontScaleProvider>
      </PreferencesPersistenceProvider>,
    );

    await act(async () => {
      screen.getByText('set-1.5').click();
    });

    await waitFor(() => {
      expect(screen.getByTestId('save-failed').textContent).toBe('true');
    });

    // Skala tetap diterapkan ke sesi aktif (Req 10.9).
    expect(screen.getByTestId('scale').textContent).toBe('1.5');
    expect(
      document.documentElement.style.getPropertyValue('--font-scale'),
    ).toBe('1.5');
  });
});

describe('FontScaleProvider — guards', () => {
  it('useFontScale tanpa provider melempar error', () => {
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {
        /* silence */
      });

    function StandaloneProbe(): JSX.Element {
      useFontScale();
      return <div />;
    }

    expect(() => render(<StandaloneProbe />)).toThrow(
      /useFontScale must be used within a <FontScaleProvider>/,
    );
    consoleErrorSpy.mockRestore();
  });
});
