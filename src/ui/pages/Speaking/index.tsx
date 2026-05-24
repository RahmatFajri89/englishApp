/**
 * SpeakingPage (task 16.1 + 16.2).
 *
 * Tanggung jawab:
 *  - Tampilkan target text untuk dibaca Learner (Req 2.4).
 *  - Tombol "Dengarkan model" memakai Web Speech TTS dengan latency ≤2s
 *    (Req 2.6).
 *  - `<AudioRecorder>` dengan auto-stop 30s (Req 2.9).
 *  - Pasca-record:
 *      a. Jika provider AI tersedia + online + consent → orchestrator
 *         `transcribeAndScore`.
 *      b. Jika tidak → fallback heuristik lokal (skor estimasi) supaya
 *         halaman tetap dapat dipakai offline tanpa kunci API.
 *  - Atomic render hasil: jika scorer gagal, transkrip tetap ditampilkan
 *    namun skor "tidak tersedia" (Req 12.6) dan tidak ada highlight
 *    mispronounced yang persist.
 *  - Badge "mode offline" saat fallback ASR_OnDevice aktif (Req 12.1).
 *  - Audio lifecycle (Req 11.4–11.6):
 *      - `persistAudio=false` (default) → blob dibuang ≤5s pasca skoring.
 *      - `persistAudio=true` → blob dipersist ke `audioRepo` sampai
 *        Learner menghapusnya.
 *  - Simpan attempt selesai via `attemptsRepo.complete`.
 *
 * Halaman ini memakai `:id` dari URL sebagai `exerciseId`. Untuk MVP
 * tanpa katalog lengkap, target text diambil dari `LessonsRepo`; jika
 * Lesson tidak ditemukan kita fallback ke kalimat baseline agar Learner
 * tetap bisa berlatih.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Headphones,
  Lightbulb,
  Loader2,
  Mic,
} from 'lucide-react';

import { AudioRecorder } from '@/ui/components/AudioRecorder';
import { MispronunciationBreakdown } from '@/ui/components/MispronunciationBreakdown';
import { OfflineBadge } from '@/ui/components/OfflineBadge';
import { useProfileStore } from '@/core/stores/profileStore';
import { useProviderStore } from '@/core/stores/providerStore';
import { useUIStore } from '@/core/stores/uiStore';
import { useConsentStore } from '@/core/stores/consentStore';
import { useSessionStore } from '@/core/stores/sessionStore';
import * as attemptsRepo from '@/storage/repos/attemptsRepo';
import * as audioRepo from '@/storage/repos/audioRepo';
import * as lessonsRepo from '@/storage/repos/lessonsRepo';
import * as exercisesRepo from '@/storage/repos/exercisesRepo';
import { buildOrchestratorFromState } from '@/ai/runtimeOrchestrator';
import { analyzeMispronunciation } from '@/domain/analytics/mispronunciation';
import { getPronunciationTip } from '@/domain/analytics/pronunciationTips';
import { alignAndScore } from '@/domain/scoring';
import {
  createWebSpeechTTSAdapter,
  isWebSpeechSupported,
} from '@/ai/tts/webSpeechAdapter';
import type { Attempt } from '@/domain/entities';
import type { PerWordScore } from '@/domain/scoring';

/** Target fallback bila Lesson tidak ditemukan. */
const FALLBACK_TARGET =
  'Learning English every day helps me speak more clearly and confidently.';

interface ScoringResult {
  transcript: string;
  perWord: PerWordScore[];
  overall: number | null;
  offlineFallback: boolean;
  /** `true` jika skor berasal dari heuristik lokal (no provider). */
  localOnly: boolean;
}

