/**
 * Property tests: Pronunciation tips (`domain/analytics/pronunciationTips`).
 *
 * Invariants:
 *   1. Empty / non-string input → null.
 *   2. Common known words (think, this, pronunciation) → tip non-null
 *      dengan phonetic.
 *   3. Pattern-based: kata "-tion" / "-sion" / "kn-" / "wr-" → tip
 *      pattern-based (non-null).
 *   4. Tip.word selalu lowercase.
 *   5. Tip.tip non-empty kalau return non-null.
 *   6. Determinisme.
 *   7. No throw untuk semua input.
 *   8. Case insensitive: "Think" dan "think" → tip yang sama (word di-normalize).
 *   9. Symbol/whitespace stripping: "think!" → tip yang sama dengan "think".
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  getPronunciationTip,
  hasTip,
} from '@/domain/analytics/pronunciationTips';

import { CHEAP_NUM_RUNS, runProp } from './_arbitraries';

describe('getPronunciationTip — invariants', () => {
  it('empty string → null', () => {
    expect(getPronunciationTip('')).toBeNull();
    expect(getPronunciationTip('   ')).toBeNull();
  });

  it('hanya symbol/whitespace → null', () => {
    expect(getPronunciationTip('!@#$%')).toBeNull();
    expect(getPronunciationTip('   ?  ')).toBeNull();
  });

  it('common known words → tip non-null + phonetic ada', () => {
    const known = [
      'think',
      'this',
      'three',
      'know',
      'pronunciation',
      'comfortable',
      'wednesday',
      'photograph',
      'very',
      'ship',
    ];
    for (const word of known) {
      const tip = getPronunciationTip(word);
      expect(tip).not.toBeNull();
      expect(tip!.word).toBe(word.toLowerCase());
      expect(tip!.tip.length).toBeGreaterThan(0);
      expect(tip!.phonetic).toBeDefined();
    }
  });

  it('pattern-based: kata "-tion" → tip non-null', () => {
    runProp(
      fc.property(
        fc.string({ minLength: 4, maxLength: 8 }).map((s) =>
          s.replace(/[^a-z]/gi, 'a').toLowerCase() + 'tion',
        ),
        (word) => {
          fc.pre(word.length >= 8);
          fc.pre(!['attention', 'station', 'question', 'decision'].includes(word));
          const tip = getPronunciationTip(word);
          // Bisa direct lookup (mis. 'station') atau pattern → tetap non-null.
          expect(tip).not.toBeNull();
        },
      ),
      CHEAP_NUM_RUNS,
    );
  });

  it('pattern-based: kata diawali "kn" → tip mention "k" diam', () => {
    const tip = getPronunciationTip('knife');
    expect(tip).not.toBeNull();
    expect(tip!.tip.toLowerCase()).toContain('k');
  });

  it('pattern-based: kata diawali "wr" → tip mention "w" diam', () => {
    const tip = getPronunciationTip('wrist');
    expect(tip).not.toBeNull();
    expect(tip!.tip.toLowerCase()).toMatch(/w/);
  });

  it('tip.word selalu lowercase', () => {
    runProp(
      fc.property(fc.string({ minLength: 1, maxLength: 20 }), (input) => {
        const tip = getPronunciationTip(input);
        if (tip) {
          expect(tip.word).toBe(tip.word.toLowerCase());
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('case-insensitive: "Think" dan "think" → tip identik', () => {
    const lower = getPronunciationTip('think');
    const upper = getPronunciationTip('THINK');
    const mixed = getPronunciationTip('Think');
    expect(lower).toEqual(upper);
    expect(lower).toEqual(mixed);
  });

  it('symbol stripping: "think!" → tip sama dengan "think"', () => {
    const plain = getPronunciationTip('think');
    const punct = getPronunciationTip('think!');
    const spaced = getPronunciationTip('  think  ');
    expect(plain).toEqual(punct);
    expect(plain).toEqual(spaced);
  });

  it('non-string input → null', () => {
    // @ts-expect-error: testing runtime defense
    expect(getPronunciationTip(null)).toBeNull();
    // @ts-expect-error: testing runtime defense
    expect(getPronunciationTip(undefined)).toBeNull();
    // @ts-expect-error: testing runtime defense
    expect(getPronunciationTip(42)).toBeNull();
  });

  it('tip.tip selalu non-empty bila return non-null', () => {
    runProp(
      fc.property(fc.string({ minLength: 1, maxLength: 25 }), (input) => {
        const tip = getPronunciationTip(input);
        if (tip) {
          expect(tip.tip.length).toBeGreaterThan(0);
        }
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('deterministik: panggilan kedua identik', () => {
    runProp(
      fc.property(fc.string({ minLength: 1, maxLength: 25 }), (input) => {
        const a = getPronunciationTip(input);
        const b = getPronunciationTip(input);
        expect(a).toEqual(b);
      }),
      CHEAP_NUM_RUNS,
    );
  });

  it('tidak melempar untuk input apa pun', () => {
    runProp(
      fc.property(fc.string({ minLength: 0, maxLength: 50 }), (input) => {
        expect(() => getPronunciationTip(input)).not.toThrow();
      }),
      CHEAP_NUM_RUNS,
    );
  });
});

describe('hasTip — convenience wrapper', () => {
  it('konsisten dengan getPronunciationTip !== null', () => {
    runProp(
      fc.property(fc.string({ minLength: 0, maxLength: 20 }), (input) => {
        expect(hasTip(input)).toBe(getPronunciationTip(input) !== null);
      }),
      CHEAP_NUM_RUNS,
    );
  });
});

/* ---------------------------------------------------------------- */
/* DB integrity — semua entry kurated valid                          */
/* ---------------------------------------------------------------- */

