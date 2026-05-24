/**
 * Halaman Onboarding (task 15.1) — wizard 5 langkah.
 *
 * Path & graceful degradation:
 *  - **Skip path** (Req 1.5): klik "Lewati seluruh penilaian" di langkah
 *    manapun → bangun profil default (CEFR B1, semua dim=50, verified=false,
 *    goals=[daily_conversation]) lalu navigasi ke `/`.
 *  - **Tanpa konsen** (Req 11.2): tetap dibolehkan, tetapi langkah
 *    speaking/writing yang membutuhkan LLM/ASR cloud akan dilewati secara
 *    otomatis ke estimasi lokal.
 *  - **Mic denied** (Req 1.6): tombol "Lewati (izin mikrofon tidak
 *    tersedia)" tersedia di langkah Speaking.
 *  - **Tanpa provider AI**: skor speaking/writing dihitung secara heuristik
 *    lokal (lihat helper `localSpeakingScore`, `localWritingScore`). Profile
 *    tetap di-init dari hasil estimasi tersebut; `verified=false`.
 *
 * Aggregate: setelah langkah review, tiap dimensi disuntik ke profile
 * menggunakan `applyExerciseScore` (Req 5.1) — weighted average 0.7×prev +
 * 0.3×score dengan prev=50 (baseline). `evaluatedCount` di-bump per skor
 * yang masuk; profile akhir biasanya `verified=false` (≤2 attempts).
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import {
  ArrowRight,
  ArrowLeft,
  Check,
  Mic,
  PenLine,
  Sparkles,
  SkipForward,
  Target,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';

import { ConsentDialog } from '@/ui/components/ConsentDialog';
import { AudioRecorder } from '@/ui/components/AudioRecorder';
import { useConsentStore } from '@/core/stores/consentStore';
import {
  buildSkippedDefaultProfile,
  useProfileStore,
} from '@/core/stores/profileStore';
import { useProviderStore } from '@/core/stores/providerStore';
import { useUIStore } from '@/core/stores/uiStore';
import { applyExerciseScore } from '@/domain/profile';
import { countWords } from '@/domain/validation/text';
import {
  DIMENSIONS,
  LEARNING_GOALS,
  type CEFRLevel,
  type Dimension,
  type LearningGoal,
} from '@/domain/types';
import type { SkillProfile } from '@/domain/entities';

/* ------------------------------------------------------------------ */
/* Wizard step type                                                    */
/* ------------------------------------------------------------------ */

type Step = 'intro' | 'consent' | 'goals' | 'speaking' | 'writing' | 'review';

const STEP_ORDER: Step[] = [
  'intro',
  'consent',
  'goals',
  'speaking',
  'writing',
  'review',
];

interface AssessmentState {
  goals: LearningGoal[];
  speakingScore: number | null;
  writingScore: number | null;
  /** Catatan jumlah evaluasi yang sudah berkontribusi per dimensi. */
  evaluatedDims: Set<Dimension>;
}

const DEFAULT_ASSESSMENT: AssessmentState = {
  goals: ['daily_conversation'],
  speakingScore: null,
  writingScore: null,
  evaluatedDims: new Set(),
};

/** Sample target untuk speaking task onboarding (≤15 kata, A2-B1 level). */
const SPEAKING_TARGET = 'The weather is nice today and I plan to walk in the park.';

/** Prompt singkat untuk writing task onboarding. */
const WRITING_PROMPT_KEY = 'onboarding.writingPrompt';
const WRITING_PROMPT_FALLBACK =
  'Describe your weekend in 30 to 80 words. Mention one thing you enjoy.';

/* ------------------------------------------------------------------ */
/* Heuristic local scoring                                             */
/* ------------------------------------------------------------------ */

/**
 * Skor lokal sederhana untuk writing onboarding ketika tidak ada
 * provider LLM. Bukan pengganti grammar evaluator — hanya estimasi
 * untuk inisialisasi profil yang akan ditandai `verified=false`.
 */
