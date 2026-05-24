/**
 * `<PersonalityPicker>` — pilih voice/personality untuk Conversation
 * Tutor (3 preset). Reusable di ConversationPage dan SettingsPage.
 *
 * Default: 'friendly'. Persistensi ditangani caller (via uiStore
 * `setConversationPersonality`).
 */

import { GraduationCap, Heart, Users } from 'lucide-react';

export type ConversationPersonalityId =
  | 'friendly'
  | 'professional'
  | 'exam_coach';

export interface PersonalitySpec {
  id: ConversationPersonalityId;
  Icon: typeof Heart;
  label: string;
  description: string;
  iconTile: string;
}

export const PERSONALITY_OPTIONS: readonly PersonalitySpec[] = [
  {
    id: 'friendly',
    Icon: Heart,
    label: 'Friendly',
    description: 'Hangat & santai. Cocok untuk percakapan harian.',
    iconTile: 'icon-tile-speak',
  },
  {
    id: 'professional',
    Icon: Users,
    label: 'Professional',
    description: 'Sopan & ringkas. Cocok untuk konteks bisnis.',
    iconTile: 'icon-tile-brand',
  },
  {
    id: 'exam_coach',
    Icon: GraduationCap,
    label: 'Exam Coach',
    description: 'Tegas & detail. Push grammar presisi untuk IELTS/TOEFL.',
    iconTile: 'icon-tile-write',
  },
];

export interface PersonalityPickerProps {
  current: ConversationPersonalityId;
  onChange: (next: ConversationPersonalityId) => void;
  /**
   * Variant tampilan:
   *  - `'card'` (default): card terpisah dengan label header (untuk Conversation).
   *  - `'compact'`: tanpa wrapper card / header (untuk Settings section).
   */
  variant?: 'card' | 'compact';
  testId?: string;
}

export function PersonalityPicker({
  current,
  onChange,
  variant = 'card',
  testId = 'personality-picker',
}: PersonalityPickerProps): JSX.Element {
  const grid = (
    <ul className="grid gap-2 sm:grid-cols-3" role="radiogroup">
      {PERSONALITY_OPTIONS.map((p) => {
        const isActive = current === p.id;
        return (
          <li key={p.id}>
            <button
              type="button"
              role="radio"
              aria-checked={isActive}
              onClick={() => onChange(p.id)}
              data-testid={`personality-${p.id}`}
              className={[
                'group flex w-full items-start gap-2.5 rounded-xl border p-3 text-left transition-all',
                isActive
                  ? 'border-brand-500 bg-brand-50 shadow-soft dark:border-brand-700 dark:bg-brand-950/40'
                  : 'border-surface-200 bg-white hover:border-surface-300 hover:shadow-soft dark:border-surface-800 dark:bg-surface-900 dark:hover:bg-surface-800',
              ].join(' ')}
            >
              <div className={`${p.iconTile} h-9 w-9 shrink-0`}>
                <p.Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p
                  className={[
                    'text-sm font-bold',
                    isActive
                      ? 'text-brand-700 dark:text-brand-300'
                      : 'text-stone-900 dark:text-white',
                  ].join(' ')}
                >
                  {p.label}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-stone-500 dark:text-surface-300">
                  {p.description}
                </p>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );

  if (variant === 'compact') {
    return (
      <div data-testid={testId}>
        {grid}
      </div>
    );
  }

  return (
    <section className="surface p-4" data-testid={testId}>
      <p className="label-eyebrow mb-3">Personality tutor</p>
      {grid}
    </section>
  );
}

export default PersonalityPicker;
