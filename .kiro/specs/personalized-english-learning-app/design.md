# Design Document

## Overview

Personalized English Learning App adalah Progressive Web App (PWA) single-user yang membantu seorang penutur Bahasa Indonesia menguasai Bahasa Inggris pada dua keterampilan produktif: speaking dan writing. Aplikasi mendeteksi kelemahan Learner pada enam dimensi (pronunciation, grammar, vocabulary, fluency, writing_coherence, writing_mechanics), menjelaskan kesalahan dalam Bahasa Indonesia, dan mengadaptasi materi latihan secara harian.

Karena lingkupnya single-user dan personal, arsitektur dirancang **client-only**: tidak ada backend yang dimiliki sendiri. Seluruh data persisten disimpan pada IndexedDB pada perangkat Learner, sementara komponen AI/ML berat (LLM untuk grammar/penjelasan, ASR cloud, TTS premium) dipanggil langsung dari browser ke endpoint penyedia eksternal yang dikonfigurasi Learner sendiri (BYOK – Bring Your Own Key). Komponen kritis untuk offline (ASR on-device, SRS scheduler, lesson player, dashboard) sepenuhnya dijalankan di sisi klien.

Tujuan desain utama:

1. **Privacy by default** – data Learner tidak meninggalkan perangkat kecuali untuk panggilan AI yang Learner setujui, dan kunci API milik Learner sendiri.
2. **Offline-first** – fitur inti (lesson yang sudah diunduh, speaking on-device, SRS) berjalan tanpa internet (Req 12.4, Req 7.5).
3. **Adaptive** – Skill_Profile diperbarui setiap evaluasi Exercise dan menggerakkan rekomendasi harian (Req 5, Req 6).
4. **Penjelasan dalam Bahasa Indonesia** – seluruh teori, koreksi, dan pesan kesalahan utama dalam Bahasa Indonesia (Req 4).
5. **Aksesibilitas WCAG 2.1 AA** dan responsif 360–1920 px (Req 10).

### Design Decisions Highlight

| Keputusan | Pilihan | Rasional |
|---|---|---|
| Frontend framework | React 18 + TypeScript + Vite | Ekosistem matang, dukungan PWA via `vite-plugin-pwa`, type-safety penting untuk skema data Skill_Profile dan koreksi. |
| State management | Zustand + immer | Ringan (≈3 kB), tidak butuh provider tree, cocok untuk single-user app. Redux dianggap berlebih. |
| Persistensi | IndexedDB via Dexie.js | API IndexedDB native verbose; Dexie memberi query, indeks, dan migrasi versi yang aman. |
| Service worker | Workbox (via vite-plugin-pwa) | Strategi precache + runtime cache yang sudah teruji untuk PWA install + offline shell. |
| On-device ASR | `whisper-web` (Whisper-tiny INT8 via `transformers.js` WASM/WebGPU) | Open weights, multi-bahasa, dapat berjalan di browser; tiny/base cukup untuk read-aloud dengan latensi ≤15 detik. |
| Cloud ASR (primary) | **Groq Whisper Large V3 / Distil-Whisper** (free tier, OpenAI-compatible endpoint) | Tier gratis, latensi rendah, akurasi tinggi, format respons OpenAI Whisper kompatibel sehingga adapter tunggal cukup. |
| Cloud ASR (fallback) | ASR_OnDevice (Whisper-tiny via `transformers.js`) | Gemini tidak menyediakan ASR mandiri; saat Groq gagal, fallback ke on-device sesuai jalur Req 12.1. |
| LLM (primary) | **Groq** OpenAI-compatible API (`https://api.groq.com/openai/v1`) — model default `llama-3.3-70b-versatile`, opsi cepat `llama-3.1-8b-instant` | Tier gratis dengan rate limit per-menit, latensi rendah, schema `chat/completions` standar (Req 14). |
| LLM (fallback) | **Google Gemini** (`gemini-2.0-flash` / `gemini-flash-latest`) via `https://generativelanguage.googleapis.com` (OpenAI-compat endpoint atau thin adapter) | Tier gratis terpisah dari Groq → redundansi saat primary kena 429; adapter tetap mengekspos antarmuka OpenAI-compatible. |
| TTS | Web Speech API `SpeechSynthesis` + fallback ke TTS cloud opsional | Built-in di browser, offline, gratis. Cloud TTS opsional untuk kualitas native. |
| Charts (Skill_Radar) | Recharts (RadarChart) | Komponen radar siap pakai, mendukung WCAG kontras dan responsif. |
| i18n | `react-i18next` | Fitur lengkap untuk dua bahasa UI, hot-swap tanpa reload (Req 10.4). |
| Testing | Vitest + fast-check + React Testing Library + Playwright | Vitest cepat di Vite; fast-check untuk property-based testing; Playwright untuk e2e/PWA install. |
| Pronunciation scoring | Hybrid: word-level alignment (Needleman-Wunsch) + per-word ASR confidence + character-level edit distance | Whisper memberi `words[].probability` + timestamps; kombinasi dengan edit distance terhadap teks target memberi skor 0–100 yang stabil tanpa model akustik tambahan. |

---

## Architecture

### High-Level Architecture

```mermaid
graph TB
  subgraph Browser["Browser (Learner Device)"]
    UI["UI Layer<br/>(React + Tailwind + i18n)"]
    AppCore["App Core<br/>(Zustand stores, hooks, routing)"]
    DomainSvc["Domain Services<br/>SRS · Curriculum · ScoreUpdater · Insights"]
    AI["AI/ML Integration Layer<br/>ASR · Pronunciation · Grammar · Theory · TTS"]
    Storage["Storage Layer<br/>Dexie / IndexedDB"]
    SW["Service Worker<br/>(Workbox precache + runtime cache)"]
    AudioCap["Audio Capture<br/>(MediaRecorder + VAD)"]
  end

  subgraph External["External AI Providers (BYOK, free-tier)"]
    LLM1["LLM Primary<br/>Groq (OpenAI-compat)"]
    LLM2["LLM Fallback<br/>Google Gemini"]
    ASRC["ASR Cloud<br/>Groq Whisper V3 / Distil-Whisper"]
    TTSC["TTS Cloud (optional)"]
  end

  UI --> AppCore
  AppCore --> DomainSvc
  AppCore --> AI
  DomainSvc --> Storage
  AI --> Storage
  AudioCap --> AI
  AI -->|HTTPS + user API key| LLM1
  AI -.fallback HTTPS.-> LLM2
  AI -->|HTTPS + user API key| ASRC
  AI -->|HTTPS optional| TTSC
  SW -.cache.-> UI
  SW -.cache.-> Lesson[(Lesson assets)]
```

### Layered Architecture

| Layer | Responsibility | Tidak boleh tahu tentang |
|---|---|---|
| **UI Layer** | Komponen React, layout responsif, tema, i18n, aksesibilitas. | IndexedDB, schema penyedia AI. |
| **App Core** | Zustand stores (`uiStore`, `sessionStore`, `profileStore`, `srsStore`, `consentStore`), hooks (`useExercise`, `useDashboard`), router. | Detail HTTP, format prompt LLM. |
| **Domain Services** | Logika murni: SM-2 scheduler, weighted average updater, curriculum ranker, insight generator, validators. | DOM, fetch, IndexedDB API. |
| **AI/ML Integration Layer** | Adapter untuk ASR_Cloud, ASR_OnDevice, LLM (Grammar/Theory/Tutor), TTS, Pronunciation_Scorer. Retry, fallback, schema validation. | UI components, storage schema selain DTO yang dibutuhkan. |
| **Storage Layer** | Dexie database, repositori (`preferencesRepo`, `attemptsRepo`, `srsRepo`, `conversationRepo`, `pendingDeletionRepo`). Migrasi versi. | Network, prompt LLM. |
| **Service Worker** | Precache shell, runtime cache untuk lesson assets, navigation fallback offline. | Data Learner pribadi (audio/tulisan tidak di-cache di SW). |

Pemisahan ini memenuhi tujuan PBT: Domain Services adalah pure functions yang sangat cocok untuk property-based testing; AI/ML Integration Layer di-mock pada test untuk menguji logika fallback.

### Module Boundaries

```
src/
├── ui/                       # React components, layouts, pages
│   ├── pages/
│   │   ├── Onboarding/
│   │   ├── Dashboard/
│   │   ├── Speaking/
│   │   ├── Writing/
│   │   ├── Conversation/
│   │   ├── History/
│   │   └── Settings/
│   ├── components/           # Skill_Radar, Insight_Card, AudioRecorder, ...
│   └── i18n/                 # id.json, en.json
├── core/
│   ├── stores/               # Zustand stores
│   ├── hooks/
│   └── router.tsx
├── domain/                   # PURE: no DOM, no fetch, no IndexedDB
│   ├── srs/                  # SM-2 implementation
│   ├── profile/              # Skill_Profile updater
│   ├── curriculum/           # Daily ranker
│   ├── insight/              # Insight_Card generator
│   ├── validation/           # Word count, ratio, audio-duration validators
│   └── scoring/              # Pronunciation alignment & score
├── ai/
│   ├── asr/
│   │   ├── cloudAdapter.ts
│   │   └── onDeviceAdapter.ts
│   ├── llm/
│   │   ├── grammarEvaluator.ts
│   │   ├── theoryExplainer.ts
│   │   └── conversationTutor.ts
│   ├── tts/
│   ├── pronunciation/
│   ├── orchestrator.ts       # Fallback & retry logic
│   └── schemas.ts            # Zod schemas for all AI responses
├── storage/
│   ├── db.ts                 # Dexie schema + migrations
│   ├── repos/
│   └── exporter.ts
├── pwa/
│   ├── sw.ts                 # Workbox config
│   └── installPrompt.ts
└── tests/
    ├── property/             # fast-check property tests
    ├── unit/
    └── e2e/                  # Playwright
```

---

## Components and Interfaces

### 1. UI Layer

#### 1.1 Pages