function localWritingScore(text: string): number {
  const words = countWords(text);
  if (words === 0) return 0;
  // Ideal 30–80 words pada onboarding (panjang prompt). Skor 60–75 untuk
  // submission yang masuk range, turun di luar range.
  if (words < 10) return 30;
  if (words < 20) return 45;
  if (words >= 30 && words <= 80) return 65;
  if (words < 30) return 55;
  return 60;
}

/**
 * Skor lokal sederhana untuk speaking onboarding berdasarkan durasi.
 * Tidak menyentuh konten audio (privacy by default).
 */
function localSpeakingScore(durationMs: number): number {
  // Recording ≥ 2 detik dianggap usaha valid.
  if (durationMs < 2000) return 45;
  if (durationMs < 5000) return 55;
  return 60;
}

/** Map dimensi → skor sumber. */
function deriveDimensionScores(state: AssessmentState): Partial<Record<Dimension, number>> {
  const out: Partial<Record<Dimension, number>> = {};
  if (state.speakingScore !== null) {
    out.pronunciation = state.speakingScore;
    out.fluency = state.speakingScore;
  }
  if (state.writingScore !== null) {
    out.grammar = state.writingScore;
    out.vocabulary = state.writingScore;
    out.writing_coherence = state.writingScore;
    out.writing_mechanics = state.writingScore;
  }
  return out;
}

