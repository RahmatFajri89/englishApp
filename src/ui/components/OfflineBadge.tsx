/**
 * `<OfflineBadge>` — indikator persisten saat aplikasi berada dalam
 * kondisi offline atau menggunakan jalur fallback (task 14.3, Req 12.1).
 *
 * Penggunaan tipikal:
 *  - Di atas `<SpeakingPage>` saat orchestrator ASR jatuh ke
 *    `ASR_OnDevice` (`offlineFallback=true`).
 *  - Di sebelah header Conversation/Writing ketika koneksi terputus
 *    sehingga Learner tahu jalur AI live nonaktif.
 *  - Pada `<TheoryPanel>` saat penjelasan berasal dari template lokal
 *    (`isFallback=true`).
 *
 * Kontrak:
 *  - Saat `visible=true`, render `<span role="status">` dengan teks
 *    Bahasa Indonesia "Mode offline" (Req 12.1). Pemanggil dapat
 *    menyuplai `label` kustom (mis. "Penjelasan template offline").
 *  - Saat `visible=false`, komponen me-return `null` agar tidak ada
 *    layout shift.
 *  - `aria-live="polite"` dipasang melalui `role="status"` sehingga AT
 *    mengumumkan perubahan status tanpa menginterupsi.
 *
 * _Requirements: 12.1_
 */

import { useTranslation } from 'react-i18next';

export interface OfflineBadgeProps {
  /**
   * Bila `true`, badge ditampilkan. Pemanggil men-derive nilai ini dari
   * `useOnlineStatus()`, flag `offlineFallback` dari orchestrator, atau
   * `TheoryExplanation.isFallback`.
   */
  visible: boolean;
  /**
   * Label kustom (Bahasa Indonesia). Default mengikuti i18n key
   * `offline.badge` ("Mode offline"). Disuplai eksplisit saat konteks
   * lebih spesifik dibutuhkan, mis. "Mode offline aktif" untuk fallback
   * orchestrator atau "Penjelasan template offline" untuk Theory panel.
   */
  label?: string;
  /** Class tambahan untuk styling kontekstual (mis. positioning). */
  className?: string;
  /** Test id override (default `'offline-badge'`). */
  testId?: string;
}

export function OfflineBadge({
  visible,
  label,
  className,
  testId = 'offline-badge',
}: OfflineBadgeProps): JSX.Element | null {
  const { t } = useTranslation();
  if (!visible) return null;

  const text = label ?? t('offline.badge');

  const baseClass =
    'offline-badge inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-100';
  const finalClass = className ? `${baseClass} ${className}` : baseClass;

  return (
    <span
      className={finalClass}
      role="status"
      aria-live="polite"
      data-testid={testId}
    >
      {/* Glyph awan dengan garis untuk menggambarkan offline; aria-hidden
         karena teks sudah cukup informatif. */}
      <span aria-hidden="true">⚠︎</span>
      <span className="offline-badge__label">{text}</span>
    </span>
  );
}

export default OfflineBadge;
