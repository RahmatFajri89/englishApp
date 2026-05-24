/**
 * Pronunciation tips database — phonetic hints untuk kata umum yang
 * sulit bagi penutur Indonesia.
 *
 * Pure domain function: tidak ada DOM, fetch, IndexedDB, atau Date.now.
 *
 * Strategi:
 *  1. **Direct lookup**: kalau kata persis ada di database, return tip
 *     spesifik (phonetic + common mistake).
 *  2. **Pattern detection**: kalau tidak ada di DB, deteksi pola umum
 *     (mis. ends with "-tion", contains "th", silent letters) dan
 *     return tip berdasarkan pola.
 *  3. **Fallback generic tip**: kalau tidak match pola apa pun, kasih
 *     saran umum untuk drill kata pendek.
 *
 * Dipakai di Speaking page untuk per-word mispronunciation hint.
 */

export interface PronunciationTip {
  /** Word target (lowercase, normalized). */
  word: string;
  /** Phonetic guidance dalam Bahasa Indonesia. */
  tip: string;
  /** Optional: IPA-like notation atau syllable breakdown. */
  phonetic?: string;
  /** Optional: kesalahan umum penutur Indonesia. */
  commonMistake?: string;
}

/* ---------------------------------------------------------------- */
/* Direct lookup database — kata umum dengan tips spesifik           */
/* ---------------------------------------------------------------- */

/**
 * Database 60+ kata yang umum sulit. Fokus pada:
 *  - "th" sounds (think, this, them, three)
 *  - Silent letters (know, hour, listen, comfortable)
 *  - Vowel pairs sulit (work vs walk, sheep vs ship)
 *  - Word stress (photograph vs photographer)
 *  - "-ed" past tense pronunciation (walked /t/, played /d/, wanted /id/)
 *  - "-tion", "-sion" endings
 */
