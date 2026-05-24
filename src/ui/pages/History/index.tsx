/**
 * HistoryPage (task 19.2).
 *
 * Tampilkan riwayat Attempt menurun kronologis, paginasi 20 entri
 * (Req 9.3). Detail Attempt hanya dirender jika `canShowDetail` =
 * true (Req 9.4); sebaliknya tampilkan pesan tanpa render parsial
 * (Req 9.5). Empty state: pesan informasi (Req 9.8).
 */

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  History as HistoryIcon,
  Mic,
  X,
} from 'lucide-react';

import { EmptyState } from '@/ui/components/EmptyState';
import { MispronunciationBreakdown } from '@/ui/components/MispronunciationBreakdown';
import { TheoryModal } from '@/ui/components/TheoryModal';
import { useUIStore } from '@/core/stores/uiStore';
import { paginate, canShowDetail, DEFAULT_PAGE_SIZE } from '@/domain/history';
import { analyzeMispronunciation } from '@/domain/analytics/mispronunciation';
import * as attemptsRepo from '@/storage/repos/attemptsRepo';
import * as audioRepo from '@/storage/repos/audioRepo';
import * as exercisesRepo from '@/storage/repos/exercisesRepo';
import type { Attempt, Correction } from '@/domain/entities';
import type { ErrorCategory } from '@/domain/types';

