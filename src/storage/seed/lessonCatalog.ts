/**
 * Seed lesson catalog — kurated 25+ lessons untuk first-time user.
 *
 * Coverage:
 *  - 9 speaking lessons (A1 → B2): read-aloud + monologue scenarios
 *  - 9 writing lessons (A1 → B2): essay/email/journal prompts
 *  - 5 mixed lessons (varied difficulty)
 *  - 4 exam_prep (IELTS/TOEFL focus)
 *
 * Convention:
 *  - id: namespace `seed-` prefix supaya tidak konflik dengan user-generated.
 *  - exerciseIds: array dari `Exercise.id` yang juga punya prefix `seed-ex-`.
 *  - estimatedMinutes: 5-15 (sesuai requirement Lesson size).
 *  - cefrLevel realistic per content complexity.
 *  - contentVersion: 1 (untuk versioning jika ke depan ada update).
 *  - isOfflineReady: false (default; lesson downloader yang flip ke true).
 *
 * Catatan: Konten ditulis untuk Indonesian learner — temanya umum dan
 * relevan dengan kebutuhan harian (introduction, daily routine, work,
 * travel) plus exam prep dasar.
 */

import type { Exercise, Lesson } from '@/domain/entities';

/* ---------------------------------------------------------------- */
/* Speaking lessons (read-aloud + monologue)                        */
/* ---------------------------------------------------------------- */

