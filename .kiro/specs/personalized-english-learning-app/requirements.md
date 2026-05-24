# Requirements Document

## Introduction

Aplikasi pembelajaran Bahasa Inggris yang sangat personalized untuk satu pengguna berbahasa Indonesia (penutur Bahasa Indonesia). Aplikasi ini berfokus pada dua keterampilan produktif: speaking dan writing, dengan fokus utama general fluency dan penggunaan sehari-hari. Sistem akan mendeteksi titik kelemahan pengguna (pronunciation, grammar, vocabulary, fluency, coherence, struktur tulisan), memberikan koreksi disertai penjelasan teori dalam Bahasa Indonesia, dan mengadaptasi materi latihan berdasarkan profil kelemahan tersebut.

Aplikasi memanfaatkan komponen AI/ML untuk: (a) Automatic Speech Recognition (ASR) untuk speaking dengan dukungan on-device dan cloud, (b) Pronunciation scoring untuk evaluasi pengucapan per kata, (c) Large Language Model (LLM) untuk koreksi grammar/style dan generasi penjelasan, (d) Text-to-Speech (TTS) untuk model audio referensi, dan (e) Spaced Repetition Engine untuk retensi vocabulary/struktur kalimat.

UI/UX dirancang menarik, interaktif, dan berfokus pada metrik & insight (tanpa gamifikasi mascot/leagues): dashboard progres visual dengan Skill_Radar, mode latihan percakapan, mode penulisan (essay, email, journal), drill grammar/vocabulary, riwayat sesi, dan visualisasi kelemahan pengguna.

**Platform:** Aplikasi diimplementasikan sebagai Progressive Web App (PWA) yang dapat dijalankan dari browser desktop dan mobile, dapat di-install ke home screen, dan mendukung mode offline untuk fitur tertentu termasuk speaking practice on-device.

**Lingkup pengguna:** Aplikasi ini didesain untuk satu pengguna (single-user, personal app); tidak ada otentikasi multi-user, billing, atau moderasi konten.

## Glossary

- **Learner**: Pengguna tunggal aplikasi yang merupakan penutur asli Bahasa Indonesia yang sedang belajar Bahasa Inggris.
- **Skill_Profile**: Representasi terstruktur dari level dan kelemahan Learner pada dimensi: pronunciation, grammar, vocabulary, fluency, writing_coherence, writing_mechanics.
- **CEFR_Level**: Skala level kemampuan bahasa standar Eropa: A1, A2, B1, B2, C1, C2.
- **Speaking_Module**: Bagian aplikasi yang menangani latihan berbicara (read-aloud, shadowing, percakapan, monolog).
- **Writing_Module**: Bagian aplikasi yang menangani latihan menulis (essay, email, journal, sentence rewriting).
- **ASR_Engine**: Komponen Automatic Speech Recognition yang mentranskripsi audio Learner ke teks. Memiliki dua mode: ASR_Cloud dan ASR_OnDevice.
- **ASR_Cloud**: Mode ASR yang berjalan pada layanan cloud, kualitas tinggi, membutuhkan koneksi internet.
- **ASR_OnDevice**: Mode ASR yang berjalan di browser Learner (mis. WebAssembly), kualitas memadai, berfungsi tanpa internet.
- **Pronunciation_Scorer**: Komponen yang menilai akurasi pengucapan pada level kata (skor 0–100) dengan menggabungkan output ASR_Engine dan teks target.
- **Grammar_Evaluator**: Komponen LLM yang mendeteksi kesalahan grammar, lexis, dan style pada teks Learner serta menghasilkan koreksi.
- **Theory_Explainer**: Komponen LLM yang menghasilkan penjelasan kaidah/teori dalam Bahasa Indonesia untuk setiap koreksi.
- **TTS_Engine**: Komponen Text-to-Speech yang menghasilkan audio referensi native dari teks.
- **SRS_Engine**: Spaced Repetition System yang menjadwalkan ulang item latihan berdasarkan algoritma SM-2 atau setara.
- **Lesson**: Satu unit aktivitas terstruktur (durasi target 5–15 menit) yang berisi satu atau lebih Exercise.
- **Exercise**: Satu task tunggal di dalam Lesson (contoh: read-aloud kalimat, rewrite paragraf, identifikasi tense).
- **Skill_Radar**: Visualisasi grafik radar yang menampilkan skor pada enam dimensi Skill_Profile.
- **Personal_Curriculum**: Rangkaian Lesson yang dipersonalisasi dan diurutkan oleh sistem berdasarkan Skill_Profile dan tujuan Learner.
- **Onboarding_Assessment**: Penilaian awal saat pertama kali menggunakan aplikasi untuk menetapkan CEFR_Level dan Skill_Profile awal.
- **Insight_Card**: Ringkasan tekstual yang menjelaskan tren progres atau kelemahan dominan pada periode tertentu.
- **System**: Aplikasi Progressive Web App pembelajaran Bahasa Inggris secara keseluruhan.

