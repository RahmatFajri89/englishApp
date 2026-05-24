/**
 * `consentStore` — status persetujuan privasi (Req 11.2, 11.3).
 *
 * Cache in-memory atas `consentRepo`. `granted` menjadi gate untuk fitur AI
 * eksternal lewat `useFeatureGate` (task 11.3). Saat dicabut, fitur AI online
 * harus segera disable; pemanggil yang sudah `subscribe`-ke store akan
 * menerima notifikasi tanpa polling.
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';

import type { ISODate } from '@/domain/types';
import * as consentRepo from '@/storage/repos/consentRepo';
import type { StorageError } from '@/storage/types';

export interface ConsentState {
  granted: boolean;
  grantedAt: ISODate | null;
  revokedAt: ISODate | null;
  policyVersion: string | null;
  hydrated: boolean;
  lastError: StorageError | null;
}

export interface ConsentActions {
  hydrate(): Promise<void>;
  /** Setujui pemrosesan oleh penyedia AI eksternal (Req 11.2). */
  grant(policyVersion?: string): Promise<void>;
  /** Cabut persetujuan; UI yang berbasis feature gate akan menonaktifkan AI. */
  revoke(): Promise<void>;
}

export const useConsentStore = create<ConsentState & ConsentActions>()(
  immer((set) => ({
    granted: false,
    grantedAt: null,
    revokedAt: null,
    policyVersion: null,
    hydrated: false,
    lastError: null,

    async hydrate() {
      const res = await consentRepo.get();
      set((s) => {
        if (res.ok && res.value) {
          s.granted = res.value.granted;
          s.grantedAt = res.value.grantedAt ?? null;
          s.revokedAt = res.value.revokedAt ?? null;
          s.policyVersion = res.value.policyVersion;
          s.lastError = null;
        } else if (!res.ok) {
          s.lastError = res.error;
        }
        s.hydrated = true;
      });
    },

    async grant(policyVersion) {
      const res = policyVersion
        ? await consentRepo.grant(policyVersion)
        : await consentRepo.grant();
      set((s) => {
        if (res.ok) {
          s.granted = res.value.granted;
          s.grantedAt = res.value.grantedAt ?? null;
          s.revokedAt = res.value.revokedAt ?? null;
          s.policyVersion = res.value.policyVersion;
          s.lastError = null;
        } else {
          s.lastError = res.error;
        }
      });
    },

    async revoke() {
      const res = await consentRepo.revoke();
      set((s) => {
        if (res.ok) {
          s.granted = res.value.granted;
          s.grantedAt = res.value.grantedAt ?? null;
          s.revokedAt = res.value.revokedAt ?? null;
          s.policyVersion = res.value.policyVersion;
          s.lastError = null;
        } else {
          s.lastError = res.error;
        }
      });
    },
  })),
);
