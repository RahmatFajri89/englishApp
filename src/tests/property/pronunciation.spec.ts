/**
 * Property 5 — Pronunciation `alignAndScore` invariants.
 *
 * Validates: Requirements 2.4, 2.5
 *
 * Sumber kebenaran (design.md > Property 5):
 *
 *   For any teks target non-kosong dan barisan token hipotesis ASR
 *   `WordToken[]`, fungsi `alignAndScore(target, hypothesis)` SHALL
 *   menghasilkan output yang memenuhi:
 *     • `overall` ∈ [0, 100]
 *     • setiap entri `perWord[i].score` ∈ [0, 100]
 *     • `perWord[i].mispronounced === (perWord[i].score < 60)`
 *     • banyak entri `perWord` sama dengan banyak token target setelah
 *       tokenisasi.
 *
 * Selain empat invariants utama di atas, file ini juga menegaskan
 * sub-invariants yang konsekuensial dari formula skor di task 5.1
 * (lihat `src/domain/scoring/alignAndScore.ts`):
 *
 *   score(target, hyp) = round((1 - normLev) * 70 + asrConfidence * 30)
 *
 *   - Target kosong / whitespace-only → `perWord = []`, `overall = 0`.
 *   - Match sempurna dengan `asrConfidence = 1` → setiap score = 100,
 *     overall = 100.
 *   - Match sempurna dengan `asrConfidence = 0` → setiap score = 70
 *     (1 * 70 + 0 * 30 = 70).
 *   - Deletion penuh (hypothesis = []) → setiap score = 0, overall = 0.
 *
 * Juga memvalidasi `normalizedLevenshtein` (helper inti formula skor):
 *   - Output ∈ [0, 1] untuk pasangan string apapun.
 *   - Identity: `normalizedLevenshtein(s, s) === 0` (termasuk `s = ''`).
 *
 * Pendekatan generator: untuk properti yang membutuhkan target = ekspresi
 * dari sequence token tertentu (Property 5–7 di task brief), kami
 * membentuk `target` dengan menggabungkan `text` dari `WordToken[]` dengan
 * spasi. Karena `arbWordToken().text` dijamin lowercase ASCII non-empty
 * dan tokenizer melakukan lowercase + strip punctuation + split whitespace,
 * `tokenize(target)` akan mengembalikan sequence token yang persis sama.
 */

import fc from 'fast-check';
import { describe, expect, test } from 'vitest';

import {
  alignAndScore,
  normalizedLevenshtein,
  tokenize,
  type WordToken,
} from '@/domain/scoring';

import { arbWordToken, runProp } from './_arbitraries';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** True iff `n` adalah integer terbatas. */
function isInteger(n: number): boolean {
  return Number.isInteger(n) && Number.isFinite(n);
}

/** Arbitrary untuk array WordToken non-empty (≥1) untuk skenario "match". */
const arbNonEmptyTokenList = fc.array(arbWordToken(), {
  minLength: 1,
  maxLength: 12,
});

/** Arbitrary untuk array WordToken termasuk yang kosong (perilaku umum). */
const arbAnyTokenList = fc.array(arbWordToken(), {
  minLength: 0,
  maxLength: 12,
});

/** Bangun target string dari token ASR dengan menggabungkan teksnya
 * dengan spasi. Karena `arbWordToken().text` lowercase ASCII bersih,
 * `tokenize(target)` akan mengembalikan urutan teks yang sama persis. */
function joinTokensAsTarget(tokens: ReadonlyArray<WordToken>): string {
  return tokens.map((t) => t.text).join(' ');
}

/* ------------------------------------------------------------------ */
/* Property 5 — invariants utama                                      */
/* ------------------------------------------------------------------ */

describe('Property 5: Pronunciation alignAndScore invariants', () => {
  test('perWord length matches target tokens (non-empty target)', () => {
    runProp(
      fc.property(
        fc.string({ minLength: 1, maxLength: 50 }),
        arbAnyTokenList,
        (target, hyp) => {
          const result = alignAndScore(target, hyp);
          expect(result.perWord.length).toBe(tokenize(target).length);
        },
      ),
    );
  });

  test('per-word scores are integers in [0,100] and mispronounced ⇔ score < 60', () => {
    runProp(
      fc.property(
        fc.string({ minLength: 1, maxLength: 50 }),
        arbAnyTokenList,
        (target, hyp) => {
          const { perWord } = alignAndScore(target, hyp);
          for (const w of perWord) {
            expect(isInteger(w.score)).toBe(true);
            expect(w.score).toBeGreaterThanOrEqual(0);
            expect(w.score).toBeLessThanOrEqual(100);
            expect(w.mispronounced).toBe(w.score < 60);
          }
        },
      ),
    );
  });

  test('overall is an integer in [0,100]', () => {
    runProp(
      fc.property(
        fc.string({ minLength: 1, maxLength: 50 }),
        arbAnyTokenList,
        (target, hyp) => {
          const { overall } = alignAndScore(target, hyp);
          expect(isInteger(overall)).toBe(true);
          expect(overall).toBeGreaterThanOrEqual(0);
          expect(overall).toBeLessThanOrEqual(100);
        },
      ),
    );
  });
});