| Page | Route | Tugas utama | Persyaratan terkait |
|---|---|---|---|
| Onboarding | `/onboarding` | Memandu asesmen awal 1–3 task speaking + 1–3 writing, pemilihan tujuan. | Req 1 |
| Dashboard | `/` | Skill_Radar, Insight_Cards, daily lessons, SRS due count, total menit 7 hari. | Req 5, 6, 7, 9 |
| Speaking Exercise | `/exercise/speaking/:id` | Audio recorder, target text, hasil skor, kata mispronounced, tombol "dengarkan model". | Req 2 |
| Writing Exercise | `/exercise/writing/:id` | Editor teks, prompt, indikator jumlah kata, hasil koreksi, panel teori. | Req 3, 4 |
| Conversation | `/conversation` | Pemilihan skenario, audio I/O berbasis turn, ringkasan akhir. | Req 8 |
| History | `/history` | Daftar Exercise (paginasi 20), detail attempt. | Req 9.3–9.5 |
| Settings | `/settings` | Tema, bahasa, font scale, konsen, ekspor/hapus data, AI provider config, daily goal, speaking/writing ratio. | Req 10, 11, 13, 14 |

#### 1.2 Reusable Components

- `<SkillRadar value={Skill_Profile} unverifiedDims onAxisClick />` – RadarChart Recharts; menampilkan label "estimasi sementara" untuk dimensi unverified (Req 5.4); klik sumbu memunculkan modal tiga Exercise terendah 30 hari (Req 5.3).
- `<InsightCard variant goalReached>` – kartu 50–280 karakter ID-only (Req 9.2, 13.5).
- `<AudioRecorder onRecordingDone maxMs={30000} minMs={500} />` – wrapper MediaRecorder, auto-stop 30 detik (Req 2.9), VAD untuk amplitudo (Req 2.7).
- `<CorrectionList corrections onCorrectionTap />` – render daftar koreksi, klik buka penjelasan teori dalam ≤2 detik (Req 3.4).
- `<TheoryPanel mode="single" | "bilingual" />` – layout dua kolom paralel ≥360 px (Req 4.3).
- `<OfflineBadge />` – indikator persisten saat fallback / disabled (Req 12.1, 12.4).
- `<ConsentDialog />` – modal pernyataan privasi, daftar penyedia AI, tombol setujui/tolak (Req 11.2).

#### 1.3 Tema, i18n, Aksesibilitas

- `ThemeProvider` mengatur class `light`/`dark` di `<html>`; transisi diterapkan ≤1 s (Req 10.2).
- `LanguageProvider` (i18next) hot-swap tanpa reload, ID default (Req 10.3, 10.4).
- `FontScaleProvider` set CSS variable `--font-scale` (0.75–2.0) yang menggandakan rem-based typography (Req 10.5).
- Palet kontras minimal 4.5:1 normal, 3:1 large; verifikasi via `axe-core` dalam test E2E (Req 10.6).
- Layout grid responsif container queries 360–1920 px (Req 10.7).
- Manifest `manifest.webmanifest` + service worker memenuhi kriteria install PWA (Req 10.8).

### 2. App Core

#### 2.1 Zustand Stores

```ts
// uiStore.ts
type UIPrefs = { theme: 'light' | 'dark'; lang: 'id' | 'en'; fontScale: number; persistAudio: boolean };
type UIStore = UIPrefs & { setTheme; setLang; setFontScale; setPersistAudio; isOnline: boolean };

// profileStore.ts
type ProfileStore = { profile: SkillProfile; cefr: CEFRLevel; goals: LearningGoal[]; verified: boolean };

// sessionStore.ts (volatile per-tab)
type SessionStore = { currentAttempt?: AttemptDraft; recordingBlob?: Blob; ... };

// srsStore.ts
type SRSStore = { dueToday: number; loadDueCount(): Promise<void>; reviewItem(itemId, score): Promise<void> };

// consentStore.ts
type ConsentStore = { granted: boolean; grantedAt?: ISODate; deny(); grant() };

// providerStore.ts
type ProviderStore = {
  llm?: { primary?: LLMProviderConfig; secondary?: LLMProviderConfig };
  asrCloud?: ASRCloudConfig;
  ttsCloud?: TTSCloudConfig;
};
```

Setiap mutation yang men-touch IndexedDB melewati repo; store hanya cache in-memory.

#### 2.2 Connectivity

`useOnlineStatus()` mengkombinasikan event `online`/`offline` browser dengan probe ringan terhadap endpoint penyedia LLM (HEAD/304) untuk mendeteksi captive portal dan flap. Saat connectivity pulih, store memicu re-enable kontrol online dalam ≤5 detik (Req 12.5).

### 3. Domain Services (PURE)

Layer ini **murni** (no DOM, no fetch, no Date.now di luar parameter). Cocok untuk property-based testing.

#### 3.1 `domain/srs` – SM-2 Scheduler

```ts
type SRSItem = {
  id: string;
  intervalDays: number;        // 1..365
  easeFactor: number;          // ≥1.3
  repetition: number;          // ≥0
  dueAt: ISODate;
  createdAt: ISODate;
};

interface SRSScheduler {
  /** Tambah item baru dengan interval awal 1 hari, EF 2.5 (Req 7.1). */
  initItem(now: Date): SRSItem;

  /** Hitung schedule berikutnya berdasar skor 0–100 (Req 7.2, 7.4). */
  schedule(item: SRSItem, score: number, now: Date): SRSItem;

  /** Item due jika dueAt <= now. */
  isDue(item: SRSItem, now: Date): boolean;
}
```

SM-2 dipetakan dari skala 0–100 ke skala SM-2 0–5: `q = round(score / 20)`. `score ≤ 60` → q ≤ 3 → reset interval ke 1 hari (Req 7.4). Interval di-clamp pada [1, 365].

#### 3.2 `domain/profile` – Skill Profile Updater

```ts
type Dimension = 'pronunciation'|'grammar'|'vocabulary'|'fluency'|'writing_coherence'|'writing_mechanics';
type SkillProfile = Record<Dimension, number>;  // 0.0–100.0, satu desimal

function updateDimension(prev: number, exerciseScore: number): number {
  // weighted: 0.7 * prev + 0.3 * exerciseScore, round 1 desimal, clamp [0,100]  (Req 5.1)
}

function evaluatedCount(history: AttemptSummary[], dim: Dimension): number;
function isVerified(count: number): boolean;   // count >= 5 (Req 5.4)
```

#### 3.3 `domain/curriculum` – Daily Ranker

```ts
function rankDailyLessons(
  catalog: Lesson[],
  profile: SkillProfile,
  goals: LearningGoal[],
  dailyMinutes: number,
  speakingWritingRatio: { speaking: number; writing: number },
  today: Date
): Lesson[];   // 3..5 lessons, total estimasi ±20% target (Req 6.1, 6.2, 6.4, 6.5, 13.2)
```

Algoritma ringkas:
1. Skor setiap Lesson = `Σ (100 - profile[dim]) * weight(dim, lesson)`.
2. Filter berdasarkan tujuan: minimal 1 IELTS/TOEFL bila tujuan exam (Req 6.4); minimal 50% conversation/daily-vocab bila tujuan daily_conversation (Req 6.5).
3. Pastikan minimal satu Lesson untuk masing-masing dari tiga dimensi terendah (Req 6.2).
4. Pilih subset 3–5 yang menjaga rasio speaking:writing dan total durasi dalam ±20% target (Req 13.2, 13.3).

#### 3.4 `domain/insight` – Insight Card Generator

```ts
function generateInsights(
  history7d: AttemptSummary[],
  profile: SkillProfile,
  prevProfile: SkillProfile
): InsightCard[];   // 1..3 cards, 50..280 chars, ID-only (Req 9.2)
```

Aturan: trend dimensi (delta ≥3 poin = significant), dimensi dominan rendah, streak hari aktif. Output panjang teks dijamin 50–280 karakter via builder + truncation aman.

#### 3.5 `domain/validation`

Semua validator murni untuk PBT:

```ts
isValidWordCount(text: string): { ok: boolean; words: number; reason?: 'too_short'|'too_long' };  // 20..2000 (Req 3.6)
isValidAudioDuration(durationMs: number): boolean;                                                // 500..30000 (Req 2.7, 8.6)
isValidAudioActivity(rmsSamples: number[], thresholdRMS: number): boolean;                        // ≥300 ms cumulative above (Req 2.7)
isValidRatio({s,w}: {s:number,w:number}): boolean;                                                // s%5===0 && w%5===0 && s+w===100 (Req 13.3, 13.4)
isValidApiKey(s: string): boolean;                                                                // 20..512 chars (Req 14.1)
```

#### 3.6 `domain/scoring` – Pronunciation Alignment

```ts
type WordToken = { text: string; startMs?: number; endMs?: number; asrConfidence?: number };
function alignAndScore(
  target: string,
  hypothesis: WordToken[]
): { overall: number; perWord: { word: string; score: number; mispronounced: boolean }[] };
```

Implementasi:
- Tokenisasi target (lower-case, strip punct).
- Needleman-Wunsch alignment terhadap hipotesis ASR.
- Per-word score = (1 - normalized_levenshtein(target_word, aligned_hyp_word)) × 70 + asrConfidence × 30. Insertion/deletion → 0.
- `mispronounced` = score < 60 (Req 2.5).
- Overall = average per-word, clamped 0–100.

### 4. AI/ML Integration Layer

#### 4.1 Adapter Interfaces

```ts
interface ASRAdapter {
  transcribe(audio: Blob, opts: { lang: 'en'; timeoutMs: number }): Promise<ASRResult>;
}

interface LLMAdapter {
  generate(prompt: ChatPrompt, opts: { schema: ZodSchema; timeoutMs: number }): Promise<unknown>;
}

interface TTSAdapter {
  speak(text: string): Promise<void>;     // Web Speech API by default
}
```

