/**
 * `FontScaleProvider` — mengelola skala font UI sesuai Req 10.5, 10.9
 * dan design Section 1.3.
 *
 * Tanggung jawab:
 * 1. Membaca skala awal dari `preferencesRepo`; default `1.0`. Nilai
 *    sembarang dari storage di-snap ke salah satu nilai diskret
 *    {0.75, 1.0, 1.25, 1.5, 1.75, 2.0} via `snapFontScale` (Req 10.5).
 * 2. Menetapkan CSS variable `--font-scale` di `<html>` sehingga semua
 *    typography rem-based di Tailwind (`fontSize.base` di
 *    `tailwind.config.ts`) terskala secara global tanpa rerender.
 * 3. Menyediakan setter dengan input numerik bebas yang akan disnap ke
 *    nilai valid sebelum disimpan / diterapkan, sehingga slider/select
 *    UI mendapatkan output yang konsisten.
 * 4. Persist setiap perubahan ke `preferencesRepo.mergePartial`. Bila
 *    gagal → `markSaveResult(false)` (Req 10.9).
 *
 * Catatan implementasi:
 * - `--font-scale` ditulis dengan presisi penuh (`String(scale)`); CSS
 *   `calc(1rem * var(--font-scale, 1))` di Tailwind sudah mengonsumsinya.
 * - Sentinel non-finite di hidrasi dilindungi `snapFontScale` (yang
 *   mengembalikan 1.0 bila input `NaN`/`Infinity`).
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import * as preferencesRepo from '@/storage/repos/preferencesRepo';
import {
  FONT_SCALES,
  snapFontScale,
  type FontScale,
} from '@/domain/validation/config';

import { usePreferencesPersistence } from './PreferencesPersistenceProvider';

/** Skala font default pada peluncuran pertama (1.0 = ukuran asli). */
export const DEFAULT_FONT_SCALE: FontScale = 1;

/** Re-export agar konsumen UI tidak perlu import dari `domain/`. */
export { FONT_SCALES, type FontScale };

/** Nilai context yang dipublikasi. */
export interface FontScaleContextValue {
  /** Nilai skala saat ini (selalu salah satu dari `FONT_SCALES`). */
  fontScale: FontScale;
  /**
   * Set skala font. Input numerik bebas akan di-snap ke nilai diskret
   * terdekat lewat `snapFontScale` (Req 10.5). Mengembalikan nilai yang
   * benar-benar di-set sehingga pemanggil dapat sinkronkan UI controls.
   */
  setFontScale: (next: number) => FontScale;
  /** Daftar nilai diskret yang valid (untuk render select/slider). */
  available: readonly FontScale[];
}

const FontScaleContext = createContext<FontScaleContextValue | null>(null);
FontScaleContext.displayName = 'FontScaleContext';

export interface FontScaleProviderProps {
  children: ReactNode;
  /** Override skala awal (test/Storybook). */
  initialFontScale?: FontScale;
}

/** Tulis CSS variable ke `<html>`. */
function applyFontScaleVar(scale: FontScale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.style.setProperty('--font-scale', String(scale));
}

export function FontScaleProvider({
  children,
  initialFontScale,
}: FontScaleProviderProps): JSX.Element {
  const persistence = usePreferencesPersistence();

  const [fontScale, setFontScaleState] = useState<FontScale>(
    initialFontScale ?? DEFAULT_FONT_SCALE,
  );

  const hydratedRef = useRef<boolean>(initialFontScale !== undefined);

  // Terapkan CSS variable saat fontScale berubah.
  useEffect(() => {
    applyFontScaleVar(fontScale);
  }, [fontScale]);

  // Hidrasi dari preferencesRepo.
  useEffect(() => {
    if (initialFontScale !== undefined) {
      hydratedRef.current = true;
      return;
    }
    let cancelled = false;
    void preferencesRepo.get().then((res) => {
      if (cancelled) return;
      if (res.ok && res.value) {
        // Defensive: snap walaupun tipe `UIPrefs.fontScale` sudah literal,
        // karena data lama / korup mungkin keluar rentang (Req 10.5).
        setFontScaleState(snapFontScale(res.value.fontScale));
      }
      hydratedRef.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, [initialFontScale]);

  const setFontScale = useCallback(
    (next: number): FontScale => {
      const snapped = snapFontScale(next);
      setFontScaleState(snapped);

      void preferencesRepo
        .mergePartial({ fontScale: snapped })
        .then((res) => {
          persistence.markSaveResult(res.ok);
        })
        .catch(() => {
          persistence.markSaveResult(false);
        });

      return snapped;
    },
    [persistence],
  );

  const value = useMemo<FontScaleContextValue>(
    () => ({ fontScale, setFontScale, available: FONT_SCALES }),
    [fontScale, setFontScale],
  );

  return (
    <FontScaleContext.Provider value={value}>
      {children}
    </FontScaleContext.Provider>
  );
}

/**
 * Hook akses skala font saat ini. Wajib di dalam `<FontScaleProvider>`.
 *
 * @throws Error bila dipanggil di luar provider.
 */
export function useFontScale(): FontScaleContextValue {
  const ctx = useContext(FontScaleContext);
  if (!ctx) {
    throw new Error(
      'useFontScale must be used within a <FontScaleProvider>',
    );
  }
  return ctx;
}
