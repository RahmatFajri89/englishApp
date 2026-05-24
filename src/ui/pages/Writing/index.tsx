/**
 * WritingPage (task 17.1).
 *
 * Tanggung jawab:
 *  - Tampilkan prompt singkat untuk Exercise writing.
 *  - Textarea dengan counter kata realtime, indikator range valid
 *    20–2000 kata (Req 3.6).
 *  - Submit:
 *      a. Provider+consent+online tersedia → orchestrator
 *         `evaluateGrammarWithRetry` (Req 3.2, 3.5, 12.3).
 *      b. Di luar itu → heuristik lokal sederhana (panjang kata) +
 *         pesan informatif.
 *  - Render `<CorrectionList>` dan skor 4 dimensi (grammar, vocabulary,
 *    writing_coherence, writing_mechanics).
 *  - Empty corrections + pesan konfirmasi ID jika tidak ada kesalahan
 *    (Req 3.3 acceptance).
 *  - Tap koreksi → `<TheoryPanel>`; explainer dipanggil saat tap dengan
 *    cache via `theoryCacheRepo`.
 *  - Failure: `attemptsRepo.markPending` dipanggil oleh orchestrator;
 *    tombol "coba lagi" muncul dengan hint waktu retry minimum 30s
 *    (Req 3.7, 12.3).
 *
 * Catatan: orchestrator sudah meng-handle retry policy 3× dengan jeda
 * ≥30s dan persist pending state, jadi kita cukup memanggil dan
 * menangani Result.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  PenLine,
  RefreshCw,
  Send,
} from 'lucide-react';

import { CorrectionList } from '@/ui/components/CorrectionList';
import { TheoryModal } from '@/ui/components/TheoryModal';
import { OfflineBadge } from '@/ui/components/OfflineBadge';
import { useConsentStore } from '@/core/stores/consentStore';
import { useProfileStore } from '@/core/stores/profileStore';
import { useProviderStore } from '@/core/stores/providerStore';
import { useUIStore } from '@/core/stores/uiStore';
import { isValidWordCount } from '@/domain/validation/wordCount';
import { countWords } from '@/domain/validation/text';
import {
  WRITING_WORD_MAX,
  WRITING_WORD_MIN,
} from '@/domain/validation/wordCount';
import * as attemptsRepo from '@/storage/repos/attemptsRepo';
import * as lessonsRepo from '@/storage/repos/lessonsRepo';
import * as exercisesRepo from '@/storage/repos/exercisesRepo';
import { buildOrchestratorFromState } from '@/ai/runtimeOrchestrator';
import {
  isAllProvidersFailed,
  type LLMOrchestrationError,
} from '@/ai/orchestrator';
import type { Attempt, Correction } from '@/domain/entities';

const FALLBACK_PROMPT =
  'Write 50–200 words describing your favorite weekend activity. Include why you enjoy it.';

type WritingDim = 'grammar' | 'vocabulary' | 'writing_coherence' | 'writing_mechanics';

const WRITING_DIMS: readonly WritingDim[] = [
  'grammar',
  'vocabulary',
  'writing_coherence',
  'writing_mechanics',
] as const;

interface EvaluationResult {
  corrections: Correction[];
  scores: Partial<Record<WritingDim, number>>;
  /** Source: orchestrator (true) atau heuristik lokal (false). */
  fromLLM: boolean;
}

function newAttemptId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return 'a-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/** Heuristik skor lokal sederhana (digunakan saat no provider). */
function heuristicWritingScores(text: string): Record<WritingDim, number> {
  const words = countWords(text);
  let base = 50;
  if (words >= 30 && words <= 200) base = 65;
  if (words >= 100 && words <= 400) base = 70;
  // Sangat panjang atau pendek → kurangi sedikit
  if (words < 20 || words > 500) base = 45;
  return {
    grammar: base,
    vocabulary: base,
    writing_coherence: base,
    writing_mechanics: base,
  };
}

