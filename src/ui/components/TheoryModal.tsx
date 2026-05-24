/**
 * `<TheoryModal>` — modal reusable untuk menampilkan TheoryPanel
 * (penjelasan teori per ErrorCategory) on demand.
 *
 * Dual-mode content:
 *  1. **Fallback template** (default, instant): `resolveTheoryFallback`
 *     dari `@/ai/llm/theoryFallbackResolver`. Pure offline, no LLM.
 *  2. **LLM live upgrade** (opsional, background): bila provider aktif
 *     + consent granted + online, modul fetch teori personalized via
 *     `explainTheory` dan replace fallback content saat ready.
 *     Cache via `theoryCacheRepo` agar hit berikutnya instant.
 *
 * UX:
 *  - Modal terbuka → langsung tampil fallback (zero latency).
 *  - Kalau LLM upgrade tersedia, badge "Sedang dipersonalisasi..."
 *    muncul di header.
 *  - Saat LLM result siap, content swap halus + badge ganti jadi
 *    "Penjelasan AI" (vs "Template offline").
 *  - LLM gagal → tetap pakai fallback, no error UI (graceful).
 *
 * Catatan privasi:
 *  - API key didekripsi per panggilan via `providerRepo.decryptApiKey`.
 *  - LLM call dibatalkan jika modal ditutup sebelum response (AbortController).
 */

import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Loader2, Sparkles, X } from 'lucide-react';

import { TheoryPanel } from '@/ui/components/TheoryPanel';
import { useConsentStore } from '@/core/stores/consentStore';
import { useProviderStore } from '@/core/stores/providerStore';
import { useUIStore } from '@/core/stores/uiStore';
import { adaptTheoryCacheRepo, explainTheory } from '@/ai/llm/theoryExplainer';
import { createGroqAdapter } from '@/ai/llm/groqAdapter';
import { createGeminiAdapter } from '@/ai/llm/geminiAdapter';
import { resolveTheoryFallback } from '@/ai/llm/theoryFallbackResolver';
import { decryptApiKey } from '@/storage/repos/providerRepo';
import * as theoryCacheRepo from '@/storage/repos/theoryCacheRepo';
import type { LLMAdapter, LLMProviderRuntimeConfig } from '@/ai/adapters/types';
import type { LLMProviderEntry, TheoryExplanation } from '@/domain/entities';
import type { ErrorCategory } from '@/domain/types';

const CAT_LABEL: Record<ErrorCategory, string> = {
  tense: 'Tense',
  subject_verb_agreement: 'Subject-Verb Agreement',
  article: 'Artikel (a/an/the)',
  preposition: 'Preposisi',
  word_choice: 'Pilihan Kata',
  spelling: 'Ejaan',
  punctuation: 'Tanda Baca',
  sentence_structure: 'Struktur Kalimat',
  coherence: 'Koherensi',
  register: 'Register/Formalitas',
};

/**
 * Pasangan contoh original/suggestion default per kategori — dipakai
 * sebagai konteks untuk LLM saat caller tidak memberi correction
 * spesifik. Contoh-contoh dipilih representatif untuk Indonesian
 * learner agar LLM menghasilkan penjelasan yang relevan.
 */
const DEFAULT_EXAMPLES: Record<ErrorCategory, { original: string; suggestion: string }> = {
  tense: { original: 'Yesterday I go to the market', suggestion: 'Yesterday I went to the market' },
  subject_verb_agreement: { original: 'She go to school every day', suggestion: 'She goes to school every day' },
  article: { original: 'I have car', suggestion: 'I have a car' },
  preposition: { original: 'I am good in English', suggestion: 'I am good at English' },
  word_choice: { original: 'He told me a question', suggestion: 'He asked me a question' },
  spelling: { original: 'I recieve a letter', suggestion: 'I receive a letter' },
  punctuation: { original: 'lets go to the park', suggestion: "let's go to the park" },
  sentence_structure: { original: 'I have a friend her name is Ana', suggestion: 'I have a friend whose name is Ana' },
  coherence: { original: 'I like coffee. The weather is nice.', suggestion: 'I like coffee, especially when the weather is nice.' },
  register: { original: 'Hey boss, gimme that report ASAP', suggestion: 'Dear sir, could you please send the report at your earliest convenience?' },
};

export interface TheoryModalProps {
  /** Kategori yang ingin ditampilkan; null/undefined → modal tertutup. */
  category: ErrorCategory | null;
  onClose: () => void;
  /**
   * Optional: correction asli untuk konteks LLM yang lebih spesifik.
   * Bila tidak ada, gunakan `DEFAULT_EXAMPLES` per kategori.
   */
  correctionContext?: {
    original: string;
    suggestion: string;
  };
  /**
   * Optional: bila caller sudah punya explanation hasil LLM, pakai itu
   * langsung (skip fallback + skip LLM call). Mode "static override".
   */
  explanation?: TheoryExplanation | null;
  testId?: string;
}

type UpgradeStatus = 'idle' | 'loading' | 'upgraded' | 'failed' | 'unavailable';