const speakingLessons: { lesson: Lesson; exercises: Exercise[] }[] = [
  {
    lesson: {
      id: 'seed-spk-a1-greeting',
      title: { id: 'Sapaan sederhana', en: 'Simple greetings' },
      description: {
        id: 'Latihan baca kalimat sapaan dengan pelafalan jelas.',
        en: 'Read aloud common greeting phrases with clear pronunciation.',
      },
      type: 'speaking',
      themeTag: 'daily_conversation',
      estimatedMinutes: 5,
      targetDimensions: ['pronunciation', 'fluency'],
      exerciseIds: ['seed-ex-spk-a1-greeting-1'],
      cefrLevel: 'A1',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-spk-a1-greeting-1',
        lessonId: 'seed-spk-a1-greeting',
        type: 'read_aloud',
        prompt: {
          id: 'Baca dengan jelas:',
          en: 'Read clearly:',
        },
        targetText: 'Hello, how are you today? My name is Sarah. Nice to meet you.',
        rubricDimensions: ['pronunciation', 'fluency'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-spk-a1-numbers',
      title: { id: 'Angka dan tanggal', en: 'Numbers and dates' },
      description: {
        id: 'Membaca angka, waktu, dan tanggal dalam Bahasa Inggris.',
        en: 'Read numbers, times, and dates in English.',
      },
      type: 'speaking',
      themeTag: 'daily_conversation',
      estimatedMinutes: 5,
      targetDimensions: ['pronunciation'],
      exerciseIds: ['seed-ex-spk-a1-numbers-1'],
      cefrLevel: 'A1',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-spk-a1-numbers-1',
        lessonId: 'seed-spk-a1-numbers',
        type: 'read_aloud',
        prompt: { id: 'Baca dengan jelas:', en: 'Read clearly:' },
        targetText: 'Today is March 15, 2025. The meeting starts at 9:30 in the morning.',
        rubricDimensions: ['pronunciation'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-spk-a2-cafe',
      title: { id: 'Memesan di kafe', en: 'Ordering at a cafe' },
      description: {
        id: 'Latihan percakapan pesan kopi dan kue di kafe.',
        en: 'Practice ordering coffee and pastries at a cafe.',
      },
      type: 'speaking',
      themeTag: 'daily_conversation',
      estimatedMinutes: 7,
      targetDimensions: ['pronunciation', 'fluency'],
      exerciseIds: ['seed-ex-spk-a2-cafe-1'],
      cefrLevel: 'A2',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-spk-a2-cafe-1',
        lessonId: 'seed-spk-a2-cafe',
        type: 'read_aloud',
        prompt: { id: 'Baca dengan jelas:', en: 'Read clearly:' },
        targetText:
          "I'd like a medium latte with oat milk, please. Can I also have a blueberry muffin? Yes, that's all for now. Thank you very much.",
        rubricDimensions: ['pronunciation', 'fluency'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-spk-a2-directions',
      title: { id: 'Menanyakan arah', en: 'Asking for directions' },
      description: {
        id: 'Frasa untuk bertanya dan memberi petunjuk jalan.',
        en: 'Phrases for asking and giving street directions.',
      },
      type: 'speaking',
      themeTag: 'travel',
      estimatedMinutes: 7,
      targetDimensions: ['pronunciation', 'fluency', 'vocabulary'],
      exerciseIds: ['seed-ex-spk-a2-directions-1'],
      cefrLevel: 'A2',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-spk-a2-directions-1',
        lessonId: 'seed-spk-a2-directions',
        type: 'read_aloud',
        prompt: { id: 'Baca dengan jelas:', en: 'Read clearly:' },
        targetText:
          "Excuse me, could you tell me how to get to the nearest train station? Go straight ahead for two blocks, then turn left at the traffic lights.",
        rubricDimensions: ['pronunciation', 'fluency', 'vocabulary'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-spk-b1-weekend',
      title: { id: 'Cerita akhir pekan', en: 'My weekend story' },
      description: {
        id: 'Monolog singkat tentang aktivitas akhir pekan.',
        en: 'Short monologue about weekend activities.',
      },
      type: 'speaking',
      themeTag: 'daily_conversation',
      estimatedMinutes: 8,
      targetDimensions: ['pronunciation', 'fluency'],
      exerciseIds: ['seed-ex-spk-b1-weekend-1'],
      cefrLevel: 'B1',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-spk-b1-weekend-1',
        lessonId: 'seed-spk-b1-weekend',
        type: 'read_aloud',
        prompt: { id: 'Baca dengan ekspresi:', en: 'Read with expression:' },
        targetText:
          "Last weekend I went hiking with my friends in the mountains. The weather was perfect — clear skies and a cool breeze. We started early in the morning and reached the summit by noon.",
        rubricDimensions: ['pronunciation', 'fluency'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-spk-b1-meeting',
      title: { id: 'Presentasi singkat', en: 'Short presentation' },
      description: {
        id: 'Latihan presentasi 30 detik tentang sebuah ide.',
        en: 'Practice a 30-second presentation about an idea.',
      },
      type: 'speaking',
      themeTag: 'business',
      estimatedMinutes: 10,
      targetDimensions: ['pronunciation', 'fluency', 'vocabulary'],
      exerciseIds: ['seed-ex-spk-b1-meeting-1'],
      cefrLevel: 'B1',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-spk-b1-meeting-1',
        lessonId: 'seed-spk-b1-meeting',
        type: 'read_aloud',
        prompt: { id: 'Baca dengan jelas dan percaya diri:', en: 'Read clearly and confidently:' },
        targetText:
          "Good morning everyone. Today I would like to share three ideas that could improve our team's productivity. First, we should set clearer weekly goals. Second, we need shorter meetings.",
        rubricDimensions: ['pronunciation', 'fluency', 'vocabulary'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-spk-b2-opinion',
      title: { id: 'Menyampaikan opini', en: 'Sharing an opinion' },
      description: {
        id: 'Menyatakan pendapat dengan argumen yang jelas.',
        en: 'Express a clear opinion with supporting reasons.',
      },
      type: 'speaking',
      themeTag: 'academic',
      estimatedMinutes: 10,
      targetDimensions: ['pronunciation', 'fluency', 'vocabulary'],
      exerciseIds: ['seed-ex-spk-b2-opinion-1'],
      cefrLevel: 'B2',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-spk-b2-opinion-1',
        lessonId: 'seed-spk-b2-opinion',
        type: 'read_aloud',
        prompt: { id: 'Baca dengan intonasi yang tepat:', en: 'Read with proper intonation:' },
        targetText:
          "In my view, learning a second language is one of the most rewarding investments a person can make. It opens doors to new cultures, broadens career opportunities, and sharpens cognitive skills in ways that other activities simply cannot match.",
        rubricDimensions: ['pronunciation', 'fluency', 'vocabulary'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-spk-b2-news',
      title: { id: 'Membaca berita', en: 'Reading the news' },
      description: {
        id: 'Latihan baca headline berita dengan kecepatan natural.',
        en: 'Read news headlines at a natural pace.',
      },
      type: 'speaking',
      themeTag: 'academic',
      estimatedMinutes: 8,
      targetDimensions: ['pronunciation', 'fluency'],
      exerciseIds: ['seed-ex-spk-b2-news-1'],
      cefrLevel: 'B2',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-spk-b2-news-1',
        lessonId: 'seed-spk-b2-news',
        type: 'read_aloud',
        prompt: { id: 'Baca seperti pembaca berita:', en: 'Read like a news anchor:' },
        targetText:
          "Researchers have announced a major breakthrough in renewable energy storage, claiming the new technology could reduce electricity costs by up to forty percent within the next decade.",
        rubricDimensions: ['pronunciation', 'fluency'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-spk-b1-travel',
      title: { id: 'Cerita perjalanan', en: 'Travel story' },
      description: {
        id: 'Bercerita tentang pengalaman bepergian ke tempat baru.',
        en: 'Tell a story about traveling to a new place.',
      },
      type: 'speaking',
      themeTag: 'travel',
      estimatedMinutes: 8,
      targetDimensions: ['fluency', 'vocabulary'],
      exerciseIds: ['seed-ex-spk-b1-travel-1'],
      cefrLevel: 'B1',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-spk-b1-travel-1',
        lessonId: 'seed-spk-b1-travel',
        type: 'monologue',
        prompt: {
          id: 'Ceritakan dalam 30 detik pengalaman traveling terbaikmu.',
          en: 'Tell us in 30 seconds about your best travel experience.',
        },
        targetText:
          'My most memorable trip was to Bali two years ago. The beaches were stunning and the local food was incredible.',
        rubricDimensions: ['fluency', 'vocabulary', 'pronunciation'],
      },
    ],
  },
];

/* ---------------------------------------------------------------- */
/* Writing lessons (essay / email / journal)                         */
/* ---------------------------------------------------------------- */

const writingLessons: { lesson: Lesson; exercises: Exercise[] }[] = [
  {
    lesson: {
      id: 'seed-wri-a2-intro',
      title: { id: 'Perkenalan diri', en: 'Self introduction' },
      description: {
        id: 'Tulis paragraf perkenalan singkat tentang dirimu.',
        en: 'Write a short paragraph introducing yourself.',
      },
      type: 'writing',
      themeTag: 'daily_conversation',
      estimatedMinutes: 8,
      targetDimensions: ['grammar', 'vocabulary', 'writing_coherence'],
      exerciseIds: ['seed-ex-wri-a2-intro-1'],
      cefrLevel: 'A2',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-wri-a2-intro-1',
        lessonId: 'seed-wri-a2-intro',
        type: 'journal',
        prompt: {
          id: 'Tulis perkenalan diri (30–80 kata): nama, tempat tinggal, pekerjaan/sekolah, hobi.',
          en: 'Write a self-introduction (30–80 words): name, where you live, work/school, hobbies.',
        },
        wordRange: { min: 30, max: 80 },
        rubricDimensions: ['grammar', 'vocabulary', 'writing_coherence'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-wri-a2-routine',
      title: { id: 'Rutinitas harianku', en: 'My daily routine' },
      description: {
        id: 'Tulis tentang aktivitas harianmu dari pagi sampai malam.',
        en: 'Write about your daily activities from morning to night.',
      },
      type: 'writing',
      themeTag: 'daily_conversation',
      estimatedMinutes: 10,
      targetDimensions: ['grammar', 'writing_coherence', 'writing_mechanics'],
      exerciseIds: ['seed-ex-wri-a2-routine-1'],
      cefrLevel: 'A2',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-wri-a2-routine-1',
        lessonId: 'seed-wri-a2-routine',
        type: 'journal',
        prompt: {
          id: 'Jelaskan rutinitas harianmu (50–120 kata) dari bangun tidur sampai tidur lagi.',
          en: 'Describe your daily routine (50–120 words) from waking up to going to bed.',
        },
        wordRange: { min: 50, max: 120 },
        rubricDimensions: ['grammar', 'writing_coherence', 'writing_mechanics'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-wri-b1-email',
      title: { id: 'Email permintaan informasi', en: 'Email requesting information' },
      description: {
        id: 'Tulis email formal singkat untuk menanyakan informasi.',
        en: 'Write a short formal email asking for information.',
      },
      type: 'writing',
      themeTag: 'business',
      estimatedMinutes: 10,
      targetDimensions: ['grammar', 'vocabulary', 'writing_coherence', 'writing_mechanics'],
      exerciseIds: ['seed-ex-wri-b1-email-1'],
      cefrLevel: 'B1',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-wri-b1-email-1',
        lessonId: 'seed-wri-b1-email',
        type: 'email',
        prompt: {
          id: 'Tulis email (60–150 kata) untuk menanyakan jadwal pelatihan online. Awali dengan salam profesional.',
          en: 'Write an email (60–150 words) asking about the schedule of an online training. Begin with a professional greeting.',
        },
        wordRange: { min: 60, max: 150 },
        rubricDimensions: ['grammar', 'vocabulary', 'writing_coherence', 'writing_mechanics'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-wri-b1-favorite-food',
      title: { id: 'Makanan favorit', en: 'My favorite food' },
      description: {
        id: 'Tulis paragraf deskriptif tentang makanan kesukaan.',
        en: 'Write a descriptive paragraph about your favorite food.',
      },
      type: 'writing',
      themeTag: 'daily_conversation',
      estimatedMinutes: 8,
      targetDimensions: ['vocabulary', 'writing_coherence'],
      exerciseIds: ['seed-ex-wri-b1-food-1'],
      cefrLevel: 'B1',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-wri-b1-food-1',
        lessonId: 'seed-wri-b1-favorite-food',
        type: 'essay',
        prompt: {
          id: 'Jelaskan makanan favoritmu (50–120 kata): rasa, bahan, kenapa kamu suka.',
          en: 'Describe your favorite food (50–120 words): taste, ingredients, why you love it.',
        },
        wordRange: { min: 50, max: 120 },
        rubricDimensions: ['vocabulary', 'writing_coherence', 'grammar'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-wri-b1-opinion-tech',
      title: { id: 'Opini: teknologi & belajar', en: 'Opinion: technology & learning' },
      description: {
        id: 'Tulis pendapat tentang apakah teknologi membantu belajar.',
        en: 'Write your opinion on whether technology helps learning.',
      },
      type: 'writing',
      themeTag: 'academic',
      estimatedMinutes: 12,
      targetDimensions: ['grammar', 'vocabulary', 'writing_coherence'],
      exerciseIds: ['seed-ex-wri-b1-opinion-tech-1'],
      cefrLevel: 'B1',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-wri-b1-opinion-tech-1',
        lessonId: 'seed-wri-b1-opinion-tech',
        type: 'essay',
        prompt: {
          id: 'Menurutmu, apakah teknologi membantu atau mengganggu belajar? Beri 2 alasan. (80–180 kata)',
          en: 'In your opinion, does technology help or hinder learning? Give 2 reasons. (80–180 words)',
        },
        wordRange: { min: 80, max: 180 },
        rubricDimensions: ['grammar', 'vocabulary', 'writing_coherence'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-wri-b2-complaint',
      title: { id: 'Email keluhan formal', en: 'Formal complaint email' },
      description: {
        id: 'Tulis email keluhan profesional ke layanan pelanggan.',
        en: 'Write a professional complaint email to customer service.',
      },
      type: 'writing',
      themeTag: 'business',
      estimatedMinutes: 12,
      targetDimensions: ['grammar', 'vocabulary', 'writing_mechanics', 'writing_coherence'],
      exerciseIds: ['seed-ex-wri-b2-complaint-1'],
      cefrLevel: 'B2',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-wri-b2-complaint-1',
        lessonId: 'seed-wri-b2-complaint',
        type: 'email',
        prompt: {
          id: 'Tulis email keluhan (100–200 kata) tentang produk yang rusak. Profesional, jelas, dan minta solusi konkret.',
          en: 'Write a complaint email (100–200 words) about a faulty product. Be professional, clear, and request a concrete solution.',
        },
        wordRange: { min: 100, max: 200 },
        rubricDimensions: ['grammar', 'vocabulary', 'writing_mechanics', 'writing_coherence'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-wri-b2-pros-cons',
      title: { id: 'Esai pro-kontra', en: 'Pros and cons essay' },
      description: {
        id: 'Esai membahas dua sisi sebuah topik dengan argumen seimbang.',
        en: 'Essay discussing two sides of a topic with balanced arguments.',
      },
      type: 'writing',
      themeTag: 'academic',
      estimatedMinutes: 15,
      targetDimensions: ['grammar', 'writing_coherence', 'vocabulary'],
      exerciseIds: ['seed-ex-wri-b2-pros-cons-1'],
      cefrLevel: 'B2',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-wri-b2-pros-cons-1',
        lessonId: 'seed-wri-b2-pros-cons',
        type: 'essay',
        prompt: {
          id: 'Diskusikan kelebihan dan kekurangan bekerja dari rumah. Beri kesimpulan. (150–250 kata)',
          en: 'Discuss the advantages and disadvantages of working from home. Provide a conclusion. (150–250 words)',
        },
        wordRange: { min: 150, max: 250 },
        rubricDimensions: ['grammar', 'writing_coherence', 'vocabulary'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-wri-a2-postcard',
      title: { id: 'Kartu pos liburan', en: 'Holiday postcard' },
      description: {
        id: 'Tulis kartu pos singkat dari liburan ke teman.',
        en: 'Write a short holiday postcard to a friend.',
      },
      type: 'writing',
      themeTag: 'travel',
      estimatedMinutes: 6,
      targetDimensions: ['vocabulary', 'writing_mechanics'],
      exerciseIds: ['seed-ex-wri-a2-postcard-1'],
      cefrLevel: 'A2',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-wri-a2-postcard-1',
        lessonId: 'seed-wri-a2-postcard',
        type: 'journal',
        prompt: {
          id: 'Tulis kartu pos liburan (30–80 kata): kamu di mana, apa yang dilakukan, perasaanmu.',
          en: 'Write a holiday postcard (30–80 words): where you are, what you do, how you feel.',
        },
        wordRange: { min: 30, max: 80 },
        rubricDimensions: ['vocabulary', 'writing_mechanics'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-wri-b1-future-plans',
      title: { id: 'Rencana 5 tahun', en: '5-year plan' },
      description: {
        id: 'Tulis tentang rencana hidupmu 5 tahun ke depan.',
        en: 'Write about your life plan for the next 5 years.',
      },
      type: 'writing',
      themeTag: 'academic',
      estimatedMinutes: 10,
      targetDimensions: ['grammar', 'writing_coherence'],
      exerciseIds: ['seed-ex-wri-b1-future-1'],
      cefrLevel: 'B1',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-wri-b1-future-1',
        lessonId: 'seed-wri-b1-future-plans',
        type: 'essay',
        prompt: {
          id: 'Apa rencanamu 5 tahun ke depan? Karier, pendidikan, atau hobi. (80–180 kata)',
          en: 'What are your plans for the next 5 years? Career, education, or hobbies. (80–180 words)',
        },
        wordRange: { min: 80, max: 180 },
        rubricDimensions: ['grammar', 'writing_coherence', 'vocabulary'],
      },
    ],
  },
];

/* ---------------------------------------------------------------- */
/* Mixed + Exam prep lessons                                         */
/* ---------------------------------------------------------------- */

const mixedAndExamLessons: { lesson: Lesson; exercises: Exercise[] }[] = [
  {
    lesson: {
      id: 'seed-mix-a2-shopping',
      title: { id: 'Belanja kebutuhan', en: 'Shopping for necessities' },
      description: {
        id: 'Latihan baca dialog belanja + tulis daftar belanjaan.',
        en: 'Read shopping dialogue + write a shopping list.',
      },
      type: 'mixed',
      themeTag: 'daily_conversation',
      estimatedMinutes: 12,
      targetDimensions: ['pronunciation', 'vocabulary', 'writing_mechanics'],
      exerciseIds: ['seed-ex-mix-a2-shop-1', 'seed-ex-mix-a2-shop-2'],
      cefrLevel: 'A2',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-mix-a2-shop-1',
        lessonId: 'seed-mix-a2-shopping',
        type: 'read_aloud',
        prompt: { id: 'Baca dialog belanja:', en: 'Read the shopping dialogue:' },
        targetText:
          'Hello, do you have these shoes in size eight? Yes, we do. Would you like to try them on? Yes, please. How much do they cost?',
        rubricDimensions: ['pronunciation', 'vocabulary'],
      },
      {
        id: 'seed-ex-mix-a2-shop-2',
        lessonId: 'seed-mix-a2-shopping',
        type: 'journal',
        prompt: {
          id: 'Tulis daftar belanjaan mingguan (30–80 kata) dengan kategori.',
          en: 'Write a weekly shopping list (30–80 words) with categories.',
        },
        wordRange: { min: 30, max: 80 },
        rubricDimensions: ['vocabulary', 'writing_mechanics'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-mix-b1-meeting',
      title: { id: 'Rapat tim', en: 'Team meeting' },
      description: {
        id: 'Latihan presentasi singkat + tulis ringkasan rapat.',
        en: 'Short presentation + write a meeting summary.',
      },
      type: 'mixed',
      themeTag: 'business',
      estimatedMinutes: 15,
      targetDimensions: ['fluency', 'grammar', 'writing_coherence'],
      exerciseIds: ['seed-ex-mix-b1-meet-1', 'seed-ex-mix-b1-meet-2'],
      cefrLevel: 'B1',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-mix-b1-meet-1',
        lessonId: 'seed-mix-b1-meeting',
        type: 'read_aloud',
        prompt: { id: 'Baca dengan percaya diri:', en: 'Read confidently:' },
        targetText:
          "Let me give you a quick update. We finished the design phase last week, and we're now moving into development. Our target launch date is the end of next month.",
        rubricDimensions: ['fluency', 'pronunciation'],
      },
      {
        id: 'seed-ex-mix-b1-meet-2',
        lessonId: 'seed-mix-b1-meeting',
        type: 'email',
        prompt: {
          id: 'Tulis ringkasan rapat (80–150 kata) untuk dikirim ke tim.',
          en: 'Write a meeting summary (80–150 words) to send to the team.',
        },
        wordRange: { min: 80, max: 150 },
        rubricDimensions: ['grammar', 'writing_coherence'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-ielts-b2-task1',
      title: { id: 'IELTS Writing Task 1 (intro)', en: 'IELTS Writing Task 1 (intro)' },
      description: {
        id: 'Mendeskripsikan grafik sederhana dalam 150 kata.',
        en: 'Describe a simple chart in 150 words.',
      },
      type: 'writing',
      themeTag: 'exam_prep_IELTS',
      estimatedMinutes: 15,
      targetDimensions: ['grammar', 'vocabulary', 'writing_coherence', 'writing_mechanics'],
      exerciseIds: ['seed-ex-ielts-b2-task1-1'],
      cefrLevel: 'B2',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-ielts-b2-task1-1',
        lessonId: 'seed-ielts-b2-task1',
        type: 'essay',
        prompt: {
          id: 'Grafik menunjukkan penjualan kopi & teh selama 2020–2024. Penjualan kopi naik dari 100 ke 300 ton, teh stabil 200 ton. Tulis deskripsi 130–180 kata.',
          en: 'The chart shows coffee & tea sales 2020–2024. Coffee rose from 100 to 300 tons; tea stayed steady at 200 tons. Write a 130–180 word description.',
        },
        wordRange: { min: 130, max: 180 },
        rubricDimensions: ['grammar', 'vocabulary', 'writing_coherence', 'writing_mechanics'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-ielts-b2-speak-part2',
      title: { id: 'IELTS Speaking Part 2 (cue card)', en: 'IELTS Speaking Part 2 (cue card)' },
      description: {
        id: 'Latihan monolog 1–2 menit tentang kartu petunjuk.',
        en: 'Practice a 1–2 minute monologue about a cue card topic.',
      },
      type: 'speaking',
      themeTag: 'exam_prep_IELTS',
      estimatedMinutes: 12,
      targetDimensions: ['fluency', 'vocabulary', 'pronunciation'],
      exerciseIds: ['seed-ex-ielts-b2-speak-1'],
      cefrLevel: 'B2',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-ielts-b2-speak-1',
        lessonId: 'seed-ielts-b2-speak-part2',
        type: 'monologue',
        prompt: {
          id: 'Ceritakan tentang seseorang yang menginspirasimu: siapa, kenapa, dampaknya pada hidupmu (1–2 menit).',
          en: 'Describe a person who has inspired you: who they are, why, and how they changed your life (1–2 min).',
        },
        targetText:
          'I would like to talk about my high school English teacher, Mr. Anderson. He always pushed us to think critically and never settled for shallow answers.',
        rubricDimensions: ['fluency', 'vocabulary', 'pronunciation'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-toefl-b2-academic',
      title: { id: 'TOEFL Integrated Writing', en: 'TOEFL Integrated Writing' },
      description: {
        id: 'Ringkas teks akademik singkat dalam tulisan formal.',
        en: 'Summarize a short academic passage in formal writing.',
      },
      type: 'writing',
      themeTag: 'exam_prep_TOEFL',
      estimatedMinutes: 15,
      targetDimensions: ['grammar', 'writing_coherence', 'writing_mechanics'],
      exerciseIds: ['seed-ex-toefl-b2-1'],
      cefrLevel: 'B2',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-toefl-b2-1',
        lessonId: 'seed-toefl-b2-academic',
        type: 'essay',
        prompt: {
          id: 'Ringkas poin utama: "Researchers found bilingual children show better executive function." Tulis 150–225 kata dengan struktur akademik.',
          en: 'Summarize the main point: "Researchers found bilingual children show better executive function." Write 150–225 words in academic structure.',
        },
        wordRange: { min: 150, max: 225 },
        rubricDimensions: ['grammar', 'writing_coherence', 'writing_mechanics'],
      },
    ],
  },
  {
    lesson: {
      id: 'seed-mix-a1-greet-write',
      title: { id: 'Sapaan & balasan', en: 'Greetings & responses' },
      description: {
        id: 'Baca sapaan + tulis pesan balasan singkat.',
        en: 'Read greetings + write a short reply.',
      },
      type: 'mixed',
      themeTag: 'daily_conversation',
      estimatedMinutes: 7,
      targetDimensions: ['pronunciation', 'writing_mechanics'],
      exerciseIds: ['seed-ex-mix-a1-greet-1', 'seed-ex-mix-a1-greet-2'],
      cefrLevel: 'A1',
      contentVersion: 1,
      isOfflineReady: false,
    },
    exercises: [
      {
        id: 'seed-ex-mix-a1-greet-1',
        lessonId: 'seed-mix-a1-greet-write',
        type: 'read_aloud',
        prompt: { id: 'Baca:', en: 'Read:' },
        targetText: "Good morning! How was your weekend? Mine was very busy but fun.",
        rubricDimensions: ['pronunciation'],
      },
      {
        id: 'seed-ex-mix-a1-greet-2',
        lessonId: 'seed-mix-a1-greet-write',
        type: 'journal',
        prompt: {
          id: 'Tulis balasan singkat ke teman tentang akhir pekanmu (25–60 kata).',
          en: 'Write a short reply to a friend about your weekend (25–60 words).',
        },
        wordRange: { min: 25, max: 60 },
        rubricDimensions: ['writing_mechanics', 'grammar'],
      },
    ],
  },
];

/* ---------------------------------------------------------------- */
/* Public exports                                                    */
/* ---------------------------------------------------------------- */

/** Konstanta version untuk seeded catalog; bump bila konten berubah. */
export const SEED_CONTENT_VERSION = 1;

/** Seluruh seed lesson + exercise sebagai dua array siap di-bulkPut. */
export function getSeedData(): { lessons: Lesson[]; exercises: Exercise[] } {
  const all = [
    ...speakingLessons,
    ...writingLessons,
    ...mixedAndExamLessons,
  ];
  const lessons = all.map((entry) => entry.lesson);
  const exercises = all.flatMap((entry) => entry.exercises);
  return { lessons, exercises };
}