export function WritingPage(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const consent = useConsentStore();
  const providers = useProviderStore();
  const profile = useProfileStore();
  const isOnline = useUIStore((s) => s.isOnline);

  const [prompt, setPrompt] = useState<string>(FALLBACK_PROMPT);
  const [text, setText] = useState<string>('');
  const [evaluating, setEvaluating] = useState<boolean>(false);
  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeCorrection, setActiveCorrection] = useState<Correction | null>(null);
  const [retryWaitSec, setRetryWaitSec] = useState<number>(0);
  const [retryCount, setRetryCount] = useState<number>(0);

  const words = useMemo(() => countWords(text), [text]);
  const wordCheck = useMemo(() => isValidWordCount(text), [text]);

  const llmAvailable = useMemo(
    () =>
      consent.granted &&
      isOnline &&
      !!(providers.llm.primary || providers.llm.secondary),
    [consent.granted, isOnline, providers.llm.primary, providers.llm.secondary],
  );

  /* hydrate stores idempotently */
  useEffect(() => {
    if (!consent.hydrated) void consent.hydrate();
    if (!providers.hydrated) void providers.hydrate();
  }, [consent, providers]);

  /* load prompt dari Exercise (Indonesian prompt diprioritaskan) */
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      const lessonRes = await lessonsRepo.getById(id);
      if (cancelled || !lessonRes.ok || !lessonRes.value) return;
      const firstExerciseId = lessonRes.value.exerciseIds[0];
      if (!firstExerciseId) {
        setPrompt(lessonRes.value.description.id || FALLBACK_PROMPT);
        return;
      }
      const exRes = await exercisesRepo.getById(firstExerciseId);
      if (cancelled || !exRes.ok || !exRes.value) return;
      // Prompt ID diprioritaskan untuk Indonesian learner.
      setPrompt(exRes.value.prompt.id || exRes.value.prompt.en || FALLBACK_PROMPT);
    })().catch(() => {
      /* fail-soft */
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  /* countdown retry timer */
  useEffect(() => {
    if (retryWaitSec <= 0) return;
    const handle = setInterval(() => {
      setRetryWaitSec((n) => Math.max(0, n - 1));
    }, 1000);
    return () => clearInterval(handle);
  }, [retryWaitSec]);

  /* ------------------------------------------------------------------ */
  /* Evaluation                                                         */
  /* ------------------------------------------------------------------ */

  const runEvaluation = useCallback(async (): Promise<void> => {
    if (!wordCheck.ok) {
      setError(
        t('writingExercise.outOfRange', {
          count: words,
          min: WRITING_WORD_MIN,
          max: WRITING_WORD_MAX,
        }),
      );
      return;
    }
    setError(null);
    setActiveCorrection(null);
    setEvaluating(true);

    const attemptId = newAttemptId();
    const startedAt = new Date().toISOString();
    const draft: Attempt = {
      id: attemptId,
      exerciseId: id ?? 'writing',
      status: 'in_progress',
      startedAt,
      text,
      hasAudio: false,
    };
    await attemptsRepo.add(draft);

    if (!llmAvailable) {
      // Heuristik lokal — sebagai estimasi sementara.
      const scores = heuristicWritingScores(text);
      setResult({ corrections: [], scores, fromLLM: false });
      await attemptsRepo.complete(attemptId, {
        text,
        scores,
        corrections: [],
      });
      // Update profil dengan skor estimasi.
      for (const dim of WRITING_DIMS) {
        const s = scores[dim];
        if (typeof s === 'number') {
          await profile.applyExerciseScore(dim, s);
        }
      }
      setEvaluating(false);
      return;
    }

    const built = await buildOrchestratorFromState({
      llm: providers.llm,
      asrCloud: providers.asrCloud,
    });
    if (!built) {
      // Provider mungkin gagal di-decrypt (kunci device hilang).
      const scores = heuristicWritingScores(text);
      setResult({ corrections: [], scores, fromLLM: false });
      await attemptsRepo.complete(attemptId, { text, scores, corrections: [] });
      setEvaluating(false);
      setError(t('writingExercise.providerMissing'));
      return;
    }

    const res = await built.orchestrator.evaluateGrammarWithRetry(attemptId, text);
    if (res.ok) {
      const evalRes = res.value;
      // Convert response Correction (schema) ke domain Correction:
      // pertahankan span/original/suggestion/category/severity.
      const corrections: Correction[] = evalRes.corrections.map((c) => ({
        span: { start: c.span.start, end: c.span.end },
        original: c.original,
        suggestion: c.suggestion,
        category: c.category,
        severity: c.severity,
      }));
      setResult({
        corrections,
        scores: evalRes.scores,
        fromLLM: true,
      });
      await attemptsRepo.complete(attemptId, {
        text,
        corrections,
        scores: evalRes.scores,
      });
      // Update profil per dimensi.
      for (const dim of WRITING_DIMS) {
        const s = evalRes.scores[dim];
        if (typeof s === 'number') {
          await profile.applyExerciseScore(dim, s);
        }
      }
      setRetryCount(0);
    } else {
      handleEvaluationError(res.error);
    }
    setEvaluating(false);
  }, [
    id,
    llmAvailable,
    profile,
    providers.asrCloud,
    providers.llm,
    t,
    text,
    wordCheck.ok,
    words,
  ]);

  function handleEvaluationError(e: LLMOrchestrationError): void {
    if (isAllProvidersFailed(e)) {
      setError(t('writingExercise.pending'));
    } else {
      setError(e.message);
    }
    setRetryCount((n) => n + 1);
    setRetryWaitSec(30); // Hint waktu retry minimum 30s
  }

  /* ------------------------------------------------------------------ */
  /* Theory tap                                                         */
  /* ------------------------------------------------------------------ */

  // Sederhana: tap correction → simpan ke state, biarkan TheoryModal
  // yang handle render fallback + LLM upgrade. Semua complexity
  // multi-provider/cache/decryption diturunkan ke TheoryModal.
  const onCorrectionTap = useCallback((c: Correction) => {
    setActiveCorrection(c);
  }, []);

  /* ------------------------------------------------------------------ */
  /* Render                                                             */
  /* ------------------------------------------------------------------ */

  const isOutOfRange = text.length > 0 && !wordCheck.ok;
  const canSubmit = wordCheck.ok && !evaluating && retryWaitSec === 0;

  return (
    <section className="space-y-4" data-testid="writing-page">
      <header className="surface-elevated relative overflow-hidden p-5">
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-write-400 to-write-600" />
        <div className="flex items-center gap-3">
          <div className="icon-tile-write">
            <PenLine className="h-5 w-5" />
          </div>
          <div className="leading-tight">
            <p className="label-eyebrow">Latihan menulis</p>
            <h1 className="text-display text-xl font-extrabold text-stone-900 dark:text-white sm:text-2xl">
              {t('writingExercise.title')}
            </h1>
          </div>
        </div>
      </header>

      <div className="surface p-5">
        <p className="label-eyebrow">
          {t('writingExercise.promptHeading')}
        </p>
        <p className="surface-write mt-3 p-5 text-base text-write-900 dark:text-write-100">
          {prompt}
        </p>
      </div>

      {!llmAvailable ? (
        <p
          className="inline-flex items-center gap-1.5 rounded-full bg-streak-100 px-3 py-1.5 text-xs text-streak-900 dark:bg-streak-950/60 dark:text-streak-300"
          data-testid="writing-provider-missing"
        >
          <AlertCircle className="h-3.5 w-3.5" />
          {t('writingExercise.providerMissing')}
        </p>
      ) : null}

      <form
        className="surface p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSubmit) void runEvaluation();
        }}
      >
        <label
          htmlFor="writing-textarea"
          className="label-eyebrow block"
        >
          {t('writingExercise.title')}
        </label>
        <textarea
          id="writing-textarea"
          data-testid="writing-textarea"
          className="input-base mt-2 min-h-[220px] resize-y"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="mt-2 flex items-center justify-between text-xs">
          <span className="badge-write" data-testid="writing-word-count">
            {t('writingExercise.wordCount', { count: words })}
          </span>
          <span className="text-stone-500 dark:text-surface-300">
            {t('writingExercise.rangeLabel', {
              min: WRITING_WORD_MIN,
              max: WRITING_WORD_MAX,
            })}
          </span>
        </div>

        {isOutOfRange ? (
          <p
            role="alert"
            className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-red-100 px-3 py-1.5 text-sm text-red-700 dark:bg-red-950/60 dark:text-red-300"
            data-testid="writing-range-error"
          >
            <AlertCircle className="h-4 w-4" />
            {t('writingExercise.outOfRange', {
              count: words,
              min: WRITING_WORD_MIN,
              max: WRITING_WORD_MAX,
            })}
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={!canSubmit}
            className="btn-primary"
            data-testid="writing-submit"
          >
            {evaluating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {t('writingExercise.evaluating')}
              </>
            ) : retryWaitSec > 0 ? (
              <>
                <RefreshCw className="h-4 w-4" />
                {t('writingExercise.retryHint', { seconds: retryWaitSec })}
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                {t('writingExercise.submit')}
              </>
            )}
          </button>
          {retryCount > 0 && retryWaitSec === 0 ? (
            <button
              type="button"
              onClick={() => void runEvaluation()}
              className="btn-secondary"
              data-testid="writing-retry"
            >
              <RefreshCw className="h-4 w-4" />
              {t('writingExercise.retry')}
            </button>
          ) : null}
        </div>
      </form>

      {error ? (
        <p
          role="alert"
          className="inline-flex items-center gap-1.5 rounded-full bg-streak-100 px-3 py-1.5 text-sm text-streak-900 dark:bg-streak-950/60 dark:text-streak-300"
          data-testid="writing-error"
        >
          <AlertCircle className="h-4 w-4" />
          {error}
        </p>
      ) : null}

      {result ? (
        <div className="space-y-3 animate-fade-up" data-testid="writing-result">
          <OfflineBadge
            visible={!result.fromLLM}
            label={t('writingExercise.providerMissing')}
          />

          <section className="surface-write p-6">
            <p className="label-eyebrow text-write-700 dark:text-write-400">
              {t('writingExercise.scoresHeading')}
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              {WRITING_DIMS.map((d) => (
                <div
                  key={d}
                  className="rounded-xl border border-white bg-white/80 px-3 py-2.5 dark:border-surface-800 dark:bg-surface-900/80"
                  data-testid={`writing-score-${d}`}
                >
                  <dt className="label-eyebrow text-[10px]">
                    {t(`radarAxis.${d}`)}
                  </dt>
                  <dd className="text-display mt-1 text-2xl font-extrabold text-write-700 dark:text-write-400">
                    {result.scores[d] !== undefined
                      ? Math.round(result.scores[d]!)
                      : '—'}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="surface p-5">
            <p className="label-eyebrow">{t('corrections.listLabel')}</p>
            {result.corrections.length === 0 ? (
              <p
                className="badge-write mt-3"
                data-testid="writing-corrections-empty"
              >
                <CheckCircle2 className="h-3 w-3" />
                {t('writingExercise.emptyCorrections')}
              </p>
            ) : (
              <div className="mt-3">
                <CorrectionList
                  corrections={result.corrections}
                  onCorrectionTap={onCorrectionTap}
                />
              </div>
            )}
          </section>

        </div>
      ) : null}

      {/* Theory modal — show fallback + LLM upgrade saat tap correction */}
      <TheoryModal
        category={activeCorrection?.category ?? null}
        {...(activeCorrection
          ? {
              correctionContext: {
                original: activeCorrection.original,
                suggestion: activeCorrection.suggestion,
              },
            }
          : {})}
        onClose={() => setActiveCorrection(null)}
        testId="writing-theory-modal"
      />
    </section>
  );
}

export default WritingPage;