/** Estimasi CEFR sederhana dari rata-rata skor dimensi yang ada. */
function estimateCEFR(scores: Partial<Record<Dimension, number>>): CEFRLevel {
  const values = Object.values(scores).filter(
    (v): v is number => typeof v === 'number',
  );
  if (values.length === 0) return 'B1';
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  if (avg < 30) return 'A1';
  if (avg < 45) return 'A2';
  if (avg < 60) return 'B1';
  if (avg < 75) return 'B2';
  if (avg < 90) return 'C1';
  return 'C2';
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export function OnboardingPage(): JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const consent = useConsentStore();
  const profile = useProfileStore();
  const providers = useProviderStore();
  const isOnline = useUIStore((s) => s.isOnline);

  const [step, setStep] = useState<Step>('intro');
  const [assessment, setAssessment] = useState<AssessmentState>(DEFAULT_ASSESSMENT);
  const [skipDialogOpen, setSkipDialogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Hydrate stores sekali saat mount.
  useEffect(() => {
    if (!consent.hydrated) void consent.hydrate();
    if (!providers.hydrated) void providers.hydrate();
    // profile hydrate sudah ditangani oleh RequireOnboarded; di sini
    // panggilan idempotent menjaga kasus deep-link langsung ke /onboarding.
    if (!profile.hydrated) void profile.hydrate();
  }, [consent, providers, profile]);

  const hasLLM = !!(providers.llm.primary || providers.llm.secondary);
  const hasASRCloud = !!providers.asrCloud;

  /* -------- navigation helpers -------- */

  const stepIndex = STEP_ORDER.indexOf(step);

  const goNext = useCallback(() => {
    const next = STEP_ORDER[stepIndex + 1];
    if (next) setStep(next);
  }, [stepIndex]);

  const goBack = useCallback(() => {
    const prev = STEP_ORDER[stepIndex - 1];
    if (prev) setStep(prev);
  }, [stepIndex]);

  /* -------- finalize -------- */

  /** Bangun profil default kemudian persist + redirect ke `/`. */
  const finalizeWithDefault = useCallback(async () => {
    setSubmitting(true);
    const now = new Date();
    const initial = buildSkippedDefaultProfile(now);
    await profile.setInitialProfile(initial);
    await profile.setGoals(['daily_conversation']);
    setSubmitting(false);
    navigate('/', { replace: true });
  }, [navigate, profile]);

  /**
   * Bangun profil dari hasil assessment dan goals terpilih.
   *
   * Strategy:
   *   1. Mulai dari default skipped (CEFR=B1, scores=50, evaluatedCount=0).
   *   2. Untuk tiap dimensi dengan skor → `applyExerciseScore` (bump count).
   *   3. CEFR akhir di-estimate dari rata-rata skor masuk.
   *   4. Persist + set goals.
   */
  const finalizeWithAssessment = useCallback(async () => {
    setSubmitting(true);
    const now = new Date();
    let working: SkillProfile = buildSkippedDefaultProfile(now);
    const dimScores = deriveDimensionScores(assessment);
    const dimsWithScore = Object.keys(dimScores) as Dimension[];
    for (const dim of dimsWithScore) {
      const score = dimScores[dim];
      if (typeof score !== 'number') continue;
      working = applyExerciseScore(working, dim, score, now);
    }
    // Estimate CEFR dari skor agregat masuk.
    working = { ...working, cefr: estimateCEFR(dimScores), verified: false };
    await profile.setInitialProfile(working);
    const goalsToSave = assessment.goals.length > 0
      ? assessment.goals
      : (['daily_conversation'] as LearningGoal[]);
    await profile.setGoals(goalsToSave);
    setSubmitting(false);
    navigate('/', { replace: true });
  }, [assessment, navigate, profile]);

  /* -------- render helpers -------- */

  const stepLabel = useMemo(() => {
    const visibleSteps: Step[] = ['consent', 'goals', 'speaking', 'writing', 'review'];
    if (!visibleSteps.includes(step)) return null;
    const i = visibleSteps.indexOf(step) + 1;
    const total = visibleSteps.length;
    return `${i}/${total}`;
  }, [step]);

  /* ------------------------------------------------------------------ */
  /* Step renderers                                                     */
  /* ------------------------------------------------------------------ */

  function renderIntro(): JSX.Element {
    return (
      <Step1Intro
        onStart={goNext}
        onSkipAll={() => setSkipDialogOpen(true)}
      />
    );
  }

  function renderConsent(): JSX.Element {
    return (
      <StepConsent
        granted={consent.granted}
        onAccept={async () => {
          await consent.grant('v1');
          goNext();
        }}
        onDecline={() => {
          // Decline tetap mengizinkan lanjut — fitur LLM nanti akan
          // disabled lewat featureGate. Wajib agar Learner tidak ter-block.
          goNext();
        }}
        onSkipAll={() => setSkipDialogOpen(true)}
      />
    );
  }

  function renderGoals(): JSX.Element {
    return (
      <StepGoals
        selected={assessment.goals}
        onToggle={(g) => {
          setError(null);
          setAssessment((s) => {
            const has = s.goals.includes(g);
            const goals = has ? s.goals.filter((x) => x !== g) : [...s.goals, g];
            return { ...s, goals };
          });
        }}
        onBack={goBack}
        onNext={() => {
          if (assessment.goals.length === 0) {
            setError(t('onboarding.goals.minOne'));
            return;
          }
          goNext();
        }}
        onSkipAll={() => setSkipDialogOpen(true)}
        errorText={error}
      />
    );
  }

  function renderSpeaking(): JSX.Element {
    return (
      <StepSpeaking
        target={SPEAKING_TARGET}
        canUseProvider={hasASRCloud && isOnline}
        completed={assessment.speakingScore !== null}
        onComplete={(score) => {
          setAssessment((s) => ({
            ...s,
            speakingScore: score,
            evaluatedDims: new Set([
              ...s.evaluatedDims,
              'pronunciation',
              'fluency',
            ]),
          }));
        }}
        onSkip={() => {
          // Skip Speaking → tidak update speakingScore (akan null saat finalize)
          setAssessment((s) => ({ ...s, speakingScore: null }));
          goNext();
        }}
        onBack={goBack}
        onNext={goNext}
        onSkipAll={() => setSkipDialogOpen(true)}
      />
    );
  }

  function renderWriting(): JSX.Element {
    return (
      <StepWriting
        canUseProvider={hasLLM && isOnline && consent.granted}
        prompt={t(WRITING_PROMPT_KEY, { defaultValue: WRITING_PROMPT_FALLBACK })}
        onComplete={(score) => {
          setAssessment((s) => ({
            ...s,
            writingScore: score,
            evaluatedDims: new Set([
              ...s.evaluatedDims,
              'grammar',
              'vocabulary',
              'writing_coherence',
              'writing_mechanics',
            ]),
          }));
        }}
        onSkip={() => {
          setAssessment((s) => ({ ...s, writingScore: null }));
          goNext();
        }}
        onBack={goBack}
        onNext={goNext}
        onSkipAll={() => setSkipDialogOpen(true)}
      />
    );
  }

  function renderReview(): JSX.Element {
    const dimScores = deriveDimensionScores(assessment);
    const cefr = estimateCEFR(dimScores);
    return (
      <StepReview
        cefr={cefr}
        dimScores={dimScores}
        goals={assessment.goals}
        onBack={goBack}
        onSubmit={() => {
          void finalizeWithAssessment();
        }}
        submitting={submitting}
      />
    );
  }

  /* ------------------------------------------------------------------ */
  /* Root render                                                        */
  /* ------------------------------------------------------------------ */

  // Step ordering untuk progress dots (intro tidak dihitung).
  const visibleSteps: Step[] = ['consent', 'goals', 'speaking', 'writing', 'review'];
  const visibleStepIndex = visibleSteps.indexOf(step);

  return (
    <main
      className="onboarding min-h-screen bg-surface-50 px-4 py-6 dark:bg-surface-950 sm:py-10"
      data-testid="page-onboarding"
    >
      <header className="mx-auto flex max-w-2xl items-center justify-between pb-6">
        <div className="flex items-center gap-3">
          <div className="icon-tile-brand h-11 w-11">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="leading-tight">
            <h1 className="text-display text-xl font-extrabold text-stone-900 dark:text-white sm:text-2xl">
              {t('onboarding.title')}
            </h1>
            <p className="label-eyebrow">EngLearn · Personalized</p>
          </div>
        </div>
        {stepLabel ? (
          <span
            className="badge-brand"
            data-testid="onboarding-step-indicator"
          >
            {stepLabel}
          </span>
        ) : null}
      </header>

      {/* Progress dots — clear visual feedback of where you are */}
      {visibleStepIndex >= 0 ? (
        <div className="mx-auto mb-6 flex max-w-2xl items-center gap-1.5">
          {visibleSteps.map((s, i) => (
            <div
              key={s}
              className={[
                'h-1.5 flex-1 rounded-full transition-all',
                i < visibleStepIndex
                  ? 'bg-brand-500'
                  : i === visibleStepIndex
                  ? 'bg-brand-500'
                  : 'bg-surface-200 dark:bg-surface-800',
              ].join(' ')}
            />
          ))}
        </div>
      ) : null}

      <section className="mx-auto max-w-2xl animate-fade-up">
        {step === 'intro' && renderIntro()}
        {step === 'consent' && renderConsent()}
        {step === 'goals' && renderGoals()}
        {step === 'speaking' && renderSpeaking()}
        {step === 'writing' && renderWriting()}
        {step === 'review' && renderReview()}
      </section>

      <SkipConfirmDialog
        open={skipDialogOpen}
        onConfirm={() => {
          setSkipDialogOpen(false);
          void finalizeWithDefault();
        }}
        onCancel={() => setSkipDialogOpen(false)}
      />
    </main>
  );
}

export default OnboardingPage;

/* ================================================================== */
/* Sub-components per step                                            */
/* ================================================================== */

function Step1Intro({
  onStart,
  onSkipAll,
}: {
  onStart: () => void;
  onSkipAll: () => void;
}): JSX.Element {
  const { t } = useTranslation();
  return (
    <div
      className="surface-elevated bg-dot-pattern relative overflow-hidden p-6 sm:p-10"
      data-testid="onboarding-step-intro"
    >
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand-500 via-chat-500 to-speak-500" />
      <div className="relative">
        <div className="icon-tile-brand mb-5 h-14 w-14">
          <Sparkles className="h-7 w-7" />
        </div>
        <p className="label-eyebrow">Mulai perjalanan belajar</p>
        <h2 className="text-display mt-2 text-3xl font-extrabold leading-[1.1] text-stone-900 dark:text-white sm:text-display-lg">
          Selamat datang
          <br />
          di EngLearn.
        </h2>
        <p className="mt-4 max-w-md text-base leading-relaxed text-stone-600 dark:text-surface-300">
          {t('onboarding.intro')}
        </p>
        <div className="mt-7 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary"
            onClick={onStart}
            data-testid="onboarding-start"
          >
            {t('onboarding.common.next')}
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            className="btn-ghost"
            onClick={onSkipAll}
            data-testid="onboarding-skip-all"
          >
            <SkipForward className="h-4 w-4" />
            {t('onboarding.common.skip')}
          </button>
        </div>
      </div>
    </div>
  );
}

function StepConsent({
  granted,
  onAccept,
  onDecline,
  onSkipAll,
}: {
  granted: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onSkipAll: () => void;
}): JSX.Element {
  const { t } = useTranslation();
  // ConsentDialog di-render selalu open (modal-style) untuk langkah ini.
  return (
    <div data-testid="onboarding-step-consent">
      <ConsentDialog
        open
        providers={[
          { name: 'Groq', purpose: t('onboarding.steps.writing') + ' / ' + t('onboarding.steps.speaking') },
          { name: 'Gemini', purpose: t('onboarding.steps.writing') },
        ]}
        policyVersion="v1"
        onAccept={onAccept}
        onDecline={onDecline}
      />
      {granted ? (
        <p className="badge-write mt-3">
          <ShieldCheck className="h-3 w-3" />
          {t('onboarding.steps.consent')}
        </p>
      ) : null}
      <div className="mt-4">
        <button
          type="button"
          className="text-xs text-stone-500 underline underline-offset-4 hover:text-stone-700 dark:text-surface-300 dark:hover:text-white"
          onClick={onSkipAll}
          data-testid="onboarding-skip-all"
        >
          {t('onboarding.common.skip')}
        </button>
      </div>
    </div>
  );
}

function StepGoals({
  selected,
  onToggle,
  onBack,
  onNext,
  onSkipAll,
  errorText,
}: {
  selected: LearningGoal[];
  onToggle: (g: LearningGoal) => void;
  onBack: () => void;
  onNext: () => void;
  onSkipAll: () => void;
  errorText: string | null;
}): JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="surface-elevated p-6 sm:p-8" data-testid="onboarding-step-goals">
      <div className="mb-5 flex items-center gap-3">
        <div className="icon-tile-brand">
          <Target className="h-5 w-5" />
        </div>
        <div>
          <p className="label-eyebrow">Langkah 2</p>
          <h2 className="text-display text-xl font-extrabold text-stone-900 dark:text-white">
            {t('onboarding.goals.heading')}
          </h2>
        </div>
      </div>
      <p className="text-sm text-stone-600 dark:text-surface-300">
        {t('onboarding.goals.helper')}
      </p>

      <ul className="mt-5 grid gap-2 sm:grid-cols-2" role="list">
        {LEARNING_GOALS.map((g) => {
          const isOn = selected.includes(g);
          return (
            <li key={g}>
              <button
                type="button"
                role="checkbox"
                aria-checked={isOn}
                onClick={() => onToggle(g)}
                data-testid={`onboarding-goal-${g}`}
                className={[
                  'group flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left text-sm font-semibold transition-all',
                  isOn
                    ? 'border-brand-600 bg-brand-600 text-white shadow-glow'
                    : 'border-surface-200 bg-white text-stone-700 hover:-translate-y-0.5 hover:border-surface-300 hover:shadow-soft dark:border-surface-800 dark:bg-surface-900 dark:text-surface-100 dark:hover:bg-surface-800',
                ].join(' ')}
              >
                <span>{t(`onboarding.goals.items.${g}`)}</span>
                {isOn ? <Check className="h-4 w-4" /> : null}
              </button>
            </li>
          );
        })}
      </ul>

      {errorText ? (
        <p
          role="alert"
          className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-red-100 px-3 py-1.5 text-sm text-red-700 dark:bg-red-950/60 dark:text-red-300"
        >
          <AlertCircle className="h-4 w-4" />
          {errorText}
        </p>
      ) : null}

      <NavRow onBack={onBack} onNext={onNext} onSkipAll={onSkipAll} />
    </div>
  );
}

