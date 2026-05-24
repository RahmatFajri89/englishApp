/**
 * Unit test `<DisabledControl>` (task 14.3).
 *
 * Memvalidasi bahwa wrapper publik di `ui/components` tetap memenuhi
 * kontrak ARIA + teks default Req 12.4 ("Fitur memerlukan koneksi
 * internet"). Implementasi nyata berada di
 * `useFeatureGate.tsx > DisabledControlTooltip` yang sudah memiliki
 * test sendiri (task 11.3); test di sini berfungsi sebagai smoke test
 * permukaan publik agar import path `@/ui/components` tidak regress.
 */

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import {
  DEFAULT_DISABLED_MESSAGE_ID,
  DisabledControl,
} from './DisabledControl';

describe('<DisabledControl>', () => {
  it('passthrough saat disabled=false', () => {
    render(
      <DisabledControl disabled={false}>
        <button type="button">Aksi</button>
      </DisabledControl>,
    );
    expect(screen.getByRole('button', { name: 'Aksi' })).toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('menampilkan tooltip default Bahasa Indonesia saat disabled=true', () => {
    render(
      <DisabledControl disabled>
        <button type="button" disabled>
          Aksi
        </button>
      </DisabledControl>,
    );
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent(DEFAULT_DISABLED_MESSAGE_ID);
    expect(tooltip).toHaveTextContent('Fitur memerlukan koneksi internet');
  });

  it('mengikat aria-describedby ke node tooltip', () => {
    render(
      <DisabledControl disabled>
        <button type="button" disabled>
          Aksi
        </button>
      </DisabledControl>,
    );
    const tooltip = screen.getByRole('tooltip');
    const wrapper = screen.getByRole('button', { name: 'Aksi' }).parentElement!;
    expect(wrapper.getAttribute('aria-describedby')).toBe(tooltip.id);
  });
});
