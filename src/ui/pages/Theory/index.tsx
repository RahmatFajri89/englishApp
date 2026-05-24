/**
 * TheoryPage — perpustakaan referensi teori untuk 10 ErrorCategory.
 *
 * Tugas:
 *  - Tampilkan grid 10 kategori sebagai card berwarna section identity.
 *  - Klik kategori → buka modal dengan `<TheoryPanel>` (penjelasan +
 *    contoh dwibahasa).
 *  - Pakai `resolveTheoryFallback` (lokal, instant) sebagai content
 *    awal — bisa di-upgrade ke LLM live jika provider aktif.
 *  - Search input untuk filter kategori berdasarkan nama.
 *
 * Halaman ini stateless terhadap storage selain reading uiPrefs untuk
 * bilingualTheory toggle. Cache theory tetap di `theoryCacheRepo`
 * (di-update saat Learner tap dari Writing page).
 */

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  BookOpen,
  Library,
  Search,
  Sparkles,
  X,
} from 'lucide-react';

import { TheoryPanel } from '@/ui/components/TheoryPanel';
import { useUIStore } from '@/core/stores/uiStore';
import { resolveTheoryFallback } from '@/ai/llm/theoryFallbackResolver';
import { ERROR_CATEGORIES, type ErrorCategory } from '@/domain/types';
import type { TheoryExplanation } from '@/domain/entities';

/** Bahasa Indonesia label per ErrorCategory. */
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

/** Ringkasan satu baris per kategori (untuk grid card). */
const CAT_TAGLINE: Record<ErrorCategory, string> = {
  tense: 'Past, present, future, perfect — bentuk waktu kata kerja.',
  subject_verb_agreement: 'Subjek dan kata kerja harus cocok jumlahnya.',
  article: 'Kapan pakai a, an, atau the.',
  preposition: 'In, on, at, of, for — partikel yang sering keliru.',
  word_choice: 'Pilihan kata yang natural sesuai konteks.',
  spelling: 'Ejaan yang sering tertukar dalam Bahasa Inggris.',
  punctuation: 'Koma, titik, apostrof, dan tanda baca lain.',
  sentence_structure: 'Susunan kalimat yang clear dan natural.',
  coherence: 'Hubungkan ide antar kalimat dan paragraf.',
  register: 'Formal vs casual — sesuaikan dengan situasi.',
};

/** Section color tone per kategori — kelompokkan untuk visual. */
const CAT_TONE: Record<ErrorCategory, 'speak' | 'write' | 'chat' | 'brand' | 'streak'> = {
  // Grammar core → write (emerald)
  tense: 'write',
  subject_verb_agreement: 'write',
  article: 'write',
  preposition: 'write',
  // Vocab & lexical → chat (violet)
  word_choice: 'chat',
  register: 'chat',
  // Mechanics → brand (indigo)
  spelling: 'brand',
  punctuation: 'brand',
  // Structural → speak (rose, attention)
  sentence_structure: 'speak',
  coherence: 'speak',
};

const TONE_STYLES = {
  speak: {
    surface: 'surface-speak',
    badge: 'badge-speak',
    iconTile: 'icon-tile-speak',
  },
  write: {
    surface: 'surface-write',
    badge: 'badge-write',
    iconTile: 'icon-tile-write',
  },
  chat: {
    surface: 'surface-chat',
    badge: 'badge-chat',
    iconTile: 'icon-tile-chat',
  },
  brand: {
    surface: 'surface-brand',
    badge: 'badge-brand',
    iconTile: 'icon-tile-brand',
  },
  streak: {
    surface: 'surface-streak',
    badge: 'badge-streak',
    iconTile: 'icon-tile-streak',
  },
} as const;

