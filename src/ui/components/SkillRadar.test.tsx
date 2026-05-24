/**
 * Unit test `<SkillRadar>` (task 14.2).
 *
 * Memvalidasi:
 *  - Req 5.2: render enam sumbu (Dimension) dengan label Bahasa
 *    Indonesia dari resources i18n.
 *  - Req 5.3: klik pada sumbu memicu `onAxisClick(dim)`. Diuji untuk
 *    interaksi mouse dan keyboard.
 *  - Req 5.4: dimensi `unverified` menampilkan badge "estimasi
 *    sementara" pada label sumbu yang sesuai; dimensi terverifikasi
 *    tidak.
 *  - Stabilitas API: enam sumbu di-render apa pun isi `value.scores`,
 *    skor di luar [0,100] di-clamp untuk visual.
 *
 * Pendekatan:
 *  - Test berjalan di `jsdom` (default vitest config) sehingga SVG dan
 *    elemen Recharts ter-render sebagai DOM nodes — kita assert via
 *    `data-testid` pada `<g>` per sumbu.
 *  - Tidak memerlukan `<ThemeProvider>`: komponen jatuh ke palet light
 *    bila context tema tak tersedia.
 *  - i18next instance dibuat per render via `createI18n('id')` yang
 *    sudah bundling resources statis (lihat `src/ui/i18n/index.ts`).
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import type { ReactNode } from 'react';

import type { Dimension } from '@/domain/types';
import { DIMENSIONS } from '@/domain/types';
import type { SkillProfile } from '@/domain/entities';
import { createI18n } from '@/ui/i18n';

import { SkillRadar } from './SkillRadar';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/**
 * Bangun Skill_Profile yang kompatibel dengan default values; nilai
 * `scores`/`evaluatedCount` per dimensi dapat di-override.
 */
function makeProfile(
  overrides: Partial<{
    scores: Partial<Record<Dimension, number>>;
    evaluatedCount: Partial<Record<Dimension, number>>;
    verified: boolean;
  }> = {},
): SkillProfile {
  const baseScores = {
    pronunciation: 50,
    grammar: 50,
    vocabulary: 50,
    fluency: 50,
    writing_coherence: 50,
    writing_mechanics: 50,
  } as Record<Dimension, number>;
  const baseCounts = {
    pronunciation: 0,
    grammar: 0,
    vocabulary: 0,
    fluency: 0,
    writing_coherence: 0,
    writing_mechanics: 0,
  } as Record<Dimension, number>;
  return {
    id: 'current',
    scores: { ...baseScores, ...(overrides.scores ?? {}) },
    evaluatedCount: { ...baseCounts, ...(overrides.evaluatedCount ?? {}) },
    cefr: 'B1',
    verified: overrides.verified ?? false,
    updatedAt: new Date('2025-01-01T00:00:00.000Z').toISOString(),
    version: 1,
  };
}

/** Wrap children dengan `<I18nextProvider>` (bahasa default `id`). */
function Wrapper({ children }: { children: ReactNode }): JSX.Element {
  const i18n = createI18n('id');
  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>;
}

/**
 * Render dengan ukuran yang lebih besar dari default agar Recharts
 * benar-benar memberi `outerRadius > 0` dan tick dirender. Default 320
 * sudah cukup, tapi 360 lebih aman untuk jsdom yang kadang menghitung
 * dimensi 0.
 */