Setiap adapter:
- Memvalidasi response dengan Zod (`ai/schemas.ts`); skema tidak match → dianggap invalid response (Req 12.3).
- Mengontrol timeout dengan `AbortController`.
- Tidak menyimpan API key di luar memori; key diambil dari `providerStore` per panggilan (Req 14.2).

#### 4.2 ASR Orchestrator (Fallback)

```mermaid
sequenceDiagram
  participant UI
  participant Orch as ASR Orchestrator
  participant Cloud as ASR_Cloud
  participant OnDev as ASR_OnDevice
  participant Score as Pronunciation_Scorer

  UI->>Orch: transcribe(audio)
  alt online & cloud configured
    Orch->>Cloud: POST audio (timeout 10s)
    alt cloud success ≤10s
      Cloud-->>Orch: words[]
    else cloud timeout/error
      Orch->>OnDev: transcribe (timeout 15s)
      OnDev-->>Orch: words[]
      Orch-->>UI: result + offlineFallback=true (Req 12.1)
    end
  else offline
    Orch->>OnDev: transcribe (timeout 15s)  (Req 2.3)
    OnDev-->>Orch: words[]
  end
  Orch->>Score: alignAndScore(target, words)
  Score-->>Orch: overall, perWord
  Orch-->>UI: combined result (≤8s budget for scorer, Req 12.6)
```

Apabila ASR_OnDevice belum dimuat (model belum di-warm up / izin mic ditolak), fallback gagal → UI menampilkan tombol "Coba lagi" hingga 3 kali, jeda 2 detik (Req 12.2).

#### 4.3 Grammar Evaluator (LLM)

- Prompt sistem: instruksi mengembalikan **JSON** koreksi sesuai skema:
  ```ts
  z.object({
    corrections: z.array(z.object({
      span: z.object({ start: z.number().int().nonnegative(), end: z.number().int().positive() }),
      original: z.string(),
      suggestion: z.string(),
      category: z.enum([
        'tense','subject_verb_agreement','article','preposition','word_choice',
        'spelling','punctuation','sentence_structure','coherence','register'
      ]),
      severity: z.enum(['minor','major'])
    })),
    scores: z.object({
      grammar: z.number().int().min(0).max(100),
      vocabulary: z.number().int().min(0).max(100),
      writing_coherence: z.number().int().min(0).max(100),
      writing_mechanics: z.number().int().min(0).max(100)
    })
  })
  ```
- Timeout 15 detik (Req 3.2, 12.3).
- Input length divalidasi 20–2000 kata sebelum panggilan (Req 3.6).
- Bila panggilan gagal: tulisan tetap di-state lokal `pending`, retry hingga 3× dengan jeda ≥30 detik (Req 12.3); UI tetap menampilkan teks asli.

#### 4.4 Theory Explainer (LLM)

- Prompt minta penjelasan utama 50–200 kata Bahasa Indonesia + 1–3 contoh ≤25 kata (Req 4.1, 4.2, 4.4).
- Output schema: `{ id_explanation, en_explanation? , examples: [{en, id}] }`.
- Word count diverifikasi pasca-respons; jika di luar rentang 50–200, retry sekali dengan instruksi koreksi panjang; jika tetap gagal → fallback template lokal per kategori kesalahan (Req 4.5).
- Cache fallback per `category` di IndexedDB store `theoryCache`; ditandai `fallback=true` agar UI bisa menunjukkan indikator (Req 4.5).
- Pasangan dwibahasa render dua kolom paralel (Req 4.3); jika `en_explanation` kosong → mode single + indikator (Req 4.6).

#### 4.5 Conversation Tutor (LLM)

- Mode streaming chat. Setiap turn:
  1. Audio Learner → ASR_Cloud (wajib online, Req 8.5).
  2. Transcript + history → LLM → reply text + ringkas error grammar.
  3. Reply text → TTS (cloud atau Web Speech) → audio.
- Total latensi target ≤4 detik dari akhir audio (Req 8.2).
- Akumulasi `errorCategories[]` dan `newVocab[]` untuk ringkasan akhir (Req 8.3).
- "Minta bantuan" memanggil endpoint khusus `/hint` dengan response `{ en, id }` ≤150 char (Req 8.4).

#### 4.6 Multi-Provider Fallback Strategy (LLM)

Stack default penyedia LLM gratis adalah **Groq sebagai primary** dan **Google Gemini sebagai secondary fallback**. Adapter di `ai/llm/*` tetap mengekspos antarmuka OpenAI-compatible; Gemini diakses melalui endpoint OpenAI-compatibility miliknya atau via thin adapter yang menormalkan request/response ke bentuk yang sama. Strategi ini berlaku untuk seluruh panggilan LLM: **Grammar_Evaluator (4.3)**, **Theory_Explainer (4.4)**, dan **Conversation Tutor (4.5)** — dirutekan melalui `ai/orchestrator.ts`.

Provider gratis biasanya memiliki rate limit beberapa RPM; stack dua provider memberi redundansi saat salah satu kena 429.

##### Provider chain order

1. **Primary**: Groq (`providerConfig.llm.primary`).
2. **Secondary**: Google Gemini (`providerConfig.llm.secondary`).
3. **Fail**: jika kedua provider gagal di dalam batas timeout dan retry per fitur, orchestrator mengembalikan `Err({ reason: 'all_providers_failed', ... })` → UI menampilkan pesan ID dan tombol "coba lagi" sesuai kontrak Req 12.3.

##### Failover triggers

| Status / kondisi pada primary | Aksi orchestrator |
|---|---|
| Timeout (di luar budget per fitur) | Failover segera ke secondary untuk panggilan saat ini. |
| `5xx` server error | Failover segera ke secondary untuk panggilan saat ini. |
| `429 Too Many Requests` (rate limit / quota) | Failover ke secondary untuk panggilan saat ini; tandai primary `cooldownUntil = now + 60s`. |
| `401`/`403` (auth / key invalid) | **Permanent skip** untuk sesi tab saat ini: semua panggilan LLM berikutnya langsung ke secondary; flag `primaryAuthFailed=true` di session memory; pesan ID di Settings mengarahkan Learner memperbarui kunci. |
| Skema respons invalid (Zod fail) | Hitung sebagai kegagalan transient pada provider tersebut; failover ke secondary. |
| Network error sebelum response | Failover segera ke secondary. |

Semua panggilan tetap menghormati timeout per fitur (Grammar 15 s, Theory 5 s, Conversation 4 s/turn). Failover tidak pernah memperpanjang total budget panggilan; sisa anggaran waktu dibagi antara primary dan secondary (mis. primary 10 s / secondary 5 s untuk Grammar) — implementasi mengikuti `AbortController` per leg.

##### Per-provider rate-limit awareness

- Orchestrator memelihara sliding window 60 detik dari respons `429` per provider di session memory.
- Jika primary mencatat ≥1 respons `429` dalam 60 detik terakhir, panggilan berikut dirutekan ke **secondary terlebih dulu** selama jendela cooldown 60 detik (atau hingga `cooldownUntil` lewat). Setelah cooldown, primary kembali ke posisi pertama.
- Cooldown bersifat per-tab, tidak dipersistensi (privacy & sederhana). Reload tab → state cooldown reset; jika primary masih kena 429, cooldown dipasang ulang otomatis.

##### Concurrency invariant

- Untuk satu panggilan logis (mis. satu evaluasi grammar), orchestrator **tidak pernah** memanggil primary dan secondary secara paralel — selalu sekuensial primary → (failover) → secondary. Ini menghindari double-charge / double-quota-burn pada akun gratis Learner.

##### Health check di config save (Req 14.6)

- Saat Learner menyimpan konfigurasi provider di Settings, orchestrator melakukan **ping ringan ke kedua slot** (primary dan secondary) yang dikonfigurasi: minimal 1 panggilan `chat/completions` dengan prompt "ping" pendek untuk memvalidasi kunci & base URL.
- Hasil per slot: `ok` / `auth_failed` / `unreachable`. Jika slot primary `auth_failed`, simpan ditolak sesuai Req 14.6. Jika slot secondary gagal sementara primary ok, konfigurasi tetap diterima dengan banner peringatan di Settings.
- Health check juga dipakai untuk mereset state cooldown sebelumnya pada slot yang baru diganti.

##### ASR fallback (terpisah)

ASR_Cloud menggunakan **Groq saja** sebagai primary (Whisper Large V3 / Distil-Whisper). Gemini tidak menyediakan ASR mandiri yang setara, jadi tidak dipasang sebagai secondary cloud ASR. Ketika Groq ASR gagal (timeout/5xx/429/auth), orchestrator jatuh ke **ASR_OnDevice** sesuai jalur Req 12.1 (lihat Section 4.2). Aturan rate-limit awareness yang sama (cooldown 60s pada 429) diterapkan pada slot Groq ASR untuk menghindari panggilan beruntun yang ditolak.

##### Routing pseudocode (informatif)

```ts
async function callLLM(req: ChatPrompt, opts: CallOpts): Promise<Result<unknown, AIError>> {
  const order = pickOrder(session.providerHealth);  // [primary, secondary] atau [secondary, primary]
  for (const slot of order) {
    if (session.providerHealth[slot].permanentlySkipped) continue;
    const res = await invokeProvider(slot, req, opts);  // sekuensial; respect timeout
    if (res.ok) return res;
    updateHealth(slot, res.error);                      // 429 → cooldown 60s; 401/403 → permanent skip
    if (!isFailoverable(res.error)) return res;         // mis. validasi input pre-flight
  }
  return Err({ reason: 'all_providers_failed', details: session.providerHealth });
}
```


### 5. Storage Layer (IndexedDB / Dexie)

Database `englearn-db`, versi 1 berisi object stores berikut:

