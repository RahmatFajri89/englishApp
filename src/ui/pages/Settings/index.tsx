/**
 * SettingsPage (task 19.3).
 *
 * Sections:
 *  - Appearance: theme, fontScale, bilingualTheory
 *  - Language: id / en
 *  - Privacy: persistAudio toggle, export data, hapus semua data
 *  - AI Providers: Groq (primary) + Gemini (secondary) form + ping
 *  - Daily goal: minutesPerDay + ratio
 *
 * Validasi:
 *  - API key length 20–512 + no whitespace (Req 14.1)
 *  - Daily target ∈ {5,10,15,30} (Req 13.1)
 *  - Ratio kelipatan 5, total 100 (Req 13.3, 13.4)
 *  - Font scale snapping (Req 10.5)
 *
 * Privacy actions:
 *  - Export: atomic; tombol akan menghasilkan Blob → download
 *  - Hapus semua: dialog konfirmasi → wipeAll ≤10s + provider deletion queue
 */

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  Languages,
  MessagesSquare,
  Palette,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  Trash2,
  Type,
} from 'lucide-react';

import { PersonalityPicker } from '@/ui/components/PersonalityPicker';

import { useTheme } from '@/ui/providers/ThemeProvider';
import { useLanguage } from '@/ui/providers/LanguageProvider';
import { useFontScale } from '@/ui/providers/FontScaleProvider';
import { useConsentStore } from '@/core/stores/consentStore';
import { useDailyGoalStore } from '@/core/stores/dailyGoalStore';
import { useProviderStore } from '@/core/stores/providerStore';
import { useUIStore } from '@/core/stores/uiStore';
import {
  DAILY_TARGETS,
  FONT_SCALES,
  isValidApiKey,
  type DailyTarget,
} from '@/domain/validation/config';
import { isValidRatio } from '@/domain/validation/ratio';
import * as audioRepo from '@/storage/repos/audioRepo';
import { exportAll } from '@/storage/exporter';
import { wipeAll } from '@/storage/wipe';
import {
  GROQ_DEFAULT_BASE_URL,
  GROQ_DEFAULT_MODEL,
} from '@/ai/llm/groqAdapter';
import {
  GEMINI_OPENAI_COMPAT_BASE_URL,
  GEMINI_DEFAULT_MODEL,
} from '@/ai/llm/geminiAdapter';

interface ProviderForm {
  apiKey: string;
  baseUrl: string;
  model: string;
}

const DEFAULT_PRIMARY_FORM: ProviderForm = {
  apiKey: '',
  baseUrl: GROQ_DEFAULT_BASE_URL,
  model: GROQ_DEFAULT_MODEL,
};

const DEFAULT_SECONDARY_FORM: ProviderForm = {
  apiKey: '',
  baseUrl: GEMINI_OPENAI_COMPAT_BASE_URL,
  model: GEMINI_DEFAULT_MODEL,
};

