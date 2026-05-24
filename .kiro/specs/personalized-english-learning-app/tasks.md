# Implementation Plan: Personalized English Learning App

## Overview

Rencana implementasi ini mengubah desain menjadi serangkaian langkah pemrograman inkremental untuk PWA single-user yang dibangun dengan React 18 + TypeScript + Vite, Tailwind, Zustand, Dexie (IndexedDB), Workbox, Recharts, react-i18next, transformers.js (Whisper on-device), adapter LLM OpenAI-compatible, dan Web Speech API TTS. Verifikasi dilakukan dengan Vitest + fast-check (property-based tests, ≥100 iterasi), React Testing Library, fake-indexeddb, dan Playwright.

Setiap task membangun di atas task sebelumnya dan diakhiri dengan wiring antar komponen, agar tidak ada kode menggantung. Sub-task pengujian ditandai dengan `*` (opsional untuk MVP, tetapi tetap disarankan untuk validasi properti yang dibangun di design).

Konvensi:

- Path sumber relatif terhadap `src/` sesuai modul di design (`src/ui`, `src/core`, `src/domain`, `src/ai`, `src/storage`, `src/pwa`, `src/tests`).
- Tag traceability `_Requirements: X.Y_` mengacu ke nomor klausa acceptance criteria pada `requirements.md`.
- Tag `**Validates: Requirements …**` pada task PBT mengacu pada properti di `design.md` (Property 1–18, termasuk Property 18 multi-provider LLM fallback).
- Semua pesan UX utama wajib tersedia dalam Bahasa Indonesia (Req 4, Req 12.4).

## Tasks

- [x] 1. Inisialisasi proyek, tooling, dan struktur modul
  - [x] 1.1 Bootstrap proyek Vite + React 18 + TypeScript dengan Tailwind dan ESLint/Prettier
    - Inisialisasi `package.json`, `tsconfig.json`, `vite.config.ts` (alias `@/` → `src/`), `tailwind.config.ts`, `postcss.config.cjs`
    - Tambah dependensi runtime: `react`, `react-dom`, `react-router-dom`, `zustand`, `immer`, `dexie`, `react-i18next`, `i18next`, `recharts`, `zod`, `@xenova/transformers`, `workbox-window`, `vite-plugin-pwa`
    - Tambah devDependencies: `vitest`, `@vitest/coverage-v8`, `@testing-library/react`, `@testing-library/jest-dom`, `fast-check`, `fake-indexeddb`, `@playwright/test`, `axe-core`, `wcag-contrast`, `eslint`, `prettier`, `typescript`, `@types/*`
    - Buat skeleton folder `src/ui`, `src/core`, `src/domain`, `src/ai`, `src/storage`, `src/pwa`, `src/tests/{unit,property,e2e}`
    - Konfigurasi script: `dev`, `build`, `preview`, `test`, `test:property`, `test:e2e`, `lint`, `typecheck`
    - _Requirements: 10.7, 10.8_

  - [x] 1.2 Definisikan tipe domain dan enum bersama
    - Buat `src/domain/types.ts` berisi type alias `Dimension`, `CEFRLevel`, `LearningGoal`, `ErrorCategory`, `ISODate`
    - Buat `src/domain/entities.ts` berisi interface `SkillProfile`, `UIPrefs`, `ConsentRecord`, `ProviderConfig`, `DailyGoal`, `Goals`, `Lesson`, `Exercise`, `Attempt`, `Correction`, `TheoryExplanation`, `SRSItem`, `SRSReview`, `ConversationSession`, `ConversationTurn`, `ConversationSummary`, `PendingDeletion`, `InsightSnapshot`, `InsightCard` sesuai data model di design
    - Tambah konstanta `DIMENSIONS`, `CEFR_LEVELS`, `LEARNING_GOALS`, `ERROR_CATEGORIES`
    - _Requirements: 1.3, 5.2, 5.4, 7.1, 7.2, 9.6, 13.1, 13.3, 14.1_

  - [x] 1.3 Konfigurasi Vitest, fast-check, dan utilitas test domain
    - Buat `vitest.config.ts` dengan environment `jsdom`, setup `src/tests/setup.ts` (jest-dom matchers, fake-indexeddb shim)
    - Tambah `src/tests/property/_arbitraries.ts` dengan generator `arbDimension`, `arbSkillProfile`, `arbScore`, `arbDate`, `arbWordToken`, `arbErrorCategory`, `arbLessonCatalog`, `arbAttemptHistory`, `arbSRSItem`
    - Default `numRuns` ≥ 100 (≥ 200 untuk properti murah) sesuai Testing Strategy
    - _Requirements: dukungan PBT untuk Properties 1–18_

- [x] 2. Pure domain validators dan property tests fondasi
  - [x] 2.1 Implementasi `domain/validation` validators
    - Buat `src/domain/validation/wordCount.ts` → `isValidWordCount(text)` (20–2000 kata) → `{ ok, words, reason? }`
    - Buat `src/domain/validation/audio.ts` → `isValidAudioDuration(ms)` (500–30000), `isValidAudioActivity(rms[], threshold)` (≥300 ms kumulatif), `clampRecordingDurationMs(ms)` (auto-stop 30s), `isValidConversationDuration(ms)` (1000–30000)
    - Buat `src/domain/validation/ratio.ts` → `isValidRatio({speaking, writing})` (kelipatan 5, jumlah 100)
    - Buat `src/domain/validation/config.ts` → `isValidApiKey(s)` (20–512), `isValidDailyTarget(t)` (∈ {5,10,15,30}), `snapFontScale(f)` (∈ {0.75,1,1.25,1.5,1.75,2})
    - Buat `src/domain/validation/text.ts` → `enforceTheoryLength(words, [50,200])`, `truncateHint(s, 150)`, `countWords(s)`
    - _Requirements: 2.7, 2.9, 3.6, 4.1, 4.2, 4.4, 8.4, 8.6, 10.5, 13.1, 13.3, 14.1_

  - [x] 2.2 Property test validator audio dan content length
    - **Property 6: Audio input validators** dan **Property 7: Word count and content length validators**
    - File: `src/tests/property/audio-validators.spec.ts`, `src/tests/property/length-validators.spec.ts`
    - **Validates: Requirements 2.7, 2.9, 3.6, 4.1, 4.2, 4.4, 8.4, 8.6**

  - [x] 2.3 Property test validator konfigurasi
    - **Property 15: Configuration value validators**
    - File: `src/tests/property/config-validators.spec.ts`
    - **Validates: Requirements 10.5, 13.1, 13.3, 14.1**

