/**
 * Unit test `AppShell` (task 11.4).
 *
 * Memvalidasi:
 *  - Header berisi nama aplikasi dan tombol theme/lang switcher.
 *  - Bottom nav punya link ke 4 halaman utama (dashboard, conversation,
 *    history, settings) dengan label dari i18n.
 *  - Banner Req 10.9 muncul saat `usePreferencesPersistence().saveFailed`
 *    aktif.
 *  - Toggle theme dan switcher language memanggil hook konteks.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';

import * as preferencesRepo from '@/storage/repos/preferencesRepo';
import {
  PreferencesPersistenceProvider,
  ThemeProvider,
  LanguageProvider,
  FontScaleProvider,
  usePreferencesPersistence,
} from '@/ui/providers';

import { AppShell } from './AppShell';

function ForceSaveFailed(): JSX.Element {
  const persistence = usePreferencesPersistence();
  // Pakai effect agar setState tidak terjadi saat render (menghindari
  // warning React "Cannot update a component while rendering").
  React.useEffect(() => {
    persistence.markSaveResult(false);
  }, [persistence]);
  return <></>;
}

function renderShell({
  forceSaveFailed = false,
}: { forceSaveFailed?: boolean } = {}): void {
  // Hindari hidrasi dari IndexedDB di test.
  vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
    ok: true,
    value: undefined,
  });
  vi.spyOn(preferencesRepo, 'mergePartial').mockResolvedValue({
    ok: true,
    value: {
      id: 'ui',
      theme: 'light',
      lang: 'id',
      fontScale: 1,
      bilingualTheory: false,
      persistAudio: false,
      updatedAt: new Date().toISOString(),
    },
  });

  render(
    <PreferencesPersistenceProvider>
      <ThemeProvider initialTheme="light">
        <LanguageProvider initialLanguage="id">
          <FontScaleProvider initialFontScale={1}>
            <MemoryRouter initialEntries={['/']}>
              {forceSaveFailed ? <ForceSaveFailed /> : null}
              <AppShell>
                <div data-testid="content">hello</div>
              </AppShell>
            </MemoryRouter>
          </FontScaleProvider>
        </LanguageProvider>
      </ThemeProvider>
    </PreferencesPersistenceProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AppShell — struktur', () => {
  it('menampilkan header, konten, dan bottom nav', () => {
    renderShell();
    expect(screen.getByTestId('app-shell')).toBeInTheDocument();
    expect(screen.getByText('EngLearn')).toBeInTheDocument();
    expect(screen.getByTestId('content')).toBeInTheDocument();

    expect(screen.getByTestId('nav-dashboard')).toHaveTextContent('Dasbor');
    expect(screen.getByTestId('nav-conversation')).toHaveTextContent(
      'Percakapan',
    );
    expect(screen.getByTestId('nav-history')).toHaveTextContent('Riwayat');
    expect(screen.getByTestId('nav-settings')).toHaveTextContent('Pengaturan');
  });

  it('memiliki tombol theme dan lang switcher dengan aria-label', () => {
    renderShell();
    expect(screen.getByTestId('shell-theme-toggle')).toBeInTheDocument();
    expect(screen.getByTestId('shell-lang-toggle')).toBeInTheDocument();
    expect(screen.getByTestId('shell-lang-toggle')).toHaveTextContent('EN');
  });
});

describe('AppShell — banner persistensi (Req 10.9)', () => {
  it('tidak ada banner saat saveFailed=false', () => {
    renderShell();
    expect(screen.queryByTestId('shell-prefs-banner')).not.toBeInTheDocument();
  });

  it('banner muncul saat saveFailed=true', () => {
    renderShell({ forceSaveFailed: true });
    expect(screen.getByTestId('shell-prefs-banner')).toBeInTheDocument();
    expect(screen.getByTestId('shell-prefs-banner')).toHaveTextContent(
      'Preferensi belum tersimpan.',
    );
  });
});

describe('AppShell — interaksi switcher', () => {
  it('toggle theme mengubah label switcher (light ↔ dark)', async () => {
    renderShell();
    const btn = screen.getByTestId('shell-theme-toggle');
    // Light state: aria-label minta ke dark.
    expect(btn.getAttribute('aria-label')).toMatch(/gelap/i);

    await act(async () => {
      btn.click();
    });

    expect(btn.getAttribute('aria-label')).toMatch(/terang/i);
  });

  it('lang toggle mengubah teks tombol dari EN ke ID', async () => {
    renderShell();
    const btn = screen.getByTestId('shell-lang-toggle');
    expect(btn.textContent).toBe('EN');

    await act(async () => {
      btn.click();
    });

    expect(btn.textContent).toBe('ID');
  });
});
