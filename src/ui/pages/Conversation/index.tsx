/**
 * ConversationPage (task 18.1).
 *
 * Tanggung jawab:
 *  - Tampilkan picker 5 skenario percakapan.
 *  - Saat offline atau belum consent → disable + pesan ID (Req 8.5, 11.3).
 *  - Per turn: AudioRecorder → orchestrator ASR → tutor reply → TTS
 *    (opsional). Pipeline target ≤4 detik (Req 8.2).
 *  - Hint button → conversationHint ≤3s, EN/ID ≤150 char (Req 8.4).
 *  - End session (atau auto 20 turn) → summary (Req 8.3).
 *
 * Catatan MVP: TTS dipanggil best-effort; kegagalan tidak memblokir flow.
 * Audio mentah Learner tidak dipersist (default `persistAudio=false`).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowRight,
  Bot,
  Lightbulb,
  Loader2,
  MessagesSquare,
  Sparkles,
  StopCircle,
  User,
} from 'lucide-react';

import { AudioRecorder } from '@/ui/components/AudioRecorder';
import { OfflineBadge } from '@/ui/components/OfflineBadge';
import { PersonalityPicker } from '@/ui/components/PersonalityPicker';
import { useConsentStore } from '@/core/stores/consentStore';
import { useProviderStore } from '@/core/stores/providerStore';
import { useUIStore } from '@/core/stores/uiStore';
import * as conversationRepo from '@/storage/repos/conversationRepo';
import { buildOrchestratorFromState } from '@/ai/runtimeOrchestrator';
import { chatTurn } from '@/ai/llm/conversationTutor';
import { hint } from '@/ai/llm/conversationHint';
import { summarize } from '@/ai/llm/conversationSummary';
import { createWebSpeechTTSAdapter } from '@/ai/tts/webSpeechAdapter';
import { isAllProvidersFailed } from '@/ai/orchestrator';
import type {
  ConversationSession,
  ConversationSummary,
  ConversationTurn,
} from '@/domain/entities';

/** Daftar scenario MVP (Req 8.1 — 5–12 skenario). */
const SCENARIOS = [
  'ordering_food',
  'small_talk',
  'job_interview',
  'asking_directions',
  'doctor_visit',
] as const;

type ScenarioId = (typeof SCENARIOS)[number];

const MAX_TURNS = 20;

interface TurnRow {
  speaker: 'learner' | 'tutor';
  text: string;
}