## Requirements

### Requirement 1: Onboarding dan Penilaian Awal

**User Story:** Sebagai Learner baru, saya ingin aplikasi mengenali level dan kelemahan saya pada awal penggunaan, sehingga materi yang saya terima sesuai dengan kondisi saya saat ini.

#### Acceptance Criteria

1. WHEN Learner meluncurkan aplikasi pada sesi pertama setelah instalasi atau setelah seluruh data Learner dihapus, dan Onboarding_Assessment belum diselesaikan atau dilewati, THE System SHALL menampilkan Onboarding_Assessment yang berisi 1 sampai 3 task speaking dan 1 sampai 3 task writing dengan estimasi total durasi tidak melebihi 15 menit.
2. WHEN Learner mengirimkan seluruh task pada Onboarding_Assessment, THE System SHALL menetapkan dan menyimpan CEFR_Level awal pada salah satu nilai {A1, A2, B1, B2, C1, C2} dalam waktu paling lama 30 detik.
3. WHEN Learner mengirimkan seluruh task pada Onboarding_Assessment, THE System SHALL menyimpan Skill_Profile awal yang berisi enam dimensi (pronunciation, grammar, vocabulary, fluency, writing_coherence, writing_mechanics) dengan setiap skor sebagai bilangan bulat pada rentang 0–100.
4. WHEN Learner mengirimkan seluruh task pada Onboarding_Assessment, THE System SHALL meminta Learner memilih 1 sampai 6 tujuan belajar dari daftar {daily_conversation, travel, business, academic, exam_prep_IELTS, exam_prep_TOEFL}, dengan default daily_conversation jika Learner tidak memberikan pilihan dalam 60 detik.
5. IF Learner secara eksplisit memilih melewati Onboarding_Assessment atau meninggalkan asesmen sebelum menyelesaikan minimal 1 task speaking dan 1 task writing, THEN THE System SHALL menetapkan CEFR_Level default B1, menetapkan Skill_Profile dengan skor 50 pada keenam dimensi, menandai Skill_Profile sebagai unverified, dan menetapkan tujuan belajar default daily_conversation.
6. IF izin akses mikrofon ditolak atau perangkat audio tidak tersedia saat task speaking dimulai, THEN THE System SHALL menampilkan instruksi pemulihan dalam Bahasa Indonesia, mengizinkan Learner melewati hanya task speaking, dan melanjutkan asesmen dengan task writing yang tersisa.
7. IF Learner menyelesaikan asesmen tetapi salah satu task gagal dievaluasi karena kegagalan teknis, THEN THE System SHALL menyimpan respons Learner secara lokal, menandai task sebagai pending_evaluation, dan menggunakan task lain yang berhasil dievaluasi untuk menetapkan CEFR_Level dan Skill_Profile awal.

### Requirement 2: Speaking Practice dengan Pronunciation Scoring

**User Story:** Sebagai Learner, saya ingin berlatih berbicara dan mendapatkan umpan balik akurat pada pengucapan saya, sehingga saya tahu kata mana yang perlu diperbaiki.

#### Acceptance Criteria

1. WHEN Learner memulai Exercise di Speaking_Module, THE System SHALL menampilkan teks target beserta kontrol "mulai rekam" dan "berhenti rekam" untuk merekam audio melalui mikrofon browser dalam waktu paling lama 2 detik.
2. WHEN Learner menyelesaikan rekaman dengan durasi antara 0,5 detik dan 30 detik dan koneksi internet tersedia, THE ASR_Cloud SHALL mentranskripsi audio menjadi teks dalam waktu paling lama 5 detik.
3. WHEN Learner menyelesaikan rekaman dengan durasi antara 0,5 detik dan 30 detik dan koneksi internet tidak tersedia, THE ASR_OnDevice SHALL mentranskripsi audio menjadi teks dalam waktu paling lama 15 detik.
4. WHEN transkripsi selesai, THE Pronunciation_Scorer SHALL menghasilkan skor keseluruhan 0–100 dan skor per kata 0–100 dalam waktu paling lama 3 detik.
5. WHEN skor pengucapan dihasilkan, THE System SHALL mendeteksi kata dengan skor di bawah 60 sebagai mispronounced dan menyorotnya pada tampilan sebagai satu operasi atomik; jika penyorotan gagal, status mispronounced tidak disimpan.
6. WHEN Learner menekan kontrol "dengarkan model", THE TTS_Engine SHALL memutar audio referensi dari teks target dalam waktu paling lama 2 detik sejak penekanan.
7. IF audio rekaman lebih pendek dari 0,5 detik, atau tidak mengandung amplitudo di atas ambang minimum selama setidaknya 0,3 detik kumulatif, THEN THE System SHALL menampilkan pesan kesalahan dalam Bahasa Indonesia, meminta rekaman ulang, dan tidak menghitung percobaan ini sebagai kegagalan.
8. IF Learner belum memberi atau telah menolak izin akses mikrofon pada browser, THEN THE System SHALL menonaktifkan kontrol rekam dan menampilkan instruksi cara mengaktifkan izin mikrofon dalam Bahasa Indonesia.
9. WHEN durasi rekaman aktif mencapai 30 detik, THE System SHALL menghentikan perekaman secara otomatis dan memproses audio yang telah terekam.
10. IF baik ASR_Cloud maupun ASR_OnDevice gagal mentranskripsi audio sebelum batas waktu masing-masing, THEN THE System SHALL menampilkan pesan kesalahan dalam Bahasa Indonesia, mempertahankan rekaman audio dalam memori sesi, dan menyediakan opsi mencoba ulang.