function StepSpeaking({
  target,
  canUseProvider,
  completed,
  onComplete,
  onSkip,
  onBack,
  onNext,
  onSkipAll,
}: {
  target: string;
  canUseProvider: boolean;
  completed: boolean;
  onComplete: (score: number) => void;
  onSkip: () => void;
  onBack: () => void;
  onNext: () => void;
  onSkipAll: () => void;
}): JSX.Element {
  const { t } = useTranslation();
  const [done, setDone] = useState(completed);

  return (
    <div className="surface-elevated p-6 sm:p-8" data-testid="onboarding-step-speaking">
      <div className="mb-5 flex items-center gap-3">
        <div className="icon-tile-speak">
          <Mic className="h-5 w-5" />
        </div>
        <div>
          <p className="label-eyebrow">Langkah 3 · Berbicara</p>
          <h2 className="text-display text-xl font-extrabold text-stone-900 dark:text-white">
            {t('onboarding.speaking.heading')}
          </h2>
        </div>
      </div>
      <p className="mb-4 text-sm text-stone-600 dark:text-surface-300">
        {t('onboarding.speaking.promptIntro')}
      </p>
      <blockquote className="surface-speak p-5 text-lg font-medium italic text-speak-900 dark:text-speak-100">
        "{target}"
      </blockquote>

      {!canUseProvider ? (
        <p
          className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-streak-100 px-3 py-1.5 text-xs text-streak-900 dark:bg-streak-950/60 dark:text-streak-300"
          data-testid="onboarding-speaking-no-provider"
        >
          <AlertCircle className="h-3.5 w-3.5" />
          {t('onboarding.speaking.noProvider')}
        </p>
      ) : null}

      <div className="mt-5">
        <AudioRecorder
          onRecordingDone={(_blob, durationMs) => {
            const score = localSpeakingScore(durationMs);
            onComplete(score);
            setDone(true);
          }}
          onInvalid={() => {
            /* Tidak set done; Learner dapat coba lagi atau skip. */
          }}
        />
      </div>

      {done ? (
        <p className="badge-write mt-3">
          <Check className="h-3 w-3" />
          {t('onboarding.speaking.doneBadge')}
        </p>
      ) : null}

      <div className="mt-4">
        <button
          type="button"
          className="text-xs text-stone-500 underline underline-offset-4 hover:text-stone-700 dark:text-surface-300 dark:hover:text-white"
          onClick={onSkip}
          data-testid="onboarding-speaking-skip"
        >
          {t('onboarding.speaking.skipMic')}
        </button>
      </div>

      <NavRow onBack={onBack} onNext={onNext} onSkipAll={onSkipAll} />
    </div>
  );
}

