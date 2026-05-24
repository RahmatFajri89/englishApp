/**
 * Unit tests untuk `useFeatureGate` dan `<DisabledControlTooltip>`
 * (task 11.3).
 *
 * Memvalidasi:
 *   - Hook menggabungkan input dari `consentStore`, `useOnlineStatus`,
 *     `providerStore` (LLM primary/secondary, ASR cloud), dan flag
 *     `onDeviceASRReady` / `lessonIsCached` ke `featureGate(state)`.
 *   - Output adalah hasil persis dari `featureGate` domain function
 *     untuk skenario kanonik (online + LLM + ASR; offline + lesson
 *     cached; consent dicabut).
 *   - Memoization stabil: dua pemanggilan dengan input tak berubah
 *     mengembalikan referensi objek yang sama (penting agar konsumer
 *     `useEffect` tidak ter-trigger spurious).
 *   - Hook bereaksi terhadap perubahan store (consent grant/revoke,
 *     LLM secondary saja sudah cukup, dsb.).
 *   - `<DisabledControlTooltip>` membungkus children dengan
 *     `role="tooltip"` + `aria-describedby` saat `disabled=true`,
 *     menampilkan pesan ID default "Fitur memerlukan koneksi internet"
 *     (Req 12.4), dan menerima override `message`.
 *   - Saat `disabled=false`, tooltip tidak di-render.
 *
 * **Validates: Requirements 11.3, 12.4, 14.3, 14.4**
 */

import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useConsentStore } from '@/core/stores/consentStore';
import { useProviderStore } from '@/core/stores/providerStore';
import type { LLMProviderEntry } from '@/domain/entities';

import {
  DEFAULT_DISABLED_MESSAGE_ID,
  DisabledControlTooltip,
  useFeatureGate,
} from './useFeatureGate';

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

/** Set `navigator.onLine` flag untuk lingkungan jsdom. */
function setNavigatorOnline(value: boolean): void {
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    get: () => value,
  });
}

/** Reset Zustand stores ke nilai default sehingga tiap test idempoten. */
function resetStores(): void {
  useConsentStore.setState({
    granted: false,
    grantedAt: null,
    revokedAt: null,
    policyVersion: null,
    hydrated: true,
    lastError: null,
  });
  useProviderStore.setState({
    llm: { primary: null, secondary: null },
    asrCloud: null,
    ttsCloud: null,
    hydrated: true,
    lastError: null,
  });
}

/** Bangun `LLMProviderEntry` dummy untuk test (ciphertext placeholder). */
function makeLLMEntry(providerId: string): LLMProviderEntry {
  return {
    providerId,
    baseUrl: `https://example.test/${providerId}`,
    model: 'test-model',
    apiKeyCipher: 'cipher',
    ivBase64: 'iv',
  };
}