export function TheoryModal({
  category,
  onClose,
  correctionContext,
  explanation: staticExplanation,
  testId = 'theory-modal',
}: TheoryModalProps): JSX.Element | null {
  const bilingualTheory = useUIStore((s) => s.bilingualTheory);
  const isOnline = useUIStore((s) => s.isOnline);
  const consent = useConsentStore((s) => s.granted);
  const providers = useProviderStore();

  // Fallback content (selalu siap, instant).
  const fallbackExplanation = useMemo<TheoryExplanation | null>(() => {
    if (!category) return null;
    return resolveTheoryFallback(category);
  }, [category]);

  // Live LLM upgrade state.
  const [liveExplanation, setLiveExplanation] = useState<TheoryExplanation | null>(
    null,
  );
  const [upgradeStatus, setUpgradeStatus] = useState<UpgradeStatus>('idle');

  // Reset state saat kategori berubah.
  useEffect(() => {
    setLiveExplanation(null);
    setUpgradeStatus('idle');
  }, [category]);

  // Eligible untuk LLM upgrade?
  const canUpgrade =
    !staticExplanation &&
    !!category &&
    consent &&
    isOnline &&
    (!!providers.llm.primary || !!providers.llm.secondary);

  // Async LLM fetch (background) saat modal terbuka.
  useEffect(() => {
    if (!category || !canUpgrade) {
      if (!canUpgrade && upgradeStatus === 'idle') {
        setUpgradeStatus('unavailable');
      }
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    (async () => {
      setUpgradeStatus('loading');

      const entry = providers.llm.primary ?? providers.llm.secondary;
      if (!entry) {
        if (!cancelled) setUpgradeStatus('unavailable');
        return;
      }

      const adapter = pickAdapter(entry);
      const decKey = await decryptApiKey({
        apiKeyCipher: entry.apiKeyCipher,
        ivBase64: entry.ivBase64,
      });
      if (cancelled) return;
      if (!decKey.ok) {
        setUpgradeStatus('failed');
        return;
      }

      const config: LLMProviderRuntimeConfig = {
        providerId: entry.providerId,
        baseUrl: entry.baseUrl,
        model: entry.model,
        apiKey: decKey.value,
      };

      const example = correctionContext ?? DEFAULT_EXAMPLES[category];
      const res = await explainTheory(
        category,
        example.original,
        example.suggestion,
        adapter,
        config,
        {
          signal: controller.signal,
          cache: adaptTheoryCacheRepo(theoryCacheRepo),
        },
      );

      if (cancelled) return;
      if (res.ok && res.value && !res.value.isFallback) {
        setLiveExplanation(res.value);
        setUpgradeStatus('upgraded');
      } else if (res.ok && res.value?.isFallback) {
        // Hasil LLM = fallback (terjadi saat LLM gagal di internal explainTheory).
        setUpgradeStatus('failed');
      } else {
        setUpgradeStatus('failed');
      }
    })().catch(() => {
      if (!cancelled) setUpgradeStatus('failed');
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    category,
    canUpgrade,
    correctionContext,
    providers.llm.primary,
    providers.llm.secondary,
  ]);

  // Pilih content untuk render: prioritas static > live > fallback.
  const displayedExplanation: TheoryExplanation | null = useMemo(() => {
    if (staticExplanation) return staticExplanation;
    if (liveExplanation) return liveExplanation;
    return fallbackExplanation;
  }, [staticExplanation, liveExplanation, fallbackExplanation]);

  if (!category || !displayedExplanation) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="theory-modal-title"
      data-testid={testId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-overlay scroll-thin max-h-[92vh] w-full max-w-2xl animate-scale-in overflow-auto">
        <div className="h-1 bg-gradient-to-r from-brand-500 via-chat-500 to-write-500" />
        <div className="p-5 sm:p-6">
          <header className="mb-4 flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="icon-tile-brand h-11 w-11">
                <BookOpen className="h-5 w-5" />
              </div>
              <div>
                <p className="label-eyebrow">Teori grammar</p>
                <h2
                  id="theory-modal-title"
                  className="text-display text-lg font-extrabold text-stone-900 dark:text-white"
                >
                  {CAT_LABEL[category]}
                </h2>
                {/* Upgrade status badge */}
                <UpgradeBadge status={upgradeStatus} />
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-surface-200 bg-white text-stone-600 hover:bg-surface-50 dark:border-surface-800 dark:bg-surface-900 dark:text-surface-300 dark:hover:bg-surface-800"
              aria-label="Tutup"
              data-testid={`${testId}-close`}
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <TheoryPanel
            explanation={displayedExplanation}
            mode={bilingualTheory ? 'bilingual' : 'single'}
          />
        </div>
      </div>
    </div>
  );
}

function UpgradeBadge({ status }: { status: UpgradeStatus }): JSX.Element | null {
  if (status === 'idle' || status === 'unavailable') return null;
  if (status === 'loading') {
    return (
      <p
        className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-brand-700 dark:text-brand-400"
        data-testid="theory-modal-upgrade-loading"
      >
        <Loader2 className="h-3 w-3 animate-spin" />
        Sedang dipersonalisasi…
      </p>
    );
  }
  if (status === 'upgraded') {
    return (
      <p
        className="mt-1 inline-flex items-center gap-1 text-[10px] font-medium text-write-700 dark:text-write-400"
        data-testid="theory-modal-upgrade-success"
      >
        <Sparkles className="h-3 w-3" />
        Penjelasan AI
      </p>
    );
  }
  // failed → tidak tampilkan badge (UI noise; user tetap dapat fallback).
  return null;
}

/** Pilih adapter LLM berdasarkan providerId entry. */
function pickAdapter(entry: LLMProviderEntry): LLMAdapter {
  if (entry.providerId === 'gemini') return createGeminiAdapter();
  return createGroqAdapter();
}

export default TheoryModal;