function StepWriting({
  canUseProvider,
  prompt,
  onComplete,
  onSkip,
  onBack,
  onNext,
  onSkipAll,
}: {
  canUseProvider: boolean;
  prompt: string;
  onComplete: (score: number) => void;
  onSkip: () => void;
  onBack: () => void;
  onNext: () => void;
  onSkipAll: () => void;
}): JSX.Element {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [done, setDone] = useState(false);
  const words = countWords(text);

  function submit(ev: FormEvent<HTMLFormElement>): void {
    ev.preventDefault();
    if (text.trim().length === 0) return;
    // Onboarding: gunakan heuristik lokal apapun status provider, karena
    // panggilan LLM membutuhkan kuota / izin yang mungkin belum ada.
    const score = localWritingScore(text);
    onComplete(score);
    setDone(true);
  }

  return (
    <div className="surface-elevated p-6 sm:p-8" data-testid="onboarding-step-writing">
      <div className="mb-5 flex items-center gap-3">
        <div className="icon-tile-write">
          <PenLine className="h-5 w-5" />
        </div>
        <div>
          <p className="label-eyebrow">Langkah 4 · Menulis</p>
          <h2 className="text-display text-xl font-extrabold text-stone-900 dark:text-white">
            {t('onboarding.writing.heading')}
          </h2>
        </div>
      </div>
      <p className="mb-4 text-sm text-stone-600 dark:text-surface-300">
        {t('onboarding.writing.instruction')}
      </p>
      <blockquote className="surface-write p-5 text-base text-write-900 dark:text-write-100">
        {prompt}
      </blockquote>

      {!canUseProvider ? (
        <p
          className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-streak-100 px-3 py-1.5 text-xs text-streak-900 dark:bg-streak-950/60 dark:text-streak-300"
          data-testid="onboarding-writing-no-provider"
        >
          <AlertCircle className="h-3.5 w-3.5" />
          {t('onboarding.writing.noProvider')}
        </p>
      ) : null}

      <form className="mt-5" onSubmit={submit}>
        <label
          htmlFor="onboarding-writing-textarea"
          className="label-eyebrow block"
        >
          {t('onboarding.writing.heading')}
        </label>
        <textarea
          id="onboarding-writing-textarea"
          data-testid="onboarding-writing-textarea"
          className="input-base mt-2 min-h-[160px] resize-y"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="mt-2 flex items-center justify-between text-xs">
          <span className="badge-brand">
            {t('onboarding.writing.wordCount', { count: words })}
          </span>
          <span className="text-stone-500 dark:text-surface-300">
            {t('onboarding.writing.rangeReminder')}
          </span>
        </div>
        <div className="mt-4">
          <button
            type="submit"
            className="btn-primary"
            data-testid="onboarding-writing-submit"
            disabled={text.trim().length === 0}
          >
            {t('onboarding.writing.submit')}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </form>

      {done ? (
        <p className="badge-write mt-3">
          <Check className="h-3 w-3" />
          {t('onboarding.speaking.doneBadge')}
        </p>
      ) : null}

      <div className="mt-4">
        <button
          type="button"
          className="text-xs text-stone-500 underline underline-offset-4 hover:text-stone-700 dark:text-surface-300 dark:hover:text-white"
          onClick={onSkip}
          data-testid="onboarding-writing-skip"
        >
          {t('onboarding.common.skipStep')}
        </button>
      </div>

      <NavRow onBack={onBack} onNext={onNext} onSkipAll={onSkipAll} />
    </div>
  );
}