export function HistoryPage(): JSX.Element {
  const { t } = useTranslation();
  const [history, setHistory] = useState<Attempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Attempt | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      // Load all attempts dari 1 tahun terakhir (kebijakan retensi 365 hari).
      const now = new Date();
      const from = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000).toISOString();
      const to = now.toISOString();
      const res = await attemptsRepo.listByDateRange(from, to, { order: 'desc' });
      if (cancelled) return;
      setHistory(res.ok ? res.value : []);
      setLoading(false);
    })().catch(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const pagination = useMemo(
    () => paginate(history, page, DEFAULT_PAGE_SIZE),
    [history, page],
  );

  function fmtDate(iso?: string): string {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return iso;
    }
  }

  return (
    <section className="space-y-4" data-testid="history-page">
      <header className="surface-elevated relative overflow-hidden p-5">
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand-500 to-chat-500" />
        <div className="flex items-center gap-3">
          <div className="icon-tile-brand">
            <HistoryIcon className="h-5 w-5" />
          </div>
          <div className="leading-tight">
            <p className="label-eyebrow">
              {pagination.total > 0
                ? `${pagination.total} entri`
                : 'Belum ada riwayat'}
            </p>
            <h1 className="text-display text-xl font-extrabold text-stone-900 dark:text-white sm:text-2xl">
              {t('history.title')}
            </h1>
          </div>
        </div>
      </header>

      {loading ? (
        <div className="surface h-24 animate-pulse" />
      ) : pagination.total === 0 ? (
        <EmptyState
          variant="history"
          title="Belum ada riwayat"
          description={t('history.empty')}
          action={
            <Link to="/" className="btn-primary" data-testid="history-empty-cta">
              Pilih latihan
              <ArrowRight className="h-4 w-4" />
            </Link>
          }
          testId="history-empty"
        />
      ) : (
        <>
          <ul className="space-y-2" role="list" data-testid="history-list">
            {pagination.items.map((a, i) => {
              const detailable = canShowDetail(a);
              return (
                <li
                  key={a.id}
                  className="animate-fade-up"
                  style={{ animationDelay: `${i * 40}ms` }}
                >
                  <button
                    type="button"
                    className="surface group w-full p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-elevated"
                    onClick={() => setSelected(a)}
                    data-testid={`history-item-${a.id}`}
                    data-detailable={detailable ? 'true' : 'false'}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-stone-900 dark:text-white">
                          {a.exerciseId}
                        </p>
                        <p className="mt-1 inline-flex items-center gap-1 text-xs text-stone-500 dark:text-surface-300">
                          <Clock className="h-3 w-3" />
                          {fmtDate(a.completedAt)}
                        </p>
                      </div>
                      {detailable ? (
                        <span className="badge-write">Detail</span>
                      ) : null}
                    </div>
                    {a.scores ? (
                      <div className="mt-3 flex flex-wrap gap-1">
                        {Object.entries(a.scores).map(([k, v]) => (
                          <span key={k} className="badge-brand">
                            {k}: {v}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>

          <nav className="surface flex items-center justify-between p-2 text-sm">
            <button
              type="button"
              className="btn-ghost"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              data-testid="history-prev"
            >
              <ChevronLeft className="h-4 w-4" />
              {t('history.previous')}
            </button>
            <span
              className="text-display font-bold text-stone-900 dark:text-white"
              data-testid="history-page-label"
            >
              {t('history.page', { page: pagination.page })} / {pagination.totalPages}
            </span>
            <button
              type="button"
              className="btn-ghost"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              data-testid="history-next"
            >
              {t('history.next')}
              <ChevronRight className="h-4 w-4" />
            </button>
          </nav>
        </>
      )}

      {selected ? (
        <DetailView attempt={selected} onClose={() => setSelected(null)} />
      ) : null}
    </section>
  );
}

const CORRECTION_CAT_LABEL: Record<ErrorCategory, string> = {
  tense: 'Tense',
  subject_verb_agreement: 'Subject-Verb',
  article: 'Artikel',
  preposition: 'Preposisi',
  word_choice: 'Pilihan Kata',
  spelling: 'Ejaan',
  punctuation: 'Tanda Baca',
  sentence_structure: 'Struktur Kalimat',
  coherence: 'Koherensi',
  register: 'Register',
};

function DetailView({
  attempt,
  onClose,
}: {
  attempt: Attempt;
  onClose: () => void;
}): JSX.Element {
  const { t } = useTranslation();
  const detailable = canShowDetail(attempt);
  const persistAudio = useUIStore((s) => s.persistAudio);
  const [theoryCategory, setTheoryCategory] = useState<ErrorCategory | null>(null);

  // Resolved lessonId untuk CTA "Lakukan latihan serupa".
  // `null` = unresolved/loading, string = lessonId, '' = not found.
  const [lessonId, setLessonId] = useState<string | null>(null);

  // Audio blob URL (object URL) untuk replay.
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  // Pre-compute breakdown jika ada perWordScores.
  const mispronunciationBreakdown = useMemo(() => {
    if (!attempt.perWordScores || attempt.perWordScores.length === 0) return null;
    return analyzeMispronunciation(attempt.perWordScores);
  }, [attempt.perWordScores]);

  // Group corrections by category for "summary" section.
  const correctionsByCategory = useMemo(() => {
    if (!attempt.corrections) return new Map<ErrorCategory, Correction[]>();
    const map = new Map<ErrorCategory, Correction[]>();
    for (const c of attempt.corrections) {
      const list = map.get(c.category) ?? [];
      list.push(c);
      map.set(c.category, list);
    }
    return map;
  }, [attempt.corrections]);

  // Determine if this is speaking or writing attempt.
  const isSpeaking = !!attempt.transcription || !!attempt.perWordScores;
  const isWriting = !!attempt.text || !!attempt.corrections;

  // Resolve lessonId dari Exercise pada mount/change.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const exRes = await exercisesRepo.getById(attempt.exerciseId);
      if (cancelled) return;
      if (exRes.ok && exRes.value) {
        setLessonId(exRes.value.lessonId);
      } else {
        setLessonId('');
      }
    })().catch(() => {
      if (!cancelled) setLessonId('');
    });
    return () => {
      cancelled = true;
    };
  }, [attempt.exerciseId]);

  // Load audio blob jika hasAudio + persistAudio aktif. Cleanup URL on unmount.
  useEffect(() => {
    if (!attempt.hasAudio || !persistAudio) {
      setAudioUrl(null);
      return;
    }
    let cancelled = false;
    let createdUrl: string | null = null;
    (async () => {
      const res = await audioRepo.get(attempt.id);
      if (cancelled) return;
      if (res.ok && res.value?.blob) {
        createdUrl = URL.createObjectURL(res.value.blob);
        setAudioUrl(createdUrl);
      }
    })().catch(() => {
      /* fail-soft */
    });
    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [attempt.id, attempt.hasAudio, persistAudio]);

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex items-center justify-center bg-stone-900/50 p-4 backdrop-blur-md"
        data-testid="history-detail-overlay"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          className="glass-overlay scroll-thin max-h-[92vh] w-full max-w-3xl animate-scale-in overflow-auto"
        >
          {/* Top section identity stripe */}
          <div
            className={[
              'h-1',
              isSpeaking
                ? 'bg-gradient-to-r from-speak-400 to-speak-600'
                : 'bg-gradient-to-r from-write-400 to-write-600',
            ].join(' ')}
          />
          <div className="p-5 sm:p-6">
            <header className="mb-5 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={isSpeaking ? 'icon-tile-speak' : 'icon-tile-write'}
                >
                  {isSpeaking ? (
                    <Mic className="h-5 w-5" />
                  ) : (
                    <FileText className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <p className="label-eyebrow">
                    {isSpeaking ? 'Speaking attempt' : 'Writing attempt'}
                  </p>
                  <h2 className="text-display text-lg font-extrabold text-stone-900 dark:text-white">
                    {attempt.exerciseId}
                  </h2>
                  {attempt.completedAt ? (
                    <p className="mt-0.5 text-xs text-stone-500 dark:text-surface-300">
                      {new Date(attempt.completedAt).toLocaleString('id-ID', {
                        dateStyle: 'long',
                        timeStyle: 'short',
                      })}
                    </p>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-surface-200 bg-white text-stone-600 hover:bg-surface-50 dark:border-surface-800 dark:bg-surface-900 dark:text-surface-300 dark:hover:bg-surface-800"
                data-testid="history-detail-close"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            {!detailable ? (
              <p
                className="surface p-4 text-sm text-stone-600 dark:text-surface-300"
                data-testid="history-detail-unavailable"
              >
                {t('history.detailUnavailable')}
              </p>
            ) : (
              <div className="space-y-4" data-testid="history-detail-content">
                {/* OVERALL SCORES */}
                {attempt.scores && Object.keys(attempt.scores).length > 0 ? (
                  <section className="surface p-4">
                    <p className="label-eyebrow mb-2">Skor</p>
                    <dl className="grid grid-cols-2 gap-2 text-sm">
                      {Object.entries(attempt.scores).map(([k, v]) => (
                        <div
                          key={k}
                          className="rounded-xl border border-surface-200 bg-white px-3 py-2 dark:border-surface-800 dark:bg-surface-900"
                        >
                          <dt className="label-eyebrow text-[10px]">{k}</dt>
                          <dd className="text-display mt-0.5 text-xl font-extrabold text-brand-700 dark:text-brand-400">
                            {v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                ) : null}

                {/* WRITING — text + corrections with theory link */}
                {isWriting ? (
                  <>
                    {attempt.text ? (
                      <section className="surface p-4">
                        <p className="label-eyebrow mb-2">Tulisan</p>
                        <p className="whitespace-pre-wrap rounded-xl border border-surface-200 bg-surface-50 p-3 text-sm leading-relaxed dark:border-surface-800 dark:bg-surface-900">
                          {attempt.text}
                        </p>
                      </section>
                    ) : null}

                    {attempt.corrections && attempt.corrections.length > 0 ? (
                      <section className="surface p-4">
                        <div className="mb-3 flex items-center justify-between">
                          <p className="label-eyebrow">
                            Koreksi ({attempt.corrections.length})
                          </p>
                          {correctionsByCategory.size > 1 ? (
                            <p className="text-[10px] text-stone-500 dark:text-surface-300">
                              {correctionsByCategory.size} kategori berbeda
                            </p>
                          ) : null}
                        </div>

                        {/* Kategori summary chips */}
                        <ul className="mb-4 flex flex-wrap gap-1.5" role="list">
                          {Array.from(correctionsByCategory.entries())
                            .sort(([, a], [, b]) => b.length - a.length)
                            .map(([cat, items]) => (
                              <li key={cat}>
                                <button
                                  type="button"
                                  className="badge-write hover:scale-105 cursor-pointer"
                                  onClick={() => setTheoryCategory(cat)}
                                  data-testid={`correction-cat-chip-${cat}`}
                                >
                                  {CORRECTION_CAT_LABEL[cat]} · {items.length}
                                  <BookOpen className="h-3 w-3" />
                                </button>
                              </li>
                            ))}
                        </ul>

                        {/* Per-correction list */}
                        <ul className="space-y-2" role="list">
                          {attempt.corrections.map((c, i) => (
                            <li
                              key={i}
                              className="rounded-xl border border-surface-200 bg-white p-3 dark:border-surface-800 dark:bg-surface-900"
                              data-testid={`correction-row-${i}`}
                            >
                              <div className="flex items-baseline gap-2">
                                <span className="line-through decoration-speak-500/70 decoration-2">
                                  {c.original}
                                </span>
                                <ArrowRight className="h-3 w-3 shrink-0 opacity-50" />
                                <span className="font-semibold text-write-700 dark:text-write-400">
                                  {c.suggestion}
                                </span>
                              </div>
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <span
                                  className={
                                    c.severity === 'major'
                                      ? 'badge bg-speak-100 text-speak-900 dark:bg-speak-950/60 dark:text-speak-300'
                                      : 'badge-neutral'
                                  }
                                >
                                  {c.severity === 'major' ? 'Berat' : 'Ringan'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setTheoryCategory(c.category)}
                                  className="badge-brand hover:scale-105 cursor-pointer"
                                  data-testid={`correction-theory-${i}`}
                                >
                                  <BookOpen className="h-3 w-3" />
                                  {CORRECTION_CAT_LABEL[c.category]}
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ) : (
                      <section className="surface-write p-4">
                        <p className="badge-write inline-flex">
                          ✓ Tidak ada error — kerja bagus!
                        </p>
                      </section>
                    )}
                  </>
                ) : null}

                {/* SPEAKING — transcript + mispronunciation breakdown */}
                {isSpeaking ? (
                  <>
                    {/* Audio replay (saat persistAudio=true & blob ada) */}
                    {audioUrl ? (
                      <section className="surface p-4" data-testid="history-audio-replay">
                        <p className="label-eyebrow mb-2">Rekaman audio</p>
                        <audio
                          controls
                          src={audioUrl}
                          className="w-full"
                          preload="metadata"
                        >
                          Browser ini tidak mendukung audio playback.
                        </audio>
                        <p className="mt-1.5 text-[11px] text-stone-500 dark:text-surface-300">
                          Dengarkan lagi rekaman untuk membandingkan dengan
                          pelafalan yang benar.
                        </p>
                      </section>
                    ) : null}

                    {attempt.transcription ? (
                      <section className="surface p-4">
                        <p className="label-eyebrow mb-2">Transkrip</p>
                        <p className="rounded-xl border border-surface-200 bg-surface-50 p-3 text-sm leading-relaxed dark:border-surface-800 dark:bg-surface-900">
                          {attempt.transcription}
                        </p>
                      </section>
                    ) : null}

                    {mispronunciationBreakdown ? (
                      <MispronunciationBreakdown
                        breakdown={mispronunciationBreakdown}
                        testId="history-mispronunciation"
                      />
                    ) : null}
                  </>
                ) : null}

                {/* CTA: Lakukan latihan serupa */}
                {lessonId ? (
                  <Link
                    to={
                      isSpeaking
                        ? `/exercise/speaking/${lessonId}`
                        : `/exercise/writing/${lessonId}`
                    }
                    className={[
                      'group flex items-center justify-between gap-3 rounded-2xl border p-4 transition-all hover:-translate-y-0.5 hover:shadow-elevated',
                      isSpeaking
                        ? 'border-speak-200 bg-speak-50 hover:border-speak-300 dark:border-speak-900 dark:bg-speak-950/40'
                        : 'border-write-200 bg-write-50 hover:border-write-300 dark:border-write-900 dark:bg-write-950/40',
                    ].join(' ')}
                    onClick={onClose}
                    data-testid="history-detail-redo"
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={
                          isSpeaking ? 'icon-tile-speak' : 'icon-tile-write'
                        }
                      >
                        <ArrowRight className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-stone-900 dark:text-white">
                          Lakukan latihan serupa
                        </p>
                        <p className="text-xs text-stone-600 dark:text-surface-300">
                          {isSpeaking
                            ? 'Rekam ulang dengan target teks yang sama'
                            : 'Tulis ulang dengan prompt yang sama'}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-stone-400 transition-transform group-hover:translate-x-1" />
                  </Link>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Theory modal — disertakan di sini supaya bisa di-trigger
          dari berbagai tempat dalam DetailView. */}
      <TheoryModal
        category={theoryCategory}
        onClose={() => setTheoryCategory(null)}
      />
    </>
  );
}

export default HistoryPage;