### Requirement 3: Writing Practice dengan Koreksi Granular

**User Story:** Sebagai Learner, saya ingin menulis essay/email/journal dan mendapat koreksi rinci, sehingga saya memahami kesalahan dan cara memperbaikinya.

#### Acceptance Criteria

1. WHEN Learner memilih Exercise di Writing_Module, THE System SHALL menampilkan prompt menulis beserta panjang target berupa rentang jumlah kata minimum dan maksimum (contoh: 100–250 kata) dalam waktu paling lama 2 detik.
2. WHEN Learner mengirimkan tulisan yang panjangnya berada dalam rentang valid (20–2000 kata), THE Grammar_Evaluator SHALL menghasilkan daftar koreksi dalam waktu paling lama 15 detik, dengan setiap item berisi: span teks asli, teks koreksi, kategori kesalahan, dan tingkat keparahan {minor, major}.
3. WHERE kategori kesalahan didukung, THE Grammar_Evaluator SHALL mengklasifikasikan setiap koreksi ke tepat satu dari: {tense, subject_verb_agreement, article, preposition, word_choice, spelling, punctuation, sentence_structure, coherence, register}.
4. WHEN Learner mengetuk salah satu koreksi yang ditampilkan, THE System SHALL membuka penjelasan dari Theory_Explainer dalam waktu paling lama 2 detik, menampilkan deskripsi kesalahan dan contoh perbaikan.
5. WHEN Learner menyelesaikan tulisan dan evaluasi berhasil, THE System SHALL menghitung skor bilangan bulat untuk masing-masing dimensi grammar, vocabulary, writing_coherence, dan writing_mechanics pada rentang 0–100 inklusif.
6. IF tulisan Learner kurang dari 20 kata atau lebih dari 2000 kata, THEN THE System SHALL menahan pengiriman ke Grammar_Evaluator, menampilkan pesan dalam Bahasa Indonesia yang menyebutkan batas minimum/maksimum dan jumlah kata saat ini, serta mempertahankan teks Learner tanpa perubahan.
7. IF Grammar_Evaluator gagal menghasilkan koreksi karena error internal atau melewati batas 15 detik, THEN THE System SHALL menampilkan pesan kesalahan dalam Bahasa Indonesia, mempertahankan teks tulisan Learner tanpa perubahan, dan menyediakan opsi untuk mencoba kembali.
8. WHEN Grammar_Evaluator selesai memproses tulisan tanpa menemukan kesalahan, THE System SHALL menampilkan daftar koreksi kosong beserta pesan konfirmasi dalam Bahasa Indonesia bahwa tidak ada kesalahan terdeteksi, dan tetap menghitung skor sesuai kriteria 5.

### Requirement 4: Penjelasan Teori dalam Bahasa Indonesia

**User Story:** Sebagai Learner berbahasa Indonesia, saya ingin penjelasan kaidah dan teori menggunakan Bahasa Indonesia, sehingga saya dapat memahami konsep tanpa hambatan bahasa.

#### Acceptance Criteria

1. WHEN Theory_Explainer dipanggil untuk sebuah koreksi, THE Theory_Explainer SHALL menghasilkan penjelasan utama dalam Bahasa Indonesia yang berisi kaidah grammar/lexis dan alasan koreksi dalam waktu paling lama 5 detik.
2. WHEN penjelasan utama dihasilkan, THE Theory_Explainer SHALL menyertakan 1 sampai 3 contoh kalimat dalam Bahasa Inggris dengan terjemahan Bahasa Indonesia, dengan setiap contoh tidak melebihi 25 kata.
3. WHERE Learner mengaktifkan opsi "tampilkan dalam dwibahasa", THE Theory_Explainer SHALL menampilkan penjelasan dalam Bahasa Indonesia dan Bahasa Inggris secara berdampingan dalam dua kolom paralel yang dapat dibaca tanpa scroll horizontal pada lebar viewport minimum 360 px, dan keduanya terlihat tanpa interaksi tambahan.
4. THE Theory_Explainer SHALL membatasi panjang penjelasan inti pada rentang 50 sampai 200 kata.
5. IF generasi penjelasan utama gagal karena timeout 5 detik atau error layanan, THEN THE Theory_Explainer SHALL mengembalikan penjelasan fallback dari template sederhana atau cache yang diasosiasikan dengan kategori kesalahan terkait dan menampilkan indikator kepada Learner bahwa penjelasan adalah fallback.
6. IF mode dwibahasa diaktifkan tetapi versi Bahasa Inggris tidak tersedia, THEN THE Theory_Explainer SHALL menampilkan versi Bahasa Indonesia saja dengan indikator bahwa versi Bahasa Inggris tidak tersedia.
7. IF baik penjelasan utama maupun fallback gagal dihasilkan, THEN THE Theory_Explainer SHALL menampilkan pesan kesalahan dalam Bahasa Indonesia, mempertahankan data koreksi yang tersimpan, dan menyediakan opsi untuk mencoba kembali.