function StepReview({
  cefr,
  dimScores,
  goals,
  onBack,
  onSubmit,
  submitting,
}: {
  cefr: CEFRLevel;
  dimScores: Partial<Record<Dimension, number>>;
  goals: LearningGoal[];
  onBack: () => void;
  onSubmit: () => void;
  submitting: boolean;
}): JSX.Element {
  const { t } = useTranslation();
  return (
    <div
      className="surface-elevated bg-dot-pattern relative overflow-hidden p-6 sm:p-8"
      data-testid="onboarding-step-review"
    >
      <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-write-500 via-brand-500 to-chat-500" />
      <div className="relative">
        <div className="mb-5 flex items-center gap-3">
          <div className="icon-tile-write h-12 w-12">
            <Sparkles className="h-6 w-6" />
          </div>
          <div>
            <p className="label-eyebrow">Selesai! Review hasil</p>
            <h2 className="text-display text-2xl font-extrabold text-stone-900 dark:text-white">
              {t('onboarding.review.heading')}
            </h2>
          </div>
        </div>

        {/* Big hero CEFR */}
        <div className="mt-2 flex items-end gap-4">
          <div className="text-display text-display-lg text-stone-900 dark:text-white">
            {cefr}
          </div>
          <div className="mb-2">
            <p className="text-sm font-semibold text-stone-700 dark:text-surface-100">
              Level estimasi
            </p>
            <p className="text-xs text-stone-500 dark:text-surface-300">
              Akan diverifikasi setelah 5 latihan/dimensi
            </p>
          </div>
        </div>

        <p className="mt-4 rounded-xl border border-surface-200 bg-surface-50 px-3.5 py-2.5 text-xs leading-relaxed text-stone-600 dark:border-surface-800 dark:bg-surface-900 dark:text-surface-300">
          {t('onboarding.review.note')}
        </p>

        <dl className="mt-5 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
          {DIMENSIONS.map((d) => (
            <div
              key={d}
              className="rounded-xl border border-surface-200 bg-white px-3 py-2.5 dark:border-surface-800 dark:bg-surface-900"
            >
              <dt className="label-eyebrow text-[10px]">
                {t(`radarAxis.${d}`)}
              </dt>
              <dd className="text-display mt-1 text-2xl font-extrabold text-brand-700 dark:text-brand-400">
                {dimScores[d] !== undefined ? Math.round(dimScores[d]!) : '50'}
                {dimScores[d] === undefined ? (
                  <span className="ml-1 text-[10px] font-normal text-stone-400">
                    default
                  </span>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>

        <div className="mt-5">
          <p className="label-eyebrow">
            {t('onboarding.steps.goals')}
          </p>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {goals.map((g) => (
              <li key={g} className="badge-brand">
                {t(`onboarding.goals.items.${g}`)}
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-7 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            className="btn-secondary"
            onClick={onBack}
            disabled={submitting}
            data-testid="onboarding-back"
          >
            <ArrowLeft className="h-4 w-4" />
            {t('onboarding.common.back')}
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={onSubmit}
            disabled={submitting}
            data-testid="onboarding-submit"
          >
            {submitting ? (
              '…'
            ) : (
              <>
                {t('onboarding.review.go')}
                <Sparkles className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Generic nav row                                                     */
/* ------------------------------------------------------------------ */

function NavRow({
  onBack,
  onNext,
  onSkipAll,
}: {
  onBack: () => void;
  onNext: () => void;
  onSkipAll: () => void;
}): JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="mt-7 flex flex-wrap items-center justify-between gap-2 border-t border-surface-200 pt-5 dark:border-surface-800">
      <button
        type="button"
        className="btn-secondary"
        onClick={onBack}
        data-testid="onboarding-back"
      >
        <ArrowLeft className="h-4 w-4" />
        {t('onboarding.common.back')}
      </button>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="text-xs text-stone-500 underline underline-offset-4 hover:text-stone-700 dark:text-surface-300 dark:hover:text-white"
          onClick={onSkipAll}
          data-testid="onboarding-skip-all"
        >
          {t('onboarding.common.skip')}
        </button>
        <button
          type="button"
          className="btn-primary"
          onClick={onNext}
          data-testid="onboarding-next"
        >
          {t('onboarding.common.next')}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function SkipConfirmDialog({
  open,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}): JSX.Element | null {
  const { t } = useTranslation();
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-stone-900/50 p-4 backdrop-blur-md"
      data-testid="onboarding-skip-dialog"
    >
      <div
        role="dialog"
        aria-modal="true"
        className="glass-overlay w-full max-w-md animate-scale-in p-6"
      >
        <div className="flex items-center gap-3">
          <div className="icon-tile-streak">
            <AlertCircle className="h-5 w-5" />
          </div>
          <h2 className="text-display text-base font-extrabold text-stone-900 dark:text-white">
            {t('onboarding.skipConfirm.title')}
          </h2>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-stone-600 dark:text-surface-300">
          {t('onboarding.skipConfirm.body')}
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="btn-secondary"
            onClick={onCancel}
            data-testid="onboarding-skip-cancel"
          >
            {t('onboarding.skipConfirm.cancel')}
          </button>
          <button
            type="button"
            className="btn-danger"
            onClick={onConfirm}
            data-testid="onboarding-skip-confirm"
          >
            <SkipForward className="h-4 w-4" />
            {t('onboarding.skipConfirm.confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