- [x] 3. Domain Skill_Profile updater dan verification
  - [x] 3.1 Implementasi `domain/profile`
    - Buat `src/domain/profile/updater.ts` → `updateDimension(prev, score)` = `round1(0.7*prev + 0.3*score)`, clamp [0,100]
    - Buat `src/domain/profile/verification.ts` → `evaluatedCount(history, dim)`, `isVerified(count)` ⇔ `count >= 5`
    - Buat `src/domain/profile/aggregate.ts` → `applyExerciseScore(profile, dim, score) → SkillProfile` (immutable), `bumpEvaluatedCount`
    - _Requirements: 5.1, 5.4, 1.3_

  - [x] 3.2 Property test Skill_Profile updater
    - **Property 1: Skill_Profile updater invariants**
    - File: `src/tests/property/profile.spec.ts`
    - **Validates: Requirements 1.3, 5.1, 5.4**

- [x] 4. Domain SM-2 SRS scheduler
  - [x] 4.1 Implementasi `domain/srs/scheduler.ts`
    - `initItem(now)` → `intervalDays=1, easeFactor=2.5, repetition=0, dueAt=now+1d`
    - `schedule(item, score, now)` → mapping `q = round(score/20)` ke skala SM-2 0–5; `q ≤ 3` (score ≤ 60) reset `intervalDays=1` dan `dueAt=now+1d`; clamp interval [1, 365]; `easeFactor` minimum 1.3
    - `isDue(item, now)` → `dueAt ≤ now`
    - Hindari penggunaan `Date.now()` internal; semua waktu via parameter `now: Date`
    - _Requirements: 7.1, 7.2, 7.4_

  - [x] 4.2 Property test SM-2 scheduler
    - **Property 2: SM-2 scheduler invariants**
    - File: `src/tests/property/srs-scheduler.spec.ts`
    - **Validates: Requirements 7.1, 7.2, 7.4**

- [x] 5. Domain pronunciation alignment dan scoring
  - [x] 5.1 Implementasi `domain/scoring/alignAndScore.ts`
    - Tokenizer target (lowercase, strip punctuation) di `tokenize.ts`
    - Needleman-Wunsch alignment di `align.ts` (pure)
    - Per-word score = `(1 - normalizedLevenshtein(target, hyp)) * 70 + asrConfidence * 30`; insertion/deletion → 0
    - Output: `{ overall: 0..100, perWord: [{ word, score, mispronounced: score < 60 }] }`
    - Pastikan `perWord.length === target tokens length`
    - _Requirements: 2.4, 2.5_

  - [x] 5.2 Property test pronunciation alignAndScore
    - **Property 5: Pronunciation alignAndScore invariants**
    - File: `src/tests/property/pronunciation.spec.ts`
    - **Validates: Requirements 2.4, 2.5**

- [x] 6. Domain curriculum ranker dan dashboard insights
  - [x] 6.1 Implementasi `domain/curriculum/rankDailyLessons.ts`
    - Skor lesson = Σ `(100 - profile[dim]) * weight(dim, lesson)` untuk dimensi target lesson
    - Filter: ≥1 lesson IELTS/TOEFL bila tujuan exam; ≥50% conversation/daily_vocab bila tujuan daily_conversation
    - Pastikan minimal 1 lesson untuk masing-masing 3 dimensi terendah
    - Subset 3–5 lesson dengan total estimatedMinutes dalam ±20% target dan rasio speaking:writing sesuai
    - Deterministik: tiebreaker stabil (id naik)
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 13.2_

  - [x] 6.2 Property test curriculum ranker
    - **Property 4: Daily curriculum ranker invariants**
    - File: `src/tests/property/curriculum-ranker.spec.ts`
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 13.2**

  - [x] 6.3 Implementasi `domain/insight/generator.ts`
    - Hasilkan 1–3 `InsightCard` dalam Bahasa Indonesia, panjang 50–280 karakter per kartu
    - Aturan: trend dimensi (delta ≥3 = significant), dimensi dominan rendah, streak hari aktif, goal_completed (Req 13.5)
    - Builder dengan length enforcer aman terhadap truncation
    - _Requirements: 9.2, 13.5_

  - [x] 6.4 Implementasi `domain/insight/dashboardAggregator.ts`
    - `aggregate(history, srsItems, now)` → `{ lessonCount7d, totalMinutes7d, dueCount }`
    - Filter `completedAt ∈ [now-7d, now]`
    - _Requirements: 9.1_

  - [x] 6.5 Property test dashboard aggregator dan Insight_Card
    - **Property 13: Dashboard aggregator and insight constraints**
    - File: `src/tests/property/dashboard.spec.ts`
    - **Validates: Requirements 9.1, 9.2**