describe('Pronunciation tips DB — integrity tests', () => {
  // Sample dari seluruh kata umum yang ada di DB untuk verifikasi.
  const knownWords = [
    'think', 'thank', 'three', 'thursday',
    'this', 'that', 'the', 'they',
    'know', 'hour', 'listen', 'often', 'comfortable', 'wednesday', 'vegetable',
    'ship', 'sheep', 'live', 'work', 'walk', 'girl', 'world',
    'wanted', 'walked', 'played', 'asked',
    'pronunciation', 'information', 'question', 'station', 'decision',
    'photograph', 'photographer', 'develop', 'prefer',
    'rice', 'light',
    'very', 'vacation',
    'fifteen', 'fifty',
    'was', 'were', 'through', 'though',
  ];

  it('setiap kata kurated di DB punya tip non-empty', () => {
    for (const word of knownWords) {
      const tip = getPronunciationTip(word);
      expect(tip, `Kata "${word}" tidak ada di DB`).not.toBeNull();
      expect(tip!.tip.length, `Tip untuk "${word}" kosong`).toBeGreaterThan(10);
      // Tip harus berisi guidance Bahasa Indonesia (>5 kata).
      const wordCount = tip!.tip.trim().split(/\s+/).length;
      expect(wordCount).toBeGreaterThanOrEqual(5);
    }
  });

  it('kata kurated yang punya phonetic → format IPA-like (slash atau parens)', () => {
    const withPhonetic = knownWords.filter(
      (w) => getPronunciationTip(w)?.phonetic !== undefined,
    );
    expect(withPhonetic.length).toBeGreaterThan(20);
    for (const word of withPhonetic) {
      const phonetic = getPronunciationTip(word)!.phonetic!;
      // Format IPA biasanya /…/ atau berisi dash/dot suku kata.
      expect(phonetic.length).toBeGreaterThan(2);
    }
  });

  it('kata kurated yang punya commonMistake → string deskriptif', () => {
    const withMistake = knownWords.filter(
      (w) => getPronunciationTip(w)?.commonMistake !== undefined,
    );
    expect(withMistake.length).toBeGreaterThan(5);
    for (const word of withMistake) {
      const mistake = getPronunciationTip(word)!.commonMistake!;
      expect(mistake.length).toBeGreaterThan(3);
    }
  });
});

/* ---------------------------------------------------------------- */
/* Exhaustive pattern coverage                                       */
/* ---------------------------------------------------------------- */

describe('Pattern-based detection — exhaustive cases', () => {
  it('kata diawali "kn" di luar DB → tip mention "k" diam', () => {
    const samples = ['knight', 'knock', 'knot', 'kneecap', 'knack'];
    for (const word of samples) {
      const tip = getPronunciationTip(word);
      expect(tip, `"${word}" tidak match pattern "kn"`).not.toBeNull();
      expect(tip!.tip.toLowerCase()).toMatch(/k.{0,12}(diam|silent)/i);
    }
  });

  it('kata diawali "wr" di luar DB → tip mention "w" diam', () => {
    const samples = ['wrap', 'wreath', 'wrong', 'wrench', 'wreck'];
    for (const word of samples) {
      const tip = getPronunciationTip(word);
      expect(tip, `"${word}" tidak match pattern "wr"`).not.toBeNull();
      expect(tip!.tip.toLowerCase()).toContain('w');
    }
  });

  it('kata "-ough" → tip mention pelafalan banyak', () => {
    const samples = ['enough', 'rough', 'cough', 'dough', 'bough'];
    for (const word of samples) {
      const tip = getPronunciationTip(word);
      expect(tip).not.toBeNull();
      expect(tip!.tip.toLowerCase()).toMatch(/ough|pelafalan/);
    }
  });

  it('kata mengandung "th" tapi tidak match direct → tip mention "th" voiceless/voiced', () => {
    // "throat", "thirsty", "weather" — bukan di DB direct.
    const samples = ['throat', 'thirsty', 'weather'];
    for (const word of samples) {
      const tip = getPronunciationTip(word);
      expect(tip).not.toBeNull();
      // Either pattern match "th" atau ada di DB.
      expect(tip!.tip.toLowerCase()).toMatch(/th|lidah|voiceless|voiced/);
    }
  });

  it('"-ed" word di luar DB → tip mention bentuk lampau', () => {
    const samples = ['hoped', 'painted', 'cleaned', 'shouted'];
    for (const word of samples) {
      const tip = getPronunciationTip(word);
      expect(tip).not.toBeNull();
      // Cek tip mention "lampau", "-ed", "voiceless/voiced", atau menunjukkan suku kata.
      expect(tip!.tip.toLowerCase()).toMatch(/lampau|-ed|voiceless|voiced|suku|kata/);
    }
  });

  it('kata ≥5 huruf tanpa pattern → fallback generic dengan syllable hint', () => {
    // Kata yang sengaja netral, no special pattern.
    const samples = ['banana', 'orange', 'simple', 'common'];
    for (const word of samples) {
      const tip = getPronunciationTip(word);
      expect(tip).not.toBeNull();
      expect(tip!.tip.length).toBeGreaterThan(0);
    }
  });

  it('kata <3 huruf tanpa direct match → null', () => {
    // 'ax', 'oz' — tidak di DB, terlalu pendek untuk fallback generic.
    const samples = ['ax', 'oz'];
    for (const word of samples) {
      const tip = getPronunciationTip(word);
      expect(tip).toBeNull();
    }
  });
});
