/**
 * Provider tipis yang melacak status penyimpanan preferensi UI.
 *
 * Diperlukan oleh `ThemeProvider`, `LanguageProvider`, dan
 * `FontScaleProvider` (task 12.1) untuk memenuhi Req 10.9: bila penulisan
 * preferensi ke IndexedDB gagal, sesi aktif tetap menerapkan preferensi
 * dan UI menampilkan banner "preferensi belum tersimpan".
 *
 * Banner sebenarnya dibangun pada task UI berikutnya (mis. komponen
 * status di `<AppShell>` task 11.4 / 14.3); provider ini sengaja minimal,
 * hanya mengekspos boolean dan setter agar konsumen (banner) cukup
 * memanggil satu hook (`usePreferencesPersistence`).
 *
 * Aturan flag:
 * - `markSaveResult(true)` me-reset flag (penyimpanan terakhir sukses).
 * - `markSaveResult(false)` mengaktifkan flag (penyimpanan terakhir gagal).
 * - `reset()` paksa kembali ke `false` (mis. setelah Learner menutup banner).
 *
 * Default context value sengaja no-op agar `ThemeProvider` dkk tetap
 * dapat dipakai stand-alone (mis. di unit test komponen) tanpa harus
 * selalu dibungkus `PreferencesPersistenceProvider`.
 */

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

/** Bentuk nilai context yang dipublikasi. */
export interface PreferencesPersistenceValue {
  /** `true` bila penyimpanan preferensi terakhir gagal. */
  saveFailed: boolean;
  /**
   * Catat hasil satu kali operasi penyimpanan preferensi.
   *
   * @param ok `true` jika sukses (clear flag); `false` jika gagal (set flag).
   */
  markSaveResult: (ok: boolean) => void;
  /** Reset flag ke `false` secara eksplisit (mis. saat banner ditutup). */
  reset: () => void;
}

const noopValue: PreferencesPersistenceValue = {
  saveFailed: false,
  markSaveResult: () => {
    /* no-op default agar provider bersifat opsional */
  },
  reset: () => {
    /* no-op default */
  },
};

const PreferencesPersistenceContext =
  createContext<PreferencesPersistenceValue>(noopValue);

PreferencesPersistenceContext.displayName = 'PreferencesPersistenceContext';

export interface PreferencesPersistenceProviderProps {
  children: ReactNode;
}

/**
 * Provider React yang mengaktifkan pelacakan status penyimpanan
 * preferensi UI. Bungkus `<App />` (atau `<AppShell />`) sekali di root.
 */
export function PreferencesPersistenceProvider({
  children,
}: PreferencesPersistenceProviderProps): JSX.Element {
  const [saveFailed, setSaveFailed] = useState<boolean>(false);

  const markSaveResult = useCallback((ok: boolean): void => {
    // `setSaveFailed` aman dipanggil dengan nilai yang sama (React 18
    // bail-out bila next state strict-equal dengan current).
    setSaveFailed(!ok);
  }, []);

  const reset = useCallback((): void => {
    setSaveFailed(false);
  }, []);

  const value = useMemo<PreferencesPersistenceValue>(
    () => ({ saveFailed, markSaveResult, reset }),
    [saveFailed, markSaveResult, reset],
  );

  return (
    <PreferencesPersistenceContext.Provider value={value}>
      {children}
    </PreferencesPersistenceContext.Provider>
  );
}

/**
 * Hook untuk mengakses status penyimpanan preferensi.
 *
 * Aman dipanggil tanpa `<PreferencesPersistenceProvider>` di tree:
 * mengembalikan no-op value sehingga Theme/Language/FontScale provider
 * tetap dapat berfungsi secara terisolasi (mis. dalam unit test).
 */
export function usePreferencesPersistence(): PreferencesPersistenceValue {
  return useContext(PreferencesPersistenceContext);
}
