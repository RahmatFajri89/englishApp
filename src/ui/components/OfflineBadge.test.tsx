/**
 * Unit test `<OfflineBadge>` (task 14.3, Req 12.1).
 *
 * Memvalidasi:
 *  - Saat `visible=false` → null (tidak ada DOM).
 *  - Saat `visible=true` → render `role="status"` dengan teks ID
 *    default ("Mode offline") dan `aria-live="polite"`.
 *  - `label` kustom menggantikan teks default (mis. badge fallback).
 */

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';

import { createI18n } from '@/ui/i18n';

import { OfflineBadge } from './OfflineBadge';

function withI18n(node: JSX.Element): JSX.Element {
  return <I18nextProvider i18n={createI18n('id')}>{node}</I18nextProvider>;
}

describe('<OfflineBadge>', () => {
  it('tidak me-render apa pun saat visible=false', () => {
    render(withI18n(<OfflineBadge visible={false} />));
    expect(screen.queryByTestId('offline-badge')).not.toBeInTheDocument();
  });

  it('menampilkan teks default Bahasa Indonesia saat visible=true', () => {
    render(withI18n(<OfflineBadge visible />));
    const badge = screen.getByTestId('offline-badge');
    expect(badge).toBeInTheDocument();
    expect(badge.getAttribute('role')).toBe('status');
    expect(badge.getAttribute('aria-live')).toBe('polite');
    expect(badge.textContent).toMatch(/Mode offline/);
  });

  it('menerima label kustom (mis. fallback aktif)', () => {
    render(
      withI18n(<OfflineBadge visible label="Mode offline aktif (fallback)" />),
    );
    const badge = screen.getByTestId('offline-badge');
    expect(badge.textContent).toMatch(/Mode offline aktif \(fallback\)/);
  });

  it('persisten ketika props visible tetap true setelah re-render', () => {
    const { rerender } = render(withI18n(<OfflineBadge visible />));
    expect(screen.getByTestId('offline-badge')).toBeInTheDocument();
    rerender(withI18n(<OfflineBadge visible label="Custom" />));
    const badge = screen.getByTestId('offline-badge');
    expect(badge).toBeInTheDocument();
    expect(badge.textContent).toMatch(/Custom/);
  });
});
