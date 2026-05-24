/**
 * `<EmptyState>` — reusable empty state dengan illustration + CTA.
 *
 * Tugas:
 *  - Menampilkan illustration SVG inline (no external image, no fetch).
 *  - Headline + supporting text.
 *  - Optional CTA button atau Link untuk action lanjutan.
 *
 * Empat variant illustration tersedia (dimuat inline supaya bundle
 * tidak menambah HTTP request):
 *  - `dashboard` — gradient circle + sparkle (umum untuk dashboard kosong)
 *  - `history` — clipboard icon (riwayat kosong)
 *  - `lessons` — book + bookmark (lesson catalog kosong)
 *  - `conversation` — speech bubbles (chat history kosong)
 *
 * Implementasi murni presentational; semua side effect dilakukan caller.
 */

import type { ReactNode } from 'react';

export type EmptyStateVariant = 'dashboard' | 'history' | 'lessons' | 'conversation';

export interface EmptyStateProps {
  variant: EmptyStateVariant;
  title: string;
  description?: string;
  /** Optional action di bawah text (button atau link dari caller). */
  action?: ReactNode;
  /** Override illustration size (default 120). */
  size?: number;
  /** Test id (default `empty-state`). */
  testId?: string;
  className?: string;
}

export function EmptyState({
  variant,
  title,
  description,
  action,
  size = 120,
  testId = 'empty-state',
  className,
}: EmptyStateProps): JSX.Element {
  const wrapClass = [
    'surface-elevated flex flex-col items-center gap-4 p-10 text-center',
    className ?? '',
  ]
    .filter((s) => s.length > 0)
    .join(' ');

  return (
    <div className={wrapClass} data-testid={testId}>
      <div
        className="animate-fade-up"
        style={{ width: size, height: size }}
        aria-hidden="true"
      >
        {variant === 'dashboard' ? <DashboardIllustration /> : null}
        {variant === 'history' ? <HistoryIllustration /> : null}
        {variant === 'lessons' ? <LessonsIllustration /> : null}
        {variant === 'conversation' ? <ConversationIllustration /> : null}
      </div>
      <div className="max-w-sm space-y-1">
        <h3 className="text-display text-base font-extrabold text-stone-900 dark:text-white">
          {title}
        </h3>
        {description ? (
          <p className="text-sm text-stone-600 dark:text-surface-300">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}

/* ----------------------------------------------------------------- */
/* SVG illustrations — inline, light + dark mode friendly.           */
/* All use currentColor for adapting to context, plus brand accents. */
/* ----------------------------------------------------------------- */

function DashboardIllustration(): JSX.Element {
  return (
    <svg viewBox="0 0 200 200" className="h-full w-full">
      <defs>
        <linearGradient id="dash-grad-1" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#6366f1" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.04" />
        </linearGradient>
        <linearGradient id="dash-grad-2" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#6366f1" />
          <stop offset="100%" stopColor="#a78bfa" />
        </linearGradient>
      </defs>
      {/* Big bg circle */}
      <circle cx="100" cy="100" r="80" fill="url(#dash-grad-1)" />
      {/* Bento card 1 */}
      <rect
        x="48"
        y="56"
        width="60"
        height="42"
        rx="10"
        fill="white"
        stroke="#e7e5e4"
        strokeWidth="1.5"
        className="dark:fill-surface-800 dark:stroke-surface-700"
      />
      <rect x="56" y="64" width="22" height="3.5" rx="1.75" fill="#a78bfa" />
      <rect x="56" y="74" width="36" height="14" rx="3" fill="url(#dash-grad-2)" />
      {/* Bento card 2 */}
      <rect
        x="116"
        y="56"
        width="42"
        height="42"
        rx="10"
        fill="white"
        stroke="#e7e5e4"
        strokeWidth="1.5"
        className="dark:fill-surface-800 dark:stroke-surface-700"
      />
      <circle cx="137" cy="77" r="9" fill="#fbbf24" opacity="0.85" />
      {/* Bottom card */}
      <rect
        x="48"
        y="108"
        width="110"
        height="40"
        rx="10"
        fill="white"
        stroke="#e7e5e4"
        strokeWidth="1.5"
        className="dark:fill-surface-800 dark:stroke-surface-700"
      />
      <rect x="56" y="116" width="28" height="3.5" rx="1.75" fill="#94a3b8" />
      <rect x="56" y="126" width="60" height="3" rx="1.5" fill="#cbd5e1" />
      <rect x="56" y="134" width="44" height="3" rx="1.5" fill="#cbd5e1" />
      {/* Sparkle */}
      <g>
        <path d="M152 38 L154 44 L160 46 L154 48 L152 54 L150 48 L144 46 L150 44 Z" fill="#fbbf24" />
        <path d="M168 78 L169 81 L172 82 L169 83 L168 86 L167 83 L164 82 L167 81 Z" fill="#f43f5e" />
      </g>
    </svg>
  );
}

function HistoryIllustration(): JSX.Element {
  return (
    <svg viewBox="0 0 200 200" className="h-full w-full">
      <defs>
        <linearGradient id="hist-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#6366f1" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <circle cx="100" cy="100" r="80" fill="url(#hist-grad)" />
      {/* Clipboard */}
      <rect
        x="62"
        y="46"
        width="76"
        height="108"
        rx="10"
        fill="white"
        stroke="#e7e5e4"
        strokeWidth="1.5"
        className="dark:fill-surface-800 dark:stroke-surface-700"
      />
      {/* Top clip */}
      <rect x="84" y="38" width="32" height="14" rx="4" fill="#a78bfa" />
      {/* Lines */}
      <rect x="74" y="68" width="44" height="3.5" rx="1.75" fill="#94a3b8" />
      <rect x="74" y="82" width="52" height="3" rx="1.5" fill="#cbd5e1" />
      <rect x="74" y="92" width="40" height="3" rx="1.5" fill="#cbd5e1" />
      <rect x="74" y="106" width="48" height="3.5" rx="1.75" fill="#94a3b8" />
      <rect x="74" y="120" width="52" height="3" rx="1.5" fill="#cbd5e1" />
      <rect x="74" y="130" width="36" height="3" rx="1.5" fill="#cbd5e1" />
      {/* Check icon */}
      <circle cx="140" cy="72" r="14" fill="#10b981" />
      <path
        d="M134 72 L138 76 L146 68"
        stroke="white"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}

function LessonsIllustration(): JSX.Element {
  return (
    <svg viewBox="0 0 200 200" className="h-full w-full">
      <defs>
        <linearGradient id="les-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#10b981" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <circle cx="100" cy="100" r="80" fill="url(#les-grad)" />
      {/* Book stack */}
      <rect x="56" y="118" width="88" height="14" rx="3" fill="#f43f5e" />
      <rect x="62" y="100" width="76" height="14" rx="3" fill="#10b981" />
      <rect x="58" y="82" width="84" height="14" rx="3" fill="#6366f1" />
      {/* Open book on top */}
      <g transform="translate(60 50)">
        <rect width="80" height="28" rx="3" fill="white" stroke="#e7e5e4" strokeWidth="1.5" className="dark:fill-surface-800 dark:stroke-surface-700" />
        <line x1="40" y1="0" x2="40" y2="28" stroke="#cbd5e1" strokeWidth="1.5" />
        <rect x="6" y="6" width="28" height="2.5" rx="1.25" fill="#cbd5e1" />
        <rect x="6" y="12" width="22" height="2.5" rx="1.25" fill="#cbd5e1" />
        <rect x="46" y="6" width="28" height="2.5" rx="1.25" fill="#cbd5e1" />
        <rect x="46" y="12" width="22" height="2.5" rx="1.25" fill="#cbd5e1" />
      </g>
      {/* Bookmark */}
      <path d="M130 38 L130 64 L138 58 L146 64 L146 38 Z" fill="#fbbf24" />
    </svg>
  );
}

function ConversationIllustration(): JSX.Element {
  return (
    <svg viewBox="0 0 200 200" className="h-full w-full">
      <defs>
        <linearGradient id="conv-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      <circle cx="100" cy="100" r="80" fill="url(#conv-grad)" />
      {/* Bubble 1 (tutor) */}
      <g>
        <path
          d="M46 70 Q46 56 60 56 L120 56 Q134 56 134 70 L134 100 Q134 114 120 114 L74 114 L60 124 L62 114 Q46 114 46 100 Z"
          fill="white"
          stroke="#e7e5e4"
          strokeWidth="1.5"
          className="dark:fill-surface-800 dark:stroke-surface-700"
        />
        <rect x="58" y="74" width="56" height="3" rx="1.5" fill="#cbd5e1" />
        <rect x="58" y="84" width="40" height="3" rx="1.5" fill="#cbd5e1" />
      </g>
      {/* Bubble 2 (learner) */}
      <g>
        <path
          d="M154 124 Q154 110 140 110 L100 110 Q86 110 86 124 L86 142 Q86 156 100 156 L132 156 L142 168 L140 156 Q154 156 154 142 Z"
          fill="#6366f1"
        />
        <rect x="98" y="124" width="38" height="3" rx="1.5" fill="white" opacity="0.6" />
        <rect x="98" y="134" width="26" height="3" rx="1.5" fill="white" opacity="0.6" />
      </g>
    </svg>
  );
}

export default EmptyState;
