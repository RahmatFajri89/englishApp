/**
 * Unit test `<InsightCard>` (task 14.3).
 *
 * Memvalidasi:
 *  - Render text dan menerapkan `data-variant` per varian (Req 9.2,
 *    13.5).
 *  - Truncate teks yang melebihi 280 karakter sebagai sabuk pengaman.
 *  - aria-label per varian agar pembaca layar mengumumkan jenis insight.
 */

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import type { InsightCard as InsightCardData } from '@/domain/entities';

import { InsightCard, INSIGHT_TEXT_MAX } from './InsightCard';

function makeCard(
  variant: InsightCardData['variant'],
  text = 'Selamat, target belajar harianmu sudah tercapai hari ini. Pertahankan ritme ini.',
): InsightCardData {
  return { variant, text };
}

describe('<InsightCard>', () => {
  it('me-render teks dengan data-variant sesuai varian', () => {
    render(<InsightCard card={makeCard('progress')} />);
    const article = screen.getByTestId('insight-card');
    expect(article).toHaveAttribute('data-variant', 'progress');
    expect(screen.getByTestId('insight-card-text')).toHaveTextContent(
      /target belajar harianmu/,
    );
  });

  it.each<InsightCardData['variant']>([
    'progress',
    'weakness',
    'goal_completed',
    'streak',
  ])('mendukung varian %s dengan aria-label deskriptif', (variant) => {
    render(<InsightCard card={makeCard(variant)} />);
    const article = screen.getByTestId('insight-card');
    expect(article).toHaveAttribute('data-variant', variant);
    const ariaLabel = article.getAttribute('aria-label');
    expect(ariaLabel).toBeTruthy();
    expect(ariaLabel!.length).toBeGreaterThan(3);
  });

  it('men-truncate teks yang melebihi 280 karakter dengan ellipsis', () => {
    // Bangun teks 320 karakter dari karakter "x" agar tidak ada
    // word-break yang ambigu.
    const longText = 'x'.repeat(320);
    render(<InsightCard card={{ variant: 'progress', text: longText }} />);
    const text = screen.getByTestId('insight-card-text').textContent ?? '';
    expect(text.length).toBeLessThanOrEqual(INSIGHT_TEXT_MAX);
    expect(text.endsWith('…')).toBe(true);
  });

  it('membiarkan teks tepat 280 karakter tanpa modifikasi', () => {
    const exactText = 'a'.repeat(INSIGHT_TEXT_MAX);
    render(<InsightCard card={{ variant: 'streak', text: exactText }} />);
    expect(screen.getByTestId('insight-card-text').textContent).toBe(exactText);
  });

  it('menerima className tambahan', () => {
    render(
      <InsightCard
        card={makeCard('weakness')}
        className="custom-cls"
      />,
    );
    const article = screen.getByTestId('insight-card');
    expect(article.className).toContain('custom-cls');
  });
});