- [x] 7. Domain history pagination, retention, feature gate
  - [x] 7.1 Implementasi `domain/history/paginate.ts`
    - `paginate(history, page, size=20)` → urutan menurun `completedAt`, ≤20 entri
    - `canShowDetail(attempt)` ⇔ `(transcription || text) && corrections && explanations` lengkap
    - _Requirements: 9.3, 9.4, 9.5_

  - [x] 7.2 Implementasi `domain/retention/policy.ts`
    - `shouldRetain(attempt, now)` ⇔ `now - completedAt < 365d` ATAU belum ada hapus eksplisit
    - `selectExpired(history, now)` untuk job harian (lihat task 9.4)
    - _Requirements: 9.6_

  - [x] 7.3 Implementasi `domain/featureGate/gate.ts`
    - `featureGate({consentGranted, isOnline, hasLLMConfig, hasASRCloudConfig, isOnDeviceASRReady, lessonIsCached})` → `{ grammarEvaluator, theoryExplainer, conversation, speakingOnDevice, srsReview, lessonOffline, defaultASR }`
    - Aturan sesuai Property 10
    - _Requirements: 11.3, 12.4, 14.3, 14.4_

  - [x] 7.4 Property test history pagination, retention, feature gate
    - **Property 14: History selector and detail gating** → `src/tests/property/history.spec.ts`
    - **Property 16: Retention policy** → `src/tests/property/retention.spec.ts`
    - **Property 10: Feature availability gate** → `src/tests/property/feature-gate.spec.ts`
    - **Validates: Requirements 9.3, 9.4, 9.6, 11.3, 12.4, 14.3, 14.4**

- [x] 8. Checkpoint - domain murni
  - Pastikan semua property test dan unit domain hijau di CI lokal. Tidak ada DOM/fetch/IndexedDB di layer `domain/`. Ensure all tests pass, ask the user if questions arise.

- [x] 9. Storage layer (Dexie/IndexedDB) dan repositori
  - [x] 9.1 Inisialisasi database Dexie versi 1
    - Buat `src/storage/db.ts` dengan stores sesuai design (preferences, consent, providerConfig, skillProfile, skillProfileHistory, goals, dailyGoal, lessons, exercises, attempts, audioBlobs, srsItems, srsReviews, conversationSessions, conversationTurns, theoryCache, pendingDeletions, insightSnapshots)
    - Hooks `creating`/`updating`: stamping `createdAt`/`updatedAt`, validasi via Zod schema sebelum write
    - _Requirements: 11.1, 9.6_

  - [x] 9.2 Implementasi repositori inti
    - `src/storage/repos/preferencesRepo.ts` (`get`, `save`, `mergePartial`)
    - `src/storage/repos/consentRepo.ts` (`get`, `grant`, `revoke`)
    - `src/storage/repos/providerRepo.ts` (`get`, `setLLM`, `setASRCloud`, `setTTSCloud`, `removeAll`) — menyimpan `apiKeyCipher`/`ivBase64`
    - `src/storage/repos/profileRepo.ts` (`get`, `save`, `appendHistory`)
    - `src/storage/repos/goalsRepo.ts` (`get`, `save`)
    - `src/storage/repos/dailyGoalRepo.ts` (`get`, `save`)
    - `src/storage/repos/lessonsRepo.ts` (`getCatalog`, `getById`, `markOfflineReady`)
    - `src/storage/repos/attemptsRepo.ts` (`add`, `complete`, `markPending`, `listByDateRange`, `findById`, `purgeExpired`)
    - `src/storage/repos/audioRepo.ts` (`save`, `delete`, `purgeAll`)
    - `src/storage/repos/srsRepo.ts` (`addItem`, `listDue`, `recordReview`, `listAll`)
    - `src/storage/repos/conversationRepo.ts` (`createSession`, `appendTurn`, `closeSession`, `listSessions`)
    - `src/storage/repos/theoryCacheRepo.ts` (`get`, `set`)
    - `src/storage/repos/pendingDeletionRepo.ts` (`enqueue`, `dequeueDue`, `reschedule`, `markDone`)
    - `src/storage/repos/insightRepo.ts` (`saveSnapshot`, `latest`)
    - Setiap repo membungkus exception ke `Result<T, StorageError>`
    - _Requirements: 7.1, 7.5, 9.6, 11.1, 11.4, 11.5, 11.6_

  - [x] 9.3 Implementasi enkripsi WebCrypto AES-GCM untuk API key
    - `src/storage/crypto/deviceKey.ts` → bootstrap `CryptoKey` non-extractable AES-GCM 256 saat first launch, simpan ke IndexedDB
    - `src/storage/crypto/secret.ts` → `encryptString(plain)` dan `decryptString({cipher, iv})`
    - Integrasikan ke `providerRepo` agar plaintext API key tidak pernah ditulis ke storage
    - _Requirements: 11.1, 14.2_

  - [x] 9.4 Implementasi job retensi 365 hari
    - `src/storage/retention/scheduleRetention.ts` → dipanggil saat startup; menggunakan `selectExpired` (task 7.2) untuk memilih kandidat, namun tidak menghapus kecuali Learner secara eksplisit memintanya — sesuai Req 9.6 yang memerintahkan retensi minimal 365 hari dan mempertahankan data hingga Learner menghapusnya secara eksplisit
    - _Requirements: 9.6_

  - [x] 9.5 Implementasi `src/storage/exporter.ts`
    - `exportAll()` membangun JSON archive lengkap secara streaming, blob final hanya tersedia jika selesai sukses (atomic), error → tidak menghasilkan file parsial
    - _Requirements: 11.7, 11.8_

  - [x] 9.6 Implementasi `src/storage/wipe.ts`
    - `wipeAll()` panggil `db.delete()` dan re-create skema kosong dalam ≤10 detik, mempertahankan invocation idempotent
    - _Requirements: 11.9, 11.10_

  - [x] 9.7 Integration test storage atomicity dan SRS sync
    - Gunakan `fake-indexeddb` di Vitest
    - Tes: write/retrieve roundtrip, schema validation pre-write, exporter atomic (gagal di tengah → tidak ada file), wipe lengkap
    - **Property 3: SRS sync preserves all reviews** → `src/tests/property/srs-sync.spec.ts` (fast-check + fake-indexeddb)
    - **Validates: Requirements 7.6, 11.7, 11.8, 11.10**

