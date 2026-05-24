/**
 * Theory Explainer fallback resolver — task 10.6.
 *
 * Sumber kebenaran:
 *   - design.md > 4.4 (Theory Explainer) — "fallback template lokal per
 *     kategori kesalahan (Req 4.5)".
 *   - design.md > Property 9: Theory fallback resolver — "Untuk
 *     setiap `ErrorCategory c`, `resolveTheoryFallback(c)` SHALL
 *     menghasilkan `TheoryExplanation` yang memenuhi: `idText` panjang
 *     kata ∈ [50, 200], `examples.length` ∈ [1, 3] dengan setiap
 *     kalimat ≤ 25 kata, dan `isFallback === true`. Resolver tersedia
 *     untuk seluruh 10 kategori."
 *
 * Validates Requirements 4.5, 4.7.
 *
 * Resolver ini sengaja sepenuhnya offline-deterministic (tidak
 * memanggil jaringan, tidak menyentuh `Date.now()` selain untuk
 * stempel `generatedAt`) sehingga dapat dipakai ketika:
 *   1. Theory_Explainer LLM gagal (timeout 5 detik / quota / auth /
 *      schema invalid setelah retry — design 4.4).
 *   2. Cache kategori belum terisi dan Learner sedang offline
 *      (Req 12.4).
 *
 * Setiap template berbahasa Indonesia, panjang kata 50..200 (Req 4.4),
 * dan menyertakan 1..3 contoh dwibahasa dengan setiap kalimat ≤ 25
 * kata (Req 4.2).
 */

import type { TheoryExplanation } from '@/domain/entities';
import type { ErrorCategory } from '@/domain/types';

/* ------------------------------------------------------------------ */
/* Templates per kategori                                              */
/* ------------------------------------------------------------------ */

/**
 * Bagian template yang stabil untuk kompilasi `TheoryExplanation` — di
 * sini kita simpan teks ID, contoh, dan opsional teks EN. `category`,
 * `isFallback`, dan `generatedAt` ditambahkan oleh
 * {@link resolveTheoryFallback}.
 *
 * Catatan: panjang kata setiap `idText` sengaja dijaga di rentang
 * 70..120 kata (well within 50..200) agar tetap valid bahkan bila
 * tokenisasi whitespace ringan berbeda antar mesin (mis. line-break
 * Windows vs. Unix). Setiap kalimat contoh ≤ 25 kata (Req 4.2).
 */
type TheoryTemplate = Pick<TheoryExplanation, 'idText' | 'enText' | 'examples'>;

