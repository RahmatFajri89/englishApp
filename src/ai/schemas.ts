/**
 * Zod schemas untuk respons AI/ML.
 *
 * Sumber kebenaran: design.md > 4.1 (Adapter Interfaces) dan 4.2 (ASR
 * Orchestrator).
 *
 * Catatan: file ini di task 10.2 hanya berisi skema ASR (cloud +
 * on-device). Skema Grammar, Theory, ConversationReply,
 * ConversationHint, dan ConversationSummary akan ditambahkan pada
 * task 10.1 (lihat tasks.md > 10.1).
 *
 * Skema ASR sengaja **lenient** terhadap field opsional:
 *   - `words[]` adalah jalur utama (Whisper verbose_json + word-level
 *     timestamps di Groq Whisper-Large-V3 / Distil-Whisper).
 *   - `segments[].words[]` digunakan sebagai fallback jika provider
 *     hanya menyertakan word-level timestamps di dalam segment.
 *   - Field `probability` (OpenAI/Groq) dan `confidence` (varian lain)
 *     keduanya diterima sebagai `asrConfidence`.
 */

import { z } from 'zod';

import { ERROR_CATEGORIES } from '@/domain/types';

/* ------------------------------------------------------------------ */
/* ASR cloud (OpenAI-compatible verbose_json)                          */
/* ------------------------------------------------------------------ */

/** Satu kata dari respons Whisper-style verbose_json. */
const asrCloudWordSchema = z.object({
  word: z.string(),
  start: z.number().nonnegative().optional(),
  end: z.number().nonnegative().optional(),
  /** OpenAI/Groq menggunakan field `probability` di rentang [0,1]. */
  probability: z.number().min(0).max(1).optional(),
  /** Beberapa adapter (Deepgram-style) menggunakan `confidence`. */
  confidence: z.number().min(0).max(1).optional(),
});

/** Satu segmen dari respons Whisper-style verbose_json. */
const asrCloudSegmentSchema = z
  .object({
    text: z.string(),
    start: z.number().optional(),
    end: z.number().optional(),
    avg_logprob: z.number().optional(),
    no_speech_prob: z.number().optional(),
    /** Word-level timestamps ketika hanya disisipkan di segment. */
    words: z.array(asrCloudWordSchema).optional(),
  })
  .passthrough();

/**
 * Skema respons cloud ASR (OpenAI-compatible verbose_json).
 *
 * Wajib: `text`. Opsional: `language`, `duration`, `words`, `segments`.
 * `passthrough()` agar field tambahan yang dikirim provider tidak gagal
 * validasi (mis. `task`, `x_groq`).
 */
export const asrCloudResponseSchema = z
  .object({
    text: z.string(),
    language: z.string().optional(),
    duration: z.number().nonnegative().optional(),
    words: z.array(asrCloudWordSchema).optional(),
    segments: z.array(asrCloudSegmentSchema).optional(),
  })
  .passthrough();

export type ASRCloudResponse = z.infer<typeof asrCloudResponseSchema>;
export type ASRCloudWord = z.infer<typeof asrCloudWordSchema>;

/* ------------------------------------------------------------------ */
/* ASR on-device (transformers.js automatic-speech-recognition)        */
/* ------------------------------------------------------------------ */

/**
 * Format respons `pipeline('automatic-speech-recognition', ...)` dari
 * `@xenova/transformers` ketika dipanggil dengan
 * `{ return_timestamps: 'word' }`.
 *
 * Lihat tipe `AutomaticSpeechRecognitionOutput` & `Chunk` pada
 * `@xenova/transformers/types/pipelines.d.ts`:
 *   - `text: string`
 *   - `chunks?: { text: string; timestamp: [number, number] }[]`
 *
 * Validator ini menerima `timestamp` berisi `null` pada elemennya
 * karena Whisper kadang tidak menetapkan timestamp untuk kata pertama
 * atau token akhir.
 */
const asrOnDeviceChunkSchema = z.object({
  text: z.string(),
  timestamp: z
    .tuple([z.number().nullable(), z.number().nullable()])
    .optional(),
});

export const asrOnDeviceResponseSchema = z
  .object({
    text: z.string(),
    chunks: z.array(asrOnDeviceChunkSchema).optional(),
  })
  .passthrough();

export type ASROnDeviceResponse = z.infer<typeof asrOnDeviceResponseSchema>;

/* ------------------------------------------------------------------ */
/* Conversation (LLM)                                                  */
/* ------------------------------------------------------------------ */

/**
 * Daftar literal `ErrorCategory` sebagai Zod enum. Dipakai untuk
 * memvalidasi `errorCategoriesDetected[]` di reply tutor dan
 * `topErrorCategories[].category` di summary.
 *
 * Sumber kebenaran: design.md > 4.5 (Conversation Tutor) dan Req 8.3.
 */
