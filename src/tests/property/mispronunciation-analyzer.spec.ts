/**
 * Property tests: Mispronunciation analyzer
 * (`domain/analytics/mispronunciation`).
 *
 * Invariants yang diuji:
 *   1. **classifyScore**: konsisten dengan BAND_THRESHOLDS.
 *   2. **totalWords**: cocok jumlah input.
 *   3. **stats array**: selalu 4 entries (excellent/good/fair/poor).
 *   4. **stats counts sum = totalWords**.
 *   5. **stats percentages sum ≈ 100** ketika totalWords > 0.
 *   6. **poorCount**: cocok dengan count words < 60.
 *   7. **accuracyPercentage**: (non-poor / total) × 100.
 *   8. **averageScore**: rata-rata integer, bounded [0, 100].
 *   9. **poorWords**: subset bandedWords dengan band='poor'.
 *  10. **bandedWords.length = totalWords**.
 *  11. **Empty input**: defensive defaults.
 *  12. **Determinisme**.
 *  13. **No throw**.
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  analyzeMispronunciation,
  BAND_THRESHOLDS,
  classifyScore,
  type PronunciationBand,
} from '@/domain/analytics/mispronunciation';
import type { PerWordScore } from '@/domain/scoring';

import { CHEAP_NUM_RUNS, runProp } from './_arbitraries';

/** Generator perWordScore dengan score di range [0, 100]. */
function arbPerWordScore(): fc.Arbitrary<PerWordScore> {
  return fc
    .record({
      word: fc.string({ minLength: 1, maxLength: 12 }),
      score: fc.integer({ min: 0, max: 100 }),
    })
    .map<PerWordScore>((r) => ({
      word: r.word,
      score: r.score,
      mispronounced: r.score < 60,
    }));
}

function arbPerWordScores(maxLen = 30): fc.Arbitrary<PerWordScore[]> {
  return fc.array(arbPerWordScore(), { minLength: 0, maxLength: maxLen });
}