export function SettingsPage(): JSX.Element {
  const { t } = useTranslation();
  const { theme, setTheme } = useTheme();
  const { language, setLanguage } = useLanguage();
  const { fontScale, setFontScale } = useFontScale();
  const ui = useUIStore();
  const consent = useConsentStore();
  const providers = useProviderStore();
  const dailyGoal = useDailyGoalStore();

  const [primaryForm, setPrimaryForm] = useState<ProviderForm>(DEFAULT_PRIMARY_FORM);
  const [secondaryForm, setSecondaryForm] = useState<ProviderForm>(DEFAULT_SECONDARY_FORM);
  const [providerStatus, setProviderStatus] = useState<Record<string, string | null>>({});
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [wipeDialogOpen, setWipeDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Daily goal local state agar input ratio diketik tanpa save tiap keystroke.
  const [ratioSpeaking, setRatioSpeaking] = useState<number>(dailyGoal.ratio.speaking);
  const [ratioWriting, setRatioWriting] = useState<number>(dailyGoal.ratio.writing);
  const [ratioError, setRatioError] = useState<string | null>(null);

  useEffect(() => {
    if (!ui.hydrated) void ui.hydrate();
    if (!providers.hydrated) void providers.hydrate();
    if (!consent.hydrated) void consent.hydrate();
    if (!dailyGoal.hydrated) void dailyGoal.hydrate();
  }, [ui, providers, consent, dailyGoal]);

  useEffect(() => {
    setRatioSpeaking(dailyGoal.ratio.speaking);
    setRatioWriting(dailyGoal.ratio.writing);
  }, [dailyGoal.ratio.speaking, dailyGoal.ratio.writing]);

  /* -------- handlers -------- */

  const onSubmitProvider = useCallback(
    async (slot: 'primary' | 'secondary', form: ProviderForm, ev: FormEvent) => {
      ev.preventDefault();
      if (!isValidApiKey(form.apiKey)) {
        setProviderStatus((s) => ({
          ...s,
          [slot]: t('settings.provider.pingFail', { message: 'API key invalid (20-512 chars, no whitespace)' }),
        }));
        return;
      }
      setBusy(true);
      const ok = await providers.setLLM(slot, {
        providerId: slot === 'primary' ? 'groq' : 'gemini',
        baseUrl: form.baseUrl,
        model: form.model,
        apiKey: form.apiKey,
      });
      setBusy(false);
      setProviderStatus((s) => ({
        ...s,
        [slot]: ok
          ? t('settings.provider.pingOk')
          : t('settings.provider.pingFail', { message: '' }),
      }));
    },
    [providers, t],
  );

  const onRemoveProvider = useCallback(
    async (slot: 'primary' | 'secondary') => {
      // Hapus seluruh: setLLM dengan apiKey kosong tidak valid, jadi pakai
      // removeAll lalu register slot lain bila masih ada.
      setBusy(true);
      const otherSlot = slot === 'primary' ? 'secondary' : 'primary';
      const other = providers.llm[otherSlot];
      await providers.removeAll();
      if (other) {
        // Re-register slot yang tidak dihapus. Karena kita perlu plaintext
        // API key untuk re-encrypt, kita biarkan slot lain hilang dan
        // tampilkan pesan agar Learner mengisi ulang.
        setProviderStatus((s) => ({
          ...s,
          [otherSlot]: t('settings.provider.pingFail', { message: 'isi ulang API key' }),
        }));
      }
      setBusy(false);
    },
    [providers, t],
  );

  const onExport = useCallback(async () => {
    setBusy(true);
    const res = await exportAll();
    setBusy(false);
    if (res.ok) {
      // Tawarkan unduhan blob langsung dari hasil exportAll.
      const url = URL.createObjectURL(res.value);
      const a = document.createElement('a');
      a.href = url;
      a.download = `englearn-export-${new Date().toISOString()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setExportMessage(t('settings.export.success'));
    } else {
      setExportMessage(t('settings.export.failed'));
    }
  }, [t]);

  const onWipe = useCallback(async () => {
    setBusy(true);
    await audioRepo.purgeAll();
    await wipeAll();
    setBusy(false);
    setWipeDialogOpen(false);
    // Reload aplikasi agar state in-memory tereset ke default.
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  }, []);

  const onSavePersistAudio = useCallback(
    async (enabled: boolean) => {
      await ui.setPersistAudio(enabled);
      if (!enabled) {
        // Saat ON→OFF: purge audio repository (Req 11.5).
        await audioRepo.purgeAll();
      }
    },
    [ui],
  );

  const onSaveRatio = useCallback(async () => {
    const ratio = { speaking: ratioSpeaking, writing: ratioWriting };
    if (!isValidRatio(ratio)) {
      setRatioError(t('settings.dailyGoal.invalidRatio'));
      return;
    }
    setRatioError(null);
    await dailyGoal.setRatio(ratio);
  }, [dailyGoal, ratioSpeaking, ratioWriting, t]);

  const onSaveTarget = useCallback(
    async (value: DailyTarget) => {
      await dailyGoal.setMinutesPerDay(value);
    },
    [dailyGoal],
  );

  /* -------- render -------- */

  return (
    <section className="space-y-4" data-testid="settings-page">
      {/* HERO */}
      <header className="surface-elevated relative overflow-hidden p-5">
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand-500 via-chat-500 to-speak-500" />
        <div className="flex items-center gap-3">
          <div className="icon-tile-brand h-12 w-12">
            <Sparkles className="h-6 w-6" />
          </div>
          <div className="leading-tight">
            <p className="label-eyebrow">Preferensi & Privasi</p>
            <h1 className="text-display text-2xl font-extrabold text-stone-900 dark:text-white">
              {t('settings.title')}
            </h1>
          </div>
        </div>
      </header>

      {/* Privacy */}
      <SectionCard
        icon={<ShieldCheck className="h-5 w-5" />}
        title={t('settings.sections.privacy')}
        accent="from-emerald-500/20 to-cyan-500/20"
      >
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium">{t('consent.title')}</p>
          {consent.granted ? (
            <button
              type="button"
              onClick={() => void consent.revoke()}
              className="btn-ghost !px-3 !py-1.5 text-xs"
              data-testid="settings-consent-revoke"
            >
              {t('consent.decline')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void consent.grant('v1')}
              className="btn-primary !px-3 !py-1.5 text-xs"
              data-testid="settings-consent-grant"
            >
              <Check className="h-3.5 w-3.5" />
              {t('consent.accept')}
            </button>
          )}
        </div>

        <label className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-white/40 bg-white/40 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
          <span className="font-medium">{t('settings.persistAudio.label')}</span>
          <input
            type="checkbox"
            checked={ui.persistAudio}
            onChange={(e) => void onSavePersistAudio(e.target.checked)}
            data-testid="settings-persist-audio"
            className="h-4 w-4 accent-brand-500"
          />
        </label>
        <p className="text-xs opacity-70">{t('settings.persistAudio.help')}</p>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void onExport()}
            className="btn-ghost"
            data-testid="settings-export"
            disabled={busy}
          >
            <Download className="h-4 w-4" />
            {t('settings.export.button')}
          </button>
          <button
            type="button"
            onClick={() => setWipeDialogOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-red-300/60 bg-red-50/80 px-4 py-2.5 text-sm font-medium text-red-700 backdrop-blur transition-all hover:bg-red-100 dark:border-red-700/40 dark:bg-red-900/30 dark:text-red-200 dark:hover:bg-red-900/50"
            data-testid="settings-wipe"
            disabled={busy}
          >
            <Trash2 className="h-4 w-4" />
            {t('settings.wipe.button')}
          </button>
        </div>
        {exportMessage ? (
          <p
            role="status"
            className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-100/80 px-3 py-1 text-xs font-medium text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"
            data-testid="settings-export-msg"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {exportMessage}
          </p>
        ) : null}
      </SectionCard>

      {/* Appearance */}
      <SectionCard
        icon={<Palette className="h-5 w-5" />}
        title={t('settings.sections.appearance')}
        accent="from-fuchsia-500/20 to-brand-500/20"
      >
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">{t('settings.theme.label')}:</span>
          <ToggleButton
            active={theme === 'light'}
            onClick={() => setTheme('light')}
            testid="settings-theme-light"
          >
            <Sun className="h-4 w-4" />
            {t('settings.theme.light')}
          </ToggleButton>
          <ToggleButton
            active={theme === 'dark'}
            onClick={() => setTheme('dark')}
            testid="settings-theme-dark"
          >
            <ShieldAlert className="h-4 w-4 rotate-180" />
            {t('settings.theme.dark')}
          </ToggleButton>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <Type className="h-4 w-4 opacity-60" />
          <span className="text-sm font-medium">{t('settings.fontScale.label')}:</span>
          <select
            value={fontScale}
            onChange={(e) => setFontScale(Number(e.target.value))}
            className="input-base !w-auto !py-1.5 text-sm"
            data-testid="settings-font-scale"
          >
            {FONT_SCALES.map((f) => (
              <option key={f} value={f}>
                {Math.round(f * 100)}%
              </option>
            ))}
          </select>
        </div>

        <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-xl border border-white/40 bg-white/40 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5">
          <input
            type="checkbox"
            checked={ui.bilingualTheory}
            onChange={(e) => void ui.setBilingualTheory(e.target.checked)}
            data-testid="settings-bilingual"
            className="h-4 w-4 accent-brand-500"
          />
          <span className="font-medium">{t('settings.bilingualTheory.label')}</span>
        </label>
      </SectionCard>

      {/* Language */}
      <SectionCard
        icon={<Globe className="h-5 w-5" />}
        title={t('settings.sections.language')}
        accent="from-blue-500/20 to-accent-500/20"
      >
        <div className="flex items-center gap-2">
          <Languages className="h-4 w-4 opacity-60" />
          <ToggleButton
            active={language === 'id'}
            onClick={() => setLanguage('id')}
            testid="settings-lang-id"
          >
            {t('settings.language.id')}
          </ToggleButton>
          <ToggleButton
            active={language === 'en'}
            onClick={() => setLanguage('en')}
            testid="settings-lang-en"
          >
            {t('settings.language.en')}
          </ToggleButton>
        </div>
      </SectionCard>

      {/* Providers */}
      <SectionCard
        icon={<Sparkles className="h-5 w-5" />}
        title={t('settings.sections.providers')}
        accent="from-amber-500/20 to-pink-500/20"
      >
        <a
          href="docs/provider-setup-guide.md"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-full bg-gradient-brand-soft px-3 py-1 text-xs font-medium text-brand-700 transition-all hover:scale-105 dark:text-brand-300"
          data-testid="settings-provider-guide-link"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          {t('settings.provider.guideLink')}
        </a>

        <div className="mt-4 space-y-4">
          <ProviderForm
            title={t('settings.provider.primaryLabel')}
            slot="primary"
            form={primaryForm}
            setForm={setPrimaryForm}
            alreadyConfigured={!!providers.llm.primary}
            status={providerStatus.primary ?? null}
            onSubmit={(ev) => void onSubmitProvider('primary', primaryForm, ev)}
            onRemove={() => void onRemoveProvider('primary')}
            busy={busy}
          />

          <ProviderForm
            title={t('settings.provider.secondaryLabel')}
            slot="secondary"
            form={secondaryForm}
            setForm={setSecondaryForm}
            alreadyConfigured={!!providers.llm.secondary}
            status={providerStatus.secondary ?? null}
            onSubmit={(ev) => void onSubmitProvider('secondary', secondaryForm, ev)}
            onRemove={() => void onRemoveProvider('secondary')}
            busy={busy}
          />
        </div>
      </SectionCard>

      {/* Conversation personality */}
      <SectionCard
        icon={<MessagesSquare className="h-5 w-5" />}
        title="Personality Tutor"
        accent="from-chat-500/20 to-brand-500/20"
      >
        <p className="mb-3 text-xs text-stone-600 dark:text-surface-300">
          Pilih gaya bicara tutor AI saat Conversation. Pilihan ini
          mempengaruhi tone reply tanpa mengubah kualitas evaluasi.
        </p>
        <PersonalityPicker
          current={ui.conversationPersonality ?? 'friendly'}
          onChange={(p) => void ui.setConversationPersonality(p)}
          variant="compact"
          testId="settings-personality-picker"
        />
      </SectionCard>

      {/* Daily goal */}
      <SectionCard
        icon={<Target className="h-5 w-5" />}
        title={t('settings.sections.dailyGoal')}
        accent="from-brand-500/20 to-fuchsia-500/20"
      >
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{t('settings.dailyGoal.minutes')}:</span>
          {DAILY_TARGETS.map((v) => (
            <ToggleButton
              key={v}
              active={dailyGoal.minutesPerDay === v}
              onClick={() => void onSaveTarget(v as DailyTarget)}
              testid={`settings-target-${v}`}
            >
              {v} min
            </ToggleButton>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{t('settings.dailyGoal.ratio')}:</span>
          <input
            type="number"
            min={0}
            max={100}
            step={5}
            value={ratioSpeaking}
            onChange={(e) => setRatioSpeaking(Number(e.target.value))}
            className="input-base !w-20 !py-1.5"
            data-testid="settings-ratio-speaking"
          />
          <span className="opacity-60">:</span>
          <input
            type="number"
            min={0}
            max={100}
            step={5}
            value={ratioWriting}
            onChange={(e) => setRatioWriting(Number(e.target.value))}
            className="input-base !w-20 !py-1.5"
            data-testid="settings-ratio-writing"
          />
          <button
            type="button"
            onClick={() => void onSaveRatio()}
            className="btn-primary !px-3 !py-1.5"
            data-testid="settings-ratio-save"
          >
            {t('settings.dailyGoal.save')}
          </button>
        </div>
        {ratioError ? (
          <p
            role="alert"
            className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-red-100/80 px-3 py-1 text-xs text-red-800 dark:bg-red-900/40 dark:text-red-200"
          >
            <AlertCircle className="h-3.5 w-3.5" />
            {ratioError}
          </p>
        ) : null}
      </SectionCard>

      {wipeDialogOpen ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
          data-testid="settings-wipe-dialog"
        >
          <div
            role="dialog"
            aria-modal="true"
            className="surface-elevated w-full max-w-md animate-fade-up p-6"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200">
                <Trash2 className="h-5 w-5" />
              </div>
              <h2 className="text-base font-bold">
                {t('settings.wipe.confirmTitle')}
              </h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {t('settings.wipe.confirmBody')}
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setWipeDialogOpen(false)}
                data-testid="settings-wipe-cancel"
              >
                {t('settings.wipe.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void onWipe()}
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-red-500/30 transition-all hover:-translate-y-0.5 hover:bg-red-700 disabled:opacity-60"
                data-testid="settings-wipe-confirm"
              >
                <Trash2 className="h-4 w-4" />
                {t('settings.wipe.confirm')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/* ----------------------------------------------------------------- */
/* Reusable section helpers                                           */
/* ----------------------------------------------------------------- */

function SectionCard({
  icon,
  title,
  // accent kept for backward-compat but no longer used (clean v2 design).
  children,
}: {
  icon: React.ReactNode;
  title: string;
  accent?: string;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <section className="surface p-5">
      <div className="mb-4 flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-400">
          {icon}
        </div>
        <h2 className="text-display text-sm font-extrabold uppercase tracking-wider text-stone-900 dark:text-white">
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}

function ToggleButton({
  active,
  onClick,
  testid,
  children,
}: {
  active: boolean;
  onClick: () => void;
  testid: string;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testid}
      className={[
        'inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-semibold transition-all',
        active
          ? 'bg-brand-600 text-white shadow-glow'
          : 'border border-surface-200 bg-white text-stone-700 hover:border-surface-300 hover:bg-surface-50 dark:border-surface-800 dark:bg-surface-900 dark:text-surface-100 dark:hover:bg-surface-800',
      ].join(' ')}
    >
      {children}
    </button>
  );
}

interface ProviderFormProps {
  title: string;
  slot: 'primary' | 'secondary';
  form: ProviderForm;
  setForm: (f: ProviderForm) => void;
  alreadyConfigured: boolean;
  status: string | null;
  onSubmit: (ev: FormEvent) => void;
  onRemove: () => void;
  busy: boolean;
}

function ProviderForm({
  title,
  slot,
  form,
  setForm,
  alreadyConfigured,
  status,
  onSubmit,
  onRemove,
  busy,
}: ProviderFormProps): JSX.Element {
  const { t } = useTranslation();
  return (
    <form onSubmit={onSubmit} className="space-y-2" data-testid={`settings-provider-${slot}`}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{title}</h3>
        {alreadyConfigured ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100/80 px-2 py-0.5 text-[10px] font-medium text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
            <CheckCircle2 className="h-3 w-3" />
            Aktif
          </span>
        ) : null}
      </div>
      <label className="block text-sm">
        <span className="text-xs font-medium opacity-70">{t('settings.provider.apiKey')}</span>
        <input
          type="password"
          value={form.apiKey}
          onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
          className="input-base mt-1"
          data-testid={`settings-provider-${slot}-apikey`}
        />
      </label>
      <label className="block text-sm">
        <span className="text-xs font-medium opacity-70">{t('settings.provider.baseUrl')}</span>
        <input
          type="text"
          value={form.baseUrl}
          onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
          className="input-base mt-1"
          data-testid={`settings-provider-${slot}-baseurl`}
        />
      </label>
      <label className="block text-sm">
        <span className="text-xs font-medium opacity-70">{t('settings.provider.model')}</span>
        <input
          type="text"
          value={form.model}
          onChange={(e) => setForm({ ...form, model: e.target.value })}
          className="input-base mt-1"
          data-testid={`settings-provider-${slot}-model`}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={busy}
          className="btn-primary !px-3 !py-1.5 text-xs"
          data-testid={`settings-provider-${slot}-save`}
        >
          <Check className="h-3.5 w-3.5" />
          {t('settings.provider.save')}
        </button>
        {alreadyConfigured ? (
          <button
            type="button"
            onClick={onRemove}
            disabled={busy}
            className="btn-ghost !px-3 !py-1.5 text-xs"
            data-testid={`settings-provider-${slot}-remove`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('settings.provider.remove')}
          </button>
        ) : null}
      </div>
      {status ? (
        <p
          role="status"
          className="mt-1 rounded-lg bg-white/40 px-2 py-1 text-xs dark:bg-white/5"
          data-testid={`settings-provider-${slot}-status`}
        >
          {status}
        </p>
      ) : null}
    </form>
  );
}

export default SettingsPage;