const TEMPLATES: Record<ErrorCategory, TheoryTemplate> = {
  /* ---------------------------------------------------------------- */
  /* tense                                                            */
  /* ---------------------------------------------------------------- */
  tense: {
    idText:
      'Kesalahan kala (tense) terjadi ketika bentuk kata kerja tidak sesuai dengan waktu kejadian yang ingin disampaikan. ' +
      'Bahasa Inggris memiliki dua belas bentuk kala utama yang membedakan waktu lampau, sekarang, dan akan datang, serta aspek sederhana, sedang berlangsung, sempurna, dan sempurna sedang berlangsung. ' +
      'Pilih kala berdasarkan keterangan waktu di kalimat seperti yesterday, now, atau next week, lalu pastikan kata kerja diubah ke bentuk yang tepat. ' +
      'Untuk kejadian lampau yang sudah selesai, gunakan simple past dengan bentuk kedua kata kerja, misalnya went atau studied. ' +
      'Untuk kebiasaan saat ini, gunakan simple present dengan tambahan akhiran s pada subjek tunggal orang ketiga.',
    examples: [
      { en: 'I studied English yesterday with my friend.', id: 'Saya belajar Bahasa Inggris kemarin bersama teman saya.' },
      { en: 'She is reading a book right now.', id: 'Dia sedang membaca buku saat ini.' },
      { en: 'They will travel to Bali next week.', id: 'Mereka akan bepergian ke Bali minggu depan.' },
    ],
  },

  /* ---------------------------------------------------------------- */
  /* subject_verb_agreement                                           */
  /* ---------------------------------------------------------------- */
  subject_verb_agreement: {
    idText:
      'Kesesuaian subjek dan kata kerja (subject-verb agreement) mengharuskan bentuk kata kerja mengikuti jumlah dan persona subjek. ' +
      'Pada simple present, subjek tunggal orang ketiga seperti he, she, atau it membutuhkan kata kerja dengan akhiran s atau es, sedangkan subjek jamak seperti they atau we memakai bentuk dasar tanpa akhiran. ' +
      'Untuk to be, gunakan is untuk subjek tunggal, are untuk subjek jamak, dan am khusus untuk I. ' +
      'Frasa kata benda yang panjang dapat menyamarkan inti subjek, jadi identifikasi dahulu kata benda inti sebelum memilih kata kerja. ' +
      'Kata ganti seperti everyone, somebody, dan each diperlakukan sebagai tunggal walau maknanya terasa jamak.',
    examples: [
      { en: 'She writes a letter every Sunday.', id: 'Dia menulis surat setiap hari Minggu.' },
      { en: 'The students are studying in the library.', id: 'Para siswa sedang belajar di perpustakaan.' },
      { en: 'Everyone has a different opinion about the topic.', id: 'Setiap orang memiliki pendapat berbeda tentang topik tersebut.' },
    ],
  },

  /* ---------------------------------------------------------------- */
  /* article                                                          */
  /* ---------------------------------------------------------------- */
  article: {
    idText:
      'Artikel a, an, dan the dipakai untuk menandai apakah kata benda bersifat umum atau spesifik. ' +
      'Gunakan a sebelum kata benda tunggal yang dimulai dengan bunyi konsonan dan an sebelum bunyi vokal, bukan berdasarkan huruf tertulisnya saja. ' +
      'Pilih the ketika pembicara dan pendengar sama-sama mengetahui benda yang dirujuk, atau ketika benda tersebut sudah disebut sebelumnya dalam percakapan. ' +
      'Banyak kata benda tak terhitung seperti water, advice, dan information tidak memerlukan a atau an, namun bisa memakai the bila merujuk pada benda spesifik. ' +
      'Nama negara, kota, dan orang biasanya tidak memakai artikel kecuali bentuknya jamak atau mengandung kata umum.',
    examples: [
      { en: 'I bought a book and an apple at the store.', id: 'Saya membeli sebuah buku dan sebuah apel di toko.' },
      { en: 'The sun rises in the east every morning.', id: 'Matahari terbit di timur setiap pagi.' },
      { en: 'She gave me good advice about my career.', id: 'Dia memberi saya nasihat yang baik tentang karier saya.' },
    ],
  },

  /* ---------------------------------------------------------------- */
  /* preposition                                                      */
  /* ---------------------------------------------------------------- */
  preposition: {
    idText:
      'Preposisi adalah kata penghubung yang menunjukkan hubungan tempat, waktu, arah, atau cara antara kata benda dan unsur lain di dalam kalimat. ' +
      'Untuk waktu, gunakan in untuk bulan, tahun, dan periode panjang, on untuk hari atau tanggal tertentu, serta at untuk jam dan momen spesifik. ' +
      'Untuk tempat, in dipakai untuk ruang tertutup atau wilayah luas, on untuk permukaan datar, dan at untuk titik atau alamat tertentu. ' +
      'Banyak kata kerja Bahasa Inggris memiliki preposisi tetap, misalnya depend on, listen to, dan agree with, sehingga harus dihafalkan sebagai unit. ' +
      'Hindari menerjemahkan preposisi langsung dari Bahasa Indonesia karena polanya sering berbeda.',
    examples: [
      { en: 'We will meet at the cafe on Monday at noon.', id: 'Kita akan bertemu di kafe pada hari Senin siang.' },
      { en: 'She lives in Jakarta with her family.', id: 'Dia tinggal di Jakarta bersama keluarganya.' },
      { en: 'I depend on my notes during the exam.', id: 'Saya bergantung pada catatan saya saat ujian.' },
    ],
  },

  /* ---------------------------------------------------------------- */
  /* word_choice                                                      */
  /* ---------------------------------------------------------------- */
  word_choice: {
    idText:
      'Kesalahan pemilihan kata terjadi ketika sebuah kata secara tata bahasa benar namun tidak tepat dari sisi makna atau konteks. ' +
      'Bahasa Inggris kaya dengan sinonim yang nuansanya berbeda, misalnya say dan tell yang penggunaannya tergantung apakah ada penerima eksplisit. ' +
      'Pertimbangkan tingkat formalitas, kolokasi, dan konotasi sebelum memilih kata, karena kata yang netral di kamus bisa terdengar kasar di konteks tertentu. ' +
      'Periksa juga apakah kata benda yang dipakai bersifat hitung atau tidak hitung, karena ini memengaruhi pilihan many, much, few, dan little. ' +
      'Membaca contoh autentik di kamus monolingual sangat membantu menangkap pola pemakaian yang alami.',
    examples: [
      { en: 'She told me an interesting story last night.', id: 'Dia menceritakan kepada saya sebuah cerita menarik tadi malam.' },
      { en: 'I make a lot of mistakes when I speak fast.', id: 'Saya membuat banyak kesalahan ketika saya berbicara cepat.' },
      { en: 'He has little patience for noisy classrooms.', id: 'Dia kurang sabar terhadap kelas yang berisik.' },
    ],
  },

  /* ---------------------------------------------------------------- */
  /* spelling                                                         */
  /* ---------------------------------------------------------------- */
  spelling: {
    idText:
      'Kesalahan ejaan menurunkan kredibilitas tulisan sekalipun maksud kalimat masih dapat dipahami. ' +
      'Banyak kata Bahasa Inggris memiliki pola tidak konsisten antara bunyi dan ejaan karena pengaruh sejarah dari berbagai bahasa, sehingga menghafal pola umum sangat membantu. ' +
      'Perhatikan aturan seperti i sebelum e kecuali setelah c, penggandaan konsonan saat menambahkan akhiran, dan perubahan y menjadi i pada kata kerja tertentu. ' +
      'Bedakan pasangan homofon yang sering tertukar seperti their, there, dan they are, atau its dan it is. ' +
      'Gunakan pemeriksa ejaan sebagai alat bantu, namun tetap baca ulang kalimat agar konteks tidak salah.',
    examples: [
      { en: 'I received a letter from my friend yesterday.', id: 'Saya menerima surat dari teman saya kemarin.' },
      { en: 'Their house is bigger than ours.', id: 'Rumah mereka lebih besar daripada rumah kami.' },
      { en: 'The dog wagged its tail happily.', id: 'Anjing itu mengibaskan ekornya dengan gembira.' },
    ],
  },

  /* ---------------------------------------------------------------- */
  /* punctuation                                                      */
  /* ---------------------------------------------------------------- */
  punctuation: {
    idText:
      'Tanda baca berfungsi memandu pembaca memahami struktur dan nada kalimat dalam tulisan Bahasa Inggris. ' +
      'Titik mengakhiri kalimat pernyataan, tanda tanya menandai pertanyaan, dan tanda seru menyatakan emosi kuat namun harus dipakai hemat. ' +
      'Koma memisahkan unsur-unsur dalam daftar, klausa pengantar, dan klausa nonrestriktif yang menambahkan informasi tambahan. ' +
      'Hindari koma sambung (comma splice) yang menghubungkan dua klausa utuh hanya dengan koma, gunakan titik, titik koma, atau konjungsi sebagai gantinya. ' +
      'Tanda kutip melingkupi ucapan langsung, dan apostrof menandai milik atau bentuk kontraksi seperti dont yang seharusnya don t.',
    examples: [
      { en: 'I bought apples, bananas, and oranges at the market.', id: 'Saya membeli apel, pisang, dan jeruk di pasar.' },
      { en: 'She asked, "Where are you going tonight?"', id: 'Dia bertanya, "Kamu akan pergi ke mana malam ini?"' },
      { en: 'It is raining; we should stay inside the house.', id: 'Hari hujan; kita sebaiknya tinggal di dalam rumah.' },
    ],
  },

  /* ---------------------------------------------------------------- */
  /* sentence_structure                                               */
  /* ---------------------------------------------------------------- */
  sentence_structure: {
    idText:
      'Struktur kalimat Bahasa Inggris pada umumnya mengikuti pola subjek-kata kerja-objek, dengan keterangan ditambahkan di awal atau akhir. ' +
      'Setiap kalimat lengkap memerlukan minimal satu klausa utama yang berisi subjek dan kata kerja terkonjugasi. ' +
      'Hindari kalimat fragmen yang tidak memiliki subjek atau kata kerja, dan hindari kalimat run-on yang menumpuk banyak klausa tanpa pemisah jelas. ' +
      'Gunakan konjungsi seperti and, but, dan because untuk menghubungkan ide, atau bentuk klausa subordinasi dengan pengantar seperti when atau although. ' +
      'Variasikan panjang kalimat agar tulisan tidak terdengar monoton dan tetap mudah dibaca.',
    examples: [
      { en: 'I finished my homework before dinner started.', id: 'Saya menyelesaikan pekerjaan rumah sebelum makan malam dimulai.' },
      { en: 'Although it rained, we walked to the office.', id: 'Walaupun hujan, kami berjalan kaki ke kantor.' },
      { en: 'She likes coffee, but her brother prefers tea.', id: 'Dia suka kopi, tetapi adik laki-lakinya lebih suka teh.' },
    ],
  },

  /* ---------------------------------------------------------------- */
  /* coherence                                                        */
  /* ---------------------------------------------------------------- */
  coherence: {
    idText:
      'Koherensi adalah keterkaitan logis antar kalimat dan paragraf agar pembaca mengikuti alur pemikiran tanpa kebingungan. ' +
      'Susun ide dari yang umum ke yang spesifik atau secara kronologis, dan pertahankan satu gagasan utama di setiap paragraf. ' +
      'Gunakan kata transisi seperti however, therefore, dan in addition untuk menandai hubungan antar gagasan secara eksplisit. ' +
      'Pastikan kata ganti seperti it, this, atau they merujuk pada kata benda yang sudah jelas disebut sebelumnya agar tidak ambigu. ' +
      'Ulangi kata kunci atau gunakan sinonim untuk menjaga benang merah, tetapi hindari pengulangan yang membuat tulisan terasa berputar-putar.',
    examples: [
      { en: 'I went to the market. However, it was already closed.', id: 'Saya pergi ke pasar. Namun, pasar sudah tutup.' },
      { en: 'She loves cooking; therefore, she opened a small restaurant.', id: 'Dia suka memasak; oleh karena itu, dia membuka restoran kecil.' },
      { en: 'The plan failed because we did not prepare enough.', id: 'Rencana itu gagal karena kami tidak cukup persiapan.' },
    ],
  },

  /* ---------------------------------------------------------------- */
  /* register                                                         */
  /* ---------------------------------------------------------------- */
  register: {
    idText:
      'Register mengacu pada tingkat formalitas bahasa yang Anda pilih, mulai dari sangat akrab hingga sangat formal. ' +
      'Sesuaikan register dengan situasi, hubungan dengan pembaca, dan media yang digunakan, misalnya pesan singkat ke teman akan berbeda dengan email kerja. ' +
      'Bahasa formal cenderung memakai kata kerja penuh, kalimat lengkap, dan menghindari kontraksi seperti dont serta slang. ' +
      'Bahasa informal lebih banyak memakai kontraksi, idiom, dan ungkapan singkat yang membuat percakapan terasa hangat dan akrab. ' +
      'Hindari mencampur register dalam satu paragraf karena perubahan mendadak dapat membuat pembaca merasa tidak nyaman dan ragu.',
    examples: [
      { en: 'I would like to request a meeting next Monday.', id: 'Saya ingin meminta jadwal pertemuan pada hari Senin depan.' },
      { en: 'Hey, want to grab coffee with me later?', id: 'Hei, mau ngopi bareng saya nanti?' },
      { en: 'Please find the attached report for your review.', id: 'Mohon temukan laporan terlampir untuk peninjauan Anda.' },
    ],
  },
};

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Opsi opsional untuk {@link resolveTheoryFallback}. Memungkinkan
 * caller (mis. test) menyuntikkan stempel waktu deterministik agar
 * snapshot tidak goyah karena `Date.now()`.
 */