```ts
db.version(1).stores({
  preferences:        '&id',                                    // singleton id='ui'
  consent:            '&id',                                    // singleton id='consent'
  providerConfig:     '&id',                                    // singleton id='providers'
  skillProfile:       '&id, version',                           // singleton id='current'
  skillProfileHistory:'++id, recordedAt',
  goals:              '&id',                                    // singleton id='current'
  dailyGoal:          '&id',                                    // singleton id='current'
  lessons:            '&id, type, themeTag',                    // catalog precached
  exercises:          '&id, lessonId, type',
  attempts:           '&id, exerciseId, completedAt, status',
  audioBlobs:         '&attemptId',                             // separate; deletable bulk
  srsItems:           '&id, dueAt, createdAt',
  srsReviews:         '++id, itemId, reviewedAt, score',
  conversationSessions:'&id, startedAt, endedAt',
  conversationTurns:  '++id, sessionId, turnIndex',
  theoryCache:        '&category',
  pendingDeletions:   '++id, providerId, createdAt, attempts, nextAttemptAt',
  insightSnapshots:   '++id, generatedAt'
});
```

Dexie hooks `creating`/`updating` digunakan untuk:
- Menetapkan `createdAt`/`updatedAt` otomatis.
- Memvalidasi schema via Zod sebelum write (defense-in-depth).
- Menerapkan retensi 365 hari pada job harian (Req 9.6).

#### 5.1 Repositories

| Repository | Method utama | Req terkait |
|---|---|---|
| `preferencesRepo` | `get()`, `save(prefs)`, `mergePartial(p)` | 10 |
| `consentRepo` | `get()`, `grant()`, `revoke()` | 11.2, 11.3 |
| `providerRepo` | `get()`, `setLLM(slot: 'primary'\|'secondary', c)`, `setASRCloud(c)`, `removeAll()` | 14 |
| `attemptsRepo` | `add(a)`, `listByDate(range)`, `findById(id)`, `complete(id, payload)` | 9 |
| `audioRepo` | `save(attemptId, blob)`, `delete(attemptId)`, `purgeAll()` | 11.4–11.6 |
| `srsRepo` | `addItem(item)`, `listDue(now)`, `recordReview(itemId, score, now)` | 7 |
| `conversationRepo` | `createSession(scenario)`, `appendTurn(sessionId, turn)`, `closeSession(id, summary)` | 8 |
| `pendingDeletionRepo` | `enqueue(req)`, `dequeueDue(now)`, `reschedule(id, attempts)` | 11.10–11.11 |
| `exporter` | `exportAll(): Promise<Blob>` (atomic; fail-clean) | 11.7–11.8 |

### 6. Service Worker (PWA)

- **Precache**: app shell HTML/CSS/JS, manifest, ikon, font, model on-device ASR (`whisper-tiny.bin` ~75 MB; lazy-precache pada kunjungan berikutnya jika storage tersedia, atau diunduh on-demand dengan progress UI).
- **Runtime cache**: lesson assets (JSON + media) via strategi `CacheFirst` dengan revalidate; saat Learner "mengunduh" Lesson untuk offline, asset dipush ke cache `lessons-v1`.
- **Navigation fallback**: rute SPA fallback ke `index.html`.
- **Tidak meng-cache** request ke endpoint penyedia AI (header `Cache-Control: no-store` ditegaskan di adapter fetch).
- **Tidak meng-cache** audio Learner (audio hanya di IndexedDB, di luar SW).

```mermaid
graph LR
  subgraph SW["Service Worker (Workbox)"]
    PreCache["Precache: shell + i18n bundles"]
    LessonsCache["Runtime: lessons-v1 (CacheFirst)"]
    ASRModelCache["Runtime: asr-model-v1 (CacheFirst, opaque-allowed)"]
    NavFallback["Nav fallback → /index.html"]
  end
  Browser-->|fetch app shell|PreCache
  Browser-->|fetch lesson asset|LessonsCache
  Browser-->|fetch on-device model|ASRModelCache
  Browser-.no-cache.->External[(LLM/ASR cloud)]
```

---

## Data Models

### Type Aliases

```ts
type ISODate = string;                             // RFC3339, UTC
type Dimension =
  | 'pronunciation' | 'grammar' | 'vocabulary'
  | 'fluency' | 'writing_coherence' | 'writing_mechanics';
type CEFRLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
type LearningGoal =
  | 'daily_conversation' | 'travel' | 'business'
  | 'academic' | 'exam_prep_IELTS' | 'exam_prep_TOEFL';
type ErrorCategory =
  | 'tense' | 'subject_verb_agreement' | 'article' | 'preposition'
  | 'word_choice' | 'spelling' | 'punctuation' | 'sentence_structure'
  | 'coherence' | 'register';
```

### Core Entities

```ts
interface SkillProfile {
  id: 'current';
  scores: Record<Dimension, number>;       // 0.0–100.0, 1 desimal
  evaluatedCount: Record<Dimension, number>;
  cefr: CEFRLevel;
  verified: boolean;                       // false jika onboarding di-skip
  updatedAt: ISODate;
  version: number;
}

interface UIPrefs {
  id: 'ui';
  theme: 'light' | 'dark';                 // default 'light'
  lang: 'id' | 'en';                       // default 'id'
  fontScale: 0.75 | 1.0 | 1.25 | 1.5 | 1.75 | 2.0;
  bilingualTheory: boolean;
  persistAudio: boolean;                   // default false (privacy)
  updatedAt: ISODate;
}

interface ConsentRecord {
  id: 'consent';
  granted: boolean;
  grantedAt?: ISODate;
  revokedAt?: ISODate;
  policyVersion: string;
}

interface ProviderConfig {
  id: 'providers';
  llm?: {
    primary?: LLMProviderEntry;
    secondary?: LLMProviderEntry;
  };
  asrCloud?: { providerId: string; baseUrl: string; apiKeyCipher: string; ivBase64: string; model?: string };
  ttsCloud?: { providerId: string; baseUrl: string; apiKeyCipher: string; ivBase64: string };
  /** Kunci dienkripsi WebCrypto AES-GCM dengan deviceKey yang disimpan di non-extractable CryptoKey;
      origin isolation IndexedDB + WebCrypto memberi defense-in-depth. */
  updatedAt: ISODate;
}

interface LLMProviderEntry {
  /** 'groq' (primary default) | 'gemini' (secondary default) | 'openai_compat' | string lain BYOK. */
  providerId: 'groq' | 'gemini' | 'openai_compat' | string;
  /** Base URL OpenAI-compatible. Default: Groq `https://api.groq.com/openai/v1`,
      Gemini `https://generativelanguage.googleapis.com/v1beta/openai` (atau adapter shim). */
  baseUrl: string;
  /** Model id, mis. `llama-3.3-70b-versatile`, `llama-3.1-8b-instant`,
      `gemini-2.0-flash`, `gemini-flash-latest`. */
  model: string;
  apiKeyCipher: string;
  ivBase64: string;
}

interface DailyGoal {
  id: 'current';
  minutesPerDay: 5 | 10 | 15 | 30;
  ratio: { speaking: number; writing: number }; // %, kelipatan 5, jumlah 100
  updatedAt: ISODate;
}

interface Goals {
  id: 'current';
  goals: LearningGoal[];                   // 1..6, default ['daily_conversation']
  updatedAt: ISODate;
}

interface Lesson {
  id: string;
  title: { id: string; en: string };
  description: { id: string; en: string };
  type: 'speaking' | 'writing' | 'mixed' | 'srs_review';
  themeTag: string;                        // 'daily_conversation' | 'travel' | ... | 'exam_prep_IELTS' | ...
  estimatedMinutes: number;                // 5..15
  targetDimensions: Dimension[];
  exerciseIds: string[];
  cefrLevel: CEFRLevel;
  contentVersion: number;
  isOfflineReady: boolean;
}

interface Exercise {
  id: string;
  lessonId: string;
  type: 'read_aloud' | 'shadowing' | 'monologue' |
        'essay' | 'email' | 'journal' | 'sentence_rewrite' |
        'grammar_drill' | 'vocab_drill';
  prompt: { id: string; en: string };
  targetText?: string;                     // untuk speaking
  wordRange?: { min: number; max: number }; // untuk writing
  rubricDimensions: Dimension[];
}

interface Attempt {
  id: string;
  exerciseId: string;
  status: 'in_progress' | 'completed' | 'pending_evaluation' | 'failed';
  startedAt: ISODate;
  completedAt?: ISODate;
  // Speaking:
  transcription?: string;
  perWordScores?: { word: string; score: number; mispronounced: boolean }[];
  pronunciationOverall?: number;            // 0..100 atau null jika "tidak tersedia"
  // Writing:
  text?: string;
  corrections?: Correction[];
  // Common:
  scores?: Partial<Record<Dimension, number>>; // 0..100
  hasAudio: boolean;                        // true bila audioBlobs[id] ada
  fallbackFlags?: { asrOnDevice?: boolean; theoryFallback?: boolean };
}

interface Correction {
  span: { start: number; end: number };
  original: string;
  suggestion: string;
  category: ErrorCategory;
  severity: 'minor' | 'major';
  explanation?: TheoryExplanation;          // di-fetch lazily saat ditap
}

interface TheoryExplanation {
  category: ErrorCategory;
  idText: string;                           // 50..200 kata
  enText?: string;
  examples: { en: string; id: string }[];   // 1..3, ≤25 kata each
  isFallback: boolean;
  generatedAt: ISODate;
}

interface SRSItem {
  id: string;
  itemType: 'vocab' | 'pattern';
  payload: { en: string; id?: string; example?: string };
  intervalDays: number;                    // 1..365
  easeFactor: number;                      // ≥1.3
  repetition: number;
  dueAt: ISODate;
  createdAt: ISODate;
}

interface SRSReview {
  id: number;
  itemId: string;
  score: number;                           // 0..100
  reviewedAt: ISODate;
  syncedAt?: ISODate;
}

interface ConversationSession {
  id: string;
  scenario: string;                        // mis. 'ordering_food'
  startedAt: ISODate;
  endedAt?: ISODate;
  turns: number;
  summary?: ConversationSummary;
}