export const errorCategoryEnumSchema = z.enum(ERROR_CATEGORIES);

/**
 * Pasangan kosakata baru EN/ID. Dipakai bersama oleh
 * {@link conversationReplySchema} dan {@link conversationSummarySchema}.
 *
 * Lihat Req 8.3: ringkasan akhir mengandung "sampai 10 kosakata baru
 * beserta arti Bahasa Indonesia"; tutor mengakumulasi kandidat per turn
 * (design 4.5).
 */
const vocabPairSchema = z.object({
  en: z.string().min(1),
  id: z.string().min(1),
});

/**
 * Skema respons satu turn `Conversation Tutor` (design.md > 4.5,
 * tasks.md > 10.8).
 *
 * Per turn, LLM mengembalikan:
 *   - `replyText`        : balasan natural untuk Learner.
 *   - `errorCategoriesDetected[]` : kategori kesalahan grammar yang
 *     terdeteksi pada `transcript` Learner; akan diakumulasi untuk
 *     summary akhir (Req 8.3).
 *   - `newVocab[]`       : kandidat kosakata baru bagi Learner;
 *     diakumulasi dan dipotong ≤10 saat summary (Req 8.3).
 *
 * Validates Requirements 8.2, 8.3.
 */
export const conversationReplySchema = z.object({
  replyText: z.string().min(1),
  errorCategoriesDetected: z.array(errorCategoryEnumSchema),
  newVocab: z.array(vocabPairSchema),
});

export type ConversationReplyResponse = z.infer<typeof conversationReplySchema>;

/**
 * Skema respons "minta bantuan" / hint percakapan (design.md > 4.5,
 * Req 8.4).
 *
 * Schema ini hanya menjamin tipe dasar `string`; pemotongan panjang
 * 150 karakter dilakukan pasca-parse oleh `truncateHint(s, 150)` di
 * `conversationHint.ts` agar respons LLM yang sedikit melewati batas
 * tetap dapat diselamatkan (UX > strict reject).
 *
 * Validates Requirements 8.4.
 */
export const conversationHintSchema = z.object({
  en: z.string().min(1),
  id: z.string().min(1),
});

export type ConversationHintResponse = z.infer<typeof conversationHintSchema>;

/**
 * Skema respons `summarize(session)` (design.md > 4.5, Req 8.3).
 *
 * Bound runtime:
 *   - `topErrorCategories[]` ≤ 3 elemen.
 *   - `newVocab[]`           ≤ 10 elemen.
 *   - `suggestions[]`        ≥ 3 elemen.
 *   - `turns`                bilangan bulat ≥ 0.
 *
 * Bound `≤` ditegakkan di Zod untuk menolak respons LLM yang melebihi
 * cap (mis. 5 kategori); jika perlu menyelamatkan respons yang sedikit
 * melebihi, caller dapat melakukan slice pasca-parse — namun summary
 * adalah output end-of-session (bukan per-turn) sehingga schema bisa
 * lebih ketat.
 *
 * Validates Requirements 8.3.
 */
export const conversationSummarySchema = z.object({
  turns: z.number().int().nonnegative(),
  topErrorCategories: z
    .array(
      z.object({
        category: errorCategoryEnumSchema,
        count: z.number().int().nonnegative(),
      }),
    )
    .max(3),
  newVocab: z.array(vocabPairSchema).max(10),
  suggestions: z.array(z.string().min(1)).min(3),
});

export type ConversationSummaryResponse = z.infer<typeof conversationSummarySchema>;


/* ------------------------------------------------------------------ */
/* Grammar Evaluator response (LLM, design.md > 4.3)                   */
/* ------------------------------------------------------------------ */

/**
 * Daftar 10 kategori kesalahan yang didukung Grammar_Evaluator.
 *
 * Sumber kebenaran: design.md > 4.3 dan
 * `domain/types.ts > ERROR_CATEGORIES` (Req 3.3). Diduplikasi di sini
 * sebagai literal tuple agar `z.enum` mendapat tipe sempit tanpa
 * mengimpor dari layer domain — `src/ai` harus berdiri sendiri terhadap
 * skema validasi runtime.
 */
const grammarCategoryValues = [
  'tense',
  'subject_verb_agreement',
  'article',
  'preposition',
  'word_choice',
  'spelling',
  'punctuation',
  'sentence_structure',
  'coherence',
  'register',
] as const;

/**
 * Skema satu correction. `span.start < span.end` ditegakkan via
 * `superRefine` agar pesan error spesifik ("span.start must be less
 * than span.end") muncul di `issues[]` saat validasi gagal.
 *
 * Catatan integer:
 *   - `start` non-negatif (`int().nonnegative()` ⇒ `0..`).
 *   - `end` positif (`int().positive()` ⇒ `1..`). Kombinasi ini
 *     membuat rentang [0, ∞) untuk `start` dan [1, ∞) untuk `end`,
 *     sesuai design.md > 4.3.
 */