/** UUID v4 minimal untuk attempt id (deterministic-friendly via crypto). */
function newAttemptId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  // Fallback prng (tidak crypto-strong, hanya untuk environment tanpa crypto).
  return 'a-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function SpeakingPage(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const providers = useProviderStore();
  const consent = useConsentStore();
  const isOnline = useUIStore((s) => s.isOnline);
  const persistAudio = useUIStore((s) => s.persistAudio);
  const setRecordingBlob = useSessionStore((s) => s.setRecordingBlob);
  const clearRecordingBlob = useSessionStore((s) => s.clearRecordingBlob);
  const applyExerciseScore = useProfileStore((s) => s.applyExerciseScore);

  const [target, setTarget] = useState<string>(FALLBACK_TARGET);
  const [scoring, setScoring] = useState<boolean>(false);
  const [result, setResult] = useState<ScoringResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const tts = useMemo(() => createWebSpeechTTSAdapter(), []);
  const ttsSupported = useMemo(() => isWebSpeechSupported(), []);

  /* -------- load target text dari Exercise -------- */
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      const lessonRes = await lessonsRepo.getById(id);
      if (cancelled || !lessonRes.ok || !lessonRes.value) return;
      // Ambil Exercise pertama yang memiliki targetText (read_aloud/shadowing/monologue).
      const firstExerciseId = lessonRes.value.exerciseIds[0];
      if (!firstExerciseId) return;
      const exRes = await exercisesRepo.getById(firstExerciseId);
      if (cancelled || !exRes.ok || !exRes.value) return;
      if (exRes.value.targetText) {
        setTarget(exRes.value.targetText);
      }
    })().catch(() => {
      /* fail-soft: tetap pakai fallback */
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  /* -------- hydrate stores idempotently -------- */
  useEffect(() => {
    if (!providers.hydrated) void providers.hydrate();
    if (!consent.hydrated) void consent.hydrate();
  }, [providers, consent]);

  /* -------- handle recording -------- */

  /**
   * Jalankan scoring: orchestrator (jika provider+consent+online) atau
   * fallback heuristik lokal (memakai `alignAndScore` dengan hipotesis
   * placeholder kalau ASR tidak tersedia).
   */
  const scoreRecording = useCallback(
    async (blob: Blob, durationMs: number): Promise<ScoringResult> => {
      const localOnly = !consent.granted || !isOnline ||
        (!providers.llm.primary && !providers.llm.secondary && !providers.asrCloud);
      if (localOnly) {
        // Heuristic local: tidak ada ASR → tidak ada transkrip nyata.
        // Skor estimasi berdasarkan durasi (>2s anggap usaha valid).
        const overall = durationMs >= 2000 ? 60 : 45;
        return {
          transcript: '',
          perWord: [],
          overall,
          offlineFallback: false,
          localOnly: true,
        };
      }

      const built = await buildOrchestratorFromState({
        llm: providers.llm,
        asrCloud: providers.asrCloud,
      });
      if (!built) {
        const overall = durationMs >= 2000 ? 60 : 45;
        return {
          transcript: '',
          perWord: [],
          overall,
          offlineFallback: false,
          localOnly: true,
        };
      }

      const res = await built.orchestrator.transcribeAndScore(blob, target);
      if (!res.ok) {
        // Error → tampilkan skor unavailable; transkrip kosong.
        return {
          transcript: '',
          perWord: [],
          overall: null,
          offlineFallback: false,
          localOnly: false,
        };
      }
      return {
        transcript: res.value.text ?? '',
        perWord: res.value.perWord,
        overall: res.value.pronunciationOverall,
        offlineFallback: !!res.value.offlineFallback,
        localOnly: false,
      };
    },
    [
      consent.granted,
      isOnline,
      providers.llm,
      providers.asrCloud,
      target,
    ],
  );

  const blobLifecycleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onRecordingDone = useCallback(
    async (blob: Blob, durationMs: number) => {
      setError(null);
      setScoring(true);
      setRecordingBlob(blob);

      const attemptId = newAttemptId();
      const startedAt = new Date(Date.now() - durationMs).toISOString();

      // Catat draft attempt (in_progress) untuk traceability bila scoring
      // panjang dan halaman direfresh.
      const draftAttempt: Attempt = {
        id: attemptId,
        exerciseId: id ?? 'onboarding-speaking',
        status: 'in_progress',
        startedAt,
        hasAudio: persistAudio,
      };
      await attemptsRepo.add(draftAttempt);
      if (persistAudio) {
        await audioRepo.save(attemptId, blob);
      }

      const r = await scoreRecording(blob, durationMs);
      setResult(r);
      setScoring(false);

      // Persist attempt selesai.
      const overallInt =
        r.overall !== null ? Math.max(0, Math.min(100, Math.round(r.overall))) : undefined;
      await attemptsRepo.complete(
        attemptId,
        {
          ...(r.transcript ? { transcription: r.transcript } : {}),
          ...(r.perWord.length > 0 ? { perWordScores: r.perWord } : {}),
          ...(overallInt !== undefined ? { pronunciationOverall: overallInt } : {}),
          ...(overallInt !== undefined
            ? { scores: { pronunciation: overallInt, fluency: overallInt } }
            : {}),
          ...(r.offlineFallback ? { fallbackFlags: { asrOnDevice: true } } : {}),
          hasAudio: persistAudio,
        },
        'completed',
      );

      // Update skill profile (Req 5.1).
      if (overallInt !== undefined) {
        await applyExerciseScore('pronunciation', overallInt);
        await applyExerciseScore('fluency', overallInt);
      }

      // Audio lifecycle (Req 11.4–11.6).
      if (!persistAudio) {
        // Buang blob dari memori ≤5s.
        if (blobLifecycleTimer.current) clearTimeout(blobLifecycleTimer.current);
        blobLifecycleTimer.current = setTimeout(() => {
          clearRecordingBlob();
        }, 1000);
      }
    },
    [
      applyExerciseScore,
      clearRecordingBlob,
      id,
      persistAudio,
      scoreRecording,
      setRecordingBlob,
    ],
  );

  useEffect(() => {
    return () => {
      if (blobLifecycleTimer.current) clearTimeout(blobLifecycleTimer.current);
      // Pastikan blob audio tidak bocor lintas-navigasi.
      clearRecordingBlob();
    };
  }, [clearRecordingBlob]);

  const onInvalid = useCallback(
    (reason: string) => {
      setError(reason);
    },
    [],
  );

  /* -------- render -------- */

  const playModel = useCallback(async () => {
    const res = await tts.speak(target);
    if (!res.ok) {
      setError(res.error.message);
    }
  }, [target, tts]);

  return (
    <section className="space-y-4" data-testid="speaking-page">
      <header className="surface-elevated relative overflow-hidden p-5">
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-speak-400 to-speak-600" />
        <div className="flex items-center gap-3">
          <div className="icon-tile-speak">
            <Mic className="h-5 w-5" />
          </div>
          <div className="leading-tight">
            <p className="label-eyebrow">Latihan berbicara</p>
            <h1 className="text-display text-xl font-extrabold text-stone-900 dark:text-white sm:text-2xl">
              {t('speakingExercise.title')}
            </h1>
          </div>
        </div>
      </header>

      <div className="surface p-5">
        <p className="label-eyebrow">{t('speakingExercise.targetHeading')}</p>
        <p className="surface-speak mt-3 p-5 text-lg font-medium italic text-speak-900 dark:text-speak-100">
          "{target}"
        </p>
        {ttsSupported ? (
          <button
            type="button"
            className="btn-secondary mt-4"
            onClick={() => void playModel()}
            data-testid="speaking-listen-model"
          >
            <Headphones className="h-4 w-4" />
            {t('speakingExercise.listenModel')}
          </button>
        ) : null}
      </div>

      {!consent.granted ||
      !isOnline ||
      (!providers.llm.primary && !providers.llm.secondary && !providers.asrCloud) ? (
        <p
          className="inline-flex items-center gap-1.5 rounded-full bg-streak-100 px-3 py-1.5 text-xs text-streak-900 dark:bg-streak-950/60 dark:text-streak-300"
          data-testid="speaking-provider-missing"
        >
          <AlertCircle className="h-3.5 w-3.5" />
          {t('speakingExercise.providerMissing')}
        </p>
      ) : null}

      <div className="surface p-5">
        <AudioRecorder
          onRecordingDone={(blob, ms) => void onRecordingDone(blob, ms)}
          onInvalid={onInvalid}
        />
      </div>

      {error ? (
        <p
          role="alert"
          className="inline-flex items-center gap-1.5 rounded-full bg-red-100 px-3 py-1.5 text-sm text-red-700 dark:bg-red-950/60 dark:text-red-300"
          data-testid="speaking-error"
        >
          <AlertCircle className="h-4 w-4" />
          {error}
        </p>
      ) : null}

      {scoring ? (
        <p
          className="surface inline-flex items-center gap-2 px-4 py-2.5 text-sm text-stone-600 dark:text-surface-300"
          data-testid="speaking-evaluating"
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          {t('writingExercise.evaluating')}
        </p>
      ) : null}

      {result ? (
        <div data-testid="speaking-result" className="space-y-3 animate-fade-up">
          <OfflineBadge visible={result.offlineFallback} />

          <section className="surface-speak p-6">
            <p className="label-eyebrow text-speak-700 dark:text-speak-400">
              {t('speakingExercise.scoresHeading')}
            </p>
            {result.overall === null ? (
              <p
                data-testid="speaking-score-unavailable"
                className="mt-2 text-sm text-stone-600 dark:text-surface-300"
              >
                {t('speakingExercise.scoreUnavailable')}
              </p>
            ) : (
              <div className="mt-2 flex items-end gap-2">
                <p
                  data-testid="speaking-score-overall"
                  className="text-display text-display-lg font-extrabold text-speak-700 dark:text-speak-400"
                >
                  {result.overall}
                </p>
                <span className="mb-3 text-sm font-medium text-stone-500 dark:text-surface-300">
                  /100
                </span>
              </div>
            )}
          </section>

          {result.transcript ? (
            <section className="surface p-5">
              <p className="label-eyebrow">
                {t('speakingExercise.transcriptHeading')}
              </p>
              <p
                className="mt-2 text-sm leading-relaxed text-stone-700 dark:text-surface-100"
                data-testid="speaking-transcript"
              >
                {result.transcript}
              </p>
            </section>
          ) : result.localOnly ? (
            <p
              className="text-xs italic text-stone-500 dark:text-surface-300"
              data-testid="speaking-transcript-unavailable"
            >
              {t('speakingExercise.transcriptUnavailable')}
            </p>
          ) : null}

          {result.perWord.length > 0 ? (
            <>
              {/* Rich breakdown — stats + word grid berwarna band */}
              <div data-testid="speaking-per-word">
                <MispronunciationBreakdown
                  breakdown={analyzeMispronunciation(result.perWord)}
                  testId="speaking-mispronunciation"
                />
              </div>

              {/* Per-word pronunciation tips untuk kata mispronounced */}
              <MispronunciationTips perWord={result.perWord} />
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/**
 * Pronunciation tips per mispronounced word. Hanya tampil jika ada
 * kata yang memiliki tip available (dari static DB atau pattern match).
 */
function MispronunciationTips({
  perWord,
}: {
  perWord: { word: string; score: number; mispronounced: boolean }[];
}): JSX.Element | null {
  // Dedup: kalau kata muncul 2x, ambil pertama saja.
  const seen = new Set<string>();
  const tipsToShow: { word: string; tip: ReturnType<typeof getPronunciationTip> }[] = [];
  for (const w of perWord) {
    if (!w.mispronounced) continue;
    const key = w.word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const tip = getPronunciationTip(w.word);
    if (tip) tipsToShow.push({ word: w.word, tip });
  }

  if (tipsToShow.length === 0) return null;

  return (
    <section className="surface-streak p-5" data-testid="speaking-tips">
      <div className="mb-3 flex items-center gap-2">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-streak-100 text-streak-700 dark:bg-streak-950/60 dark:text-streak-400">
          <Lightbulb className="h-4 w-4" />
        </div>
        <p className="label-eyebrow text-streak-700 dark:text-streak-400">
          Tip pelafalan ({tipsToShow.length})
        </p>
      </div>
      <ul className="space-y-3" role="list">
        {tipsToShow.map(({ word, tip }) => (
          <li
            key={word}
            className="rounded-xl border border-streak-200/60 bg-white/60 p-3 dark:border-streak-900/60 dark:bg-surface-900/60"
            data-testid={`speaking-tip-${word}`}
          >
            <div className="flex items-baseline gap-2">
              <span className="text-display text-base font-bold text-streak-700 dark:text-streak-400">
                {word}
              </span>
              {tip?.phonetic ? (
                <span className="font-mono text-xs text-stone-500 dark:text-surface-300">
                  {tip.phonetic}
                </span>
              ) : null}
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-stone-700 dark:text-surface-100">
              {tip?.tip}
            </p>
            {tip?.commonMistake ? (
              <p className="mt-1 text-xs italic text-stone-500 dark:text-surface-300">
                Kesalahan umum: {tip.commonMistake}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default SpeakingPage;

/** Re-export helper supaya domain test bisa inspeksi formula. */
export { alignAndScore };