function renderRadar(
  props: Omit<Parameters<typeof SkillRadar>[0], 'value'> & {
    value?: SkillProfile;
  } = {},
): ReturnType<typeof render> {
  const { value = makeProfile(), ...rest } = props;
  return render(
    <Wrapper>
      <SkillRadar value={value} size={360} {...rest} />
    </Wrapper>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------ */
/* Req 5.2: enam sumbu dengan label ID                                  */
/* ------------------------------------------------------------------ */

describe('SkillRadar — Req 5.2 (enam sumbu)', () => {
  it('me-render satu elemen sumbu untuk setiap Dimension', () => {
    renderRadar();
    for (const dim of DIMENSIONS) {
      expect(
        screen.getByTestId(`skill-radar-axis-${dim}`),
      ).toBeInTheDocument();
    }
  });

  it('menampilkan label Bahasa Indonesia untuk tiap dimensi', () => {
    renderRadar();
    const expectedLabels: Record<Dimension, string> = {
      pronunciation: 'Pelafalan',
      grammar: 'Tata bahasa',
      vocabulary: 'Kosakata',
      fluency: 'Kelancaran',
      writing_coherence: 'Kepaduan tulisan',
      writing_mechanics: 'Mekanika tulisan',
    };
    for (const dim of DIMENSIONS) {
      const axis = screen.getByTestId(`skill-radar-axis-${dim}`);
      expect(axis).toHaveTextContent(expectedLabels[dim]);
    }
  });

  it('me-render container dengan role="figure" dan aria-label deskriptif', () => {
    renderRadar();
    const figure = screen.getByTestId('skill-radar');
    expect(figure).toHaveAttribute('role', 'figure');
    expect(figure.getAttribute('aria-label')).toMatch(/radar/i);
  });
});

/* ------------------------------------------------------------------ */
/* Req 5.4: badge "estimasi sementara" untuk unverified                 */
/* ------------------------------------------------------------------ */

describe('SkillRadar — Req 5.4 (label estimasi sementara)', () => {
  it('menampilkan badge unverified hanya pada dimensi yang ditandai', () => {
    renderRadar({
      unverifiedDims: ['pronunciation', 'fluency'],
    });

    const verifiedDims: Dimension[] = [
      'grammar',
      'vocabulary',
      'writing_coherence',
      'writing_mechanics',
    ];

    // Dimensi unverified: ada teks badge.
    const pron = screen.getByTestId('skill-radar-axis-pronunciation');
    expect(pron).toHaveAttribute('data-unverified', 'true');
    expect(within(pron).getByText('estimasi sementara')).toBeInTheDocument();

    const flu = screen.getByTestId('skill-radar-axis-fluency');
    expect(flu).toHaveAttribute('data-unverified', 'true');
    expect(within(flu).getByText('estimasi sementara')).toBeInTheDocument();

    // Dimensi terverifikasi: tidak ada badge.
    for (const dim of verifiedDims) {
      const axis = screen.getByTestId(`skill-radar-axis-${dim}`);
      expect(axis).toHaveAttribute('data-unverified', 'false');
      expect(
        within(axis).queryByText('estimasi sementara'),
      ).not.toBeInTheDocument();
    }
  });

  it('tidak menampilkan badge bila unverifiedDims kosong (default)', () => {
    renderRadar();
    expect(screen.queryByText('estimasi sementara')).not.toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ */
/* Req 5.3: klik sumbu → onAxisClick                                    */
/* ------------------------------------------------------------------ */

describe('SkillRadar — Req 5.3 (interaksi sumbu)', () => {
  it('memanggil onAxisClick dengan Dimension yang sesuai saat sumbu diklik', () => {
    const onAxisClick = vi.fn((_dim: Dimension) => undefined);
    renderRadar({ onAxisClick });

    const axis = screen.getByTestId('skill-radar-axis-grammar');
    fireEvent.click(axis);

    expect(onAxisClick).toHaveBeenCalledTimes(1);
    expect(onAxisClick).toHaveBeenCalledWith('grammar');
  });

  it('memanggil onAxisClick saat user menekan Enter dengan keyboard', () => {
    const onAxisClick = vi.fn((_dim: Dimension) => undefined);
    renderRadar({ onAxisClick });

    const axis = screen.getByTestId('skill-radar-axis-vocabulary');
    fireEvent.keyDown(axis, { key: 'Enter' });

    expect(onAxisClick).toHaveBeenCalledTimes(1);
    expect(onAxisClick).toHaveBeenCalledWith('vocabulary');
  });

  it('memanggil onAxisClick saat user menekan Space dengan keyboard', () => {
    const onAxisClick = vi.fn((_dim: Dimension) => undefined);
    renderRadar({ onAxisClick });

    const axis = screen.getByTestId('skill-radar-axis-fluency');
    fireEvent.keyDown(axis, { key: ' ' });

    expect(onAxisClick).toHaveBeenCalledTimes(1);
    expect(onAxisClick).toHaveBeenCalledWith('fluency');
  });

  it('mengabaikan tombol selain Enter/Space pada sumbu', () => {
    const onAxisClick = vi.fn((_dim: Dimension) => undefined);
    renderRadar({ onAxisClick });

    const axis = screen.getByTestId('skill-radar-axis-pronunciation');
    fireEvent.keyDown(axis, { key: 'Tab' });
    fireEvent.keyDown(axis, { key: 'a' });
    fireEvent.keyDown(axis, { key: 'ArrowDown' });

    expect(onAxisClick).not.toHaveBeenCalled();
  });

  it('menyetel role="button" dan tabIndex=0 saat onAxisClick diberikan', () => {
    renderRadar({ onAxisClick: vi.fn() });
    for (const dim of DIMENSIONS) {
      const axis = screen.getByTestId(`skill-radar-axis-${dim}`);
      expect(axis).toHaveAttribute('role', 'button');
      expect(axis).toHaveAttribute('tabindex', '0');
      // aria-label memuat nama dimensi (Bahasa Indonesia) dan skor.
      const ariaLabel = axis.getAttribute('aria-label') ?? '';
      expect(ariaLabel).toMatch(/skor/i);
    }
  });

  it('tidak fokusabel saat onAxisClick tidak diberikan', () => {
    renderRadar();
    for (const dim of DIMENSIONS) {
      const axis = screen.getByTestId(`skill-radar-axis-${dim}`);
      expect(axis).not.toHaveAttribute('role', 'button');
      expect(axis).not.toHaveAttribute('tabindex');
    }
  });

  it('aria-label menyebut "estimasi sementara" untuk dimensi unverified', () => {
    renderRadar({
      onAxisClick: vi.fn(),
      unverifiedDims: ['pronunciation'],
    });
    const axis = screen.getByTestId('skill-radar-axis-pronunciation');
    const ariaLabel = axis.getAttribute('aria-label') ?? '';
    expect(ariaLabel).toMatch(/estimasi sementara/i);
  });
});

/* ------------------------------------------------------------------ */
/* Robustness: skor di luar [0,100] dan dimensi hilang                  */
/* ------------------------------------------------------------------ */

describe('SkillRadar — robustness', () => {
  it('tetap merender enam sumbu walau skor di luar rentang', () => {
    renderRadar({
      value: makeProfile({
        scores: {
          pronunciation: -10,
          grammar: 1000,
          vocabulary: NaN,
          fluency: 0,
          writing_coherence: 100,
          writing_mechanics: 50,
        },
      }),
    });
    for (const dim of DIMENSIONS) {
      expect(
        screen.getByTestId(`skill-radar-axis-${dim}`),
      ).toBeInTheDocument();
    }
  });
});