### Requirement 5: Skill_Profile Adaptif dan Skill_Radar

**User Story:** Sebagai Learner, saya ingin melihat profil kelemahan saya secara visual dan diperbarui otomatis, sehingga saya tahu fokus belajar saya berikutnya.

#### Acceptance Criteria

1. WHEN sebuah Exercise selesai dievaluasi, THE System SHALL memperbarui skor dimensi terkait pada Skill_Profile menggunakan rata-rata berbobot dengan bobot 0,7 untuk skor sebelumnya dan 0,3 untuk skor Exercise terkini, membulatkan hasil ke satu angka desimal, membatasinya pada rentang 0,0–100,0, dan menyelesaikan pembaruan dalam waktu paling lama 2 detik setelah evaluasi selesai.
2. WHEN Learner membuka dashboard, THE System SHALL menampilkan Skill_Radar berupa diagram radar dengan enam sumbu (pronunciation, grammar, vocabulary, fluency, writing_coherence, writing_mechanics) berskala 0–100 yang nilainya bersumber dari Skill_Profile terkini.
3. WHEN Learner mengetuk satu dimensi pada Skill_Radar, THE System SHALL menampilkan ringkasan tiga Exercise dengan skor terendah pada dimensi tersebut dari 30 hari terakhir beserta nilai skor masing-masing, diurutkan menaik berdasarkan skor.
4. WHILE jumlah Exercise yang telah dievaluasi pada suatu dimensi kurang dari 5, THE System SHALL menandai dimensi tersebut sebagai unverified dan menampilkan label "estimasi sementara" pada sumbu dimensi terkait di Skill_Radar.
5. IF Learner mengetuk sebuah dimensi yang belum memiliki Exercise terevaluasi dalam 30 hari terakhir, THEN THE System SHALL menampilkan pesan yang mengindikasikan belum ada data kelemahan untuk dimensi tersebut dan SHALL mempertahankan tampilan Skill_Radar tanpa mengubah skor dimensi.

### Requirement 6: Personal_Curriculum dan Rekomendasi Lesson

**User Story:** Sebagai Learner, saya ingin aplikasi merekomendasikan Lesson harian yang menargetkan kelemahan saya, sehingga waktu belajar saya efisien.

#### Acceptance Criteria

1. WHEN Learner membuka dashboard, THE System SHALL menampilkan antara 3 sampai 5 Lesson yang direkomendasikan untuk tanggal kalender berjalan berdasarkan zona waktu Learner dalam waktu paling lama 2 detik setelah dashboard dibuka.
2. WHEN System menghasilkan rekomendasi harian, THE System SHALL mengurutkan Lesson berdasarkan dimensi Skill_Profile dari skor terendah ke tertinggi dan menyertakan minimal satu Lesson untuk masing-masing dari tiga dimensi Skill_Profile dengan skor terendah.
3. WHEN Learner menyelesaikan Lesson, THE System SHALL menghasilkan ulang daftar rekomendasi berikutnya dalam waktu paling lama 2 detik dan memperbarui tampilan dashboard dengan daftar baru tersebut.
4. WHERE Learner menetapkan tujuan exam_prep_IELTS atau exam_prep_TOEFL, THE System SHALL menyertakan minimal satu Lesson bertema ujian yang sesuai dengan tujuan tersebut dalam setiap rekomendasi harian.
5. WHERE Learner menetapkan tujuan daily_conversation, THE System SHALL memastikan minimal 50% dari Lesson yang ditampilkan dalam rekomendasi harian berkategori percakapan atau vocabulary kontekstual sehari-hari.
6. IF Skill_Profile Learner belum memiliki skor pada satu dimensi atau lebih, THEN THE System SHALL menghasilkan rekomendasi awal berdasarkan tujuan Learner dan menampilkan indikator bahwa rekomendasi akan dipersonalisasi setelah asesmen awal selesai.
7. IF System gagal menghasilkan rekomendasi dalam batas waktu 2 detik atau tidak menemukan Lesson yang memenuhi kriteria, THEN THE System SHALL menampilkan pesan kesalahan yang menunjukkan kegagalan rekomendasi dan mempertahankan daftar rekomendasi terakhir yang valid.