const TIPS: Record<string, Omit<PronunciationTip, 'word'>> = {
  // "th" — voiceless (think family)
  think: {
    tip: 'Lidah keluar sedikit di antara gigi, hembuskan udara — bukan "tink" atau "sink".',
    phonetic: '/θɪŋk/',
    commonMistake: '"tink" atau "sink"',
  },
  thank: {
    tip: 'Mulai dengan suara "th" voiceless — lidah di antara gigi, tanpa getaran.',
    phonetic: '/θæŋk/',
    commonMistake: '"tank" atau "sank"',
  },
  three: {
    tip: 'Suara "th" voiceless — lidah keluar, hembuskan. Bukan "tree" atau "free".',
    phonetic: '/θriː/',
    commonMistake: '"tree" atau "free"',
  },
  thursday: {
    tip: '"th" di awal — lidah di antara gigi. Diikuti "ers-day" (bukan "thurs-day").',
    phonetic: '/ˈθɜːzdeɪ/',
  },
  // "th" — voiced (this family)
  this: {
    tip: '"th" voiced — lidah keluar dengan suara getar (seperti "dz" halus), bukan "dis".',
    phonetic: '/ðɪs/',
    commonMistake: '"dis" atau "this" tanpa "th"',
  },
  that: {
    tip: '"th" voiced di awal — lidah keluar, suara bergetar.',
    phonetic: '/ðæt/',
    commonMistake: '"dat"',
  },
  the: {
    tip: 'Sebelum vokal → "thee" /ðiː/; sebelum konsonan → "thuh" /ðə/.',
    phonetic: '/ðə/ atau /ðiː/',
  },
  they: {
    tip: '"th" voiced + "ey" panjang — bukan "dey".',
    phonetic: '/ðeɪ/',
    commonMistake: '"dey"',
  },

  // Silent letters
  know: {
    tip: 'Huruf "k" diam — diucapkan "no". Sama untuk: knee, knock, knife.',
    phonetic: '/noʊ/',
    commonMistake: 'mengucapkan "k-now"',
  },
  hour: {
    tip: 'Huruf "h" diam — diucapkan "our" /aʊər/. Sama: honest, honor.',
    phonetic: '/aʊər/',
    commonMistake: 'mengucapkan "h" di awal',
  },
  listen: {
    tip: 'Huruf "t" diam — diucapkan "LIS-en".',
    phonetic: '/ˈlɪsən/',
    commonMistake: 'mengucapkan "lis-TEN"',
  },
  often: {
    tip: '"t" boleh diam atau diucapkan halus. Lebih natural: "OF-en".',
    phonetic: '/ˈɒf(t)ən/',
  },
  comfortable: {
    tip: 'Diucapkan "KUMF-ter-bul" (3 suku kata, bukan 4). Skip suku kata "or".',
    phonetic: '/ˈkʌmftəbəl/',
    commonMistake: 'mengucapkan semua huruf "com-for-ta-ble"',
  },
  wednesday: {
    tip: 'Diucapkan "WENZ-day" — "d" pertama diam.',
    phonetic: '/ˈwɛnzdeɪ/',
    commonMistake: '"wed-nes-day"',
  },
  vegetable: {
    tip: 'Diucapkan "VEJ-ter-bul" (3 suku kata).',
    phonetic: '/ˈvɛdʒtəbəl/',
  },

  // Vowel pairs sulit
  ship: {
    tip: 'Vokal "i" pendek dan rileks — bukan "sheep" yang panjang.',
    phonetic: '/ʃɪp/',
    commonMistake: 'mengucapkan seperti "sheep"',
  },
  sheep: {
    tip: 'Vokal "ee" panjang dan tegang — bukan "ship".',
    phonetic: '/ʃiːp/',
    commonMistake: 'mengucapkan seperti "ship"',
  },
  live: {
    tip: 'Sebagai verb (hidup): vokal pendek /lɪv/. Sebagai adj (langsung): /laɪv/.',
    phonetic: '/lɪv/ atau /laɪv/',
  },
  work: {
    tip: 'Vokal "or" — bibir bulat, lidah ke belakang. Bukan "walk".',
    phonetic: '/wɜːrk/',
    commonMistake: 'tertukar dengan "walk"',
  },
  walk: {
    tip: 'Vokal "a" panjang seperti "aaa", "l" hampir diam → "wawk".',
    phonetic: '/wɔːk/',
  },
  girl: {
    tip: 'Vokal "ir" — bibir agak bulat, lidah retroflex. Bukan "gerl" datar.',
    phonetic: '/ɡɜːrl/',
  },
  world: {
    tip: '"wor" → bibir bulat, "r" + "l" akhir bergulung pelan.',
    phonetic: '/wɜːrld/',
  },

  // "-ed" past tense
  wanted: {
    tip: '-ed = "id" karena ending "t". Diucapkan "WAN-tid".',
    phonetic: '/ˈwɒntɪd/',
  },
  walked: {
    tip: '-ed = "t" (voiceless) karena "k" voiceless. Diucapkan "WAWKT".',
    phonetic: '/wɔːkt/',
    commonMistake: 'mengucapkan "walk-ed"',
  },
  played: {
    tip: '-ed = "d" karena ending vokal/voiced. Diucapkan "PLEYD".',
    phonetic: '/pleɪd/',
  },
  asked: {
    tip: '-ed = "t" voiceless → "ASKT". "k" + "t" cluster cepat.',
    phonetic: '/æskt/',
  },

  // "-tion", "-sion"
  pronunciation: {
    tip: 'Tekankan suku kata ke-4: pro-nun-ci-A-tion. "ti" = "shi". "ation" = "EY-shun".',
    phonetic: '/prəˌnʌnsiˈeɪʃən/',
    commonMistake: 'sering tertukar dengan "pronounce"',
  },
  information: {
    tip: 'Tekankan "MA-tion". "in-for-MEY-shun".',
    phonetic: '/ˌɪnfərˈmeɪʃən/',
  },
  question: {
    tip: '"ti" = "ch" → "KWES-chun".',
    phonetic: '/ˈkwɛstʃən/',
  },
  station: {
    tip: '"-tion" = "shun" → "STEY-shun".',
    phonetic: '/ˈsteɪʃən/',
  },
  decision: {
    tip: '"-sion" = "zhun" → "di-SI-zhun".',
    phonetic: '/dɪˈsɪʒən/',
  },

  // Word stress
  photograph: {
    tip: 'Tekanan di PHO — "PHO-to-graf".',
    phonetic: '/ˈfoʊtəɡræf/',
  },
  photographer: {
    tip: 'Tekanan di TO — "fo-TO-gra-fer".',
    phonetic: '/fəˈtɒɡrəfər/',
  },
  develop: {
    tip: 'Tekanan di VEL — "di-VEL-op". Bukan "DE-velop".',
    phonetic: '/dɪˈvɛləp/',
  },
  prefer: {
    tip: 'Tekanan di FER — "pri-FER".',
    phonetic: '/prɪˈfɜːr/',
  },

  // R/L confusion
  rice: {
    tip: '"r" → lidah retroflex (tidak menyentuh atap mulut). Bukan "lice".',
    phonetic: '/raɪs/',
  },
  light: {
    tip: '"l" → ujung lidah menyentuh atap mulut depan. Bukan "right".',
    phonetic: '/laɪt/',
  },

  // "v" vs "f" / "w"
  very: {
    tip: '"v" → bibir bawah menyentuh gigi atas, bergetar. Bukan "fery" atau "wery".',
    phonetic: '/ˈvɛri/',
    commonMistake: 'mengucapkan seperti "wery"',
  },
  vacation: {
    tip: '"v" bergetar di awal. "vey-KEY-shun".',
    phonetic: '/veɪˈkeɪʃən/',
  },

  // Numbers/dates yang umum
  fifteen: {
    tip: 'Tekanan di akhir: "fif-TEEN".',
    phonetic: '/ˌfɪfˈtiːn/',
  },
  fifty: {
    tip: 'Tekanan di awal: "FIF-ty". Beda dari fifteen.',
    phonetic: '/ˈfɪfti/',
  },

  // Common short words
  was: {
    tip: 'Vokal "uh" pendek, "z" di akhir → "wuz".',
    phonetic: '/wəz/ atau /wʌz/',
  },
  were: {
    tip: 'Mirip "wer" pendek, "r" akhir lembut.',
    phonetic: '/wər/',
  },
  through: {
    tip: '"th" voiceless + "roo" panjang → "throo". Huruf "gh" diam.',
    phonetic: '/θruː/',
  },
  though: {
    tip: '"th" voiced + "oh" → "thoh". Huruf "gh" diam.',
    phonetic: '/ðoʊ/',
  },
};

