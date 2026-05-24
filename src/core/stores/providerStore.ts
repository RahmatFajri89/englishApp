/**
 * `providerStore` — konfigurasi penyedia AI (LLM primary/secondary, ASR,
 * TTS) dengan setter yang mengenkripsi plaintext API key sebelum persist.
 *
 * Memenuhi Req 14.1–14.6 dan Req 11.1: store hanya menyimpan ciphertext +
 * metadata (`providerId`, `baseUrl`, `model`); plaintext API key TIDAK
 * pernah masuk state ataupun storage. Setter `setLLM/setASRCloud/setTTSCloud`
 * menerima plaintext, mendelegasikan ke `providerRepo.*Plaintext` yang
 * mengenkripsi via WebCrypto AES-GCM (`storage/crypto/secret`), lalu
 * memutakhirkan snapshot in-memory.
 *
 * Konsumer yang butuh plaintext API key untuk header `Authorization`
 * runtime memakai `providerRepo.decryptApiKey(entry)` dan **wajib**
 * membuangnya setelah satu request (lihat orchestrator task 10.11).
 */

import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';

import type {
  LLMProviderEntry,
  ProviderConfig,
} from '@/domain/entities';
import * as providerRepo from '@/storage/repos/providerRepo';
import type {
  ASRCloudConfigInput,
  ASRCloudPlaintextInput,
  LLMPlaintextInput,
  LLMSlot,
  TTSCloudConfigInput,
  TTSCloudPlaintextInput,
} from '@/storage/repos/providerRepo';
import type { StorageError } from '@/storage/types';

export interface ProviderState {
  llm: {
    primary: LLMProviderEntry | null;
    secondary: LLMProviderEntry | null;
  };
  asrCloud: ProviderConfig['asrCloud'] | null;
  ttsCloud: ProviderConfig['ttsCloud'] | null;
  hydrated: boolean;
  lastError: StorageError | null;
}

export interface ProviderActions {
  hydrate(): Promise<void>;
  /**
   * Set konfigurasi LLM untuk slot tertentu. `apiKey` plaintext akan
   * dienkripsi WebCrypto AES-GCM sebelum dipersist (Req 14.2).
   */
  setLLM(slot: LLMSlot, input: LLMPlaintextInput): Promise<boolean>;
  setASRCloud(input: ASRCloudPlaintextInput): Promise<boolean>;
  setTTSCloud(input: TTSCloudPlaintextInput): Promise<boolean>;
  /** Hapus seluruh konfigurasi penyedia (Req 11.10 — bagian "hapus semua"). */
  removeAll(): Promise<boolean>;
}

function snapshot(
  config: ProviderConfig | undefined,
): Pick<ProviderState, 'llm' | 'asrCloud' | 'ttsCloud'> {
  const asrCloud = config?.asrCloud ?? null;
  const ttsCloud = config?.ttsCloud ?? null;
  return {
    llm: {
      primary: config?.llm?.primary ?? null,
      secondary: config?.llm?.secondary ?? null,
    },
    ...(asrCloud ? { asrCloud } : { asrCloud: null }),
    ...(ttsCloud ? { ttsCloud } : { ttsCloud: null }),
  } as Pick<ProviderState, 'llm' | 'asrCloud' | 'ttsCloud'>;
}

export const useProviderStore = create<ProviderState & ProviderActions>()(
  immer((set) => ({
    llm: { primary: null, secondary: null },
    asrCloud: null,
    ttsCloud: null,
    hydrated: false,
    lastError: null,

    async hydrate() {
      const res = await providerRepo.get();
      set((s) => {
        if (res.ok) {
          const snap = snapshot(res.value);
          s.llm = snap.llm;
          s.asrCloud = snap.asrCloud;
          s.ttsCloud = snap.ttsCloud;
          s.lastError = null;
        } else {
          s.lastError = res.error;
        }
        s.hydrated = true;
      });
    },

    async setLLM(slot, input) {
      const res = await providerRepo.setLLMPlaintext(slot, input);
      if (res.ok) {
        const snap = snapshot(res.value);
        set((s) => {
          s.llm = snap.llm;
          s.asrCloud = snap.asrCloud;
          s.ttsCloud = snap.ttsCloud;
          s.lastError = null;
        });
        return true;
      }
      set((s) => {
        s.lastError = res.error;
      });
      return false;
    },

    async setASRCloud(input) {
      const res = await providerRepo.setASRCloudPlaintext(input);
      if (res.ok) {
        const snap = snapshot(res.value);
        set((s) => {
          s.llm = snap.llm;
          s.asrCloud = snap.asrCloud;
          s.ttsCloud = snap.ttsCloud;
          s.lastError = null;
        });
        return true;
      }
      set((s) => {
        s.lastError = res.error;
      });
      return false;
    },

    async setTTSCloud(input) {
      const res = await providerRepo.setTTSCloudPlaintext(input);
      if (res.ok) {
        const snap = snapshot(res.value);
        set((s) => {
          s.llm = snap.llm;
          s.asrCloud = snap.asrCloud;
          s.ttsCloud = snap.ttsCloud;
          s.lastError = null;
        });
        return true;
      }
      set((s) => {
        s.lastError = res.error;
      });
      return false;
    },

    async removeAll() {
      const res = await providerRepo.removeAll();
      if (res.ok) {
        set((s) => {
          s.llm = { primary: null, secondary: null };
          s.asrCloud = null;
          s.ttsCloud = null;
          s.lastError = null;
        });
        return true;
      }
      set((s) => {
        s.lastError = res.error;
      });
      return false;
    },
  })),
);

// Re-export tipe yang berguna dari repo untuk konsumer store.
export type {
  ASRCloudConfigInput,
  ASRCloudPlaintextInput,
  LLMPlaintextInput,
  LLMSlot,
  TTSCloudConfigInput,
  TTSCloudPlaintextInput,
};
