/**
 * DashboardPage v2 — Bento grid + hero CEFR + section identity.
 *
 * Layout philosophy:
 *  - Hero bento (col-span 2): CEFR level besar (Inter Tight display) + cta.
 *  - 3 metric kecil di bawah (lessons / minutes / streak).
 *  - Skill radar (full width).
 *  - Insights list compact (left color stripe).
 *  - Today's lessons sebagai stacked cards dengan section color.
 */

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  BookOpen,
  Clock,
  Flame,
  Lightbulb,
  Mic,
  PenLine,
  TrendingUp,
} from 'lucide-react';

import { EmptyState } from '@/ui/components/EmptyState';
import { ErrorPatternAnalysis } from '@/ui/components/ErrorPatternAnalysis';
import { InsightCard } from '@/ui/components/InsightCard';
import { OnboardingTour } from '@/ui/components/OnboardingTour';
import { SkillRadar } from '@/ui/components/SkillRadar';
import { SkillTrendChart } from '@/ui/components/SkillTrendChart';
import { WeaknessAnalysis } from '@/ui/components/WeaknessAnalysis';
import { useDailyGoalStore } from '@/core/stores/dailyGoalStore';
import { useProfileStore } from '@/core/stores/profileStore';
import { useSRSStore } from '@/core/stores/srsStore';
import { useUIStore } from '@/core/stores/uiStore';
import { analyzeErrorPatterns } from '@/domain/analytics/errorPattern';
import { analyzeWeaknesses } from '@/domain/analytics/weakness';
import { aggregate as aggregateDashboard } from '@/domain/insight/dashboardAggregator';
import { generateInsights } from '@/domain/insight/generator';
import { rankDailyLessons } from '@/domain/curriculum/rankDailyLessons';
import * as attemptsRepo from '@/storage/repos/attemptsRepo';
import * as lessonsRepo from '@/storage/repos/lessonsRepo';
import * as profileRepo from '@/storage/repos/profileRepo';
import * as srsRepo from '@/storage/repos/srsRepo';
import type { SkillProfileHistoryRecord } from '@/storage/db';
import type {
  Attempt,
  InsightCard as InsightCardData,
  Lesson,
  SRSItem,
} from '@/domain/entities';
import type { Dimension } from '@/domain/types';
import { DIMENSIONS } from '@/domain/types';

interface DashboardData {
  metrics: ReturnType<typeof aggregateDashboard>;
  insights: InsightCardData[];
  lessons: Lesson[];
  /** Snapshot Skill_Profile 90 hari terakhir untuk trend chart. */
  profileHistory: SkillProfileHistoryRecord[];
  /** Attempts dalam 30 hari terakhir (untuk error pattern current period). */
  attemptsCurrent: Attempt[];
  /** Attempts 30 hari sebelumnya (untuk comparison error pattern). */
  attemptsPrevious: Attempt[];
}

