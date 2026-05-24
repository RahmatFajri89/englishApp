/**
 * Unit test `<ConsentDialog>` (task 14.3, Req 11.2).
 *
 * Memvalidasi:
 *  - Saat `open=false` → tidak ada DOM dialog.
 *  - Saat `open=true` → dialog memiliki `role="dialog"`,
 *    `aria-modal="true"`, dan terikat ke title/intro via aria.
 *  - Daftar penyedia ditampilkan sesuai prop (Req 11.2).
 *  - Tombol Setuju/Tolak memanggil `onAccept`/`onDecline`.
 *  - Versi kebijakan opsional ditampilkan saat disuplai.
 */

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';

import { createI18n } from '@/ui/i18n';

import { ConsentDialog, type ConsentProviderInfo } from './ConsentDialog';

function withI18n(node: JSX.Element): JSX.Element {
  return <I18nextProvider i18n={createI18n('id')}>{node}</I18nextProvider>;
}

const PROVIDERS: ConsentProviderInfo[] = [
  { name: 'Groq', purpose: 'Evaluasi grammar dan transkripsi audio' },
  { name: 'Gemini', purpose: 'Penjelasan teori (cadangan)' },
];

describe('<ConsentDialog>', () => {
  it('tidak me-render apa pun saat open=false', () => {
    render(
      withI18n(
        <ConsentDialog
          open={false}
          providers={PROVIDERS}
          onAccept={() => undefined}
          onDecline={() => undefined}
        />,
      ),
    );
    expect(screen.queryByTestId('consent-dialog')).not.toBeInTheDocument();
  });

  it('me-render dialog dengan kontrak ARIA modal', () => {
    render(
      withI18n(
        <ConsentDialog
          open
          providers={PROVIDERS}
          onAccept={() => undefined}
          onDecline={() => undefined}
        />,
      ),
    );
    const dialog = screen.getByTestId('consent-dialog');
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    const describedBy = dialog.getAttribute('aria-describedby');
    expect(labelledBy).toBeTruthy();
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)).not.toBeNull();
    expect(document.getElementById(describedBy!)).not.toBeNull();
  });

  it('menampilkan judul dan ringkasan kebijakan dalam Bahasa Indonesia', () => {
    render(
      withI18n(
        <ConsentDialog
          open
          providers={PROVIDERS}
          onAccept={() => undefined}
          onDecline={() => undefined}
        />,
      ),
    );
    expect(screen.getByTestId('consent-dialog-title').textContent).toMatch(
      /Persetujuan Privasi/i,
    );
    expect(screen.getByTestId('consent-dialog-intro').textContent).toMatch(
      /layanan AI eksternal/i,
    );
  });

  it('menampilkan daftar penyedia (Req 11.2)', () => {
    render(
      withI18n(
        <ConsentDialog
          open
          providers={PROVIDERS}
          onAccept={() => undefined}
          onDecline={() => undefined}
        />,
      ),
    );
    const items = screen.getAllByTestId('consent-dialog-provider-item');
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toMatch(/Groq/);
    expect(items[0]!.textContent).toMatch(/Evaluasi grammar/);
    expect(items[1]!.textContent).toMatch(/Gemini/);
  });

  it('menampilkan placeholder ketika daftar penyedia kosong', () => {
    render(
      withI18n(
        <ConsentDialog
          open
          providers={[]}
          onAccept={() => undefined}
          onDecline={() => undefined}
        />,
      ),
    );
    expect(
      screen.getByTestId('consent-dialog-providers-empty'),
    ).toBeInTheDocument();
  });

  it('memanggil onAccept saat tombol "Setuju" ditekan', () => {
    const onAccept = vi.fn();
    const onDecline = vi.fn();
    render(
      withI18n(
        <ConsentDialog
          open
          providers={PROVIDERS}
          onAccept={onAccept}
          onDecline={onDecline}
        />,
      ),
    );
    screen.getByTestId('consent-dialog-accept').click();
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onDecline).not.toHaveBeenCalled();
  });

  it('memanggil onDecline saat tombol "Tolak" ditekan', () => {
    const onAccept = vi.fn();
    const onDecline = vi.fn();
    render(
      withI18n(
        <ConsentDialog
          open
          providers={PROVIDERS}
          onAccept={onAccept}
          onDecline={onDecline}
        />,
      ),
    );
    screen.getByTestId('consent-dialog-decline').click();
    expect(onDecline).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();
  });

  it('menampilkan versi kebijakan saat disuplai', () => {
    render(
      withI18n(
        <ConsentDialog
          open
          providers={PROVIDERS}
          onAccept={() => undefined}
          onDecline={() => undefined}
          policyVersion="2025-01-01"
        />,
      ),
    );
    expect(screen.getByTestId('consent-dialog-version').textContent).toMatch(
      /v2025-01-01/,
    );
  });

  it('tidak menampilkan versi kebijakan saat tidak disuplai', () => {
    render(
      withI18n(
        <ConsentDialog
          open
          providers={PROVIDERS}
          onAccept={() => undefined}
          onDecline={() => undefined}
        />,
      ),
    );
    expect(
      screen.queryByTestId('consent-dialog-version'),
    ).not.toBeInTheDocument();
  });
});