beforeEach(() => {
  resetStores();
  setNavigatorOnline(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------ */
/* useFeatureGate — input mapping                                       */
/* ------------------------------------------------------------------ */

describe('useFeatureGate — input mapping', () => {
  it('online + consent + LLM primary + ASR cloud → semua fitur aktif, defaultASR=cloud', () => {
    setNavigatorOnline(true);
    useConsentStore.setState({ granted: true });
    useProviderStore.setState({
      llm: { primary: makeLLMEntry('groq'), secondary: null },
      asrCloud: {
        providerId: 'groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKeyCipher: 'c',
        ivBase64: 'iv',
      },
    });

    const { result } = renderHook(() => useFeatureGate());

    expect(result.current).toEqual({
      grammarEvaluator: true,
      theoryExplainer: true,
      conversation: true,
      speakingOnDevice: false,
      srsReview: true,
      lessonOffline: true,
      defaultASR: 'cloud',
    });
  });

  it('LLM secondary saja sudah cukup untuk grammar/theory/conversation', () => {
    setNavigatorOnline(true);
    useConsentStore.setState({ granted: true });
    useProviderStore.setState({
      llm: { primary: null, secondary: makeLLMEntry('gemini') },
      asrCloud: {
        providerId: 'groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKeyCipher: 'c',
        ivBase64: 'iv',
      },
    });

    const { result } = renderHook(() => useFeatureGate());

    expect(result.current.grammarEvaluator).toBe(true);
    expect(result.current.theoryExplainer).toBe(true);
    expect(result.current.conversation).toBe(true);
  });

  it('consent dicabut → semua fitur AI live nonaktif, srsReview tetap aktif', () => {
    setNavigatorOnline(true);
    useConsentStore.setState({ granted: false });
    useProviderStore.setState({
      llm: { primary: makeLLMEntry('groq'), secondary: null },
      asrCloud: {
        providerId: 'groq',
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKeyCipher: 'c',
        ivBase64: 'iv',
      },
    });

    const { result } = renderHook(() => useFeatureGate());

    expect(result.current.grammarEvaluator).toBe(false);
    expect(result.current.theoryExplainer).toBe(false);
    expect(result.current.conversation).toBe(false);
    expect(result.current.speakingOnDevice).toBe(false);
    expect(result.current.srsReview).toBe(true);
  });

  it('offline + lesson cached → lessonOffline=true, fitur online nonaktif', () => {
    setNavigatorOnline(false);
    useConsentStore.setState({ granted: true });
    useProviderStore.setState({
      llm: { primary: makeLLMEntry('groq'), secondary: null },
    });

    const { result } = renderHook(() =>
      useFeatureGate({ lessonIsCached: true }),
    );

    expect(result.current.lessonOffline).toBe(true);
    expect(result.current.grammarEvaluator).toBe(false);
    expect(result.current.theoryExplainer).toBe(false);
    expect(result.current.conversation).toBe(false);
  });

  it('offline + tidak ada lesson cached → lessonOffline=false', () => {
    setNavigatorOnline(false);
    useConsentStore.setState({ granted: true });
    useProviderStore.setState({
      llm: { primary: makeLLMEntry('groq'), secondary: null },
    });

    const { result } = renderHook(() => useFeatureGate());
    expect(result.current.lessonOffline).toBe(false);
  });

  it('onDeviceASRReady=true + consent → speakingOnDevice aktif walau offline', () => {
    setNavigatorOnline(false);
    useConsentStore.setState({ granted: true });

    const { result } = renderHook(() =>
      useFeatureGate({ onDeviceASRReady: true }),
    );

    expect(result.current.speakingOnDevice).toBe(true);
    expect(result.current.defaultASR).toBe('onDevice');
  });

  it('online tanpa ASR cloud tapi onDevice ready → defaultASR=onDevice', () => {
    setNavigatorOnline(true);
    useConsentStore.setState({ granted: true });
    useProviderStore.setState({
      llm: { primary: makeLLMEntry('groq'), secondary: null },
    });

    const { result } = renderHook(() =>
      useFeatureGate({ onDeviceASRReady: true }),
    );
    expect(result.current.defaultASR).toBe('onDevice');
    expect(result.current.conversation).toBe(true); // butuh ASR apapun
  });

  it('tanpa LLM dan tanpa ASR → defaultASR=none, fitur online semua false', () => {
    setNavigatorOnline(true);
    useConsentStore.setState({ granted: true });

    const { result } = renderHook(() => useFeatureGate());
    expect(result.current.defaultASR).toBe('none');
    expect(result.current.grammarEvaluator).toBe(false);
    expect(result.current.conversation).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* useFeatureGate — reactivity dan memoization                          */
/* ------------------------------------------------------------------ */

describe('useFeatureGate — reactivity', () => {
  it('men-recompute saat consent berubah dari false ke true', () => {
    setNavigatorOnline(true);
    useConsentStore.setState({ granted: false });
    useProviderStore.setState({
      llm: { primary: makeLLMEntry('groq'), secondary: null },
    });

    const { result } = renderHook(() => useFeatureGate());
    expect(result.current.grammarEvaluator).toBe(false);

    act(() => {
      useConsentStore.setState({ granted: true });
    });
    expect(result.current.grammarEvaluator).toBe(true);
  });

  it('men-recompute saat LLM primary diisi setelah hydrate kosong', () => {
    setNavigatorOnline(true);
    useConsentStore.setState({ granted: true });

    const { result } = renderHook(() => useFeatureGate());
    expect(result.current.grammarEvaluator).toBe(false);

    act(() => {
      useProviderStore.setState({
        llm: { primary: makeLLMEntry('groq'), secondary: null },
      });
    });
    expect(result.current.grammarEvaluator).toBe(true);
  });
});

describe('useFeatureGate — memoization', () => {
  it('mengembalikan referensi yang sama saat input tidak berubah (re-render)', () => {
    setNavigatorOnline(true);
    useConsentStore.setState({ granted: true });
    useProviderStore.setState({
      llm: { primary: makeLLMEntry('groq'), secondary: null },
    });

    const { result, rerender } = renderHook(() => useFeatureGate());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });

  it('mengembalikan referensi baru saat salah satu input berubah', () => {
    setNavigatorOnline(true);
    useConsentStore.setState({ granted: true });
    useProviderStore.setState({
      llm: { primary: makeLLMEntry('groq'), secondary: null },
    });

    const { result } = renderHook(() => useFeatureGate());
    const first = result.current;

    act(() => {
      useConsentStore.setState({ granted: false });
    });
    expect(result.current).not.toBe(first);
    expect(result.current.grammarEvaluator).toBe(false);
  });

  it('perubahan referensi entry LLM dengan presence yang sama TIDAK men-trigger output baru', () => {
    setNavigatorOnline(true);
    useConsentStore.setState({ granted: true });
    useProviderStore.setState({
      llm: { primary: makeLLMEntry('groq'), secondary: null },
    });

    const { result } = renderHook(() => useFeatureGate());
    const first = result.current;

    // Re-hydrate yang menghasilkan referensi entry baru tetapi presence
    // (ada/tidak ada) tidak berubah harus stabil — gate hanya peduli
    // boolean `hasLLMConfig`.
    act(() => {
      useProviderStore.setState({
        llm: { primary: makeLLMEntry('groq'), secondary: null },
      });
    });
    expect(result.current).toBe(first);
  });
});

/* ------------------------------------------------------------------ */
/* <DisabledControlTooltip>                                             */
/* ------------------------------------------------------------------ */

describe('<DisabledControlTooltip>', () => {
  it('hanya passthrough saat disabled=false', () => {
    render(
      <DisabledControlTooltip disabled={false}>
        <button type="button">Mulai sesi</button>
      </DisabledControlTooltip>,
    );

    expect(screen.getByRole('button', { name: 'Mulai sesi' })).toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('menampilkan tooltip dengan pesan default ID saat disabled=true', () => {
    render(
      <DisabledControlTooltip disabled>
        <button type="button" disabled>
          Mulai sesi
        </button>
      </DisabledControlTooltip>,
    );

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toBeInTheDocument();
    expect(tooltip).toHaveTextContent(DEFAULT_DISABLED_MESSAGE_ID);
    expect(tooltip).toHaveTextContent('Fitur memerlukan koneksi internet');
  });

  it('mengikat aria-describedby dari wrapper ke node tooltip', () => {
    render(
      <DisabledControlTooltip disabled>
        <button type="button" disabled>
          Aksi
        </button>
      </DisabledControlTooltip>,
    );

    const tooltip = screen.getByRole('tooltip');
    const tooltipId = tooltip.getAttribute('id');
    expect(tooltipId).toBeTruthy();

    // Wrapper adalah <span> yang membungkus button + tooltip.
    const button = screen.getByRole('button', { name: 'Aksi' });
    const wrapper = button.parentElement!;
    expect(wrapper.getAttribute('aria-disabled')).toBe('true');
    expect(wrapper.getAttribute('aria-describedby')).toBe(tooltipId);
  });

  it('menerima override message untuk pesan kontekstual', () => {
    render(
      <DisabledControlTooltip
        disabled
        message="Setujui kebijakan privasi terlebih dahulu"
      >
        <button type="button" disabled>
          Aksi
        </button>
      </DisabledControlTooltip>,
    );

    expect(screen.getByRole('tooltip')).toHaveTextContent(
      'Setujui kebijakan privasi terlebih dahulu',
    );
  });

  it('menerapkan className tambahan ke wrapper', () => {
    render(
      <DisabledControlTooltip disabled className="custom-cls">
        <button type="button" disabled>
          Aksi
        </button>
      </DisabledControlTooltip>,
    );

    const wrapper = screen.getByRole('button', { name: 'Aksi' }).parentElement!;
    expect(wrapper.className).toContain('custom-cls');
  });
});
