/**
 * `<ConsentDialog>` — modal pernyataan privasi sebelum mengirim data
 * Learner ke penyedia AI eksternal (task 14.3, Req 11.2).
 *
 * Tugas:
 *  - Render `role="dialog"` dengan `aria-modal="true"` dan terikat ke
 *    judul + deskripsi melalui `aria-labelledby`/`aria-describedby` agar
 *    pembaca layar mengumumkan modal sebagai unit terisolasi.
 *  - Menampilkan ringkasan kebijakan privasi dalam Bahasa Indonesia
 *    dan daftar penyedia yang akan dihubungi (Req 11.2 menyebutkan
 *    "memberi tahu daftar penyedia"). Daftar di-supply caller agar
 *    sesuai konfigurasi `providerStore` aktual.
 *  - Tombol "Setuju" → `onAccept`, "Tolak" → `onDecline`. Caller yang
 *    menjalankan side-effect (mis. `consentStore.grant()`).
 *  - Saat `open=false`, komponen me-return `null` (tidak ada portal).
 *
 * Catatan:
 *  - Karena aplikasi ini single-user PWA tanpa router-modal stack,
 *    kami me-render dialog langsung di tempat parent. Versi lebih
 *    canggih dapat menggantinya dengan `<dialog>` HTML5 atau React
 *    portal di task 15 saat onboarding dipasang.
 *  - Dialog men-trap fokus pada tombol primer ("Setuju") saat dibuka.
 *    Implementasi minimal: kita memberi `autoFocus` ke tombol Setuju
 *    sehingga keyboard user tidak perlu Tab dari luar dulu.
 *
 * _Requirements: 11.2_
 */

import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';

/** Deskripsi penyedia yang ditampilkan di list. */
export interface ConsentProviderInfo {
  /** Nama penyedia yang dapat dibaca Learner (mis. "Groq", "Gemini"). */
  name: string;
  /** Tujuan pemakaian (mis. "Evaluasi grammar", "Transkripsi audio"). */
  purpose: string;
}

export interface ConsentDialogProps {
  /** Kontrol visibilitas modal. */
  open: boolean;
  /** Daftar penyedia yang akan dihubungi (Req 11.2). */
  providers: readonly ConsentProviderInfo[];
  /** Dipanggil saat Learner menekan tombol Setuju. */
  onAccept: () => void;
  /** Dipanggil saat Learner menekan tombol Tolak. */
  onDecline: () => void;
  /** Versi kebijakan, opsional ditampilkan sebagai metadata. */
  policyVersion?: string;
}

export function ConsentDialog({
  open,
  providers,
  onAccept,
  onDecline,
  policyVersion,
}: ConsentDialogProps): JSX.Element | null {
  const { t } = useTranslation();
  const titleId = useId();
  const descId = useId();
  const acceptBtnRef = useRef<HTMLButtonElement | null>(null);

  // Fokus ke tombol "Setuju" saat dialog terbuka. `autoFocus` JSX tidak
  // selalu menempati fokus dengan andal di React 18 + jsdom; pendekatan
  // imperative lebih konsisten untuk testing.
  useEffect(() => {
    if (open) {
      // Microtask agar React menyelesaikan commit sebelum focus()
      // dipanggil, menghindari race dengan `<button>` yang baru di-mount.
      queueMicrotask(() => {
        acceptBtnRef.current?.focus();
      });
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="consent-dialog__backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      data-testid="consent-dialog-backdrop"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        data-testid="consent-dialog"
        className="consent-dialog w-full max-w-lg rounded-lg bg-white p-6 shadow-xl dark:bg-slate-900"
      >
        <h2
          id={titleId}
          data-testid="consent-dialog-title"
          className="text-lg font-semibold text-slate-900 dark:text-slate-100"
        >
          {t('consent.title')}
        </h2>

        <p
          id={descId}
          data-testid="consent-dialog-intro"
          className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300"
        >
          {t('consent.intro')}
        </p>

        <div className="mt-4">
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {t('consent.providersHeading')}
          </h3>
          {providers.length > 0 ? (
            <ul
              role="list"
              data-testid="consent-dialog-providers"
              className="mt-2 flex flex-col gap-1 text-sm text-slate-700 dark:text-slate-300"
            >
              {providers.map((p, idx) => (
                <li
                  key={`${p.name}-${idx}`}
                  data-testid="consent-dialog-provider-item"
                  className="rounded bg-slate-50 px-2 py-1 dark:bg-slate-800"
                >
                  <span className="font-medium">{p.name}</span>
                  {p.purpose ? (
                    <>
                      <span aria-hidden="true"> — </span>
                      <span>{p.purpose}</span>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p
              className="mt-2 text-sm italic text-slate-500 dark:text-slate-400"
              data-testid="consent-dialog-providers-empty"
            >
              —
            </p>
          )}
        </div>

        {policyVersion ? (
          <p
            data-testid="consent-dialog-version"
            className="mt-3 text-xs text-slate-500 dark:text-slate-400"
          >
            v{policyVersion}
          </p>
        ) : null}

        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          {t('consent.footnote')}
        </p>

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onDecline}
            data-testid="consent-dialog-decline"
            className="rounded border border-slate-300 px-3 py-2 text-sm text-slate-800 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            {t('consent.decline')}
          </button>
          <button
            type="button"
            ref={acceptBtnRef}
            onClick={onAccept}
            data-testid="consent-dialog-accept"
            className="rounded bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {t('consent.accept')}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConsentDialog;