/* ------------------------------------------------------------------ */
/* Empty / whitespace target                                          */
/* ------------------------------------------------------------------ */

describe('alignAndScore: empty or whitespace-only target', () => {
  test('empty target → perWord empty and overall = 0', () => {
    runProp(
      fc.property(arbAnyTokenList, (hyp) => {
        const result = alignAndScore('', hyp);
        expect(result.perWord).toHaveLength(0);
        expect(result.overall).toBe(0);
      }),
    );
  });

  test('whitespace-only target → perWord empty and overall = 0', () => {
    // Generate strings yang setelah tokenize menghasilkan 0 token: kombinasi
    // spasi, tab, newline, dan punctuation murni (semua di-strip oleh
    // tokenizer, tidak meninggalkan huruf/digit).
    const arbWhitespaceOrPunct = fc
      .stringOf(fc.constantFrom(' ', '\t', '\n', '.', ',', '!', '?', ';', ':'), {
        minLength: 1,
        maxLength: 20,
      })
      .filter((s) => tokenize(s).length === 0);

    runProp(
      fc.property(arbWhitespaceOrPunct, arbAnyTokenList, (target, hyp) => {
        const result = alignAndScore(target, hyp);
        expect(result.perWord).toHaveLength(0);
        expect(result.overall).toBe(0);
      }),
    );
  });
});

/* ------------------------------------------------------------------ */
/* Perfect match dengan asrConfidence = 1 → semua score 100           */
/* ------------------------------------------------------------------ */

describe('alignAndScore: perfect match scenarios', () => {
  test('matching tokens with asrConfidence=1 → every score is 100, overall = 100', () => {
    runProp(
      fc.property(arbNonEmptyTokenList, (rawTokens) => {
        const hyp: WordToken[] = rawTokens.map((t) => ({
          text: t.text,
          asrConfidence: 1,
        }));
        const target = joinTokensAsTarget(hyp);
        const { overall, perWord } = alignAndScore(target, hyp);

        // Sanity: jumlah token target = jumlah hyp.
        expect(perWord).toHaveLength(hyp.length);
        for (const w of perWord) {
          expect(w.score).toBe(100);
          expect(w.mispronounced).toBe(false);
        }
        expect(overall).toBe(100);
      }),
    );
  });

  test('matching tokens with asrConfidence=0 → every score is 70 (1*70 + 0*30)', () => {
    runProp(
      fc.property(arbNonEmptyTokenList, (rawTokens) => {
        const hyp: WordToken[] = rawTokens.map((t) => ({
          text: t.text,
          asrConfidence: 0,
        }));
        const target = joinTokensAsTarget(hyp);
        const { overall, perWord } = alignAndScore(target, hyp);

        expect(perWord).toHaveLength(hyp.length);
        for (const w of perWord) {
          expect(w.score).toBe(70);
          expect(w.mispronounced).toBe(false);
        }
        expect(overall).toBe(70);
      }),
    );
  });
});

/* ------------------------------------------------------------------ */
/* Deletion penuh: target ada, hypothesis kosong                      */
/* ------------------------------------------------------------------ */

describe('alignAndScore: empty hypothesis (full deletion)', () => {
  test('target tokens with hyp=[] → every score is 0, overall = 0', () => {
    runProp(
      fc.property(arbNonEmptyTokenList, (rawTokens) => {
        const target = joinTokensAsTarget(rawTokens);
        // Skip kasus target tidak menghasilkan token (seharusnya tidak,
        // karena arbWordToken text non-empty lowercase ASCII).
        fc.pre(tokenize(target).length > 0);

        const { overall, perWord } = alignAndScore(target, []);

        expect(perWord).toHaveLength(tokenize(target).length);
        for (const w of perWord) {
          expect(w.score).toBe(0);
          expect(w.mispronounced).toBe(true);
        }
        expect(overall).toBe(0);
      }),
    );
  });
});

/* ------------------------------------------------------------------ */
/* normalizedLevenshtein                                               */
/* ------------------------------------------------------------------ */

describe('normalizedLevenshtein: bounds and identity', () => {
  test('output is in [0, 1] for any pair of strings', () => {
    runProp(
      fc.property(fc.string(), fc.string(), (a, b) => {
        const v = normalizedLevenshtein(a, b);
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }),
    );
  });

  test('identity: normalizedLevenshtein(s, s) === 0 for any s', () => {
    runProp(
      fc.property(fc.string(), (s) => {
        expect(normalizedLevenshtein(s, s)).toBe(0);
      }),
    );
  });

  test("identity edge case: normalizedLevenshtein('', '') === 0", () => {
    expect(normalizedLevenshtein('', '')).toBe(0);
  });
});