export interface ResolveTheoryFallbackOptions {
  /** Override `generatedAt` pada hasil. Default `new Date().toISOString()`. */
  now?: () => Date;
}

/**
 * Kembalikan {@link TheoryExplanation} fallback untuk satu
 * `ErrorCategory`. Dipanggil oleh Theory_Explainer ketika respons LLM
 * gagal/timeout/skema invalid setelah retry korektif (design 4.4) atau
 * ketika cache kategori belum terisi sementara Learner offline.
 *
 * Hasil bersifat **stabil per panggilan** (sama persis selain
 * `generatedAt`) — tidak bergantung pada lokal/zone karena seluruh
 * teks template di-bundle bersama aplikasi.
 *
 * Memenuhi Property 9: untuk seluruh 10 kategori, `idText` panjang
 * 50..200 kata, `examples.length` ∈ [1,3] dengan setiap kalimat
 * ≤ 25 kata, `isFallback === true`.
 */
export function resolveTheoryFallback(
  category: ErrorCategory,
  opts: ResolveTheoryFallbackOptions = {},
): TheoryExplanation {
  const template = TEMPLATES[category];
  const now = opts.now ?? (() => new Date());
  const explanation: TheoryExplanation = {
    category,
    idText: template.idText,
    examples: template.examples.map((e) => ({ ...e })),
    isFallback: true,
    generatedAt: now().toISOString(),
  };
  if (template.enText !== undefined) {
    explanation.enText = template.enText;
  }
  return explanation;
}

/**
 * Snapshot daftar kategori yang ditangani oleh resolver. Disediakan
 * untuk pengujian agar test dapat mengiterasi seluruh nilai tanpa
 * menduplikasi konstanta `ERROR_CATEGORIES`.
 */
export const FALLBACK_CATEGORIES = Object.keys(TEMPLATES) as ErrorCategory[];