interface ConversationTurn {
  id: number;
  sessionId: string;
  turnIndex: number;
  speaker: 'learner' | 'tutor';
  text: string;
  audioRef?: string;                       // attemptId untuk audio learner
  errorCategoriesDetected?: ErrorCategory[];
  newVocab?: { en: string; id: string }[];
  createdAt: ISODate;
}

interface ConversationSummary {
  turns: number;
  topErrorCategories: { category: ErrorCategory; count: number }[]; // ≤3
  newVocab: { en: string; id: string }[];                          // ≤10
  suggestions: string[];                                            // ≥3
}

interface PendingDeletion {
  id: number;
  providerId: string;
  payloadRef: string;                      // referensi ke data yang dihapus
  attempts: number;                        // 0..10
  nextAttemptAt: ISODate;
  lastError?: string;
}

interface InsightSnapshot {
  id: number;
  generatedAt: ISODate;
  cards: InsightCard[];                    // 1..3
}

interface InsightCard {
  text: string;                            // ID, 50..280 chars
  variant: 'progress' | 'weakness' | 'goal_completed' | 'streak';
}
```

### Invariants (akan diuji di Correctness Properties)

- `SkillProfile.scores[d]` ∈ [0.0, 100.0] dan tepat 1 angka desimal.
- `SRSItem.intervalDays` ∈ [1, 365].
- `SRSItem.easeFactor` ≥ 1.3.
- `Attempt.scores[d]` ∈ [0, 100] integer.
- `DailyGoal.ratio.speaking + DailyGoal.ratio.writing === 100`, masing-masing kelipatan 5.
- `Goals.goals.length` ∈ [1, 6].
- `Correction.span.start < Correction.span.end` dan span konsisten dengan `Attempt.text`.
- `TheoryExplanation.idText` panjang kata ∈ [50, 200].
- `TheoryExplanation.examples.length` ∈ [1, 3] dan setiap kalimat ≤25 kata.
- `InsightCard.text` panjang karakter ∈ [50, 280].
- `ConversationSummary.turns` ≤ 20.
- `ConversationSummary.newVocab.length` ≤ 10; `topErrorCategories.length` ≤ 3.

---

## Sequence Diagrams – Key Flows

### Onboarding (Req 1)

```mermaid
sequenceDiagram
  autonumber
  participant L as Learner
  participant UI
  participant Core as App Core
  participant Cons as ConsentDialog
  participant AI as AI Orchestrator
  participant DB as Dexie
  L->>UI: Buka aplikasi (first launch)
  UI->>DB: consentRepo.get()
  DB-->>UI: undefined
  UI->>Cons: Tampilkan ConsentDialog (Req 11.2)
  L->>Cons: Setujui
  Cons->>DB: consentRepo.grant()
  UI->>L: Mulai Onboarding_Assessment
  L->>UI: Submit task speaking 1..3 (jika izin mic)
  UI->>AI: ASR + Pronunciation_Scorer per task
  L->>UI: Submit task writing 1..3
  UI->>AI: Grammar_Evaluator per task
  AI-->>Core: per-task scores
  Core->>Core: Aggregate → CEFR_Level + SkillProfile (≤30 detik)
  L->>UI: Pilih 1..6 tujuan (atau timeout 60 detik → daily_conversation)
  Core->>DB: profileStore.save + goalsRepo.save
  UI-->>L: Navigasi ke Dashboard
  Note over UI,DB: Jika user skip → CEFR=B1, scores=50, verified=false (Req 1.5)
  Note over AI,Core: Task gagal evaluasi → status pending_evaluation (Req 1.7)
```

### Speaking Exercise dengan Fallback ASR (Req 2, 12.1)

```mermaid
sequenceDiagram
  autonumber
  participant L as Learner
  participant Rec as AudioRecorder
  participant Orch as ASR Orchestrator
  participant Cloud as ASR_Cloud
  participant OnDev as ASR_OnDevice
  participant Score as Pronunciation_Scorer
  participant TTS as TTS_Engine
  participant DB as Dexie
  L->>Rec: Tekan "Mulai Rekam"
  Rec->>Rec: MediaRecorder start (≤2s)
  L->>Rec: Berhenti / auto-stop 30s (Req 2.9)
  Rec->>Rec: VAD check (Req 2.7)
  alt audio invalid
    Rec-->>L: Pesan ID, minta ulang
  else audio valid
    Rec->>Orch: transcribe(audio)
    par Cloud (10s timeout)
      Orch->>Cloud: POST audio
      Cloud-->>Orch: words+timestamps  (Req 2.2)
    and OnDevice fallback
      Orch--xCloud: timeout/error
      Orch->>OnDev: transcribe (15s timeout, Req 2.3)
      OnDev-->>Orch: words
      Note over Orch: Tampilkan badge "mode offline" (Req 12.1)
    end
    Orch->>Score: alignAndScore(target, hypothesis)
    alt Scorer ≤8s
      Score-->>Orch: overall + perWord (Req 2.4)
    else Scorer fail / >8s
      Score--xOrch: error
      Orch-->>L: Tampilkan transkrip + skor "tidak tersedia" (Req 12.6)
    end
    Orch->>DB: attemptsRepo.complete(...)
    DB-->>L: Render highlight kata <60 (Req 2.5)
  end
  L->>TTS: "Dengarkan model"
  TTS-->>L: Putar audio referensi (≤2s, Req 2.6)
```

### Writing Exercise dengan Theory Explainer (Req 3, 4)

```mermaid
sequenceDiagram
  autonumber
  participant L as Learner
  participant UI as WritingPage
  participant Val as Validator
  participant Eval as Grammar_Evaluator
  participant Theo as Theory_Explainer
  participant DB as Dexie
  L->>UI: Submit tulisan
  UI->>Val: isValidWordCount(text)
  alt out of range (Req 3.6)
    Val-->>L: Pesan ID dengan word count saat ini
  else ok
    UI->>Eval: evaluate(text)  (timeout 15s)
    alt success
      Eval-->>UI: corrections + scores (Req 3.2, 3.5)
      UI->>DB: attemptsRepo.complete(...)
      UI-->>L: Render daftar koreksi
      L->>UI: Tap correction
      UI->>Theo: explain(correction)  (≤2s untuk render UX, ≤5s untuk LLM)
      alt theory ok
        Theo-->>UI: idText, examples
      else theory fail
        Theo-->>UI: fallback template (Req 4.5)
        UI-->>L: Tampilkan badge "fallback"
      end
    else eval fail (>15s atau invalid)  (Req 3.7, 12.3)
      Eval--xUI: error
      UI->>DB: attemptsRepo.markPending(...)
      UI-->>L: Pesan ID + tombol coba lagi (≤3x, jeda ≥30s)
    end
  end
```

### Conversational Tutor Turn (Req 8)

```mermaid
sequenceDiagram
  autonumber
  participant L as Learner
  participant Conv as ConversationPage
  participant Cloud as ASR_Cloud
  participant LLM
  participant TTS
  participant DB
  L->>Conv: Pilih scenario, mulai sesi
  alt offline (Req 8.5)
    Conv-->>L: Disable + pesan ID
  else online
    L->>Conv: Audio turn (1..30s, Req 8.6)
    alt durasi invalid
      Conv-->>L: Pesan ID, history tidak berubah
    else ok
      Conv->>Cloud: transcribe
      Cloud-->>Conv: text
      Conv->>LLM: chat(history + new turn)
      LLM-->>Conv: replyText + errorCats + newVocab (≤4s, Req 8.2)
      Conv->>TTS: speak(replyText)
      TTS-->>L: Audio
      Conv->>DB: appendTurn(session, turn)
    end
    L->>Conv: "Minta bantuan"
    Conv->>LLM: hint(history)  (≤3s)
    LLM-->>Conv: { en≤150, id≤150 } (Req 8.4)
    Note over Conv: Akhir sesi (close manual atau 20 turn)
    Conv->>LLM: summarize(session)
    LLM-->>Conv: ConversationSummary (Req 8.3)
    Conv->>DB: closeSession(summary)
  end
```

### AI Provider Configuration & Fallback Behaviour (Req 14, 12)

```mermaid
sequenceDiagram
  autonumber
  participant L as Learner
  participant Set as SettingsPage
  participant Prov as ProviderRepo
  participant Crypto as WebCrypto
  participant LLMp as LLM Primary (Groq)
  participant LLMs as LLM Secondary (Gemini)
  L->>Set: Masukkan apiKey untuk LLM primary & secondary (panjang 20..512, Req 14.1)
  Set->>Crypto: encrypt(apiKey, deviceKey) untuk masing-masing slot
  Crypto-->>Set: cipher + iv per slot
  Set->>Prov: setLLM('primary', {providerId:'groq', baseUrl, model, cipher, iv})
  Set->>Prov: setLLM('secondary', {providerId:'gemini', baseUrl, model, cipher, iv})
  par Health check kedua slot (Req 14.6)
    Set->>LLMp: ping/health (chat completion ringan)
    Set->>LLMs: ping/health (chat completion ringan)
  end
  alt primary 401/format invalid
    LLMp--xSet: rejected
    Set->>Prov: rollback primary
    Set-->>L: Pesan ID; konfigurasi primary sebelumnya dipertahankan
  else primary ok, secondary gagal sementara
    LLMp-->>Set: ok
    LLMs--xSet: unreachable
    Set-->>L: Aktif dengan banner peringatan secondary tidak tersedia
  else keduanya ok
    LLMp-->>Set: ok
    LLMs-->>Set: ok
    Set-->>L: Aktif (≤2s pada panggilan berikutnya, Req 14.5)
  end
  Note over Set,LLMp: Tanpa LLM primary valid → Grammar_Evaluator/Theory/Conversation disabled (Req 14.3)
  Note over Set,LLMp: Tanpa ASR_Cloud → ASR_OnDevice default + indikator (Req 14.4)