export function DashboardPage(): JSX.Element {
  const { t } = useTranslation();
  const profile = useProfileStore((s) => s.profile);
  const goals = useProfileStore((s) => s.goals);
  const minutesPerDay = useDailyGoalStore((s) => s.minutesPerDay);
  const ratio = useDailyGoalStore((s) => s.ratio);
  const goalHydrated = useDailyGoalStore((s) => s.hydrated);
  const goalHydrate = useDailyGoalStore((s) => s.hydrate);
  const srsDue = useSRSStore((s) => s.dueToday);
  const loadDueCount = useSRSStore((s) => s.loadDueCount);
  const uiHydrated = useUIStore((s) => s.hydrated);
  const tourCompleted = useUIStore((s) => s.tourCompleted);
  const setTourCompleted = useUIStore((s) => s.setTourCompleted);
  const hydrateUI = useUIStore((s) => s.hydrate);

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  // Hydrate UI store agar `tourCompleted` ter-read dengan benar.
  useEffect(() => {
    if (!uiHydrated) void hydrateUI();
  }, [uiHydrated, hydrateUI]);

  // Tour muncul ketika profile sudah ada (post-onboarding), UI store hydrated,
  // dan tourCompleted = false.
  const showTour = uiHydrated && !tourCompleted && profile !== null;

  useEffect(() => {
    if (!goalHydrated) void goalHydrate();
  }, [goalHydrated, goalHydrate]);

  useEffect(() => {
    void loadDueCount(new Date());
  }, [loadDueCount]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const now = new Date();
      const day = 24 * 60 * 60 * 1000;

      // Periode untuk metric 7-day (existing aggregator).
      const from7d = new Date(now.getTime() - 7 * day).toISOString();
      const to = now.toISOString();

      // Periode untuk analytics 30 hari + previous 30 hari (comparison).
      const from30d = new Date(now.getTime() - 30 * day).toISOString();
      const from60d = new Date(now.getTime() - 60 * day).toISOString();

      // Periode 90 hari untuk profile history chart.
      const from90d = new Date(now.getTime() - 90 * day).toISOString();

      const [
        attempts7dRes,
        attempts30dRes,
        attemptsPrev30dRes,
        catalogRes,
        srsRes,
        historyRes,
      ] = await Promise.all([
        attemptsRepo.listByDateRange(from7d, to, { order: 'desc' }),
        attemptsRepo.listByDateRange(from30d, to, { order: 'desc' }),
        attemptsRepo.listByDateRange(from60d, from30d, { order: 'desc' }),
        lessonsRepo.getCatalog(),
        srsRepo.listAll(),
        profileRepo.listRange(from90d, to),
      ]);

      if (cancelled) return;
      const history7d: Attempt[] = attempts7dRes.ok ? attempts7dRes.value : [];
      const attemptsCurrent: Attempt[] = attempts30dRes.ok
        ? attempts30dRes.value
        : [];
      const attemptsPrevious: Attempt[] = attemptsPrev30dRes.ok
        ? attemptsPrev30dRes.value
        : [];
      const catalog: Lesson[] = catalogRes.ok ? catalogRes.value : [];
      const srsItems: SRSItem[] = srsRes.ok ? srsRes.value : [];
      const profileHistory: SkillProfileHistoryRecord[] = historyRes.ok
        ? historyRes.value
        : [];

      const metrics = aggregateDashboard(history7d, srsItems, now);
      const insights = profile
        ? generateInsights(history7d, profile, profile)
        : [];
      const lessons = profile
        ? rankDailyLessons(catalog, profile, goals, minutesPerDay, ratio, now)
        : [];

      setData({
        metrics,
        insights,
        lessons,
        profileHistory,
        attemptsCurrent,
        attemptsPrevious,
      });
      setLoading(false);
    })().catch(() => {
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [profile, goals, minutesPerDay, ratio]);

  const unverifiedDims = useMemo<Dimension[]>(() => {
    if (!profile) return [];
    return DIMENSIONS.filter((d) => (profile.evaluatedCount[d] ?? 0) < 5);
  }, [profile]);

  /* -------- analytics computations -------- */

  const weaknessResult = useMemo(() => {
    if (!profile) return null;
    return analyzeWeaknesses({
      profile,
      recentHistory: data?.profileHistory ?? [],
      now: new Date(),
    });
  }, [profile, data?.profileHistory]);

  const errorPatternResult = useMemo(() => {
    if (!data) return null;
    return analyzeErrorPatterns({
      current: data.attemptsCurrent,
      previous: data.attemptsPrevious,
    });
  }, [data]);

  // Hitung average score untuk progress %.
  const avgScore = useMemo<number>(() => {
    if (!profile) return 0;
    const values = DIMENSIONS.map((d) => profile.scores[d]);
    return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  }, [profile]);

  const greeting = useMemo<string>(() => {
    const h = new Date().getHours();
    if (h < 11) return 'Selamat pagi';
    if (h < 15) return 'Selamat siang';
    if (h < 18) return 'Selamat sore';
    return 'Selamat malam';
  }, []);

  return (
    <section className="space-y-4" data-testid="dashboard-page">
      <OnboardingTour
        open={showTour}
        onComplete={() => void setTourCompleted(true)}
        onSkip={() => void setTourCompleted(true)}
      />

      {/* HERO BENTO + CTA — side by side on desktop, stacked on mobile */}
      <div className="grid gap-3 sm:grid-cols-5">
        {/* Hero CEFR card */}
        <div className="surface-elevated bg-dot-pattern relative overflow-hidden p-6 sm:col-span-3 sm:p-8">
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand-500 via-chat-500 to-speak-500" />
          <p className="label-eyebrow">{greeting} 👋</p>
          <div className="mt-3 flex items-end gap-4">
            <div className="text-display text-display-xl text-stone-900 dark:text-white">
              {profile?.cefr ?? 'B1'}
            </div>
            <div className="mb-2 flex flex-col">
              <span className="text-sm font-semibold text-stone-700 dark:text-surface-100">
                {profile?.verified ? 'Level kamu' : 'Estimasi sementara'}
              </span>
              <span className="text-xs text-stone-500 dark:text-surface-300">
                {avgScore}/100 rata-rata
              </span>
            </div>
          </div>
          {/* Progress bar */}
          <div className="mt-5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-stone-600 dark:text-surface-300">
                Skor rata-rata
              </span>
              <span className="text-display font-bold text-stone-900 dark:text-white">
                {avgScore}%
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-100 dark:bg-surface-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-brand-500 to-chat-500 transition-all"
                style={{ width: `${avgScore}%` }}
              />
            </div>
          </div>
        </div>

        {/* CTA today's practice card */}
        <Link
          to="/conversation"
          className="surface bg-brand-600 text-white shadow-glow group relative overflow-hidden p-6 transition-all hover:-translate-y-0.5 sm:col-span-2"
          data-testid="dashboard-cta-conversation"
        >
          <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-white/10 blur-2xl" />
          <div className="relative flex h-full flex-col justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-100">
                Mulai sekarang
              </p>
              <h2 className="text-display mt-2 text-2xl leading-tight">
                Latihan
                <br />
                percakapan
              </h2>
              <p className="mt-2 text-sm text-brand-100">
                {minutesPerDay} menit setiap hari
              </p>
            </div>
            <div className="mt-6 inline-flex items-center gap-1 text-sm font-bold transition-transform group-hover:translate-x-1">
              Mulai
              <ArrowRight className="h-4 w-4" />
            </div>
          </div>
        </Link>
      </div>

      {/* METRICS — 3 compact cards */}
      <section className="grid grid-cols-3 gap-3" data-testid="dashboard-metrics">
        <MetricCard
          icon={<BookOpen className="h-4 w-4" />}
          label={t('dashboard.lessonCount', { count: data?.metrics.lessonCount7d ?? 0 })}
          testid="dashboard-metric-lessons"
          value={data?.metrics.lessonCount7d ?? 0}
          tone="brand"
        />
        <MetricCard
          icon={<Clock className="h-4 w-4" />}
          label={t('dashboard.totalMinutes', { minutes: data?.metrics.totalMinutes7d ?? 0 })}
          testid="dashboard-metric-minutes"
          value={data?.metrics.totalMinutes7d ?? 0}
          tone="chat"
        />
        <MetricCard
          icon={<Flame className="h-4 w-4" />}
          label={t('dashboard.dueCount', { count: srsDue ?? data?.metrics.dueCount ?? 0 })}
          testid="dashboard-metric-due"
          value={srsDue ?? data?.metrics.dueCount ?? 0}
          tone="streak"
        />
      </section>

      {/* RADAR */}
      {profile ? (
        <section className="surface p-5" data-testid="dashboard-radar">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-brand-600 dark:text-brand-400" />
              <h2 className="text-sm font-bold">Skill Radar</h2>
            </div>
            {!profile.verified ? (
              <span className="badge-neutral">Estimasi</span>
            ) : null}
          </div>
          <SkillRadar value={profile} unverifiedDims={unverifiedDims} />
        </section>
      ) : null}

      {/* SKILL TREND CHART — 30 hari per dimensi */}
      {data && data.profileHistory.length > 0 ? (
        <SkillTrendChart history={data.profileHistory} rangeDays={30} />
      ) : null}

      {/* WEAKNESS ANALYSIS — 3 dimensi terlemah + rekomendasi */}
      {weaknessResult ? <WeaknessAnalysis result={weaknessResult} /> : null}

      {/* ERROR PATTERN — pola kesalahan writing */}
      {errorPatternResult ? (
        <ErrorPatternAnalysis result={errorPatternResult} rangeDays={30} />
      ) : null}

      {/* INSIGHTS */}
      <section data-testid="dashboard-insights" className="space-y-2">
        <div className="flex items-center gap-2 px-1">
          <Lightbulb className="h-4 w-4 text-streak-600 dark:text-streak-400" />
          <h2 className="text-sm font-bold">{t('dashboard.insightsHeading')}</h2>
        </div>
        {loading ? (
          <div className="surface h-20 animate-pulse" />
        ) : data && data.insights.length > 0 ? (
          <ul className="space-y-2" role="list">
            {data.insights.map((c, i) => (
              <li
                key={i}
                className="animate-fade-up"
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <InsightCard card={c} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            variant="dashboard"
            title="Belum ada wawasan"
            description="Selesaikan latihan untuk mulai melihat tren progres dan rekomendasi belajarmu."
            testId="dashboard-empty"
          />
        )}
      </section>

      {/* DAILY LESSONS */}
      <section data-testid="dashboard-daily-lessons" className="space-y-2">
        <div className="flex items-center gap-2 px-1">
          <BookOpen className="h-4 w-4 text-brand-600 dark:text-brand-400" />
          <h2 className="text-sm font-bold">{t('dashboard.dailyLessons')}</h2>
        </div>
        {loading ? (
          <div className="surface h-20 animate-pulse" />
        ) : data && data.lessons.length > 0 ? (
          <ul className="space-y-2" role="list">
            {data.lessons.map((lesson, i) => (
              <li
                key={lesson.id}
                className="animate-fade-up"
                style={{ animationDelay: `${i * 50}ms` }}
              >
                <Link
                  to={
                    lesson.type === 'writing'
                      ? `/exercise/writing/${lesson.id}`
                      : `/exercise/speaking/${lesson.id}`
                  }
                  className="surface group flex items-center gap-3 p-3 transition-all hover:-translate-y-0.5 hover:shadow-elevated"
                  data-testid={`dashboard-lesson-${lesson.id}`}
                >
                  {/* Section color stripe */}
                  <div
                    className={[
                      'h-12 w-1 shrink-0 rounded-full',
                      lesson.type === 'writing'
                        ? 'bg-write-500'
                        : 'bg-speak-500',
                    ].join(' ')}
                  />
                  <div
                    className={
                      lesson.type === 'writing'
                        ? 'icon-tile-write'
                        : 'icon-tile-speak'
                    }
                  >
                    {lesson.type === 'writing' ? (
                      <PenLine className="h-5 w-5" />
                    ) : (
                      <Mic className="h-5 w-5" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-stone-900 dark:text-white">
                      {lesson.title.id}
                    </p>
                    <p className="truncate text-xs text-stone-500 dark:text-surface-300">
                      {lesson.description.id} · {lesson.estimatedMinutes} menit
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-stone-400 transition-transform group-hover:translate-x-1" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            variant="lessons"
            title="Belum ada rekomendasi"
            description="Tambahkan tujuan belajar di Pengaturan agar kami bisa memilihkan lesson yang sesuai."
            action={
              <Link
                to="/settings"
                className="btn-primary"
                data-testid="dashboard-no-lessons-cta"
              >
                Buka Pengaturan
                <ArrowRight className="h-4 w-4" />
              </Link>
            }
            testId="dashboard-no-lessons"
          />
        )}
      </section>
    </section>
  );
}

type Tone = 'brand' | 'chat' | 'streak' | 'speak' | 'write';

const TONE_CLASS: Record<
  Tone,
  { surface: string; icon: string; number: string }
> = {
  brand: {
    surface: 'surface-brand',
    icon: 'bg-brand-100 text-brand-700 dark:bg-brand-900/60 dark:text-brand-300',
    number: 'text-brand-700 dark:text-brand-300',
  },
  chat: {
    surface: 'surface-chat',
    icon: 'bg-chat-100 text-chat-700 dark:bg-chat-900/60 dark:text-chat-300',
    number: 'text-chat-700 dark:text-chat-300',
  },
  streak: {
    surface: 'surface-streak',
    icon: 'bg-streak-100 text-streak-700 dark:bg-streak-900/60 dark:text-streak-300',
    number: 'text-streak-700 dark:text-streak-300',
  },
  speak: {
    surface: 'surface-speak',
    icon: 'bg-speak-100 text-speak-700 dark:bg-speak-900/60 dark:text-speak-300',
    number: 'text-speak-700 dark:text-speak-300',
  },
  write: {
    surface: 'surface-write',
    icon: 'bg-write-100 text-write-700 dark:bg-write-900/60 dark:text-write-300',
    number: 'text-write-700 dark:text-write-300',
  },
};

function MetricCard({
  icon,
  label,
  value,
  testid,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  testid: string;
  tone: Tone;
}): JSX.Element {
  const cls = TONE_CLASS[tone];
  return (
    <div
      className={`${cls.surface} p-3 transition-transform hover:scale-[1.02]`}
      data-testid={testid}
    >
      <div
        className={`flex h-8 w-8 items-center justify-center rounded-lg ${cls.icon}`}
      >
        {icon}
      </div>
      <p className={`text-display mt-3 text-3xl font-extrabold ${cls.number}`}>
        {value}
      </p>
      <p className="mt-1 text-[10px] font-medium leading-tight text-stone-600 dark:text-surface-300">
        {label}
      </p>
    </div>
  );
}

export default DashboardPage;