export function ConversationPage(): JSX.Element {
  const { t } = useTranslation();
  const consent = useConsentStore();
  const providers = useProviderStore();
  const isOnline = useUIStore((s) => s.isOnline);
  const personality = useUIStore((s) => s.conversationPersonality);
  const setConversationPersonality = useUIStore(
    (s) => s.setConversationPersonality,
  );
  const uiHydrated = useUIStore((s) => s.hydrated);
  const hydrateUI = useUIStore((s) => s.hydrate);

  const [session, setSession] = useState<ConversationSession | null>(null);
  const [turns, setTurns] = useState<TurnRow[]>([]);
  const [hintText, setHintText] = useState<{ en: string; id: string } | null>(null);
  const [thinking, setThinking] = useState(false);
  const [summary, setSummary] = useState<ConversationSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const tts = useMemo(() => createWebSpeechTTSAdapter(), []);

  const llmAvailable = useMemo(
    () =>
      consent.granted &&
      isOnline &&
      !!(providers.llm.primary || providers.llm.secondary) &&
      !!providers.asrCloud,
    [consent.granted, isOnline, providers.llm, providers.asrCloud],
  );

  /* hydrate */
  useEffect(() => {
    if (!consent.hydrated) void consent.hydrate();
    if (!providers.hydrated) void providers.hydrate();
    if (!uiHydrated) void hydrateUI();
  }, [consent, providers, uiHydrated, hydrateUI]);

  /* ------------------------------------------------------------------ */
  /* Lifecycle                                                          */
  /* ------------------------------------------------------------------ */

  const startSession = useCallback(
    async (scenario: ScenarioId) => {
      const res = await conversationRepo.createSession({ scenario });
      if (res.ok) {
        setSession(res.value);
        setTurns([]);
        setSummary(null);
        setError(null);
      } else {
        setError(res.error.message);
      }
    },
    [],
  );

  const endSession = useCallback(async () => {
    if (!session) return;
    setThinking(true);
    // Build summary dari turn lokal jika provider tersedia, atau fallback.
    let finalSummary: ConversationSummary = {
      turns: turns.length,
      topErrorCategories: [],
      newVocab: [],
      suggestions: [
        'Latih percakapan singkat secara rutin (5 menit per hari).',
        'Ulangi kalimat yang dirasa sulit dengan keras.',
        'Catat kosakata baru ke dalam SRS.',
      ],
    };

    if (llmAvailable) {
      try {
        const built = await buildOrchestratorFromState({
          llm: providers.llm,
          asrCloud: providers.asrCloud,
        });
        const entry = providers.llm.primary ?? providers.llm.secondary;
        if (built && entry) {
          const wrapper = {
            async generate<T>(prompt: any, opts: any): Promise<any> {
              const r = await built.orchestrator.generateLLM<T>(prompt, opts);
              return r.ok
                ? r
                : isAllProvidersFailed(r.error)
                ? { ok: false, error: { kind: 'unknown', message: 'all_providers_failed' } }
                : { ok: false, error: r.error };
            },
          };
          // Build ConversationTurn array dari TurnRow.
          const fullTurns: ConversationTurn[] = turns.map((tr, i) => ({
            id: i,
            sessionId: session.id,
            turnIndex: i,
            speaker: tr.speaker,
            text: tr.text,
            createdAt: new Date().toISOString(),
          }));
          const sumRes = await summarize(session, fullTurns, wrapper as never, {
            providerId: entry.providerId,
            baseUrl: entry.baseUrl,
            model: entry.model,
            apiKey: 'runtime-injected',
          });
          if (sumRes.ok) finalSummary = sumRes.value;
        }
      } catch {
        /* fallback summary already set */
      }
    }

    await conversationRepo.closeSession(session.id, finalSummary);
    setSummary(finalSummary);
    setSession(null);
    setThinking(false);
  }, [llmAvailable, providers.asrCloud, providers.llm, session, turns]);

  /* ------------------------------------------------------------------ */
  /* Turn handling                                                      */
  /* ------------------------------------------------------------------ */

  const handleTurn = useCallback(
    async (blob: Blob) => {
      if (!session) return;
      if (!llmAvailable) {
        setError(t('conversationPage.offlineDisabled'));
        return;
      }
      setError(null);
      setThinking(true);

      const built = await buildOrchestratorFromState({
        llm: providers.llm,
        asrCloud: providers.asrCloud,
      });
      const entry = providers.llm.primary ?? providers.llm.secondary;
      if (!built || !entry) {
        setError(t('conversationPage.offlineDisabled'));
        setThinking(false);
        return;
      }

      // 1. ASR
      const asr = await built.orchestrator.transcribe(blob);
      if (!asr.ok) {
        setError(asr.error.message);
        setThinking(false);
        return;
      }
      const learnerText = asr.value.text ?? asr.value.words.map((w) => w.text).join(' ');
      setTurns((s) => [...s, { speaker: 'learner', text: learnerText }]);
      await conversationRepo.appendTurn(session.id, {
        speaker: 'learner',
        text: learnerText,
      });

      // 2. Tutor reply
      const wrapper = {
        async generate<T>(prompt: any, opts: any): Promise<any> {
          const r = await built.orchestrator.generateLLM<T>(prompt, opts);
          return r.ok
            ? r
            : isAllProvidersFailed(r.error)
            ? { ok: false, error: { kind: 'unknown', message: 'all_providers_failed' } }
            : { ok: false, error: r.error };
        },
      };
      const history: ConversationTurn[] = turns.map((tr, i) => ({
        id: i,
        sessionId: session.id,
        turnIndex: i,
        speaker: tr.speaker,
        text: tr.text,
        createdAt: new Date().toISOString(),
      }));
      const reply = await chatTurn(
        history,
        learnerText,
        wrapper as never,
        {
          providerId: entry.providerId,
          baseUrl: entry.baseUrl,
          model: entry.model,
          apiKey: 'runtime-injected',
        },
        { scenario: session.scenario, personality },
      );
      if (!reply.ok) {
        setError(reply.error.message);
        setThinking(false);
        return;
      }
      setTurns((s) => [...s, { speaker: 'tutor', text: reply.value.replyText }]);
      await conversationRepo.appendTurn(session.id, {
        speaker: 'tutor',
        text: reply.value.replyText,
        ...(reply.value.errorCategoriesDetected
          ? { errorCategoriesDetected: reply.value.errorCategoriesDetected }
          : {}),
        ...(reply.value.newVocab ? { newVocab: reply.value.newVocab } : {}),
      });

      // 3. TTS (best-effort)
      void tts.speak(reply.value.replyText).catch(() => {
        /* fail-soft */
      });

      setThinking(false);

      // Auto end after MAX_TURNS turn (counting learner+tutor as pair → 20 each side).
      if (turns.length + 2 >= MAX_TURNS * 2) {
        void endSession();
      }
    },
    [
      endSession,
      llmAvailable,
      providers.asrCloud,
      providers.llm,
      session,
      t,
      tts,
      turns,
    ],
  );

  /* ------------------------------------------------------------------ */
  /* Hint                                                               */
  /* ------------------------------------------------------------------ */

  const requestHint = useCallback(async () => {
    if (!session) return;
    if (!llmAvailable) return;
    setError(null);
    const built = await buildOrchestratorFromState({
      llm: providers.llm,
      asrCloud: providers.asrCloud,
    });
    const entry = providers.llm.primary ?? providers.llm.secondary;
    if (!built || !entry) return;

    const wrapper = {
      async generate<T>(prompt: any, opts: any): Promise<any> {
        const r = await built.orchestrator.generateLLM<T>(prompt, opts);
        return r.ok
          ? r
          : isAllProvidersFailed(r.error)
          ? { ok: false, error: { kind: 'unknown', message: 'all_providers_failed' } }
          : { ok: false, error: r.error };
      },
    };
    const history: ConversationTurn[] = turns.map((tr, i) => ({
      id: i,
      sessionId: session.id,
      turnIndex: i,
      speaker: tr.speaker,
      text: tr.text,
      createdAt: new Date().toISOString(),
    }));
    const res = await hint(history, wrapper as never, {
      providerId: entry.providerId,
      baseUrl: entry.baseUrl,
      model: entry.model,
      apiKey: 'runtime-injected',
    });
    if (res.ok) setHintText({ en: res.value.en, id: res.value.id });
    else setError(res.error.message);
  }, [llmAvailable, providers.asrCloud, providers.llm, session, turns]);

  /* ------------------------------------------------------------------ */
  /* Render                                                             */
  /* ------------------------------------------------------------------ */

  if (!llmAvailable && !session) {
    return (
      <section className="space-y-4" data-testid="conversation-page">
        <header className="surface-elevated relative overflow-hidden p-5">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-chat-400 to-chat-600" />
          <div className="flex items-center gap-3">
            <div className="icon-tile-chat">
              <MessagesSquare className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <p className="label-eyebrow">Percakapan AI</p>
              <h1 className="text-display text-xl font-extrabold text-stone-900 dark:text-white sm:text-2xl">
                {t('conversationPage.title')}
              </h1>
            </div>
          </div>
        </header>
        <div
          className="surface flex items-start gap-3 p-5"
          data-testid="conversation-disabled"
        >
          <AlertCircle className="h-5 w-5 shrink-0 text-streak-500" />
          <p className="text-sm text-stone-700 dark:text-surface-100">
            {!consent.granted
              ? t('conversationPage.needsConsent')
              : t('conversationPage.offlineDisabled')}
          </p>
        </div>
      </section>
    );
  }

  if (summary) {
    return (
      <section className="space-y-4" data-testid="conversation-summary-page">
        <header className="surface-elevated relative overflow-hidden p-6">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-write-400 to-write-600" />
          <div className="flex items-center gap-3">
            <div className="icon-tile-write">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <p className="label-eyebrow">Sesi selesai</p>
              <h1 className="text-display text-xl font-extrabold text-stone-900 dark:text-white sm:text-2xl">
                {t('conversationPage.summary.heading')}
              </h1>
            </div>
          </div>
        </header>

        <section className="surface p-5">
          <p className="label-eyebrow">
            {t('conversationPage.summary.topErrors')}
          </p>
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {summary.topErrorCategories.map((c) => (
              <li
                key={c.category}
                className="rounded-full bg-speak-100 px-3 py-1 text-xs font-semibold text-speak-700 dark:bg-speak-950/60 dark:text-speak-400"
              >
                {c.category} · {c.count}
              </li>
            ))}
          </ul>
        </section>

        <section className="surface p-5">
          <p className="label-eyebrow">{t('conversationPage.summary.newVocab')}</p>
          <ul className="mt-3 space-y-1.5">
            {summary.newVocab.map((v, i) => (
              <li
                key={i}
                className="rounded-xl border border-surface-200 bg-white px-3 py-2 text-sm dark:border-surface-800 dark:bg-surface-900"
              >
                <span className="font-bold text-brand-700 dark:text-brand-400">
                  {v.en}
                </span>
                <span className="text-stone-400"> — </span>
                <span className="text-stone-700 dark:text-surface-100">{v.id}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="surface p-5">
          <p className="label-eyebrow">{t('conversationPage.summary.suggestions')}</p>
          <ul className="mt-3 space-y-2 text-sm">
            {summary.suggestions.map((s, i) => (
              <li key={i} className="flex items-start gap-2.5">
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-streak-100 text-streak-700 dark:bg-streak-950/60 dark:text-streak-400">
                  <Lightbulb className="h-3.5 w-3.5" />
                </div>
                <span className="text-stone-700 dark:text-surface-100">{s}</span>
              </li>
            ))}
          </ul>
        </section>
      </section>
    );
  }

  if (!session) {
    return (
      <section className="space-y-4" data-testid="conversation-page">
        <header className="surface-elevated relative overflow-hidden p-6">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-chat-400 to-chat-600" />
          <div className="flex items-center gap-3">
            <div className="icon-tile-chat">
              <MessagesSquare className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <p className="label-eyebrow">Percakapan AI</p>
              <h1 className="text-display text-xl font-extrabold text-stone-900 dark:text-white sm:text-2xl">
                {t('conversationPage.title')}
              </h1>
            </div>
          </div>
          <p className="mt-4 text-sm text-stone-600 dark:text-surface-300">
            {t('conversationPage.intro')}
          </p>
        </header>

        {/* Personality picker */}
        <PersonalityPicker
          current={personality ?? 'friendly'}
          onChange={(p) => void setConversationPersonality(p)}
        />

        <div>
          <p className="label-eyebrow mb-2 px-1">Pilih skenario</p>
          <ul className="grid gap-2 sm:grid-cols-2" role="list">
            {SCENARIOS.map((s, i) => (
            <li
              key={s}
              className="animate-fade-up"
              style={{ animationDelay: `${i * 50}ms` }}
            >
              <button
                type="button"
                className="surface group w-full p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-elevated"
                onClick={() => void startSession(s)}
                data-testid={`conversation-scenario-${s}`}
              >
                <div className="flex items-start gap-3">
                  <div className="h-9 w-1 shrink-0 rounded-full bg-chat-500" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-stone-900 dark:text-white">
                      {t(`conversationPage.scenarios.${s}.label`)}
                    </p>
                    <p className="mt-1 text-xs text-stone-500 dark:text-surface-300">
                      {t(`conversationPage.scenarios.${s}.description`)}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-stone-400 transition-transform group-hover:translate-x-1" />
                </div>
              </button>
            </li>
          ))}
          </ul>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4" data-testid="conversation-page-active">
      <header className="surface flex items-center justify-between p-4">
        <div className="flex items-center gap-3">
          <div className="icon-tile-chat h-10 w-10">
            <MessagesSquare className="h-5 w-5" />
          </div>
          <div className="leading-tight">
            <p className="label-eyebrow">Sesi aktif</p>
            <h1 className="text-display text-base font-extrabold text-stone-900 dark:text-white">
              {t(`conversationPage.scenarios.${session.scenario as ScenarioId}.label`, {
                defaultValue: session.scenario,
              })}
            </h1>
          </div>
        </div>
        <button
          type="button"
          className="btn-secondary !px-3 !py-1.5 text-xs"
          onClick={() => void endSession()}
          data-testid="conversation-end"
        >
          <StopCircle className="h-3.5 w-3.5" />
          {t('conversationPage.end')}
        </button>
      </header>

      <OfflineBadge visible={!isOnline} />

      <ul
        className="surface scroll-thin max-h-[24rem] space-y-3 overflow-y-auto p-4"
        data-testid="conversation-turns"
      >
        {turns.map((tr, i) => (
          <li
            key={i}
            className={[
              'flex gap-2 animate-fade-up',
              tr.speaker === 'tutor' ? 'flex-row' : 'flex-row-reverse',
            ].join(' ')}
            data-speaker={tr.speaker}
          >
            <div
              className={[
                'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white shadow-soft',
                tr.speaker === 'tutor'
                  ? 'bg-gradient-to-br from-chat-400 to-chat-600'
                  : 'bg-gradient-to-br from-brand-400 to-brand-600',
              ].join(' ')}
            >
              {tr.speaker === 'tutor' ? (
                <Bot className="h-4 w-4" />
              ) : (
                <User className="h-4 w-4" />
              )}
            </div>
            <div
              className={[
                'max-w-[80%] rounded-2xl px-3.5 py-2 text-sm shadow-soft',
                tr.speaker === 'tutor'
                  ? 'rounded-tl-md bg-chat-50 text-chat-900 dark:bg-chat-950/40 dark:text-chat-100'
                  : 'rounded-tr-md bg-brand-600 text-white',
              ].join(' ')}
            >
              {tr.text}
            </div>
          </li>
        ))}
      </ul>

      {thinking ? (
        <p
          className="surface inline-flex items-center gap-2 px-4 py-2 text-sm text-stone-600 dark:text-surface-300"
          data-testid="conversation-thinking"
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          {t('conversationPage.tutorTyping')}
        </p>
      ) : null}

      <div className="surface space-y-3 p-5">
        <p className="label-eyebrow">{t('conversationPage.yourTurn')}</p>
        <AudioRecorder
          onRecordingDone={(blob) => void handleTurn(blob)}
          onInvalid={(reason) => setError(reason)}
          maxMs={30_000}
          minMs={1000}
        />
        <button
          type="button"
          onClick={() => void requestHint()}
          className="btn-secondary"
          data-testid="conversation-hint"
        >
          <Lightbulb className="h-4 w-4 text-streak-500" />
          {t('conversationPage.hint')}
        </button>
      </div>

      {hintText ? (
        <div
          className="surface-streak animate-fade-up p-5"
          data-testid="conversation-hint-display"
        >
          <div className="flex items-center gap-2">
            <Lightbulb className="h-4 w-4 text-streak-600 dark:text-streak-400" />
            <span className="label-eyebrow text-streak-700 dark:text-streak-400">
              Hint
            </span>
          </div>
          <p className="mt-3 text-sm text-streak-900 dark:text-streak-100">
            <span className="font-bold">EN:</span> {hintText.en}
          </p>
          <p className="mt-1 text-sm text-streak-900 dark:text-streak-100">
            <span className="font-bold">ID:</span> {hintText.id}
          </p>
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="inline-flex items-center gap-1.5 rounded-full bg-red-100 px-3 py-1.5 text-sm text-red-700 dark:bg-red-950/60 dark:text-red-300"
          data-testid="conversation-error"
        >
          <AlertCircle className="h-4 w-4" />
          {error}
        </p>
      ) : null}
    </section>
  );
}

export default ConversationPage;