```

### Privacy: Hapus Semua Data (Req 11)

```mermaid
sequenceDiagram
  autonumber
  participant L as Learner
  participant Set as SettingsPage
  participant DB as Dexie
  participant Q as PendingDeletion Queue
  participant P as AI Provider
  L->>Set: Tekan "Hapus semua data"
  Set-->>L: Dialog konfirmasi (Req 11.9)
  L->>Set: Konfirmasi
  Set->>DB: db.delete()  (≤10s, Req 11.10)
  par Penghapusan eksternal
    Set->>P: DELETE user data (provider yang mendukung)
    alt sukses ≤60s
      P-->>Set: 200
    else gagal
      Set->>Q: enqueue request
      loop retry ≤10x, jeda ≤24h
        Q->>P: retry DELETE
      end
    end
  end
  Set-->>L: Konfirmasi penghapusan + status pending (Req 11.11)
```

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Domain Services dirancang sebagai pure functions sehingga property-based testing (PBT) cocok dan murah dijalankan ratusan iterasi. AI/ML Integration Layer diuji dengan adapter di-mock agar logika fallback dan parser respons dapat di-PBT-kan tanpa biaya panggilan eksternal. Layer UI murni (animasi, tema CSS) dan integrasi nyata ke layanan cloud diuji terpisah dengan example-based, snapshot, atau integration tests (lihat Testing Strategy).

Properti di bawah merupakan hasil konsolidasi dari prework. Setiap properti memberi nilai validasi unik dan secara kolektif menutupi kriteria penerimaan testable.

### Property 1: Skill_Profile updater invariants

*For any* dimensi `d`, skor sebelumnya `prev` ∈ [0, 100], dan skor exercise `score` ∈ [0, 100], fungsi `updateDimension(prev, score)` SHALL menghasilkan nilai `next` yang memenuhi: `next = round1(0.7*prev + 0.3*score)`, `next` ∈ [0.0, 100.0], dan `next` memiliki paling banyak satu angka desimal. Lebih lanjut, untuk semua history exercise yang panjangnya `n` pada dimensi `d`, predikat `isVerified(d) === (n >= 5)`.

**Validates: Requirements 5.1, 5.4, 1.3**

### Property 2: SM-2 scheduler invariants

*For any* `SRSItem` valid, skor `q` ∈ [0, 100], dan waktu `now`, fungsi `schedule(item, q, now)` SHALL menghasilkan item baru `next` yang memenuhi: `next.intervalDays` ∈ [1, 365], `next.easeFactor` ≥ 1.3, `next.dueAt = now + next.intervalDays days`. Lebih lanjut, jika `q ≤ 60` maka `next.intervalDays === 1` dan `next.dueAt = now + 1 day`. Untuk inisialisasi, `initItem(now).intervalDays === 1` dan `easeFactor === 2.5`.

**Validates: Requirements 7.1, 7.2, 7.4**

### Property 3: SRS sync preserves all reviews

*For any* himpunan offline `SRSReview` dan barisan kegagalan-lalu-sukses retry, setelah fungsi `sync(reviews, retries)` selesai, himpunan reviews yang persisted di storage SHALL sama dengan union seluruh reviews yang dimasukkan, tanpa duplikasi (deduplikasi berdasarkan `(itemId, reviewedAt)`).

**Validates: Requirements 7.6**

### Property 4: Daily curriculum ranker invariants

*For any* katalog `Lesson` non-kosong, `SkillProfile` valid, daftar `goals` non-kosong, target menit `T` ∈ {5,10,15,30}, dan rasio `r = {speaking, writing}` valid, fungsi `rankDailyLessons(...)` SHALL menghasilkan daftar `R` yang memenuhi semua hal berikut secara bersamaan:
1. `3 ≤ |R| ≤ 5`.
2. Tiga dimensi terendah pada `SkillProfile` masing-masing memiliki minimal satu lesson di `R` yang menargetkannya.
3. Jika `goals` mengandung `exam_prep_IELTS` atau `exam_prep_TOEFL`, terdapat ≥1 lesson di `R` dengan `themeTag` yang sesuai.
4. Jika `goals` mengandung `daily_conversation`, ≥50% lesson di `R` memiliki `themeTag` ∈ {conversation, daily_vocab}.
5. `|Σ estimatedMinutes(R) − T| / T ≤ 0.20`.
6. Output deterministik: panggilan ulang dengan input identik menghasilkan urutan identik.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 13.2**

### Property 5: Pronunciation alignAndScore invariants

*For any* teks target non-kosong dan barisan token hipotesis ASR `WordToken[]`, fungsi `alignAndScore(target, hypothesis)` SHALL menghasilkan output yang memenuhi: `overall` ∈ [0, 100]; setiap entri `perWord[i].score` ∈ [0, 100]; `perWord[i].mispronounced === (perWord[i].score < 60)`; banyak entri `perWord` sama dengan banyak token target setelah tokenisasi.

**Validates: Requirements 2.4, 2.5**

### Property 6: Audio input validators

*For any* durasi rekaman dalam milidetik `dms` ≥ 0 dan barisan sampel RMS `s[]` dengan threshold `t`, validator audio SHALL menolak input iff `dms < 500` ATAU jumlah kumulatif waktu di mana `s[i] > t` kurang dari 300 ms (Req 2.7); auto-stop SHALL menjamin durasi efektif `min(dms, 30000)` (Req 2.9). Untuk percakapan, validator `isValidConversationDuration(dms)` SHALL menerima iff `1000 ≤ dms ≤ 30000` (Req 8.6).

**Validates: Requirements 2.7, 2.9, 8.6**

### Property 7: Word count and content length validators

*For any* string `text`, validator `isValidWordCount(text)` SHALL menerima iff `20 ≤ countWords(text) ≤ 2000` (Req 3.6); untuk Theory, `enforceLength(text)` SHALL menjamin output mempunyai jumlah kata ∈ [50, 200] atau ditandai `isFallback=true` (Req 4.1, 4.4); untuk examples, post-enforcer SHALL menjamin `1 ≤ examples.length ≤ 3` dan setiap kalimat memiliki ≤ 25 kata (Req 4.2); untuk hint percakapan, `truncateHint(s)` SHALL menghasilkan string dengan panjang ≤ 150 karakter (Req 8.4).

**Validates: Requirements 3.6, 4.1, 4.2, 4.4, 8.4**

### Property 8: Grammar evaluator response schema (multi-provider)

*For any* respons mentah dari LLM yang berasal dari **Groq (primary) ATAU Google Gemini (secondary)**, parser `parseGrammarResponse(raw)` — setelah normalisasi response shape per provider — SHALL menghasilkan dua hasil yang mungkin: (a) `Ok(corrections, scores)` di mana setiap correction memenuhi `span.start < span.end`, `span.start ≥ 0`, `category` ∈ enum 10 nilai, `severity` ∈ {minor, major}, dan setiap skor pada empat dimensi (grammar, vocabulary, writing_coherence, writing_mechanics) adalah integer ∈ [0, 100]; ATAU (b) `Err(reason)` tanpa side-effect persistensi. Hasil `Ok` SHALL ekuivalen secara semantik tanpa memandang provider asal — yaitu untuk input prompt yang sama dan respons yang valid menurut skema target masing-masing provider, struktur output yang dilihat pemanggil (`corrections`, `scores`) SHALL berbentuk identik.

**Validates: Requirements 3.2, 3.3, 3.5, 14.5**

### Property 9: Theory fallback resolver

*For any* `ErrorCategory c`, fungsi `resolveTheoryFallback(c)` SHALL menghasilkan `TheoryExplanation` yang memenuhi: `idText` panjang kata ∈ [50, 200], `examples.length` ∈ [1, 3] dengan setiap kalimat ≤ 25 kata, dan `isFallback === true`. Resolver tersedia untuk seluruh 10 kategori.

**Validates: Requirements 4.5**

### Property 10: Feature availability gate

*For any* state `(consentGranted, isOnline, hasLLMConfig, hasASRCloudConfig, isOnDeviceASRReady)`, fungsi `featureGate(state)` SHALL menghasilkan matriks fitur yang memenuhi: `grammarEvaluator` aktif iff `consentGranted ∧ isOnline ∧ hasLLMConfig`; `theoryExplainer` aktif iff `consentGranted ∧ isOnline ∧ hasLLMConfig`; `conversation` aktif iff `consentGranted ∧ isOnline ∧ hasLLMConfig`; `speakingOnDevice` aktif iff `isOnDeviceASRReady`; `srsReview` aktif selalu; `lessonOffline` aktif iff `lessonIsCached`. Saat `hasASRCloudConfig === false`, default ASR SHALL `on_device`.

**Validates: Requirements 11.3, 12.4, 14.3, 14.4**

### Property 11: AI orchestrator fallback and retry bounds

*For any* skenario panggilan AI dengan kombinasi flag `(cloudFails, onDeviceAvailable, scorerFails, evalFails)` dan kebijakan retry `(maxAttempts, gapMs)`, orchestrator SHALL memenuhi seluruh invariant berikut:
- ASR: jika `cloudFails ∧ onDeviceAvailable`, hasil = transkripsi on-device + flag `offlineFallback=true`, audio mentah dipertahankan dalam memori sesi (Req 12.1).
- ASR retry: jika `cloudFails ∧ ¬onDeviceAvailable`, jumlah percobaan ≤ 3 dan jeda antar percobaan ≥ 2000 ms (Req 12.2).
- Grammar retry: jika `evalFails`, draft tulisan dipersistensi sebelum retry, jumlah percobaan ≤ 3, jeda ≥ 30000 ms (Req 12.3, 3.7).
- Pronunciation: jika `scorerFails ∨ scorerTimeout > 8000`, attempt diselesaikan dengan `pronunciationOverall = null`, transkrip dipersist (Req 12.6).

**Validates: Requirements 12.1, 12.2, 12.3, 12.6, 3.7**

### Property 12: Pending deletion queue backoff

*For any* barisan `n` kegagalan permintaan delete pada penyedia, scheduler antrian SHALL memenuhi: `attempts ≤ 10`; `nextAttemptAt[i+1] − nextAttemptAt[i] ≤ 86_400_000 ms`; barisan jeda antar percobaan monoton tidak menurun hingga cap 24 jam; status pending tampil hingga sukses atau attempts mencapai 10.

**Validates: Requirements 11.11**

### Property 13: Dashboard aggregator and insight constraints

*For any* history `H` dan tanggal `now`, dashboard aggregator SHALL menghasilkan ringkasan yang memenuhi: `lessonCount7d = |{a ∈ H | completed ∧ a.completedAt ∈ [now-7d, now]}|`; `totalMinutes7d = Σ duration(a)` untuk subset yang sama; `dueCount = |{i ∈ srsItems | i.dueAt ≤ now}|`. Generator Insight_Card SHALL menghasilkan `cards` dengan `1 ≤ |cards| ≤ 3` dan `50 ≤ length(card.text) ≤ 280` untuk setiap kartu, dalam Bahasa Indonesia.

**Validates: Requirements 9.1, 9.2**

### Property 14: History selector and detail gating

*For any* history `H` dengan ukuran `n` dan halaman `p`, paginator SHALL menghasilkan halaman dengan ≤ 20 entri dan urutan menurun berdasarkan `completedAt`; gabungan seluruh halaman tepat sama dengan `H` (tanpa kehilangan/duplikasi). Untuk detail Exercise, predikat `canShowDetail(attempt)` SHALL bernilai `true` iff `(transcription ∨ text) ∧ corrections ∧ explanations` ketiganya tersedia (Req 9.4); selain itu UI SHALL menampilkan pesan tanpa render parsial (Req 9.5).

**Validates: Requirements 9.3, 9.4**

### Property 15: Configuration value validators

*For any* string `k`, `isValidApiKey(k)` SHALL menerima iff `20 ≤ length(k) ≤ 512` (Req 14.1). *For any* pasangan `{speaking, writing}`, `isValidRatio` SHALL menerima iff keduanya kelipatan 5, masing-masing ∈ [0, 100], dan jumlahnya tepat 100 (Req 13.3). *For any* nilai target harian `t`, `isValidDailyTarget` SHALL menerima iff `t ∈ {5, 10, 15, 30}` (Req 13.1). *For any* nilai font scale `f`, `snapFontScale(f)` SHALL menghasilkan output ∈ {0.75, 1.0, 1.25, 1.5, 1.75, 2.0} (Req 10.5). *For any* sequence simpan-konfigurasi `cfg₁, cfg₂, …` dengan flag accept/reject pada panggilan health, state akhir SHALL sama dengan konfigurasi terakhir yang accepted (rollback pada reject, Req 14.6).

**Validates: Requirements 14.1, 13.3, 13.1, 10.5, 14.6**

### Property 16: Retention policy

*For any* `Attempt` dengan `completedAt = c` dan `now = t`, predikat `shouldRetain(attempt, t)` SHALL bernilai `true` iff `t − c < 365 days` ATAU Learner belum memicu penghapusan eksplisit. Tidak ada attempt yang dihapus otomatis sebelum 365 hari sejak completion.

**Validates: Requirements 9.6**

### Property 17: WCAG contrast in palette

*For any* pasangan token `(fg, bg)` yang dipasangkan dalam tema `light` atau `dark`, rasio kontras WCAG 2.1 SHALL ≥ 4.5 untuk teks normal dan ≥ 3.0 untuk teks besar (≥ 18 pt atau ≥ 14 pt bold).

**Validates: Requirements 10.6**

### Property 18: Multi-provider LLM fallback invariants

*For any* skenario panggilan LLM dengan dua slot terkonfigurasi (`primary` dan `secondary`) dan kombinasi flag respons `(primaryOutcome, secondaryOutcome)` di mana setiap `outcome` ∈ {`ok`, `timeout`, `5xx`, `429`, `auth`, `network`, `schema_invalid`}, orchestrator multi-provider SHALL memenuhi seluruh invariant berikut:

1. **Transient failover**: jika `primaryOutcome ∈ {timeout, 5xx, 429, network, schema_invalid}` dan `secondary` terkonfigurasi, orchestrator SHALL menginvokasi secondary dalam ≤ 2000 ms setelah primary failure ter-deteksi (di atas latensi panggilan, bukan termasuk timeout primary).
2. **Auth permanent skip**: jika `primaryOutcome === auth` (401/403), maka untuk seluruh panggilan LLM berikut dalam sesi (tab) yang sama, orchestrator SHALL melompati primary dan langsung memanggil secondary; flag `primaryAuthFailed` bertahan hingga reload tab atau Settings save berikutnya.
3. **No concurrency**: untuk satu panggilan logis, jumlah panggilan provider yang aktif secara bersamaan SHALL = 1; tidak ada panggilan paralel ke primary dan secondary untuk request logis yang sama (mencegah double-charge / double-quota-burn).
4. **Both fail**: jika `primaryOutcome` dan `secondaryOutcome` keduanya non-`ok` setelah retry/failover dalam batas timeout fitur, orchestrator SHALL mengembalikan `Err({ reason: 'all_providers_failed', primary, secondary })` tanpa side-effect persistensi sebagian, dan UI menampilkan pesan ID dengan opsi coba lagi.
5. **Rate-limit cooldown**: jika `primaryOutcome === 429`, untuk panggilan LLM berikutnya dalam jendela 60 detik orchestrator SHALL merutekan ke secondary terlebih dulu; setelah cooldown berakhir, primary kembali ke posisi pertama.

**Validates: Requirements 14.5, 14.6, 12.3**

---

## Error Handling

Strategi error handling dipetakan langsung dari Requirement 12 dan diperkuat di setiap layer.

### 1. Klasifikasi Kesalahan

| Kelas | Contoh | Penanganan |
|---|---|---|
| **Transient network** | timeout, 503, koneksi putus tengah panggilan | Retry dengan exponential backoff sesuai batas per fitur. |
| **Authorization / API key** | 401, 403, key invalid | Tidak retry; rollback ke konfigurasi sebelumnya, pesan ID arahkan ke Settings (Req 14.6). |
| **Schema invalid** | LLM mengembalikan JSON tidak sesuai Zod schema | Hitung sebagai kegagalan; retry sesuai batas; jika tetap gagal, fallback (Theory) atau pending state (Grammar). |
| **Permission** | mic ditolak, IndexedDB quota exceeded | Tampilkan instruksi pemulihan; disable kontrol terkait. |
| **Storage** | IndexedDB write fail | Retry sekali; jika gagal, simpan in-memory dan tunjukkan banner non-blocking. |
| **Validasi input** | tulisan <20 kata, audio <0.5s, ratio ≠100 | Tolak sebelum panggilan AI; pesan ID jelas; preserve input. |
| **Provider quota** | 429 | Pesan ID khusus quota; jeda backoff lebih panjang. **Catatan free-tier**: 429 dari penyedia gratis (mis. Groq) adalah kondisi normal pada limit per-menit, **bukan kegagalan untuk diperingatkan ke Learner**. Orchestrator melakukan failover senyap ke secondary (Gemini) sesuai Section 4.6; Learner hanya melihat pesan kesalahan **jika kedua provider gagal** dalam panggilan logis yang sama. |

### 2. Pola Retry per Fitur

| Fitur | Timeout | Retry maks | Jeda min | Fallback |
|---|---|---|---|---|
| ASR_Cloud | 10 s | 3 | 2 s | ASR_OnDevice (jika tersedia) |
| ASR_OnDevice | 15 s | 1 | – | Pesan + tombol coba lagi |
| Pronunciation_Scorer | 8 s | 0 | – | Tampil transkrip + skor "tidak tersedia" |
| Grammar_Evaluator | 15 s | 3 | 30 s | Pending state, draft preserved |
| Theory_Explainer | 5 s | 1 | – | Template fallback per kategori, badge fallback |
| Conversation Tutor | 4 s/turn | 1 per turn | – | Pesan + retry tombol |
| TTS Web Speech | 2 s | 0 | – | Pesan jika unsupported |

Semua retry menggunakan `AbortController` agar audio mentah dipertahankan, dan menampilkan progress UI yang dapat dibatalkan oleh Learner.

### 3. Pesan kepada Learner

- Pesan kesalahan utama selalu Bahasa Indonesia (Req 4 implied dan Req 12.4).
- Setiap pesan menyertakan: penjelasan singkat, langkah pemulihan, dan opsi tindakan (coba lagi, buka pengaturan, lewati).
- Indikator persisten: badge "Mode Offline" saat fallback aktif (Req 12.1) dan banner "Fitur memerlukan koneksi" untuk kontrol disabled (Req 12.4).
- Tidak ada toast yang menghilang sebelum Learner membaca; minimal 6 detik atau aksi eksplisit.
- **Failover LLM senyap**: kegagalan transient pada provider primary (timeout/5xx/429) yang ber-failover sukses ke secondary **TIDAK** memicu toast atau banner — Learner hanya melihat hasil akhir. Indikator kondisi provider hanya muncul saat Settings dibuka, atau saat **kedua** provider gagal pada satu panggilan logis (Section 4.6).

### 4. Kontrak Antar Layer

- Adapter tidak pernah `throw` keluar dari layer-nya; selalu mengembalikan `Result<T, AIError>` (tagged union). Domain Services tidak menangani `AIError`—mereka hanya menerima nilai valid.
- Repositori Dexie membungkus exception ke `Result<T, StorageError>`; UI bertanggung jawab menampilkan pesan.
- Validator domain selalu mengembalikan `{ ok, reason }` dan tidak melempar.

### 5. Logging dan Telemetri

- Logging hanya lokal (console + opt-in `ring buffer` 200 entri di IndexedDB untuk diagnosa Learner).
- Tidak ada telemetry dikirim ke pihak ketiga; sesuai prinsip privasi single-user (Req 11).

---

## Privacy and Data Lifecycle

Penjabaran arsitektur privasi yang memenuhi Requirement 11.

### 1. Penyimpanan Persisten

Hanya IndexedDB pada origin aplikasi yang menyimpan data Learner. `localStorage`, `sessionStorage`, dan cookies **tidak** digunakan untuk data domain (theme/lang/fontScale boleh, karena bersifat preferensi UI non-sensitif, namun proyek ini memilih IndexedDB untuk konsistensi). Service worker tidak meng-cache audio Learner atau tulisan Learner.

### 2. Konsen Pertama Kali

`ConsentDialog` muncul sebelum panggilan AI eksternal pertama. Berisi:
- Kategori data yang diproses (transkrip, tulisan, koreksi).
- Tujuan (evaluasi, transkripsi, koreksi).
- Daftar penyedia AI yang akan menerima data (mengambil dari `providerStore`).
- Tombol "Setuju" / "Tolak"; tolak → fitur AI eksternal dinonaktifkan, fitur on-device tetap (Req 11.3).

### 3. Audio Lifecycle

```mermaid
stateDiagram-v2
  [*] --> RawAudioInMemory: Stop recording
  RawAudioInMemory --> ProcessingASR: send to ASR
  ProcessingASR --> Scoring: transcription ready
  Scoring --> Decision: score ready
  Decision --> Discarded: persistAudio=false
  Discarded --> [*]: ≤5s after scoring (Req 11.4)
  Decision --> Persisted: persistAudio=true
  Persisted --> [*]: until explicit delete (Req 11.6)
  Persisted --> BulkPurge: user toggles persistAudio=false
  BulkPurge --> [*]: ≤10s (Req 11.5)