- [x] 10. AI/ML Integration Layer (adapter, schema, orchestrator)
  - [x] 10.1 Definisikan Zod schemas dan adapter interfaces
    - `src/ai/schemas.ts`: skema respons Grammar (corrections + scores 4 dim), Theory (idText, enText?, examples), ConversationReply, ConversationHint (`{en≤150,id≤150}`), ConversationSummary, ASR (`words[]`)
    - `src/ai/types.ts`: `Result<T, AIError>` tagged union, `AIError = {kind: 'timeout'|'auth'|'schema'|'network'|'quota'|'unknown', message: string}`
    - `src/ai/adapters/types.ts`: `ASRAdapter`, `LLMAdapter`, `TTSAdapter`, `PronunciationAdapter`
    - _Requirements: 3.2, 3.3, 3.5, 4.1, 4.2, 8.3, 8.4, 12.3, 14.6_

  - [x] 10.2 Implementasi ASR adapters
    - `src/ai/asr/cloudAdapter.ts`: HTTP client OpenAI-compatible Whisper / Deepgram dengan `AbortController` timeout 10s, header `Cache-Control: no-store`, validasi response dengan Zod
    - `src/ai/asr/onDeviceAdapter.ts`: integrasi `@xenova/transformers` (Whisper-tiny INT8 WASM/WebGPU), warmup lazy, timeout 15s
    - Keduanya mengembalikan `Result<{words: WordToken[]}, AIError>`
    - _Requirements: 2.2, 2.3, 12.1, 14.4_

  - [x] 10.3 Implementasi LLM adapters untuk stack default Groq (primary) + Gemini (secondary)
    - `src/ai/llm/groqAdapter.ts`: OpenAI-compatible chat client, base URL `https://api.groq.com/openai/v1`, default model `llama-3.3-70b-versatile`
    - `src/ai/llm/geminiAdapter.ts`: thin adapter that normalizes request/response ke shape OpenAI-compatible (gunakan endpoint OpenAI-compat Gemini di `https://generativelanguage.googleapis.com/v1beta/openai` atau panggil API native + adapter shim)
    - Keduanya mengimplementasi interface `LLMAdapter` dari task 10.1
    - Common helper `src/ai/llm/openAiCompatBase.ts` untuk fetch + AbortController + parse JSON + Zod validation (deduplicate logic)
    - Tangani 401/403 → `AIError.kind='auth'`, 429 → `'quota'`, timeout → `'timeout'`, schema mismatch → `'schema'`
    - Pengambilan API key per call dari `providerStore` (tidak dilog)
    - _Requirements: 14.2, 14.5, 14.6, 12.3_

  - [x] 10.4 Implementasi modul Grammar Evaluator
    - `src/ai/llm/grammarEvaluator.ts`: bangun prompt sistem (instruksi mengembalikan JSON sesuai skema) + user content, panggil `LLMAdapter.generate` dengan timeout 15s, parser → `parseGrammarResponse(raw)` (Property 8)
    - Validasi `span.start < span.end`, kategori ∈ enum, severity ∈ {minor,major}, scores integer [0,100]
    - Output: `Ok({corrections, scores})` atau `Err`
    - _Requirements: 3.2, 3.3, 3.5, 12.3_

  - [x] 10.5 Property test grammar response parser
    - **Property 8: Grammar evaluator response schema**
    - File: `src/tests/property/grammar-parser.spec.ts`
    - **Validates: Requirements 3.2, 3.3, 3.5**

  - [x] 10.6 Implementasi modul Theory Explainer dan fallback resolver
    - `src/ai/llm/theoryExplainer.ts`: prompt minta penjelasan ID 50–200 kata + 1–3 contoh ≤25 kata dwibahasa
    - Pasca-respons `enforceTheoryLength` (task 2.1); satu retry dengan instruksi koreksi panjang; jika tetap gagal → fallback
    - `src/ai/llm/theoryFallbackResolver.ts`: `resolveTheoryFallback(category)` mengembalikan `TheoryExplanation` template untuk masing-masing dari 10 `ErrorCategory`, `isFallback=true`
    - Cache fallback per kategori di `theoryCacheRepo` (task 9.2)
    - _Requirements: 4.1, 4.2, 4.4, 4.5, 4.6, 4.7_

  - [x] 10.7 Property test theory fallback resolver
    - **Property 9: Theory fallback resolver**
    - File: `src/tests/property/theory-fallback.spec.ts`
    - **Validates: Requirements 4.5**

  - [x] 10.8 Implementasi Conversation Tutor dan Hint
    - `src/ai/llm/conversationTutor.ts`: `chatTurn(history, transcript)` → `{replyText, errorCategoriesDetected[], newVocab[]}` dengan timeout 4s/turn
    - `src/ai/llm/conversationHint.ts`: `hint(history)` → `{en, id}` dengan `truncateHint` 150 char, timeout 3s
    - `src/ai/llm/conversationSummary.ts`: `summarize(session)` → `ConversationSummary` (≤3 topErrorCategories, ≤10 newVocab, ≥3 suggestions)
    - _Requirements: 8.2, 8.3, 8.4, 8.7_

  - [x] 10.9 Implementasi TTS adapter
    - `src/ai/tts/webSpeechAdapter.ts`: gunakan `SpeechSynthesisUtterance`, default lang `en-US`, latency target ≤2s sejak `speak()`
    - `src/ai/tts/cloudAdapter.ts` (opsional): scaffold untuk OpenAI/ElevenLabs bila `providerStore.ttsCloud` ada
    - Fallback: jika Web Speech tidak didukung → tampilkan pesan ID
    - _Requirements: 2.6_

  - [x] 10.10 Implementasi Pronunciation Scorer adapter
    - `src/ai/pronunciation/scorer.ts`: bungkus `domain/scoring/alignAndScore` dengan timeout 8s; jika gagal/timeout → `Result.Err('scorer_failed')` agar UI menandai "tidak tersedia"
    - _Requirements: 2.4, 12.6_

  - [x] 10.11 Implementasi AI Orchestrator (multi-provider LLM fallback + ASR fallback + retry)
    - `src/ai/orchestrator.ts`: koordinasi ASR_Cloud → ASR_OnDevice → Pronunciation_Scorer (task 10.10), Grammar retry (3×, jeda ≥30s), ASR retry (3×, jeda ≥2s) bila on-device tidak tersedia
    - Multi-provider LLM fallback per design Section 4.6:
      - Routing primary (Groq) → secondary (Gemini) sekuensial; tidak pernah paralel
      - Failover triggers: timeout/5xx/429/network/schema_invalid → secondary; 401/403 → permanent skip-to-secondary di session memory (`primaryAuthFailed` flag)
      - Sliding window 60 detik untuk 429 → cooldown re-route; reset cooldown saat health-check baru
      - Failover invocation latency ≤2000 ms setelah primary failure terdeteksi (Property 18.1)
      - Dual health-check on save: ping kedua slot di Settings (Req 14.6)
      - Saat keduanya gagal → `Err({ reason: 'all_providers_failed', primary, secondary })`
    - Audio mentah dipertahankan dalam memori sesi selama fallback
    - Tandai `offlineFallback=true` saat mengembalikan ke caller
    - Persist draft tulisan ke `attemptsRepo.markPending` sebelum retry Grammar
    - _Requirements: 3.7, 12.1, 12.2, 12.3, 12.6, 14.5, 14.6_

  - [x] 10.12 Property test AI orchestrator fallback dan retry
    - **Property 11: AI orchestrator fallback and retry bounds** (gunakan fake timer)
    - File: `src/tests/property/orchestrator.spec.ts`
    - **Validates: Requirements 3.7, 12.1, 12.2, 12.3, 12.6**

  - [x] 10.13 Property test multi-provider LLM fallback (Property 18)
    - File: `src/tests/property/multi-provider-fallback.spec.ts`
    - **Property 18: Multi-provider LLM fallback invariants** — uji 5 invariant: transient failover ≤2s, auth permanent skip per sesi, no concurrency, both-fail return Err, 429 cooldown 60s
    - Gunakan fast-check + timer mock; adapter Groq dan Gemini di-mock dengan flag outcome
    - **Validates: Requirements 14.5, 14.6, 12.3**