/* ---------------------------------------------------------------- */
/* Pattern-based fallback                                            */
/* ---------------------------------------------------------------- */

/** Detect pola umum dan generate tip generic. */
function patternTip(word: string): Omit<PronunciationTip, 'word'> | null {
  // Word stress tip untuk multi-syllable common patterns.
  if (word.length >= 8 && word.endsWith('tion')) {
    return {
      tip: 'Kata berakhiran "-tion": tekankan suku kata sebelum "tion", dan "ti" diucapkan "sh".',
      phonetic: '-shun',
    };
  }
  if (word.endsWith('sion')) {
    return {
      tip: 'Kata berakhiran "-sion": "si" diucapkan "zh" (untuk -vision/-sion setelah vokal).',
      phonetic: '-zhun',
    };
  }
  if (word.endsWith('ed') && word.length > 3) {
    return {
      tip: 'Kata kerja lampau "-ed": diucapkan "id" setelah t/d; "t" setelah voiceless; "d" setelah voiced.',
    };
  }
  if (word.startsWith('kn') && word.length > 2) {
    return {
      tip: 'Awalan "kn-": huruf "k" diam. Ucapkan sebagai "n".',
    };
  }
  if (word.startsWith('wr') && word.length > 2) {
    return {
      tip: 'Awalan "wr-": huruf "w" diam. Ucapkan sebagai "r".',
    };
  }
  if (word.includes('th')) {
    return {
      tip: '"th" → lidah keluar di antara gigi. Voiceless (/θ/ — think) atau voiced (/ð/ — this).',
    };
  }
  if (word.endsWith('ough')) {
    return {
      tip: 'Akhiran "ough" punya banyak pelafalan: though (oh), through (oo), cough (off), tough (uff). Cek satu per satu.',
    };
  }
  return null;
}

/* ---------------------------------------------------------------- */
/* Public API                                                         */
/* ---------------------------------------------------------------- */

/**
 * Cari tip pelafalan untuk satu kata.
 *
 * @returns Tip lengkap, atau `null` bila kata sangat singkat (<3 huruf)
 *          dan tidak ada pola yang cocok.
 */
export function getPronunciationTip(word: string): PronunciationTip | null {
  if (typeof word !== 'string' || word.length === 0) return null;
  const normalized = word.toLowerCase().trim().replace(/[^a-z']/g, '');
  if (normalized.length === 0) return null;

  // 1. Direct lookup.
  const direct = TIPS[normalized];
  if (direct) {
    return { word: normalized, ...direct };
  }

  // 2. Pattern detection.
  const pattern = patternTip(normalized);
  if (pattern) {
    return { word: normalized, ...pattern };
  }

  // 3. Fallback generic — hanya kalau kata cukup panjang.
  if (normalized.length >= 5) {
    return {
      word: normalized,
      tip: 'Coba bagi kata jadi suku kata, latih perlahan: ' +
        normalized
          .replace(/([aeiou]+)/gi, '$1·')
          .replace(/·$/, ''),
    };
  }

  return null;
}

/**
 * Cek apakah ada tip yang tersedia untuk kata.
 */
export function hasTip(word: string): boolean {
  return getPronunciationTip(word) !== null;
}
