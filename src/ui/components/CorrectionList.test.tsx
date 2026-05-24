/**
 * Unit test `<CorrectionList>` (task 14.3, Req 3.4).
 *
 * Memvalidasi:
 *  - Render setiap koreksi sebagai tombol klikabel; tap memanggil
 *    `onCorrectionTap(correction)` dengan referensi item yang tepat.
 *  - Empty state menampilkan pesan ID konfirmasi.
 *  - Setiap item memuat metadata kategori dan severity.
 *  - Render selesai cepat (≤2 detik kontrak Req 3.4) — kita memvalidasi
 *    waktu render untuk daftar berukuran wajar (mis. 50 koreksi).
 */

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';

import type { Correction } from '@/domain/entities';
import { createI18n } from '@/ui/i18n';

import { CorrectionList } from './CorrectionList';

function withI18n(node: JSX.Element): JSX.Element {
  return <I18nextProvider i18n={createI18n('id')}>{node}</I18nextProvider>;
}

function makeCorrection(overrides: Partial<Correction> = {}): Correction {
  return {
    span: { start: 0, end: 4 },
    original: 'goed',
    suggestion: 'went',
    category: 'tense',
    severity: 'major',
    ...overrides,
  };
}

describe('<CorrectionList>', () => {
  it('me-render pesan empty state saat daftar kosong', () => {
    const onTap = vi.fn();
    render(
      withI18n(
        <CorrectionList corrections={[]} onCorrectionTap={onTap} />,
      ),
    );
    expect(
      screen.getByTestId('correction-list-empty').textContent,
    ).toMatch(/tidak ada koreksi/i);
    expect(screen.queryByTestId('correction-list')).not.toBeInTheDocument();
  });

  it('me-render satu item per koreksi', () => {
    const corrections: Correction[] = [
      makeCorrection({
        span: { start: 0, end: 4 },
        original: 'goed',
        suggestion: 'went',
        category: 'tense',
        severity: 'major',
      }),
      makeCorrection({
        span: { start: 5, end: 8 },
        original: 'a',
        suggestion: 'an',
        category: 'article',
        severity: 'minor',
      }),
    ];
    render(
      withI18n(
        <CorrectionList corrections={corrections} onCorrectionTap={vi.fn()} />,
      ),
    );
    const items = screen.getAllByTestId('correction-list-item');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveAttribute('data-category', 'tense');
    expect(items[0]).toHaveAttribute('data-severity', 'major');
    expect(items[1]).toHaveAttribute('data-category', 'article');
    expect(items[1]).toHaveAttribute('data-severity', 'minor');
  });

  it('memanggil onCorrectionTap dengan item yang tepat saat item diklik', () => {
    const onTap = vi.fn();
    const target = makeCorrection({
      span: { start: 10, end: 15 },
      original: 'their',
      suggestion: 'there',
      category: 'spelling',
      severity: 'minor',
    });
    const corrections: Correction[] = [makeCorrection(), target];
    render(
      withI18n(
        <CorrectionList corrections={corrections} onCorrectionTap={onTap} />,
      ),
    );
    const items = screen.getAllByTestId('correction-list-item');
    items[1]!.click();
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap).toHaveBeenCalledWith(target);
  });

  it('menampilkan daftar 50 koreksi dengan cepat (≤2 detik kontrak Req 3.4)', () => {
    const corrections: Correction[] = Array.from({ length: 50 }, (_, i) =>
      makeCorrection({
        span: { start: i, end: i + 1 },
        original: `o${i}`,
        suggestion: `s${i}`,
        category: i % 2 === 0 ? 'tense' : 'spelling',
        severity: i % 5 === 0 ? 'major' : 'minor',
      }),
    );
    const start = performance.now();
    render(
      withI18n(
        <CorrectionList corrections={corrections} onCorrectionTap={vi.fn()} />,
      ),
    );
    const duration = performance.now() - start;
    expect(screen.getAllByTestId('correction-list-item')).toHaveLength(50);
    // Threshold konservatif untuk jsdom CI; kontrak Req 3.4 sebenarnya
    // 2000 ms tetapi render statis seperti ini biasanya <100 ms.
    expect(duration).toBeLessThan(2000);
  });
});