### Requirement 7: Spaced Repetition untuk Vocabulary dan Pola Kalimat

**User Story:** Sebagai Learner, saya ingin item yang saya pelajari muncul kembali pada waktu yang tepat, sehingga saya mengingatnya dalam jangka panjang.

#### Acceptance Criteria

1. WHEN Learner menemui kata atau pola kalimat di sebuah Exercise yang belum terdaftar di antrian review miliknya, THE SRS_Engine SHALL menambahkan item tersebut ke antrian review Learner dengan interval awal 1 hari dan ease factor awal 2.5 dalam waktu maksimal 2 detik setelah Exercise selesai.
2. WHEN Learner menyelesaikan review sebuah item dengan skor pada skala 0–100, THE SRS_Engine SHALL menghitung dan menjadwalkan kemunculan berikutnya menggunakan algoritma SM-2 dengan interval minimum 1 hari dan maksimum 365 hari.
3. WHEN Learner membuka dashboard, THE System SHALL menampilkan jumlah item yang jatuh tempo (due) berdasarkan tanggal saat ini pada perangkat Learner dalam waktu maksimal 2 detik.
4. IF Learner mendapatkan skor di bawah atau sama dengan 60 pada skala 0–100 untuk review item, THEN THE SRS_Engine SHALL mereset interval item tersebut ke 1 hari dan menjadwalkan ulang kemunculan untuk hari berikutnya.
5. WHILE perangkat Learner dalam mode offline, THE SRS_Engine SHALL tetap dapat menambahkan item baru ke antrian, menyajikan item yang due, dan mencatat hasil review menggunakan data lokal pada perangkat tanpa kehilangan data.
6. WHEN perangkat Learner kembali online setelah aktivitas review dilakukan offline, THE SRS_Engine SHALL menyinkronkan hasil review dan jadwal item dengan penyimpanan utama dalam waktu maksimal 30 detik dan mempertahankan riwayat review jika sinkronisasi gagal.

### Requirement 8: Mode Percakapan Interaktif (Conversational Tutor)

**User Story:** Sebagai Learner, saya ingin berlatih percakapan bebas dengan tutor AI, sehingga saya dapat melatih fluency dalam konteks realistis.

#### Acceptance Criteria

1. WHEN Learner memulai sesi percakapan, THE System SHALL menawarkan antara 5 sampai 12 skenario percakapan (contoh: ordering_food, small_talk, customer_service, travel_check_in, casual_meet_up) dengan label maksimum 40 karakter dan deskripsi maksimum 140 karakter per skenario.
2. WHILE sesi percakapan berlangsung, WHEN Learner mengirim input audio dengan durasi antara 1 sampai 30 detik, THE System SHALL membalas dalam bentuk teks dan audio melalui TTS_Engine dalam waktu paling lama 4 detik dihitung dari akhir input audio.
3. WHEN sesi percakapan berakhir secara normal (Learner mengakhiri sesi atau mencapai 20 giliran), THE System SHALL menyajikan ringkasan yang berisi: jumlah giliran, sampai 3 kategori kesalahan grammar dengan jumlah kemunculan terbanyak, sampai 10 kosakata baru beserta arti Bahasa Indonesia, dan minimal 3 saran perbaikan yang dapat ditindaklanjuti.
4. WHILE sesi percakapan berlangsung, WHEN Learner menekan kontrol "minta bantuan", THE System SHALL menampilkan tepat satu saran kalimat berikutnya dalam Bahasa Inggris dan Bahasa Indonesia, dengan masing-masing tidak melebihi 150 karakter, dalam waktu paling lama 3 detik.
5. WHILE perangkat tidak terhubung ke internet pada saat memulai sesi, THE System SHALL menonaktifkan mode percakapan interaktif dan menampilkan pesan dalam Bahasa Indonesia bahwa fitur ini membutuhkan koneksi.
6. IF Learner mengirim input audio dengan durasi kurang dari 1 detik atau lebih dari 30 detik, THEN THE System SHALL menolak input, menampilkan pesan dalam Bahasa Indonesia yang menyebutkan batas durasi, dan mempertahankan riwayat percakapan tanpa perubahan.
7. IF System gagal menghasilkan respons dalam batas 4 detik atau ASR_Cloud mengembalikan kesalahan, THEN THE System SHALL menampilkan pesan kesalahan dalam Bahasa Indonesia, mempertahankan riwayat percakapan, dan menyediakan opsi mencoba ulang giliran tersebut.
8. IF perangkat kehilangan koneksi internet di tengah sesi yang sedang berlangsung, THEN THE System SHALL menyimpan riwayat percakapan pada penyimpanan lokal, menampilkan pesan dalam Bahasa Indonesia, dan menonaktifkan input baru sampai koneksi pulih.