describe('classifyScore — pure helper', () => {
  it('konsisten dengan BAND_THRESHOLDS untuk score apa pun', () => {
    runProp(
      fc.property(fc.integer({ min: 0, max: 100 }), (score) => {
        const band = classifyScore(score);
        if (score >= BAND_THRESHOLDS.excellent.min) {
          expect(band).toBe('excellent');
        } else if (score >= BAND_THRESHOLDS.good.min) {
          expect(band).toBe('good');
        } else if (score >= BAND_THRESHOLDS.fair.min) {
          expect(band).toBe('fair');
        } else {
          expect(band).toBe('poor');
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });
});

describe('analyzeMispronunciation — invariants', () => {
  it('totalWords cocok input length', () => {
    runProp(
      fc.property(arbPerWordScores(), (words) => {
        const r = analyzeMispronunciation(words);
        expect(r.totalWords).toBe(words.length);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('stats selalu 4 entries dalam urutan canonical', () => {
    const expectedOrder: PronunciationBand[] = [
      'excellent',
      'good',
      'fair',
      'poor',
    ];
    runProp(
      fc.property(arbPerWordScores(), (words) => {
        const r = analyzeMispronunciation(words);
        expect(r.stats).toHaveLength(4);
        for (let i = 0; i < 4; i++) {
          expect(r.stats[i]!.band).toBe(expectedOrder[i]);
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('sum stats.count = totalWords', () => {
    runProp(
      fc.property(arbPerWordScores(), (words) => {
        const r = analyzeMispronunciation(words);
        const sum = r.stats.reduce((acc, s) => acc + s.count, 0);
        expect(sum).toBe(r.totalWords);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('sum stats.percentage ≈ 100 (toleransi ±0.5) ketika totalWords > 0', () => {
    runProp(
      fc.property(arbPerWordScores(), (words) => {
        const r = analyzeMispronunciation(words);
        if (r.totalWords === 0) {
          for (const s of r.stats) expect(s.percentage).toBe(0);
          return;
        }
        const sum = r.stats.reduce((acc, s) => acc + s.percentage, 0);
        expect(sum).toBeGreaterThan(99.5);
        expect(sum).toBeLessThan(100.5);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('poorCount = jumlah words dengan score < 60', () => {
    runProp(
      fc.property(arbPerWordScores(), (words) => {
        const r = analyzeMispronunciation(words);
        const expected = words.filter((w) => w.score < 60).length;
        expect(r.poorCount).toBe(expected);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('accuracyPercentage = (non-poor / total) × 100, bounded [0, 100]', () => {
    runProp(
      fc.property(arbPerWordScores(), (words) => {
        const r = analyzeMispronunciation(words);
        expect(r.accuracyPercentage).toBeGreaterThanOrEqual(0);
        expect(r.accuracyPercentage).toBeLessThanOrEqual(100);
        if (r.totalWords > 0) {
          const nonPoor = words.filter((w) => w.score >= 60).length;
          const expected = Math.round((nonPoor / r.totalWords) * 1000) / 10;
          expect(r.accuracyPercentage).toBe(expected);
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('averageScore integer dalam [0, 100]', () => {
    runProp(
      fc.property(arbPerWordScores(), (words) => {
        const r = analyzeMispronunciation(words);
        expect(Number.isInteger(r.averageScore)).toBe(true);
        expect(r.averageScore).toBeGreaterThanOrEqual(0);
        expect(r.averageScore).toBeLessThanOrEqual(100);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('poorWords adalah subset bandedWords dengan band="poor"', () => {
    runProp(
      fc.property(arbPerWordScores(), (words) => {
        const r = analyzeMispronunciation(words);
        for (const pw of r.poorWords) {
          expect(pw.band).toBe('poor');
          expect(r.bandedWords).toContainEqual(pw);
        }
        // Sebaliknya: setiap bandedWord poor ada di poorWords.
        const expectedPoor = r.bandedWords.filter((b) => b.band === 'poor');
        expect(r.poorWords).toEqual(expectedPoor);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('bandedWords.length = totalWords', () => {
    runProp(
      fc.property(arbPerWordScores(), (words) => {
        const r = analyzeMispronunciation(words);
        expect(r.bandedWords).toHaveLength(r.totalWords);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('empty input → semua defensive defaults', () => {
    const r = analyzeMispronunciation([]);
    expect(r.totalWords).toBe(0);
    expect(r.poorCount).toBe(0);
    expect(r.accuracyPercentage).toBe(0);
    expect(r.averageScore).toBe(0);
    expect(r.bandedWords).toEqual([]);
    expect(r.poorWords).toEqual([]);
    expect(r.stats).toHaveLength(4);
    for (const s of r.stats) {
      expect(s.count).toBe(0);
      expect(s.percentage).toBe(0);
    }
  });

  it('deterministik: panggilan kedua identik', () => {
    runProp(
      fc.property(arbPerWordScores(), (words) => {
        const a = analyzeMispronunciation(words);
        const b = analyzeMispronunciation(words);
        expect(a).toEqual(b);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('tidak melempar untuk input apa pun', () => {
    runProp(
      fc.property(arbPerWordScores(50), (words) => {
        expect(() => analyzeMispronunciation(words)).not.toThrow();
      }),
      CHEAP_NUM_RUNS,
    );
  });

  /* -------------------------------------------------------------- */
  /* Edge case tests — single word, uniform bands, order preserve   */
  /* -------------------------------------------------------------- */

  it('single word input → totalWords=1, satu band terisi 100%', () => {
    runProp(
      fc.property(arbPerWordScore(), (word) => {
        const r = analyzeMispronunciation([word]);
        expect(r.totalWords).toBe(1);
        const filled = r.stats.filter((s) => s.count > 0);
        expect(filled).toHaveLength(1);
        expect(filled[0]!.percentage).toBe(100);
        expect(filled[0]!.count).toBe(1);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('semua words score < 60 → akurasi 0%, semua di band poor', () => {
    runProp(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 59 }), { minLength: 1, maxLength: 20 }),
        (scores) => {
          const words = scores.map<PerWordScore>((s, i) => ({
            word: `w${i}`,
            score: s,
            mispronounced: true,
          }));
          const r = analyzeMispronunciation(words);
          expect(r.accuracyPercentage).toBe(0);
          expect(r.poorCount).toBe(words.length);
          // Hanya band 'poor' yang terisi.
          const poorStats = r.stats.find((s) => s.band === 'poor');
          expect(poorStats?.count).toBe(words.length);
          expect(poorStats?.percentage).toBe(100);
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('semua words score ≥ 85 → akurasi 100%, semua di band excellent', () => {
    runProp(
      fc.property(
        fc.array(fc.integer({ min: 85, max: 100 }), { minLength: 1, maxLength: 20 }),
        (scores) => {
          const words = scores.map<PerWordScore>((s, i) => ({
            word: `w${i}`,
            score: s,
            mispronounced: false,
          }));
          const r = analyzeMispronunciation(words);
          expect(r.accuracyPercentage).toBe(100);
          expect(r.poorCount).toBe(0);
          expect(r.poorWords).toEqual([]);
          const excStats = r.stats.find((s) => s.band === 'excellent');
          expect(excStats?.count).toBe(words.length);
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('bandedWords preserve order input (stable)', () => {
    runProp(
      fc.property(arbPerWordScores(15), (words) => {
        const r = analyzeMispronunciation(words);
        for (let i = 0; i < words.length; i++) {
          expect(r.bandedWords[i]!.word).toBe(words[i]!.word);
          expect(r.bandedWords[i]!.score).toBe(words[i]!.score);
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('averageScore = round(sum/n) untuk input non-empty', () => {
    runProp(
      fc.property(arbPerWordScores(20), (words) => {
        fc.pre(words.length > 0);
        const r = analyzeMispronunciation(words);
        const sum = words.reduce((acc, w) => acc + w.score, 0);
        const expected = Math.round(sum / words.length);
        expect(r.averageScore).toBe(expected);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('boundary: score=60 → band="fair" (bukan "poor")', () => {
    const r = analyzeMispronunciation([
      { word: 'w', score: 60, mispronounced: false },
    ]);
    expect(r.bandedWords[0]!.band).toBe('fair');
    expect(r.poorCount).toBe(0);
  });

  it('boundary: score=59 → band="poor"', () => {
    const r = analyzeMispronunciation([
      { word: 'w', score: 59, mispronounced: true },
    ]);
    expect(r.bandedWords[0]!.band).toBe('poor');
    expect(r.poorCount).toBe(1);
  });

  it('boundary: score=85 → band="excellent", score=84 → band="good"', () => {
    const r85 = analyzeMispronunciation([
      { word: 'w', score: 85, mispronounced: false },
    ]);
    expect(r85.bandedWords[0]!.band).toBe('excellent');
    const r84 = analyzeMispronunciation([
      { word: 'w', score: 84, mispronounced: false },
    ]);
    expect(r84.bandedWords[0]!.band).toBe('good');
  });
});
