# Panduan Setup Penyedia AI (Groq + Gemini)

Aplikasi ini menggunakan dua penyedia LLM **OpenAI-compatible** secara berurutan: **Groq** sebagai _primary_ dan **Google Gemini** sebagai _secondary_. Failover terjadi otomatis (silent) jika primary mengembalikan timeout, 429 (rate limit), 5xx, atau respons tidak valid. Kunci API kamu dienkripsi lokal dengan WebCrypto AES-GCM dan **tidak pernah** keluar dari perangkat dalam bentuk plaintext.

> Setelah kedua kunci dimasukkan dengan benar di Settings, aplikasi siap menjalankan Grammar Evaluator, Theory Explainer, Conversation Tutor, dan ASR Cloud (jika dikonfigurasi).

---

## 1. Membuat akun & mendapatkan API key Groq (primary)

1. Buka [https://console.groq.com](https://console.groq.com).
2. Daftar dengan email atau akun Google/GitHub. Verifikasi email bila diminta.
3. Setelah masuk, pilih menu **API Keys** di sidebar kiri.
4. Klik **Create API Key**, beri nama deskriptif (mis. `english-app-mobile`), lalu **Submit**.
5. Salin API key yang muncul (formatnya `gsk_...`). Kunci hanya muncul satu kali — simpan di password manager sebagai backup.

### Konfigurasi default di aplikasi

| Field    | Nilai default                          |
| -------- | -------------------------------------- |
| Base URL | `https://api.groq.com/openai/v1`       |
| Model    | `llama-3.3-70b-versatile`              |

**Alternatif model Groq:**
- `llama-3.3-70b-versatile` — kualitas terbaik (default), latensi 1–3 detik.
- `llama-3.1-8b-instant` — sangat cepat (latensi <1 detik), kualitas lebih rendah. Cocok untuk perangkat kelas menengah ke bawah.

### Free tier & rate limit
- Free tier Groq: ~30 request/menit, 14.400 request/hari (dapat berubah).
- Saat rate limit (HTTP 429) tercapai, aplikasi **otomatis** men-failover ke Gemini selama 60 detik (cooldown), lalu memprioritaskan Gemini sampai window cooldown berakhir.

---

## 2. Membuat akun & mendapatkan API key Google Gemini (secondary)

1. Buka [https://aistudio.google.com](https://aistudio.google.com).
2. Masuk dengan akun Google. Setujui Terms of Service.
3. Pilih menu **Get API key** di sidebar (ikon kunci).
4. Klik **Create API key**. Pilih project default atau buat project baru bila diminta.
5. Salin API key yang muncul (formatnya `AIza...`). Kamu dapat menghapus/regenerasi kapan saja dari halaman ini.

### Konfigurasi default di aplikasi

| Field    | Nilai default                                                |
| -------- | ------------------------------------------------------------ |
| Base URL | `https://generativelanguage.googleapis.com/v1beta/openai`    |
| Model    | `gemini-2.0-flash`                                           |

**Alternatif model Gemini:**
- `gemini-2.0-flash` — kualitas tinggi (default), latensi 1–3 detik.
- `gemini-flash-latest` — selalu mengikuti rilis terbaru tier Flash. Cocok bila ingin selalu up-to-date tanpa edit konfigurasi.

### Free tier & rate limit
- Free tier Gemini: ~15 request/menit, 1.500 request/hari per project (dapat berubah).
- Sama seperti Groq: jika 429 tercapai di Gemini, _both providers failed_ → aplikasi men-cache hasil terakhir, menampilkan pesan dalam Bahasa Indonesia, dan menjadwalkan retry otomatis.

---

## 3. Memasukkan kedua kunci di aplikasi

1. Buka aplikasi → menu **Pengaturan** (ikon roda gigi di bottom nav).
2. Scroll ke section **Penyedia AI**.
3. **Slot primary (Groq):**
   - **API Key** → tempel `gsk_...`.
   - **Base URL** → biarkan default `https://api.groq.com/openai/v1`.
   - **Model** → biarkan default `llama-3.3-70b-versatile` atau ganti sesuai preferensi.
   - Tekan **Simpan**. Tunggu status `Koneksi berhasil` (aplikasi melakukan ping ringan).
4. **Slot secondary (Gemini):**
   - **API Key** → tempel `AIza...`.
   - **Base URL** → biarkan default.
   - **Model** → biarkan default `gemini-2.0-flash`.
   - Tekan **Simpan**. Tunggu status `Koneksi berhasil`.
5. Setelah keduanya hijau, kembali ke Dasbor. Latihan Speaking, Writing, dan Conversation sekarang aktif penuh.

### Yang terjadi di balik layar
- Plaintext kunci API dienkripsi dengan kunci device WebCrypto AES-GCM 256 (`extractable: false`) yang di-bootstrap saat first launch.
- Ciphertext + IV disimpan di IndexedDB. Plaintext **tidak pernah** ditulis ke storage atau dilog.
- Adapter LLM menerima kunci plaintext per panggilan, mengirim ke endpoint provider, lalu membuangnya.

---

## 4. Failover otomatis (silent)

Multi-provider routing (lihat `src/ai/orchestrator.ts`) menjamin invariant berikut:

| Kondisi pada primary           | Aksi orchestrator                                |
| ------------------------------ | ------------------------------------------------ |
| Timeout / 5xx / network error  | Fail-over ke secondary dalam ≤2 detik           |
| HTTP 429 (rate limit)          | Cooldown 60 detik, prioritaskan secondary       |
| HTTP 401/403 (auth failed)     | Permanent skip di sesi tab; secondary digunakan |
| Schema invalid (JSON salah)    | Fail-over ke secondary                          |
| Sukses                         | Cooldown direset                                 |

Pengguna tidak melihat "error" untuk transient failure — mereka melihat hasil dari secondary. Jika keduanya gagal, aplikasi menampilkan pesan Bahasa Indonesia "Sedang gangguan, coba lagi nanti" dan tetap menyimpan draft tulisan kamu (Req 12.3).

---

## 5. Catatan privasi

- **Kunci dienkripsi lokal**: kunci device AES-GCM tidak dapat di-export (`extractable: false`). Saat kamu menghapus semua data di Settings, ciphertext lama otomatis tidak dapat didekripsi karena kunci device baru dihasilkan.
- **Tidak ada telemetry**: aplikasi tidak mengirim audio/teks kamu ke server selain endpoint Groq/Gemini yang kamu konfigurasi sendiri.
- **Cache-Control: no-store**: setiap panggilan ke endpoint AI menggunakan header `Cache-Control: no-store` agar service worker maupun proxy tidak meng-cache request berisi data Learner.
- **Audio**: audio rekaman hanya disimpan jika kamu mengaktifkan toggle **Simpan audio rekaman secara lokal** di Settings. Default-nya **mati** (privacy by default).

---

## 6. Troubleshooting

### "Koneksi gagal: HTTP 401"
- Kunci API salah atau revoked. Buka kembali Groq/Gemini console dan generate kunci baru. Tempel ulang di Settings.

### "Koneksi gagal: HTTP 429"
- Rate limit primary tercapai. Ini **normal** untuk free tier. Aplikasi otomatis pakai secondary selama 60 detik. Tidak perlu tindakan kecuali bila terjadi terus-menerus → pertimbangkan upgrade plan atau kurangi frekuensi latihan dalam 1 menit.

### Pesan "Tidak ada konfigurasi penyedia AI" di halaman Speaking/Writing/Conversation
- Salah satu slot belum dikonfigurasi atau kunci-nya invalid. Buka Settings → Penyedia AI dan pastikan kedua slot menampilkan tanda ✓ di sampingnya.

### Pesan "Sedang gangguan, coba lagi nanti" (`all_providers_failed`)
- Kedua provider gagal pada saat bersamaan. Periksa koneksi internet. Bila online, draft tulisan kamu tetap tersimpan; aplikasi akan retry otomatis 3× dengan jeda 30 detik (Req 3.7, 12.3). Kamu dapat menutup app dengan tenang.

### Lupa API key
- Buka kembali Groq/Gemini console → menu API Keys → **Regenerate** (kunci lama akan revoked). Tempel kunci baru di Settings; ciphertext lama otomatis di-overwrite.

---

## 7. Mengaktifkan ASR Cloud (opsional)

Aplikasi mendukung **ASR cloud** (Groq Whisper) sebagai jalur transkripsi yang lebih akurat ketimbang on-device Whisper-tiny. Konfigurasi:

| Field    | Nilai                                  |
| -------- | -------------------------------------- |
| Base URL | `https://api.groq.com/openai/v1`       |
| Model    | `whisper-large-v3` atau `whisper-large-v3-turbo` |
| API Key  | Pakai kunci Groq yang sama             |

Jika ASR cloud tidak dikonfigurasi, aplikasi otomatis pakai on-device Whisper-tiny (≈75 MB di-cache oleh service worker).

---

Selamat berlatih! Jika menemukan bug, buka isu di repository.
