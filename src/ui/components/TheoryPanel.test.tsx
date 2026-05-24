/**
 * Unit test `<TheoryPanel>` (task 14.3, Req 4.1, 4.3, 4.6).
 *
 * Memvalidasi:
 *  - Mode `'single'` me-render hanya kolom Bahasa Indonesia.
 *  - Mode `'bilingual'` me-render dua kolom paralel pada container 360 px
 *    tanpa scroll horizontal.
 *  - Saat `enText` kosong di mode `'bilingual'` → indikator
 *    "Bahasa Inggris belum tersedia" dan `data-en-missing="true"`
 *    (Req 4.6).
 *  - Badge fallback muncul saat `isFallback=true`.
 *  - Daftar contoh dirender lengkap.
 */

import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';

import type { TheoryExplanation } from '@/domain/entities';
import { createI18n } from '@/ui/i18n';

import { TheoryPanel } from './TheoryPanel';

function withI18n(node: JSX.Element): JSX.Element {
  return <I18nextProvider i18n={createI18n('id')}>{node}</I18nextProvider>;
}

function makeExplanation(
  overrides: Partial<TheoryExplanation> = {},
): TheoryExplanation {
  return {
    category: 'tense',
    idText:
      'Bentuk lampau dari kata kerja tidak beraturan tidak menambahkan akhiran -ed; gunakan bentuk lampau khusus seperti went, ate, atau saw saat menyatakan kejadian masa lalu.',
    enText:
      'Irregular verbs do not add -ed for the past tense; use their dedicated past forms (went, ate, saw) for past events.',
    examples: [
      { en: 'I went to the market.', id: 'Saya pergi ke pasar.' },
      { en: 'She ate breakfast.', id: 'Dia sarapan.' },
    ],
    isFallback: false,
    generatedAt: '2025-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('<TheoryPanel>', () => {
  it("mode 'single' hanya menampilkan kolom Bahasa Indonesia", () => {
    render(withI18n(<TheoryPanel explanation={makeExplanation()} mode="single" />));
    expect(screen.getByTestId('theory-panel')).toHaveAttribute(
      'data-mode',
      'single',
    );
    expect(screen.getByTestId('theory-panel-id-text')).toBeInTheDocument();
    expect(screen.queryByTestId('theory-panel-en-text')).not.toBeInTheDocument();
    expect(screen.queryByTestId('theory-panel-en-missing')).not.toBeInTheDocument();
  });

  it("mode 'bilingual' menampilkan dua kolom paralel saat enText tersedia", () => {
    render(
      withI18n(<TheoryPanel explanation={makeExplanation()} mode="bilingual" />),
    );
    const panel = screen.getByTestId('theory-panel');
    expect(panel).toHaveAttribute('data-mode', 'bilingual');
    expect(panel).toHaveAttribute('data-en-missing', 'false');
    expect(screen.getByTestId('theory-panel-id-text')).toBeInTheDocument();
    expect(screen.getByTestId('theory-panel-en-text')).toBeInTheDocument();
  });

  it("mode 'bilingual' tanpa scroll horizontal pada container 360 px (Req 4.3)", () => {
    // Bangun container 360 px yang membungkus panel; jsdom tidak
    // melakukan layout sungguhan, jadi kita memverifikasi struktur grid
    // (dua kolom dijamin oleh kelas Tailwind responsif) dan tidak adanya
    // overflow style horizontal pada wrapper.
    render(
      withI18n(
        <div style={{ width: '360px' }} data-testid="container-360">
          <TheoryPanel explanation={makeExplanation()} mode="bilingual" />
        </div>,
      ),
    );
    const container = screen.getByTestId('container-360');
    expect(container.style.width).toBe('360px');
    const panel = screen.getByTestId('theory-panel');
    // Struktur grid mengandung kelas yang men-trigger dua kolom mulai
    // breakpoint 360 px ke atas.
    const gridRow = panel.querySelector('.grid');
    expect(gridRow).not.toBeNull();
    expect(gridRow!.className).toMatch(/grid-cols-2/);
    // Tidak ada inline overflow-x:auto pada panel/inner — pencegahan
    // scroll horizontal (Req 4.3).
    expect(panel.style.overflowX).not.toBe('auto');
    expect(panel.style.overflowX).not.toBe('scroll');
  });

  it("mode 'bilingual' menampilkan indikator saat enText kosong (Req 4.6)", () => {
    render(
      withI18n(
        <TheoryPanel
          explanation={makeExplanation({ enText: '' })}
          mode="bilingual"
        />,
      ),
    );
    expect(screen.getByTestId('theory-panel')).toHaveAttribute(
      'data-en-missing',
      'true',
    );
    const indicator = screen.getByTestId('theory-panel-en-missing');
    expect(indicator.textContent).toMatch(/Bahasa Inggris/);
    expect(screen.queryByTestId('theory-panel-en-text')).not.toBeInTheDocument();
  });

  it("mode 'bilingual' juga memicu indikator saat enText hanya whitespace", () => {
    render(
      withI18n(
        <TheoryPanel
          explanation={makeExplanation({ enText: '   ' })}
          mode="bilingual"
        />,
      ),
    );
    expect(screen.getByTestId('theory-panel')).toHaveAttribute(
      'data-en-missing',
      'true',
    );
  });

  it('menampilkan badge fallback saat isFallback=true', () => {
    render(
      withI18n(
        <TheoryPanel explanation={makeExplanation({ isFallback: true })} />,
      ),
    );
    const badge = screen.getByTestId('theory-panel-fallback');
    expect(badge.textContent).toMatch(/template offline/i);
  });

  it('me-render semua contoh yang disediakan', () => {
    render(withI18n(<TheoryPanel explanation={makeExplanation()} />));
    const examples = screen.getAllByTestId('theory-panel-example');
    expect(examples).toHaveLength(2);
    expect(examples[0]!.textContent).toMatch(/I went to the market/);
    expect(examples[0]!.textContent).toMatch(/Saya pergi ke pasar/);
  });

  it('mode default adalah single saat tidak ada prop mode', () => {
    render(withI18n(<TheoryPanel explanation={makeExplanation()} />));
    expect(screen.getByTestId('theory-panel')).toHaveAttribute(
      'data-mode',
      'single',
    );
  });
});