```

Audio dipisah ke object store `audioBlobs` agar `purgeAll()` cepat (single object store clear).

### 4. Encryption-at-Rest untuk API Key

API key Learner dienkripsi dengan WebCrypto AES-GCM. `deviceKey` dihasilkan saat first-launch via `crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false /* non-extractable */, ['encrypt','decrypt'])` dan disimpan di IndexedDB sebagai `CryptoKey` yang non-extractable. Ini memberi defense-in-depth: meskipun bukan TEE, `apiKeyCipher` di IndexedDB tidak dapat didekripsi tanpa akses ke `CryptoKey` di origin yang sama.

### 5. Export & Hapus

- **Export (Req 11.7–11.8)**: `exporter.exportAll()` menulis ke memory stream JSON, kemudian `Blob` final diberikan ke `URL.createObjectURL` hanya jika selesai sukses; jika gagal di tengah, blob dibuang dan tidak ada file diunduh (atomic).
- **Hapus semua (Req 11.9–11.11)**: konfirmasi dialog → `db.delete()` (Dexie membersihkan seluruh object stores) → enqueue request DELETE ke setiap penyedia yang mendukung penghapusan → status pending visible di Settings.

### 6. Akses Pihak Ketiga

Setiap panggilan ke penyedia AI eksternal:
1. Header `Authorization` dibangun in-memory dari decrypt API key, **tidak** ditulis ke log.
2. Header `Cache-Control: no-store` untuk mencegah caching SW.
3. Body request dimoderasi sesuai kebutuhan minimal (mis. transkrip saja, bukan audio mentah, kecuali untuk endpoint ASR cloud).
4. Tidak ada beacon/analitik ditambahkan oleh aplikasi.

---

## Testing Strategy

### Layered Test Plan

| Layer | Pendekatan dominan |
|---|---|
| Domain Services | **Property-based testing (fast-check)** dengan minimum 100 iterasi/properti. |
| AI Integration Layer | Property test + example test pada parser dan orchestrator (adapter di-mock). |
| Storage Layer | Integration test pada `fake-indexeddb` + smoke test atomicity. |
| UI Components | React Testing Library (interaksi), snapshot terbatas pada layout kritis. |
| PWA & Aksesibilitas | Playwright + Lighthouse + `axe-core`. |
| End-to-end | Playwright pada skenario kunci: onboarding, speaking offline, writing, conversation, hapus data. |

### Property-Based Testing Configuration

- Library: **fast-check** (TypeScript, kompatibel dengan Vitest).
- Setiap property test wajib memiliki komentar tag:

  ```ts
  /**
   * Feature: personalized-english-learning-app, Property 2: SM-2 scheduler invariants
   */
  test('schedule keeps interval within [1,365] and EF >= 1.3', () => {
    fc.assert(fc.property(arbItem, fc.integer({min:0,max:100}), arbDate, (item, q, now) => {
      const next = schedule(item, q, now);
      return next.intervalDays >= 1 && next.intervalDays <= 365 && next.easeFactor >= 1.3;
    }), { numRuns: 200 });
  });
  ```

- Generator domain custom:
  - `arbDimension`, `arbSkillProfile`, `arbLessonCatalog`, `arbAttemptHistory`.
  - `arbWordToken` untuk hipotesis ASR.
  - `arbErrorCategory`.
- Setiap properti minimal **100 iterasi**; properti yang murah ≥200 iterasi.
- Shrinking otomatis fast-check akan menghasilkan counterexample minimal saat gagal.

### Property → Test Mapping (ringkas)

| Property | File test | Library |
|---|---|---|
| 1 Skill_Profile updater | `tests/property/profile.spec.ts` | fast-check |
| 2 SM-2 scheduler | `tests/property/srs-scheduler.spec.ts` | fast-check |
| 3 SRS sync | `tests/property/srs-sync.spec.ts` | fast-check + fake-indexeddb |
| 4 Curriculum ranker | `tests/property/curriculum-ranker.spec.ts` | fast-check |
| 5 Pronunciation alignAndScore | `tests/property/pronunciation.spec.ts` | fast-check |
| 6 Audio validators | `tests/property/audio-validators.spec.ts` | fast-check |
| 7 Word-count / length validators | `tests/property/length-validators.spec.ts` | fast-check |
| 8 Grammar response parser (multi-provider, post-normalization) | `tests/property/grammar-parser.spec.ts` | fast-check + Zod (Groq + Gemini fixtures) |
| 9 Theory fallback resolver | `tests/property/theory-fallback.spec.ts` | fast-check |
| 10 Feature gate | `tests/property/feature-gate.spec.ts` | fast-check |
| 11 AI orchestrator fallback | `tests/property/orchestrator.spec.ts` | fast-check (timers di-mock) |
| 12 Pending deletion backoff | `tests/property/deletion-queue.spec.ts` | fast-check |
| 13 Dashboard aggregator + insights | `tests/property/dashboard.spec.ts` | fast-check |
| 14 History pagination + gating | `tests/property/history.spec.ts` | fast-check |
| 15 Config validators | `tests/property/config-validators.spec.ts` | fast-check |
| 16 Retention policy | `tests/property/retention.spec.ts` | fast-check |
| 17 WCAG contrast | `tests/property/wcag-contrast.spec.ts` | fast-check + `wcag-contrast` |
| 18 Multi-provider LLM fallback | `tests/property/multi-provider-fallback.spec.ts` | fast-check (timers + provider adapters di-mock) |

### Example-Based and Edge-Case Tests

- Default values (skip onboarding, theme default light, lang default ID) – Vitest unit tests.
- UI flow seperti permission denied, offline conversation start, render empty states – Playwright + RTL.
- Snapshot terbatas: `<TheoryPanel>` dwibahasa pada 360 px, `<SkillRadar>` enam dimensi dengan label unverified.

### Integration Tests

- ASR cloud: 1–2 panggilan ke endpoint yang dikonfigurasi (skip di CI bila key tidak tersedia).
- Grammar evaluator: 1–2 panggilan; verifikasi bahwa parser menerima respons.
- Export 500 MB: dijalankan dalam test environment dengan mock data; bukan property test.

### Smoke Tests

- Lighthouse PWA (Req 10.8) – manifest valid, SW terdaftar, offline shell loads.
- `localStorage` lint guard – memastikan kode domain tidak menulis data Learner ke `localStorage`/`sessionStorage` (Req 11.1).

### Performance Budgets (informatif, bukan PBT)

| Metrik | Target |
|---|---|
| Dashboard first paint | ≤ 2 s pada koneksi 3G simulasi |
| Update Skill_Profile setelah evaluasi | ≤ 2 s (Req 5.1) |
| Switch tema | ≤ 1 s (Req 10.2) |
| Re-enable kontrol saat online kembali | ≤ 5 s (Req 12.5) |

Performance dievaluasi via Playwright + Web Vitals API pada test e2e, bukan property test.

### CI Gating

- Property tests gagal → CI merah.
- `axe-core` violations critical/serious → CI merah.
- Lighthouse PWA score < 90 → warning (gating opsional saat refinement aksesibilitas).

---

## Open Questions / Future Refinements

1. **On-device ASR model size** – Whisper-tiny ~75 MB. Apakah Learner mau menerima unduhan awal? Default: lazy + opt-in pada langkah onboarding pertama.
2. **TTS kualitas native** – Web Speech API kualitasnya tergantung OS; jika Learner ingin kualitas konsisten, dapat tambahkan opsi cloud TTS (OpenAI TTS, ElevenLabs) di Settings (Req 14 dapat diperluas).
3. **Curriculum content authoring** – katalog Lesson awal bisa di-bundle (precache) atau dihasilkan oleh LLM saat onboarding; yang pertama lebih ramah offline; perlu konfirmasi untuk fase implementasi tasks.

### Resolved decisions

- **LLM provider stack** — *Resolved.* Default stack adalah **Groq (primary, OpenAI-compatible) + Google Gemini (secondary fallback)**. Keduanya memiliki tier gratis; rasional, mekanisme failover, dan bentuk konfigurasi tercantum pada bagian "Multi-Provider Fallback Strategy" (4.6) dan model `ProviderConfig`. Langkah operasional pengambilan kunci API akan ditulis pada implementation guide selama fase implementasi (lihat task placeholder di `tasks.md`).
- **Cloud ASR provider** — *Resolved.* Default adalah **Groq Whisper Large V3 / Distil-Whisper** (free tier). Tidak ada secondary cloud ASR; fallback tetap ke ASR_OnDevice sesuai Req 12.1.