- [x] 11. App Core: Zustand stores, hooks, router
  - [x] 11.1 Implementasi Zustand stores
    - `src/core/stores/uiStore.ts`: `theme`, `lang`, `fontScale`, `bilingualTheory`, `persistAudio`, `isOnline`, setters; persist ke `preferencesRepo`
    - `src/core/stores/profileStore.ts`: `profile`, `cefr`, `goals`, `verified`, `applyExerciseScore`
    - `src/core/stores/sessionStore.ts`: volatile per-tab `currentAttempt`, `recordingBlob`, `currentConversationSession`
    - `src/core/stores/srsStore.ts`: `dueToday`, `loadDueCount`, `reviewItem(id, score)` (memanggil `domain/srs/scheduler` + `srsRepo`)
    - `src/core/stores/consentStore.ts`: `granted`, `grantedAt`, `grant`, `revoke`
    - `src/core/stores/providerStore.ts`: `llm`, `asrCloud`, `ttsCloud`, setters via `providerRepo` dengan enkripsi
    - `src/core/stores/dailyGoalStore.ts`: `minutesPerDay`, `ratio`, validators dari task 2.1
    - _Requirements: 5.1, 7.1, 7.2, 7.3, 10.1–10.5, 11.2, 11.3, 13.1, 13.3, 14.1, 14.5_

  - [x] 11.2 Hook `useOnlineStatus`
    - Kombinasi `online`/`offline` event browser + probe ringan ke endpoint LLM (HEAD/304) untuk deteksi captive portal
    - Saat connectivity pulih, debounce + dispatch ke `featureGate` agar UI re-enable kontrol dalam ≤5s
    - _Requirements: 12.5_

  - [x] 11.3 Hook `useFeatureGate`
    - Subscribe `consentStore`, `useOnlineStatus`, `providerStore`, `onDeviceASRReady` flag → memoize hasil `featureGate(state)` dari task 7.3
    - Expose helper `<DisabledControlTooltip />` props
    - _Requirements: 11.3, 12.4, 14.3, 14.4_

  - [x] 11.4 Router dan layout shell
    - `src/core/router.tsx`: routes `/onboarding`, `/`, `/exercise/speaking/:id`, `/exercise/writing/:id`, `/conversation`, `/history`, `/settings`
    - Shell `src/ui/layout/AppShell.tsx`: header + bottom nav responsif 360–1920 px (container queries)
    - Guard onboarding: redirect ke `/onboarding` jika belum selesai dan belum dilewati
    - _Requirements: 1.1, 10.7_

