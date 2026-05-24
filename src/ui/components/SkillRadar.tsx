/**
 * `<SkillRadar>` — diagram radar enam dimensi Skill_Profile (task 14.2).
 *
 * Memenuhi:
 *  - Req 5.2: render enam sumbu (pronunciation, grammar, vocabulary,
 *    fluency, writing_coherence, writing_mechanics) skala 0–100 dari
 *    `Skill_Profile` terkini.
 *  - Req 5.3: klik salah satu sumbu memicu `onAxisClick(dim)`. Halaman
 *    induk (Dashboard) bertanggung jawab membuka modal "tiga Exercise
 *    terendah 30 hari" — komponen ini tidak menyentuh storage.
 *  - Req 5.4: bila dimensi termasuk `unverifiedDims`, tampilkan label
 *    "estimasi sementara" di bawah label sumbu.
 *  - Req 10.6 (kontras): warna teks memakai token `textPrimary` /
 *    `textSecondary` dari palet aktif (light/dark). Pasangan
 *    fg/bg ini sudah divalidasi Property 17 (≥4.5:1) di task 12.3.
 *  - Aksesibilitas: setiap sumbu yang dapat diklik bersifat keyboard
 *    accessible (`role="button"`, `tabIndex=0`, Enter/Space → klik).
 *
 * Kontrak komponen:
 *  - Pure presentational: tidak men-fetch data, tidak meng-update store.
 *  - Identitas referensial output stabil bila input identik (memo
 *    digunakan di mapping `data` dan `unverifiedSet`).
 *  - Aman dirender dengan/tanpa `<ThemeProvider>` aktif: jika hook
 *    `useTheme()` tidak tersedia, jatuh ke palet `light` agar komponen
 *    tetap terlihat (tidak melempar). Provider tetap dianjurkan untuk
 *    sinkronisasi tema.
 */

import {
  useMemo,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
} from 'react';
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart } from 'recharts';
import { useTranslation } from 'react-i18next';

import type { Dimension } from '@/domain/types';
import { DIMENSIONS } from '@/domain/types';
import type { SkillProfile } from '@/domain/entities';
import {
  palettes,
  type ColorPalette,
  type ThemeName,
} from '@/ui/theme/tokens';
import { useTheme as useThemeMaybe } from '@/ui/providers/ThemeProvider';

/* ------------------------------------------------------------------ */
/* Theme lookup tahan-tanpa-Provider                                   */
/* ------------------------------------------------------------------ */

/**
 * Akses nama tema saat ini secara defensif. `useTheme()` melempar bila
 * dipanggil di luar `<ThemeProvider>`. Untuk menjaga komponen tetap
 * dapat dirender mandiri (mis. di Storybook atau unit test sederhana),
 * kita bungkus pemanggilan dengan try/catch dan jatuh ke `'light'`.
 *
 * Aman terhadap Rules of Hooks: `useTheme()` selalu memanggil
 * `useContext(ThemeContext)` tepat sekali sebelum memutuskan throw,
 * sehingga jumlah hook calls deterministik antar render.
 */
function useThemeNameSafe(): ThemeName {
  try {
    return useThemeMaybe().theme;
  } catch {
    return 'light';
  }
}

/* ------------------------------------------------------------------ */
/* Public API                                                           */
/* ------------------------------------------------------------------ */

export interface SkillRadarProps {
  /** Skill_Profile saat ini. Skor di luar [0,100] di-clamp untuk visual. */
  value: SkillProfile;
  /**
   * Daftar dimensi yang masih "estimasi sementara" (Req 5.4). Komponen
   * akan menambahkan label badge di bawah label sumbu tersebut.
   */
  unverifiedDims?: readonly Dimension[];
  /**
   * Handler klik/tap pada sumbu dimensi (Req 5.3). Bila tidak diberikan,
   * sumbu di-render statis (tidak fokusabel).
   */
  onAxisClick?: (dim: Dimension) => void;
  /** Lebar dan tinggi diagram dalam piksel. Default 320. */
  size?: number;
  /** Class CSS tambahan untuk wadah. */
  className?: string;
}

interface SkillRadarDatum {
  dim: Dimension;
  /** Skor 0..100 (sudah di-clamp). */
  score: number;
}