### Requirement 9: Dashboard Progres, Insight, dan Riwayat

**User Story:** Sebagai Learner, saya ingin melihat progres belajar saya berbasis metrik dan insight tekstual, sehingga saya tahu apa yang sudah saya capai dan area apa yang perlu difokuskan.

#### Acceptance Criteria

1. WHEN Learner membuka dashboard, THE System SHALL menampilkan Skill_Radar, jumlah Lesson selesai pada 7 hari terakhir, total durasi belajar pada 7 hari terakhir dalam satuan menit, dan jumlah item SRS yang due dalam waktu maksimum 3 detik sejak permintaan dashboard diterima.
2. WHEN dashboard ditampilkan, THE System SHALL menampilkan minimal satu dan maksimum tiga Insight_Card dalam Bahasa Indonesia dengan panjang teks 50 sampai 280 karakter per kartu yang merangkum tren progres atau kelemahan dominan berbasis data 7 hari terakhir.
3. WHEN Learner membuka tab "riwayat", THE System SHALL menampilkan daftar Exercise yang diselesaikan beserta skor numerik pada urutan kronologis menurun dengan paginasi maksimum 20 entri per halaman.
4. WHEN detail sebuah Exercise diminta dari riwayat melalui interaksi pengguna atau navigasi langsung, THE System SHALL menampilkan detail tersebut hanya jika transkripsi atau teks tulisan, koreksi, dan penjelasan ketiganya tersedia.
5. IF salah satu dari transkripsi, koreksi, atau penjelasan tidak tersedia untuk Exercise yang diminta, THEN THE System SHALL menampilkan pesan yang menyatakan detail Exercise belum lengkap, mempertahankan data riwayat tanpa modifikasi, dan tidak menampilkan komponen sebagian.
6. THE System SHALL menyimpan riwayat Exercise pada penyimpanan lokal Learner minimal selama 365 hari sejak tanggal penyelesaian dan mempertahankan data hingga Learner secara eksplisit menghapusnya.
7. IF tidak ada data Lesson selesai, durasi belajar, atau item SRS yang due dalam 7 hari terakhir, THEN THE System SHALL menampilkan nilai nol pada metrik terkait dan pesan informatif yang menyatakan belum ada aktivitas tercatat pada periode tersebut.
8. IF tab "riwayat" tidak memiliki Exercise yang tercatat, THEN THE System SHALL menampilkan pesan yang menyatakan belum ada riwayat Exercise dan tidak menampilkan daftar kosong.

### Requirement 10: Aksesibilitas dan Personalisasi UI

**User Story:** Sebagai Learner, saya ingin antarmuka yang menarik dan dapat saya sesuaikan, sehingga pengalaman belajar terasa nyaman.

#### Acceptance Criteria

1. THE System SHALL menyediakan dua tema tampilan, yaitu light dan dark, dengan tema default light pada peluncuran pertama.
2. WHEN Learner memilih tema lain pada menu pengaturan, THE System SHALL menerapkan tema yang dipilih pada seluruh layar utama dalam waktu maksimum 1 detik dan menyimpan preferensi tersebut untuk sesi berikutnya.
3. THE System SHALL mendukung Bahasa Indonesia dan Bahasa Inggris sebagai bahasa antarmuka, dengan default Bahasa Indonesia pada peluncuran pertama.
4. WHEN Learner mengubah bahasa antarmuka pada menu pengaturan, THE System SHALL menerapkan bahasa baru pada seluruh teks UI statis di layar utama dalam waktu maksimum 1 detik dan menyimpan preferensi tersebut untuk sesi berikutnya.
5. WHEN Learner mengubah ukuran teks pada pengaturan dalam rentang 75% hingga 200% dari ukuran default (langkah 25%), THE System SHALL menerapkan skala ukuran teks tersebut pada seluruh teks di layar utama tanpa menyebabkan teks terpotong atau tumpang tindih dengan elemen lain.
6. THE System SHALL memenuhi rasio kontras warna minimum 4.5:1 untuk teks normal dan 3:1 untuk teks berukuran besar (≥18 pt, atau ≥14 pt bold) pada tema light dan dark, sesuai WCAG 2.1 AA.
7. THE System SHALL menyediakan layout responsif yang menampilkan seluruh konten dan kontrol interaktif tanpa scroll horizontal serta tanpa elemen yang terpotong pada lebar viewport 360 px hingga 1920 px.
8. WHEN Learner memicu prompt instalasi PWA pada browser yang mendukung, THE System SHALL menyediakan manifest dan service worker sehingga aplikasi dapat di-install ke home screen perangkat dan diluncurkan dalam mode standalone.
9. IF penyimpanan preferensi UI (tema, bahasa, atau ukuran teks) gagal, THEN THE System SHALL tetap menerapkan preferensi pada sesi aktif dan menampilkan indikasi kepada Learner bahwa preferensi belum tersimpan.