- [x] 12. UI fondasi: tema, i18n, font scale, aksesibilitas
  - [x] 12.1 Implementasi `ThemeProvider`, `LanguageProvider`, `FontScaleProvider`
    - `src/ui/providers/ThemeProvider.tsx`: toggle class `light`/`dark` di `<html>`, transisi ≤1s, default `light`
    - `src/ui/providers/LanguageProvider.tsx`: i18next dengan resources `id.json`, `en.json`, default `id`, hot-swap tanpa reload
    - `src/ui/providers/FontScaleProvider.tsx`: set CSS variable `--font-scale`, range 0.75–2.0 langkah 0.25
    - Persist preferensi via `preferencesRepo`; jika gagal, tampilkan banner "preferensi belum tersimpan"
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.9_

  - [x] 12.2 Setup design tokens dan palet kontras WCAG
    - `src/ui/theme/tokens.ts` token warna untuk light/dark
    - Validator runtime memastikan rasio kontras ≥4.5:1 normal, ≥3:1 large; gunakan library `wcag-contrast`
    - _Requirements: 10.6_

  - [x] 12.3 Property test WCAG contrast
    - **Property 17: WCAG contrast in palette**
    - File: `src/tests/property/wcag-contrast.spec.ts` — uji setiap pasangan token (fg, bg) yang dipasangkan
    - **Validates: Requirements 10.6**

  - [x] 12.4 i18n resources awal (id, en)
    - `src/ui/i18n/id.json`, `src/ui/i18n/en.json` berisi string UI inti: navigasi, dialog konsen, pesan error umum, label dashboard
    - _Requirements: 4.1, 4.4, 4.5, 10.3, 10.4, 12.4_

- [x] 13. PWA dan offline shell
  - [x] 13.1 Konfigurasi `vite-plugin-pwa` + manifest + service worker
    - `manifest.webmanifest`: nama, ikon, theme_color, display `standalone`, start_url
    - `src/pwa/sw.ts` Workbox: precache shell, runtime cache `lessons-v1` (CacheFirst), `asr-model-v1` (CacheFirst opaque-allowed), navigation fallback `index.html`
    - Tegaskan `Cache-Control: no-store` di adapter fetch ke endpoint AI; SW tidak meng-cache audio Learner
    - _Requirements: 10.8, 11.1, 12.4_

  - [x] 13.2 Install prompt dan lesson offline download
    - `src/pwa/installPrompt.ts`: tangkap `beforeinstallprompt`, tombol "Install" di Settings
    - `src/pwa/lessonDownloader.ts`: push asset Lesson ke cache `lessons-v1` saat Learner menekan "Unduh untuk offline"
    - _Requirements: 10.8, 12.4_

- [x] 14. Komponen UI reusable
  - [x] 14.1 `<AudioRecorder>` dengan VAD dan auto-stop
    - `src/ui/components/AudioRecorder.tsx`: MediaRecorder, mulai dalam ≤2s, auto-stop pada 30s, integrasi `isValidAudioDuration` dan `isValidAudioActivity`
    - Disable saat izin mic ditolak/tidak ada perangkat; tampilkan instruksi pemulihan ID
    - Emit event `onRecordingDone(blob, durationMs)` atau `onInvalid(reason)`
    - _Requirements: 2.1, 2.7, 2.8, 2.9_

  - [x] 14.2 `<SkillRadar>` dengan Recharts + label unverified + interaksi sumbu
    - `src/ui/components/SkillRadar.tsx`: RadarChart 6 axis, terima `Skill_Profile` + `unverifiedDims[]`
    - Klik sumbu → `onAxisClick(dim)` membuka modal 3 Exercise terendah 30 hari
    - Kontras ≥4.5:1 untuk label
    - _Requirements: 5.2, 5.3, 5.4_

  - [x] 14.3 `<InsightCard>`, `<OfflineBadge>`, `<DisabledControl>`, `<CorrectionList>`, `<TheoryPanel>`, `<ConsentDialog>`
    - `<InsightCard>`: variant {progress, weakness, goal_completed, streak}, panjang 50–280 char ID
    - `<OfflineBadge>`: persisten saat fallback aktif (Req 12.1)
    - `<DisabledControl>`: tooltip ID "Fitur memerlukan koneksi internet" (Req 12.4)
    - `<CorrectionList>`: render daftar koreksi, tap → buka penjelasan teori dalam ≤2s render
    - `<TheoryPanel mode="single"|"bilingual">`: layout dua kolom paralel ≥360px tanpa scroll horizontal; saat `enText` kosong → indikator
    - `<ConsentDialog>`: modal pernyataan privasi + daftar penyedia (Req 11.2), tombol setujui/tolak
    - _Requirements: 3.4, 4.3, 4.6, 9.2, 11.2, 12.1, 12.4_

  - [x] 14.4 Unit test komponen UI utama (RTL)
    - AudioRecorder rejection paths, SkillRadar interaksi, ConsentDialog grant/deny, OfflineBadge visibility, TheoryPanel bilingual layout 360px
    - _Requirements: 2.1, 2.7, 2.8, 4.3, 5.3, 11.2, 12.1, 12.4_

- [x] 15. Halaman Onboarding
  - [x] 15.1 Implementasi flow Onboarding_Assessment
    - `src/ui/pages/Onboarding/index.tsx`: tampilkan ConsentDialog dulu (Req 11.2), lalu 1–3 task speaking + 1–3 task writing dengan estimasi total ≤15 menit
    - Per task: speaking → orchestrator ASR + scorer; writing → grammar evaluator
    - Aggregate skor → CEFR_Level + Skill_Profile awal (≤30 detik post-submit), simpan via `profileRepo`
    - Pemilihan tujuan 1–6 dari daftar 6 opsi; default `daily_conversation` jika 60s timeout
    - Fallback: jika izin mic ditolak → izinkan skip task speaking, lanjut writing
    - Skip path: CEFR=B1, scores=50, `verified=false`, goals=`[daily_conversation]`
    - Task gagal evaluasi → status `pending_evaluation` (task lain tetap dipakai untuk inisialisasi)
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 11.2_

  - [x] 15.2 E2E test onboarding (Playwright)
    - Skenario: skip → default values; full path; mic denied → writing-only path
    - _Requirements: 1.1, 1.5, 1.6_