export function TheoryPage(): JSX.Element {
  const { t: _t } = useTranslation();
  const bilingualTheory = useUIStore((s) => s.bilingualTheory);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<ErrorCategory | null>(null);

  const filtered = useMemo<ErrorCategory[]>(() => {
    const q = query.trim().toLowerCase();
    if (q.length === 0) return [...ERROR_CATEGORIES];
    return ERROR_CATEGORIES.filter(
      (cat) =>
        CAT_LABEL[cat].toLowerCase().includes(q) ||
        CAT_TAGLINE[cat].toLowerCase().includes(q) ||
        cat.includes(q),
    );
  }, [query]);

  const selectedExplanation = useMemo<TheoryExplanation | null>(() => {
    if (!selected) return null;
    return resolveTheoryFallback(selected);
  }, [selected]);

  return (
    <section className="space-y-4" data-testid="theory-page">
      {/* HERO */}
      <header className="surface-elevated relative overflow-hidden p-5">
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand-500 via-chat-500 to-write-500" />
        <div className="flex items-center gap-3">
          <div className="icon-tile-brand h-12 w-12">
            <Library className="h-6 w-6" />
          </div>
          <div className="leading-tight">
            <p className="label-eyebrow">Perpustakaan Teori</p>
            <h1 className="text-display text-2xl font-extrabold text-stone-900 dark:text-white">
              Pelajari pola grammar
            </h1>
          </div>
        </div>
        <p className="mt-4 text-sm text-stone-600 dark:text-surface-300">
          Referensi 10 kategori error paling umum dalam Bahasa Inggris.
          Pelajari satu per satu, atau fokus pada kategori yang sering
          muncul di hasil writing-mu.
        </p>
      </header>

      {/* SEARCH */}
      <div className="surface flex items-center gap-2 p-3">
        <Search className="ml-1 h-4 w-4 text-stone-400" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari kategori (mis. tense, articles)..."
          className="flex-1 bg-transparent text-sm outline-none placeholder:text-stone-400"
          data-testid="theory-search"
        />
        {query.length > 0 ? (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="rounded-lg p-1 text-stone-400 hover:bg-surface-100 hover:text-stone-600 dark:hover:bg-surface-800"
            aria-label="Bersihkan pencarian"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {/* GRID */}
      <ul
        className="grid gap-3 sm:grid-cols-2"
        role="list"
        data-testid="theory-grid"
      >
        {filtered.length === 0 ? (
          <li className="surface col-span-full p-8 text-center text-sm text-stone-500">
            Tidak ada kategori yang cocok dengan "{query}".
          </li>
        ) : (
          filtered.map((cat) => {
            const styles = TONE_STYLES[CAT_TONE[cat]];
            return (
              <li key={cat}>
                <button
                  type="button"
                  className={`${styles.surface} group flex w-full items-start gap-3 p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-elevated`}
                  onClick={() => setSelected(cat)}
                  data-testid={`theory-card-${cat}`}
                >
                  <div className={`${styles.iconTile} h-10 w-10 shrink-0`}>
                    <BookOpen className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-display text-base font-extrabold text-stone-900 dark:text-white">
                      {CAT_LABEL[cat]}
                    </p>
                    <p className="mt-1 text-xs text-stone-600 dark:text-surface-300">
                      {CAT_TAGLINE[cat]}
                    </p>
                  </div>
                </button>
              </li>
            );
          })
        )}
      </ul>

      {/* DETAIL MODAL */}
      {selected && selectedExplanation ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-stone-900/50 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          data-testid="theory-modal"
        >
          <div className="glass-overlay scroll-thin max-h-[92vh] w-full max-w-2xl animate-scale-in overflow-auto">
            {/* Top stripe */}
            <div className="h-1 bg-gradient-to-r from-brand-500 via-chat-500 to-write-500" />
            <div className="p-5 sm:p-6">
              {/* Header */}
              <div className="mb-4 flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`${TONE_STYLES[CAT_TONE[selected]].iconTile} h-11 w-11`}
                  >
                    <BookOpen className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="label-eyebrow">Teori</p>
                    <h2 className="text-display text-lg font-extrabold text-stone-900 dark:text-white">
                      {CAT_LABEL[selected]}
                    </h2>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-surface-200 bg-white text-stone-600 hover:bg-surface-50 dark:border-surface-800 dark:bg-surface-900 dark:text-surface-300 dark:hover:bg-surface-800"
                  aria-label="Tutup"
                  data-testid="theory-modal-close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Theory content */}
              <TheoryPanel
                explanation={selectedExplanation}
                mode={bilingualTheory ? 'bilingual' : 'single'}
              />

              {/* Bottom action */}
              <div className="mt-5 flex items-center justify-between gap-2 border-t border-surface-200 pt-4 dark:border-surface-800">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setSelected(null)}
                >
                  <ArrowLeft className="h-4 w-4" />
                  Kembali ke daftar
                </button>
                <span className="inline-flex items-center gap-1 text-xs text-stone-500 dark:text-surface-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  Sumber: template offline
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default TheoryPage;