### Requirement 11: Privasi Data dan Penyimpanan Lokal

**User Story:** Sebagai Learner pemilik aplikasi personal, saya ingin data audio dan tulisan saya disimpan dengan aman dan terkendali, sehingga saya nyaman menggunakan aplikasi.

#### Acceptance Criteria

1. THE System SHALL menggunakan penyimpanan lokal browser (IndexedDB) sebagai satu-satunya tempat penyimpanan persisten untuk data Learner (audio, tulisan, riwayat Exercise, Skill_Profile, dan preferensi).
2. WHEN Learner menggunakan aplikasi untuk pertama kalinya, THE System SHALL menampilkan pernyataan privasi yang berisi minimal: jenis data yang diproses, tujuan pemrosesan, dan daftar penyedia AI yang dapat menerima data, serta meminta persetujuan eksplisit sebelum melanjutkan.
3. IF Learner menolak persetujuan privasi, THEN THE System SHALL menonaktifkan fitur yang memerlukan pemrosesan oleh penyedia AI eksternal dan tetap menyediakan fitur yang dapat berjalan sepenuhnya pada perangkat.
4. WHILE opsi "simpan rekaman audio" dinonaktifkan, THE System SHALL membuang audio mentah dalam waktu paling lama 5 detik setelah skoring selesai dan tidak menyimpannya pada penyimpanan persisten.
5. WHEN Learner mengubah opsi "simpan rekaman audio" dari aktif ke nonaktif, THE System SHALL menghapus seluruh rekaman audio yang tersimpan dalam waktu paling lama 10 detik.
6. WHILE opsi "simpan rekaman audio" diaktifkan, THE System SHALL mempertahankan rekaman audio sampai Learner menghapusnya secara eksplisit.
7. WHEN Learner menekan kontrol "ekspor data", THE System SHALL menghasilkan berkas arsip JSON yang berisi seluruh data Learner dalam waktu paling lama 30 detik untuk arsip berukuran sampai 500 MB.
8. IF ekspor data gagal sebelum selesai, THEN THE System SHALL tidak menghasilkan berkas parsial, menampilkan pesan kesalahan dalam Bahasa Indonesia, dan menyediakan opsi mencoba kembali.
9. WHEN Learner menekan kontrol "hapus semua data", THE System SHALL menampilkan dialog konfirmasi eksplisit dan baru memulai penghapusan setelah Learner menegaskan.
10. WHEN Learner mengonfirmasi penghapusan, THE System SHALL menghapus seluruh data Learner dari penyimpanan lokal dalam waktu paling lama 10 detik dan menyelesaikan permintaan penghapusan ke penyedia AI yang dikonfigurasi mendukung penghapusan dalam waktu paling lama 60 detik pada kondisi operasional normal.
11. IF kegagalan teknis mencegah penghapusan pada penyedia AI, THEN THE System SHALL menyimpan permintaan penghapusan pada antrian persisten, mencoba ulang sampai 10 kali dengan interval bertambah maksimum 24 jam, dan menampilkan status pending kepada Learner.

### Requirement 12: Penanganan Kesalahan Layanan AI/ML

**User Story:** Sebagai Learner, saya ingin aplikasi tetap dapat digunakan ketika layanan AI bermasalah, sehingga sesi belajar saya tidak terhenti tanpa kejelasan.

#### Acceptance Criteria

1. IF ASR_Cloud gagal merespons dalam 10 detik dan ASR_OnDevice tersedia (model lokal sudah termuat dan izin mikrofon aktif), THEN THE System SHALL otomatis fallback ke ASR_OnDevice dalam waktu maksimum 2 detik tanpa kehilangan rekaman audio yang sedang berjalan dan menampilkan indikator "mode offline" dalam Bahasa Indonesia yang tetap terlihat selama mode fallback aktif.
2. IF ASR_Cloud gagal merespons dalam 10 detik dan ASR_OnDevice tidak tersedia, THEN THE System SHALL menampilkan pesan kesalahan dalam Bahasa Indonesia yang mengindikasikan penyebab kegagalan layanan suara dan menyediakan tombol "coba lagi" dengan maksimum 3 kali percobaan ulang dan jeda minimum 2 detik antar percobaan.
3. IF Grammar_Evaluator mengembalikan respons tidak valid (tidak merespons dalam 15 detik, payload tidak sesuai skema yang diharapkan, atau mengembalikan indikasi kesalahan), THEN THE System SHALL menyimpan tulisan Learner di penyimpanan lokal perangkat tanpa kehilangan data dan menjadwalkan ulang evaluasi dengan maksimum 3 kali percobaan ulang serta jeda minimum 30 detik antar percobaan.
4. WHILE perangkat tidak terhubung ke internet, THE System SHALL mengizinkan akses ke Lesson yang sudah diunduh, latihan speaking on-device, dan review SRS, serta menonaktifkan kontrol yang membutuhkan layanan online (Grammar_Evaluator, Theory_Explainer, sesi percakapan interaktif) dengan menampilkannya dalam keadaan tidak dapat diklik dan menyertakan keterangan dalam Bahasa Indonesia bahwa fitur memerlukan koneksi internet.
5. WHEN koneksi internet pulih kembali, THE System SHALL mengaktifkan kembali kontrol yang membutuhkan layanan online dalam waktu maksimum 5 detik tanpa interaksi tambahan dari Learner dan menghapus indikator status offline.
6. IF Pronunciation_Scorer gagal menghasilkan skor dalam 8 detik atau mengembalikan indikasi kesalahan, THEN THE System SHALL menampilkan transkripsi ASR saja, menandai skor sebagai "tidak tersedia" dalam Bahasa Indonesia, dan tetap mengizinkan Learner melanjutkan ke latihan berikutnya.

