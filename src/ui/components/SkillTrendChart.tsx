/**
 * `<SkillTrendChart>` — line chart trend skill 30/90 hari per dimensi.
 *
 * Menggunakan Recharts (`LineChart`). Tugas:
 *  - Menampilkan satu line per `Dimension` (6 lines).
 *  - Sumbu X: tanggal (formatted ke "MMM dd" atau "dd/MM").
 *  - Sumbu Y: skor 0-100.
 *  - Tooltip menampilkan tanggal lengkap + skor semua dimensi pada hari itu.
 *  - Legend interaktif: klik untuk toggle visibility per dimensi.
 *
 * Empty state: jika ≤1 data point, tampilkan pesan informatif.
 *
 * Performance: dataset dibatasi oleh caller (max 90 hari ≈ ~30 snapshots
 * untuk single-user). Recharts handle 100+ points dengan mudah.
 */

import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import type { SkillProfileHistoryRecord } from '@/storage/db';
import { DIMENSIONS, type Dimension } from '@/domain/types';

/** Bahasa Indonesia label per dimensi (untuk legend + tooltip). */
const DIM_LABEL_ID: Record<Dimension, string> = {
  pronunciation: 'Pelafalan',
  grammar: 'Tata bahasa',
  vocabulary: 'Kosakata',
  fluency: 'Kelancaran',
  writing_coherence: 'Koherensi',
  writing_mechanics: 'Mekanika',
};

/** Warna per dimensi — selaras dengan section identity. */
const DIM_COLOR: Record<Dimension, string> = {
  pronunciation: '#f43f5e', // speak (rose)
  fluency: '#fb7185', // speak lighter
  grammar: '#10b981', // write (emerald)
  writing_mechanics: '#34d399', // write lighter
  writing_coherence: '#059669', // write darker
  vocabulary: '#8b5cf6', // chat (violet)
};

interface ChartDatum {
  /** Display label untuk X axis (mis. "15 Mar"). */
  label: string;
  /** ISO date string lengkap untuk tooltip. */
  fullDate: string;
  pronunciation: number;
  grammar: number;
  vocabulary: number;
  fluency: number;
  writing_coherence: number;
  writing_mechanics: number;
}

export interface SkillTrendChartProps {
  /** Snapshot history terurut menaik berdasarkan `recordedAt`. */
  history: readonly SkillProfileHistoryRecord[];
  /** Range hari (untuk label sumbu — informatif saja). */
  rangeDays?: 7 | 30 | 90;
  /** Test id. */
  testId?: string;
}

export function SkillTrendChart({
  history,
  rangeDays = 30,
  testId = 'skill-trend-chart',
}: SkillTrendChartProps): JSX.Element {
  const [hiddenDims, setHiddenDims] = useState<Set<Dimension>>(new Set());

  // Transform history → chart data, deduplicate per hari (ambil snapshot
  // terakhir di hari tersebut). Membantu visual tidak terlalu padat.
  const data = useMemo<ChartDatum[]>(() => {
    const byDay = new Map<string, SkillProfileHistoryRecord>();
    for (const row of history) {
      const day = row.recordedAt.slice(0, 10); // YYYY-MM-DD
      byDay.set(day, row); // overwrite → simpan yang terakhir di hari itu
    }
    return Array.from(byDay.entries())
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([day, row]) => {
        const date = new Date(day);
        return {
          label: date.toLocaleDateString('id-ID', {
            day: '2-digit',
            month: 'short',
          }),
          fullDate: date.toLocaleDateString('id-ID', {
            day: '2-digit',
            month: 'long',
            year: 'numeric',
          }),
          pronunciation: row.scores.pronunciation,
          grammar: row.scores.grammar,
          vocabulary: row.scores.vocabulary,
          fluency: row.scores.fluency,
          writing_coherence: row.scores.writing_coherence,
          writing_mechanics: row.scores.writing_mechanics,
        };
      });
  }, [history]);

  if (data.length <= 1) {
    return (
      <div
        className="surface flex flex-col items-center justify-center gap-2 p-8 text-center"
        data-testid={`${testId}-empty`}
      >
        <p className="label-eyebrow">Trend tidak tersedia</p>
        <p className="text-sm text-stone-600 dark:text-surface-300">
          Selesaikan minimal 2 latihan untuk melihat tren skor.
        </p>
      </div>
    );
  }

  function toggleDim(dim: Dimension): void {
    setHiddenDims((prev) => {
      const next = new Set(prev);
      if (next.has(dim)) next.delete(dim);
      else next.add(dim);
      return next;
    });
  }

  return (
    <div
      className="surface space-y-3 p-5"
      data-testid={testId}
      aria-label={`Trend skor ${rangeDays} hari terakhir`}
    >
      <div className="flex items-baseline justify-between">
        <div>
          <p className="label-eyebrow">Trend {rangeDays} hari</p>
          <p className="text-display text-base font-extrabold text-stone-900 dark:text-white">
            Progres per dimensi
          </p>
        </div>
        <p className="text-xs text-stone-500 dark:text-surface-300">
          Klik legend untuk filter
        </p>
      </div>

      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
            <CartesianGrid
              strokeDasharray="3 3"
              stroke="currentColor"
              opacity={0.1}
            />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: 'currentColor' }}
              tickLine={false}
              axisLine={false}
              opacity={0.7}
            />
            <YAxis
              domain={[0, 100]}
              tick={{ fontSize: 11, fill: 'currentColor' }}
              tickLine={false}
              axisLine={false}
              opacity={0.7}
            />
            <Tooltip
              contentStyle={{
                borderRadius: 12,
                border: '1px solid rgb(231 229 228)',
                background: 'rgb(255 255 255 / 0.96)',
                fontSize: 12,
                boxShadow:
                  '0 4px 6px -1px rgb(0 0 0 / 0.05), 0 2px 4px -2px rgb(0 0 0 / 0.05)',
              }}
              labelStyle={{ fontWeight: 600, color: 'rgb(28 25 23)' }}
              labelFormatter={(_label: string, items) => {
                const item = items[0] as { payload?: ChartDatum } | undefined;
                return item?.payload?.fullDate ?? '';
              }}
              formatter={(value: number, name: string) => {
                const dim = name as Dimension;
                return [Math.round(value), DIM_LABEL_ID[dim] ?? dim];
              }}
            />
            <Legend
              wrapperStyle={{ fontSize: 11, paddingTop: 8 }}
              iconType="circle"
              iconSize={8}
              onClick={(entry) => {
                const dim = entry.dataKey as Dimension;
                toggleDim(dim);
              }}
              formatter={(value: string) => {
                const dim = value as Dimension;
                const hidden = hiddenDims.has(dim);
                return (
                  <span
                    style={{
                      color: hidden ? '#9ca3af' : 'currentColor',
                      textDecoration: hidden ? 'line-through' : 'none',
                      cursor: 'pointer',
                      fontWeight: 500,
                    }}
                  >
                    {DIM_LABEL_ID[dim] ?? dim}
                  </span>
                );
              }}
            />
            {DIMENSIONS.map((dim) => (
              <Line
                key={dim}
                type="monotone"
                dataKey={dim}
                stroke={DIM_COLOR[dim]}
                strokeWidth={hiddenDims.has(dim) ? 0 : 2.2}
                dot={{ r: 3, strokeWidth: 1.5 }}
                activeDot={{ r: 5 }}
                hide={hiddenDims.has(dim)}
                isAnimationActive={true}
                animationDuration={500}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export default SkillTrendChart;