function clampScore(n: number): number {
  if (!Number.isFinite(n)) return 0;
  if (n < 0) return 0;
  if (n > 100) return 100;
  return n;
}

/* ------------------------------------------------------------------ */
/* Komponen utama                                                       */
/* ------------------------------------------------------------------ */

export function SkillRadar(props: SkillRadarProps): JSX.Element {
  const {
    value,
    unverifiedDims = [],
    onAxisClick,
    size = 320,
    className,
  } = props;

  const { t } = useTranslation();
  const themeName = useThemeNameSafe();
  const palette = palettes[themeName];

  const data: SkillRadarDatum[] = useMemo(
    () =>
      DIMENSIONS.map((dim) => ({
        dim,
        score: clampScore(value.scores[dim] ?? 0),
      })),
    [value.scores],
  );

  const scoresByDim = useMemo<Record<Dimension, number>>(() => {
    const map = {} as Record<Dimension, number>;
    for (const d of data) map[d.dim] = d.score;
    return map;
  }, [data]);

  const unverifiedSet = useMemo<Set<Dimension>>(
    () => new Set(unverifiedDims),
    [unverifiedDims],
  );

  // outerRadius diberi padding agar label tidak terpotong oleh `size`.
  // Margin 16px di setiap sisi → diameter efektif `size - 32`,
  // outerRadius ≈ (size - 32) * 0.45 (sisakan ruang untuk label dua baris).
  const outerRadius = Math.max(40, Math.floor((size - 32) * 0.4));

  return (
    <div
      className={['skill-radar', className].filter(Boolean).join(' ')}
      data-testid="skill-radar"
      role="figure"
      aria-label={t('radar.figureAriaLabel')}
      style={{ width: size, height: size }}
    >
      <RadarChart
        width={size}
        height={size}
        data={data}
        outerRadius={outerRadius}
        margin={{ top: 16, right: 16, bottom: 16, left: 16 }}
      >
        <PolarGrid stroke={palette.border} />
        <PolarAngleAxis
          dataKey="dim"
          tickLine={false}
          axisLine={{ stroke: palette.border }}
          tick={
            <SkillRadarAxisTick
              unverifiedSet={unverifiedSet}
              scoresByDim={scoresByDim}
              onAxisClick={onAxisClick}
              palette={palette}
            />
          }
        />
        <PolarRadiusAxis
          angle={90}
          domain={[0, 100]}
          tickCount={6}
          tick={false}
          axisLine={false}
        />
        <Radar
          name="skill"
          dataKey="score"
          stroke={palette.primary}
          fill={palette.primary}
          fillOpacity={0.3}
          isAnimationActive={false}
        />
      </RadarChart>
    </div>
  );
}

export default SkillRadar;

/* ------------------------------------------------------------------ */
/* Tick custom — label per sumbu + badge unverified + interaksi         */
/* ------------------------------------------------------------------ */

/**
 * Props yang di-merge oleh Recharts saat meng-clone elemen tick.
 *
 * Lihat `recharts/es6/polar/PolarAngleAxis.js`:
 *   tickProps = { textAnchor, ...axisProps, stroke:'none', fill, ...customTickProps,
 *                 index, payload, x, y }
 * dimana `payload.value` adalah nilai `dataKey` (di sini → Dimension).
 */
interface InjectedTickProps {
  x?: number;
  y?: number;
  textAnchor?: string;
  payload?: { value?: string; coordinate?: number; index?: number };
}

interface SkillRadarAxisTickProps extends InjectedTickProps {
  unverifiedSet: Set<Dimension>;
  scoresByDim: Record<Dimension, number>;
  onAxisClick: ((dim: Dimension) => void) | undefined;
  palette: ColorPalette;
}