### Requirement 13: Konfigurasi Tujuan dan Intensitas Belajar

**User Story:** Sebagai Learner, saya ingin menetapkan tujuan harian dan jenis materi, sehingga aplikasi menyesuaikan beban dan fokus belajar.

#### Acceptance Criteria

1. WHEN Learner membuka pengaturan belajar, THE System SHALL menampilkan opsi target harian {5, 10, 15, 30} menit dengan default 10 menit untuk Learner baru, dan menyimpan pilihan dalam waktu paling lama 1 detik setelah Learner menekan tombol simpan.
2. WHEN Learner mengubah target harian, THE System SHALL menyesuaikan jumlah Lesson rekomendasi pada hari tersebut sehingga total estimasi waktunya berada dalam rentang ±20% dari target dalam waktu paling lama 2 detik.
3. THE System SHALL mengizinkan Learner mengatur rasio fokus antara speaking dan writing sebagai pasangan bilangan bulat pada rentang 0–100% dengan langkah 5%, dengan syarat penjumlahan keduanya tepat 100% sebelum dapat disimpan.
4. IF Learner mencoba menyimpan rasio yang penjumlahannya tidak sama dengan 100%, THEN THE System SHALL menolak penyimpanan, menampilkan pesan dalam Bahasa Indonesia yang menjelaskan syarat penjumlahan, dan mempertahankan nilai rasio yang valid sebelumnya.
5. WHEN Learner menyelesaikan target harian, THE System SHALL menampilkan Insight_Card konfirmasi dalam Bahasa Indonesia berisi total menit belajar, jumlah Lesson selesai, dan persentase pencapaian terhadap target dalam waktu paling lama 3 detik.

### Requirement 14: Konfigurasi Penyedia AI/ML

**User Story:** Sebagai Learner, saya ingin dapat mengubah penyedia AI yang digunakan, sehingga saya dapat memilih trade-off antara kualitas, biaya, dan privasi.

#### Acceptance Criteria

1. THE System SHALL menyediakan halaman konfigurasi yang memungkinkan Learner memasukkan, memperbarui, dan menghapus kunci API untuk minimal satu penyedia LLM dan satu penyedia ASR cloud, dengan setiap kunci pada panjang 20 sampai 512 karakter.
2. THE System SHALL menyimpan kunci API hanya pada penyimpanan lokal browser yang persisten lintas sesi dan SHALL mengirimkannya hanya pada panggilan ke endpoint penyedia AI yang dipilih Learner.
3. IF Learner belum mengonfigurasi penyedia LLM dengan kunci API yang valid, THEN THE System SHALL menonaktifkan fitur Grammar_Evaluator, Theory_Explainer, dan sesi percakapan interaktif, serta menampilkan pesan dalam Bahasa Indonesia yang mengarahkan Learner ke halaman konfigurasi.
4. IF Learner belum mengonfigurasi penyedia ASR_Cloud, THEN THE System SHALL menggunakan ASR_OnDevice sebagai default untuk fitur speaking dan menampilkan indikator dalam Bahasa Indonesia bahwa kualitas transkripsi dapat ditingkatkan dengan mengonfigurasi ASR_Cloud.
5. WHEN Learner mengganti penyedia LLM atau ASR_Cloud pada konfigurasi dan menekan simpan, THE System SHALL menggunakan penyedia baru pada panggilan berikutnya dalam waktu paling lama 2 detik tanpa memerlukan reload aplikasi.
6. IF kunci API yang dimasukkan tidak memenuhi format yang diharapkan oleh penyedia atau ditolak oleh penyedia pada panggilan pertama, THEN THE System SHALL menampilkan pesan kesalahan dalam Bahasa Indonesia, mempertahankan konfigurasi sebelumnya yang valid, dan tidak mengaktifkan penyedia baru.