- [x] 16. Halaman Speaking Exercise
  - [x] 16.1 Implementasi `SpeakingPage`
    - `src/ui/pages/Speaking/index.tsx`: tampilkan target text, AudioRecorder, kontrol "dengarkan model" (Web Speech, ≤2s)
    - Pasca-recording: panggil orchestrator → render highlight kata mispronounced (skor <60) sebagai operasi atomik (jika gagal render, jangan persist mispronounced status)
    - Tampilkan transkrip + skor "tidak tersedia" jika scorer gagal
    - Badge "mode offline" saat fallback ASR_OnDevice aktif
    - Simpan via `attemptsRepo.complete`
    - _Requirements: 2.1, 2.4, 2.5, 2.6, 2.10, 12.1, 12.2, 12.6_

  - [x] 16.2 Implementasi audio lifecycle policy
    - Saat `persistAudio=false`: `audioRepo` tidak menerima blob; buang dari memori dalam ≤5 detik pasca skoring (Req 11.4)
    - Saat toggle ON→OFF: `audioRepo.purgeAll()` selesai dalam ≤10 detik (Req 11.5)
    - Saat ON: pertahankan sampai Learner menghapus eksplisit (Req 11.6)
    - _Requirements: 11.4, 11.5, 11.6_

- [x] 17. Halaman Writing Exercise
  - [x] 17.1 Implementasi `WritingPage`
    - `src/ui/pages/Writing/index.tsx`: prompt + indikator jumlah kata + range valid (20–2000)
    - Submit → validator wordCount; jika di luar range tampilkan pesan ID dengan range dan word count saat ini, pertahankan teks
    - Sukses → render `<CorrectionList>` + skor 4 dimensi (grammar, vocabulary, writing_coherence, writing_mechanics) integer 0–100
    - Empty corrections + pesan konfirmasi ID jika tidak ditemukan kesalahan
    - Tap koreksi → `<TheoryPanel>` (≤2s render UX) memanggil Theory_Explainer; fallback badge bila template lokal dipakai
    - Failure: `attemptsRepo.markPending`, tombol coba lagi (≤3×, jeda ≥30s)
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 4.1–4.7, 12.3_

- [x] 18. Halaman Conversation
  - [x] 18.1 Implementasi `ConversationPage`
    - `src/ui/pages/Conversation/index.tsx`: pemilihan 5–12 skenario (label ≤40 char, deskripsi ≤140 char)
    - Saat offline awal sesi → disable + pesan ID (Req 8.5)
    - Per turn: AudioRecorder (1–30s); jika invalid duration → pesan ID, history tidak berubah
    - Pipeline: ASR_Cloud → LLM tutor → TTS dalam ≤4s
    - Tombol "Minta bantuan" → `conversationHint` ≤3s, tampilkan EN/ID ≤150 char
    - Akhir sesi (manual atau 20 turn) → `conversationSummary` → ringkasan (≤3 kategori, ≤10 vocab, ≥3 saran), simpan via `conversationRepo.closeSession`
    - Disconnect tengah sesi: simpan riwayat lokal, disable input baru sampai online
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8_

- [x] 19. Halaman Dashboard, History, Settings
  - [x] 19.1 Implementasi `DashboardPage`
    - `src/ui/pages/Dashboard/index.tsx`: gunakan `dashboardAggregator` (task 6.4) untuk lessonCount7d, totalMinutes7d, dueCount; hasilkan 1–3 Insight_Card via generator (task 6.3)
    - Daftar 3–5 daily lessons dari `rankDailyLessons` (task 6.1) berdasar `today` zona waktu Learner
    - Re-rank pasca completion ≤2s
    - Empty state: nilai 0 + pesan informatif jika tidak ada aktivitas 7 hari terakhir
    - _Requirements: 5.2, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 9.1, 9.2, 9.7_

  - [x] 19.2 Implementasi `HistoryPage`
    - `src/ui/pages/History/index.tsx`: paginasi ≤20 entri kronologis menurun
    - Detail: hanya jika `canShowDetail(attempt)=true` (Req 9.4); lainnya tampilkan pesan tanpa render parsial (Req 9.5)
    - Empty state: pesan ID, bukan list kosong
    - _Requirements: 9.3, 9.4, 9.5, 9.8_

  - [x] 19.3 Implementasi `SettingsPage`
    - `src/ui/pages/Settings/index.tsx`: tema (Req 10.1, 10.2), bahasa (Req 10.3, 10.4), fontScale (Req 10.5), bilingualTheory toggle (Req 4.3)
    - Privacy: persistAudio toggle, ekspor data (atomic), hapus semua (dialog konfirmasi → wipe ≤10s + queue penghapusan provider ≤60s)
    - AI provider config: input API key 20–512, ping/health endpoint pasca simpan; rollback bila 401/format invalid; switching provider efektif ≤2s tanpa reload
    - Daily goal: target {5,10,15,30} default 10; rasio speaking/writing kelipatan 5 sum=100, tolak penyimpanan rasio invalid
    - Indikator "preferensi belum tersimpan" jika repo gagal save (Req 10.9)
    - _Requirements: 4.3, 10.1–10.5, 10.9, 11.4–11.11, 13.1, 13.3, 13.4, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6_

  - [x] 19.4 Implementasi pending deletion queue scheduler
    - `src/storage/pendingDeletionScheduler.ts`: dijalankan saat startup dan setelah online kembali; backoff monoton tidak menurun, cap 24 jam, max 10 attempts; status pending tampil di Settings sampai sukses atau attempts mencapai 10
    - _Requirements: 11.10, 11.11_

  - [x] 19.5 Property test pending deletion queue backoff
    - **Property 12: Pending deletion queue backoff**
    - File: `src/tests/property/deletion-queue.spec.ts`
    - **Validates: Requirements 11.11**

