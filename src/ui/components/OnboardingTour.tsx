/**
 * `<OnboardingTour>` — Spotlight tour 4 langkah untuk first-time user
 * (P0.3).
 *
 * Strategi:
 *  - Render full-screen overlay dengan backdrop blur.
 *  - Tiap step menampilkan card di tengah dengan headline + body +
 *    progress dots + tombol Lewati & Lanjut.
 *  - Setelah selesai (atau skip), call `onComplete` yang menyimpan
 *    flag `tourCompleted=true` ke uiStore.
 *
 * Tidak pakai spotlight tepat di element tertentu (kompleksitas
 * getBoundingClientRect lintas viewport) — fokus pada **konten**
 * tour: explain section identity, navigation, settings.
 *
 * 4 steps:
 *  1. Welcome — penjelasan EngLearn singkat
 *  2. Section identity colors (rose/emerald/violet/indigo)
 *  3. Navigation (bottom nav explanation)
 *  4. Settings — reminder untuk set API key
 */

import { useState } from 'react';
import {
  ArrowRight,
  Globe2,
  Mic,
  PenLine,
  MessagesSquare,
  Sparkles,
  Settings as SettingsIcon,
} from 'lucide-react';

export interface OnboardingTourProps {
  open: boolean;
  onComplete: () => void;
  onSkip: () => void;
}

interface TourStep {
  Icon: typeof Sparkles;
  iconClass: string;
  title: string;
  body: string;
  extra?: React.ReactNode;
}

export function OnboardingTour({
  open,
  onComplete,
  onSkip,
}: OnboardingTourProps): JSX.Element | null {
  const [stepIndex, setStepIndex] = useState(0);

  if (!open) return null;

  const steps: TourStep[] = [
    {
      Icon: Sparkles,
      iconClass: 'icon-tile-brand',
      title: 'Selamat datang di EngLearn!',
      body: 'App belajar Bahasa Inggris yang sepenuhnya privat — semua data Anda hanya di perangkat ini. Mari kenali fiturnya dalam 30 detik.',
    },
    {
      Icon: Globe2,
      iconClass: 'icon-tile-brand',
      title: 'Setiap fitur punya warna sendiri',
      body: 'Identifikasi area aplikasi dari warnanya. Tap salah satu kategori untuk mulai latihan.',
      extra: <SectionColorPreview />,
    },
    {
      Icon: MessagesSquare,
      iconClass: 'icon-tile-chat',
      title: 'Navigasi cepat di bawah',
      body: 'Bottom nav punya 4 menu: Dasbor (rekomendasi), Percakapan (chat AI), Riwayat (latihan lalu), Pengaturan.',
    },
    {
      Icon: SettingsIcon,
      iconClass: 'icon-tile-streak',
      title: 'Aktifkan AI di Pengaturan',
      body: 'Untuk evaluasi grammar dan percakapan, tempel API key Groq + Gemini di menu Pengaturan. Gratis, ada panduannya.',
    },
  ];

  const total = steps.length;
  const step = steps[stepIndex]!;
  const isLast = stepIndex === total - 1;

  function next(): void {
    if (isLast) {
      onComplete();
      return;
    }
    setStepIndex((i) => Math.min(total - 1, i + 1));
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/60 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tour-title"
      data-testid="onboarding-tour"
    >
      <div className="glass-overlay w-full max-w-md animate-scale-in overflow-hidden">
        {/* Top gradient strip */}
        <div className="h-1 bg-gradient-to-r from-brand-500 via-chat-500 to-speak-500" />

        <div className="p-6 sm:p-8">
          <div className={`${step.iconClass} h-12 w-12 animate-fade-up`}>
            <step.Icon className="h-6 w-6" />
          </div>

          <h2
            id="tour-title"
            className="text-display mt-5 text-2xl font-extrabold leading-tight text-stone-900 dark:text-white animate-fade-up"
          >
            {step.title}
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-stone-600 dark:text-surface-300 animate-fade-up">
            {step.body}
          </p>

          {step.extra ? <div className="mt-4 animate-fade-up">{step.extra}</div> : null}

          {/* Progress dots */}
          <div className="mt-7 flex items-center gap-1.5">
            {steps.map((_, i) => (
              <div
                key={i}
                className={[
                  'h-1.5 rounded-full transition-all',
                  i === stepIndex
                    ? 'w-8 bg-brand-500'
                    : i < stepIndex
                    ? 'w-4 bg-brand-300 dark:bg-brand-700'
                    : 'w-4 bg-surface-200 dark:bg-surface-800',
                ].join(' ')}
              />
            ))}
          </div>

          {/* Actions */}
          <div className="mt-6 flex items-center justify-between gap-2">
            <button
              type="button"
              className="text-xs font-medium text-stone-500 underline underline-offset-4 hover:text-stone-700 dark:text-surface-300 dark:hover:text-white"
              onClick={onSkip}
              data-testid="tour-skip"
            >
              Lewati tour
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={next}
              data-testid={isLast ? 'tour-finish' : 'tour-next'}
            >
              {isLast ? 'Mulai!' : 'Lanjut'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* Mini-preview ikon section identity untuk step 2. */
function SectionColorPreview(): JSX.Element {
  const items = [
    { Icon: Mic, label: 'Bicara', cls: 'icon-tile-speak' },
    { Icon: PenLine, label: 'Tulis', cls: 'icon-tile-write' },
    { Icon: MessagesSquare, label: 'Chat', cls: 'icon-tile-chat' },
    { Icon: SettingsIcon, label: 'Atur', cls: 'icon-tile-brand' },
  ];
  return (
    <div className="grid grid-cols-4 gap-3">
      {items.map(({ Icon, label, cls }) => (
        <div key={label} className="flex flex-col items-center gap-1.5">
          <div className={`${cls} h-10 w-10`}>
            <Icon className="h-5 w-5" />
          </div>
          <span className="label-eyebrow text-[10px]">{label}</span>
        </div>
      ))}
    </div>
  );
}

export default OnboardingTour;