function SkillRadarAxisTick(
  props: SkillRadarAxisTickProps,
): ReactElement | null {
  const { x, y, textAnchor, payload, unverifiedSet, scoresByDim, onAxisClick, palette } =
    props;
  const { t } = useTranslation();

  const rawDim = payload?.value;
  if (typeof rawDim !== 'string' || !(DIMENSIONS as readonly string[]).includes(rawDim)) {
    return null;
  }
  const dim = rawDim as Dimension;
  if (typeof x !== 'number' || typeof y !== 'number') return null;

  const isUnverified = unverifiedSet.has(dim);
  const interactive = typeof onAxisClick === 'function';
  const label = t(`radarAxis.${dim}`);
  const unverifiedBadge = t('radar.unverifiedBadge');
  const score = Math.round(scoresByDim[dim] ?? 0);

  const ariaLabel = interactive
    ? isUnverified
      ? t('radar.axisActionAriaLabelUnverified', { dimension: label, score })
      : t('radar.axisActionAriaLabel', { dimension: label, score })
    : undefined;

  const handleClick = (): void => {
    if (onAxisClick) onAxisClick(dim);
  };

  const handleSvgKeyDown = (
    e: ReactKeyboardEvent<SVGGElement>,
  ): void => {
    if (!onAxisClick) return;
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      onAxisClick(dim);
    }
  };

  const handleSvgClick = (e: ReactMouseEvent<SVGGElement>): void => {
    // Klik dapat berasal dari `<g>` atau child `<text>`. Cegah propagasi
    // ke handler chart-level (mis. tooltip Recharts).
    e.stopPropagation();
    handleClick();
  };

  // Geser label sedikit menjauh dari sumbu agar tidak menyentuh polygon.
  // textAnchor yang dihitung Recharts (`start`|`middle`|`end`) sudah
  // memastikan posisi horizontal benar; kita hanya beri offset vertikal
  // kecil supaya baseline rapi.
  const labelDy = 4;
  const badgeDy = labelDy + 13; // +1 baris (~12px) + jarak

  // Hit-area transparan untuk menambah luas sentuh tap (Req 10.7
  // responsivitas tidak diatur eksplisit di sini tapi praktis
  // membantu di mobile). Lebar ≈ panjang teks; karena teks SVG sulit
  // diukur tanpa render, pakai konstanta yang cukup untuk ID terpanjang.
  const hitWidth = 96;
  const hitHeight = isUnverified ? 32 : 18;
  const hitX = computeHitX(x, hitWidth, textAnchor);
  const hitY = y - 4;

  return (
    <g
      className="skill-radar__axis"
      data-testid={`skill-radar-axis-${dim}`}
      data-dim={dim}
      data-unverified={isUnverified ? 'true' : 'false'}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={ariaLabel}
      onClick={interactive ? handleSvgClick : undefined}
      onKeyDown={interactive ? handleSvgKeyDown : undefined}
      style={interactive ? { cursor: 'pointer', outline: 'none' } : undefined}
    >
      {interactive ? (
        <rect
          x={hitX}
          y={hitY}
          width={hitWidth}
          height={hitHeight}
          fill="transparent"
          pointerEvents="all"
          aria-hidden="true"
        />
      ) : null}
      <text
        x={x}
        y={y}
        dy={labelDy}
        textAnchor={textAnchor}
        // `textPrimary` vs `background`/`surface` ≥ 4.5:1 (Property 17).
        fill={palette.textPrimary}
        fontSize={12}
        fontWeight={500}
        // Pertahankan font-scale (Req 10.5) walau via SVG: gunakan rem.
        style={{ fontSize: 'calc(0.8rem * var(--font-scale, 1))' }}
      >
        {label}
      </text>
      {isUnverified ? (
        <text
          x={x}
          y={y}
          dy={badgeDy}
          textAnchor={textAnchor}
          // `textSecondary` vs `background`/`surface` ≥ 4.5:1 (Property 17),
          // sehingga badge tetap terbaca pada kedua tema.
          fill={palette.textSecondary}
          fontSize={10}
          fontStyle="italic"
          data-testid={`skill-radar-unverified-${dim}`}
          style={{ fontSize: 'calc(0.7rem * var(--font-scale, 1))' }}
        >
          {unverifiedBadge}
        </text>
      ) : null}
    </g>
  );
}

/**
 * Hitung absis kiri rect hit-area berdasarkan `textAnchor` Recharts.
 *
 * Recharts memberikan `textAnchor`:
 *  - `'start'`  → label berada di kanan titik (x adalah edge kiri label)
 *  - `'middle'` → label berpusat di titik
 *  - `'end'`    → label berada di kiri titik (x adalah edge kanan label)
 */
function computeHitX(x: number, width: number, anchor: string | undefined): number {
  if (anchor === 'start') return x - 4;
  if (anchor === 'end') return x - width + 4;
  // 'middle' atau tidak terdefinisi
  return x - width / 2;
}