const grammarCorrectionSchema = z
  .object({
    span: z.object({
      start: z.number().int().nonnegative(),
      end: z.number().int().positive(),
    }),
    original: z.string(),
    suggestion: z.string(),
    category: z.enum(grammarCategoryValues),
    severity: z.enum(['minor', 'major']),
  })
  .superRefine((c, ctx) => {
    if (c.span.start >= c.span.end) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['span'],
        message: 'span.start must be less than span.end',
      });
    }
  });

/**
 * Skema empat skor dimensi writing yang dikembalikan
 * Grammar_Evaluator. Keempat field wajib hadir (Req 3.5: integer
 * 0..100 inklusif untuk grammar, vocabulary, writing_coherence,
 * writing_mechanics).
 */
const grammarScoresSchema = z.object({
  grammar: z.number().int().min(0).max(100),
  vocabulary: z.number().int().min(0).max(100),
  writing_coherence: z.number().int().min(0).max(100),
  writing_mechanics: z.number().int().min(0).max(100),
});

/**
 * Skema respons Grammar_Evaluator (LLM).
 *
 * Sumber kebenaran: design.md > 4.3.
 *
 * Validates Requirements 3.2, 3.3, 3.5.
 *
 * Catatan:
 *   - `corrections[]` dapat kosong; Req 3.8 secara eksplisit
 *     menyatakan "tidak ada kesalahan" adalah hasil sah → daftar
 *     kosong + skor tetap dihitung.
 *   - `passthrough()` TIDAK dipakai di sini: respons LLM untuk
 *     Grammar_Evaluator harus konform-ketat (strict shape) agar
 *     downstream (Theory_Explainer, dashboard) tidak bergantung pada
 *     field tak terdokumentasi.
 */
export const grammarResponseSchema = z.object({
  corrections: z.array(grammarCorrectionSchema),
  scores: grammarScoresSchema,
});

/**
 * Daftar kategori kesalahan yang dapat dipakai untuk membangun prompt
 * Grammar_Evaluator (urutan stabil — sama dengan
 * `ERROR_CATEGORIES` di `domain/types.ts`).
 */
export const GRAMMAR_CATEGORY_VALUES = grammarCategoryValues;

export type GrammarCategory = (typeof grammarCategoryValues)[number];
export type GrammarCorrection = z.infer<typeof grammarCorrectionSchema>;
export type GrammarScores = z.infer<typeof grammarScoresSchema>;
export type GrammarResponse = z.infer<typeof grammarResponseSchema>;

/* ------------------------------------------------------------------ */
/* Theory Explainer response (LLM, design.md > 4.4)                    */
/* ------------------------------------------------------------------ */

/**
 * Pasangan contoh dwibahasa untuk Theory_Explainer (design 4.4, Req 4.2).
 *
 * Constraint "≤ 25 kata per kalimat" (Req 4.2) tidak ditegakkan oleh
 * Zod karena memerlukan tokenisasi whitespace; verifikasi panjang
 * dilakukan di lapisan domain (`countWords`) saat orchestrator memilih
 * antara retry / fallback. Schema di sini hanya menjamin string
 * non-kosong agar UI tidak menampilkan contoh hampa.
 */
const theoryExampleSchema = z.object({
  en: z.string().min(1),
  id: z.string().min(1),
});

/**
 * Skema respons Theory_Explainer (design.md > 4.4).
 *
 * Bentuk:
 *   - `idText` — penjelasan utama Bahasa Indonesia. Schema hanya
 *     menjamin `min(1)` (string non-kosong); rentang panjang kata 50–200
 *     (Req 4.4) ditegakkan pasca-respons via `enforceTheoryLength` agar
 *     orchestrator dapat memicu satu retry korektif sebelum jatuh ke
 *     fallback.
 *   - `enText` — opsional, versi Bahasa Inggris untuk mode dwibahasa
 *     (Req 4.3). Bila kosong, UI menampilkan indikator "EN tidak
 *     tersedia" (Req 4.6).
 *   - `examples[]` — 1..3 contoh dwibahasa (Req 4.2).
 *
 * Validates Requirements 4.1, 4.2, 4.3, 4.6.
 */
export const theoryResponseSchema = z.object({
  idText: z.string().min(1),
  enText: z.string().optional(),
  examples: z.array(theoryExampleSchema).min(1).max(3),
});

export type TheoryExample = z.infer<typeof theoryExampleSchema>;
export type TheoryResponse = z.infer<typeof theoryResponseSchema>;