- [x] 20. Checkpoint - integrasi penuh
  - Pastikan semua halaman terhubung ke domain services + AI orchestrator + storage. Verifikasi feature gate menonaktifkan kontrol AI eksternal saat consent dicabut atau provider belum dikonfigurasi. Ensure all tests pass, ask the user if questions arise.

- [x] 21. Pengujian end-to-end dan aksesibilitas
  - [x] 21.1 E2E Playwright skenario inti
    - Onboarding (skip + full path), Speaking offline (ASR_OnDevice), Writing dengan koreksi + theory, Conversation 1 turn, Hapus semua data, Install PWA + offline shell
    - _Requirements: 1.1, 1.5, 1.6, 2.1, 2.3, 3.1, 3.2, 3.4, 4.1, 4.3, 8.2, 10.8, 11.10, 12.1_

  - [x] 21.2 Audit aksesibilitas axe-core + Lighthouse PWA
    - Jalankan `axe-core` pada semua halaman utama (kontras, ARIA, focus order)
    - Lighthouse PWA score ≥ 90 sebagai warning gate; manifest valid, SW terdaftar, offline shell loads
    - _Requirements: 10.6, 10.7, 10.8_

  - [x] 21.3 Lint guard storage privasi
    - ESLint custom rule + smoke test memastikan kode `domain/` tidak menulis ke `localStorage`/`sessionStorage` data Learner
    - _Requirements: 11.1_

- [x] 22. Dokumentasi: Panduan setup provider gratis (Groq + Gemini)
  - Buat `docs/provider-setup-guide.md` (atau `README` section) dalam Bahasa Indonesia berisi:
    - Langkah membuat akun & mendapatkan API key Groq (`https://console.groq.com`)
    - Langkah membuat akun & mendapatkan API key Google Gemini (Google AI Studio: `https://aistudio.google.com`)
    - Cara memasukkan kedua kunci di halaman Settings aplikasi (slot primary = Groq, slot secondary = Gemini)
    - Catatan rate limit free tier dan kondisi 429 yang ber-failover otomatis ke secondary (silent failover, bukan error)
    - Pilihan model default: Groq `llama-3.3-70b-versatile` (kualitas) vs `llama-3.1-8b-instant` (kecepatan); Gemini `gemini-2.0-flash` / `gemini-flash-latest`
    - Catatan privasi: kunci dienkripsi WebCrypto AES-GCM lokal; data tidak dikirim ke selain endpoint provider
    - Troubleshooting: 401 (kunci salah), 429 (rate limit primary, normal), all_providers_failed
  - Tambahkan link ke guide ini dari halaman Settings (tombol "Panduan setup provider")
  - _Requirements: 11.2, 14.1, 14.6, 14.5_

- [x] 23. Final checkpoint
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Sub-task bertanda `*` opsional (boleh dilewati untuk MVP); tetap disarankan untuk validasi 18 properti yang dijabarkan di design (Property 1–18, termasuk Property 18 multi-provider LLM fallback).
- Setiap task mereferensikan klausa requirement spesifik untuk traceability; task PBT mereferensikan nomor properti di design.
- Checkpoint ditempatkan setelah selesainya domain murni (task 8) dan integrasi penuh (task 20) untuk validasi inkremental, ditutup oleh checkpoint final di task 23.
- Property tests menggunakan fast-check ≥100 iterasi/properti (≥200 untuk yang murah), `fake-indexeddb` untuk integrasi storage, dan timer mock untuk orchestrator.
- Domain services adalah pure functions (tanpa DOM, fetch, atau IndexedDB) sehingga ideal untuk PBT.
- AI/ML adapter selalu mengembalikan `Result<T, AIError>`; UI bertanggung jawab menampilkan pesan kesalahan ID dan kontrol coba ulang.
- Stack default LLM: Groq (primary, `llama-3.3-70b-versatile`) → Gemini (secondary, `gemini-2.0-flash`); failover sekuensial via `ai/orchestrator.ts` dengan invariant Property 18.
- Audio Learner hanya disimpan di IndexedDB (object store `audioBlobs`), tidak dicache oleh service worker.
- API key dienkripsi dengan WebCrypto AES-GCM menggunakan `CryptoKey` non-extractable per device; plaintext tidak pernah dipersist.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3"] },
    { "id": 2, "tasks": ["2.1", "3.1", "4.1", "5.1", "6.1", "6.3", "6.4", "7.1", "7.2", "7.3"] },
    { "id": 3, "tasks": ["2.2", "2.3", "3.2", "4.2", "5.2", "6.2", "6.5", "7.4", "9.1", "10.1"] },
    { "id": 4, "tasks": ["9.2", "9.3", "10.2", "10.3", "10.9", "10.10"] },
    { "id": 5, "tasks": ["9.4", "9.5", "9.6", "10.4", "10.6", "10.8"] },
    { "id": 6, "tasks": ["9.7", "10.5", "10.7", "10.11"] },
    { "id": 7, "tasks": ["10.12", "10.13", "11.1", "11.2", "11.3"] },
    { "id": 8, "tasks": ["11.4", "12.1", "12.2", "12.4", "13.1"] },
    { "id": 9, "tasks": ["12.3", "13.2", "14.1", "14.2", "14.3"] },
    { "id": 10, "tasks": ["14.4", "15.1", "16.1", "17.1", "18.1", "19.1", "19.2", "19.3", "19.4"] },
    { "id": 11, "tasks": ["15.2", "16.2", "19.5", "21.1", "21.2", "21.3", "22"] }
  ]
}
```
