/**
 * History pagination and detail-gating helpers (pure).
 *
 * This module is part of `domain/` and MUST stay pure: no DOM, no fetch,
 * no IndexedDB, no `Date.now()`. All inputs and outputs are plain data.
 *
 * Sumber kebenaran:
 * - Req 9.3 — daftar Exercise terurut kronologis menurun, paginasi
 *   maksimum 20 entri per halaman.
 * - Req 9.4 — detail Exercise hanya ditampilkan jika trio
 *   (transkripsi/teks tulisan, koreksi, penjelasan) tersedia. Untuk
 *   Exercise speaking, "koreksi + penjelasan" diadaptasi menjadi
 *   `perWordScores` (data evaluasi per kata).
 * - Req 9.5 — jika salah satu komponen detail tidak tersedia, sistem
 *   menolak menampilkan detail (gating dilakukan oleh `canShowDetail`).
 */

import type { Attempt } from '../entities';

/**
 * Default jumlah entri per halaman (Req 9.3 — paginasi maksimum 20).
 */
export const DEFAULT_PAGE_SIZE = 20;

/**
 * Hasil paginasi `paginate`. `items.length` selalu `≤ size`.
 *
 * - `page`  : 1-indexed nomor halaman yang sedang ditampilkan, telah
 *             di-clamp ke `[1, max(1, totalPages)]`.
 * - `size`  : jumlah maksimum entri per halaman yang dipakai untuk
 *             menghitung slice (≥ 1; nilai non-positif akan di-fallback
 *             ke `DEFAULT_PAGE_SIZE`).
 * - `total` : total entri yang valid (memiliki `completedAt`) dalam
 *             input `history`.
 * - `totalPages` : `0` ketika `total === 0`, jika tidak `Math.ceil(total/size)`.
 */
export interface PaginatedHistory {
  items: Attempt[];
  page: number;
  size: number;
  total: number;
  totalPages: number;
}

/**
 * Susun ulang `history` menjadi satu halaman menurun berdasarkan
 * `completedAt`.
 *
 * Aturan:
 * - Entri tanpa `completedAt` (mis. status `in_progress` atau
 *   `pending_evaluation`) dilewati — bukan bagian dari riwayat
 *   penyelesaian.
 * - Pengurutan stabil menurun pada `completedAt` (ISO 8601 UTC dapat
 *   dibandingkan secara leksikografis dengan benar).
 * - `page` di-clamp ke minimum 1; permintaan halaman di luar rentang
 *   menghasilkan `items` kosong tetapi metadata tetap dikembalikan agar
 *   UI dapat menampilkan kontrol paginasi.
 * - `size` non-positif di-fallback ke `DEFAULT_PAGE_SIZE` agar tidak
 *   menghasilkan pembagian nol atau slice negatif.
 *
 * Komputasi murni: tidak memutasi `history`.
 *
 * @param history Daftar Attempt mentah (urutan apa pun).
 * @param page    Nomor halaman 1-indexed yang ingin ditampilkan.
 * @param size    Ukuran halaman; default `DEFAULT_PAGE_SIZE` (20).
 * @returns Halaman terambil beserta metadata paginasi.
 */
export function paginate(
  history: readonly Attempt[],
  page: number,
  size: number = DEFAULT_PAGE_SIZE,
): PaginatedHistory {
  const effectiveSize =
    Number.isFinite(size) && size > 0 ? Math.floor(size) : DEFAULT_PAGE_SIZE;

  // Filter: entri tanpa completedAt dilewati.
  const completed: Attempt[] = [];
  for (const attempt of history) {
    if (attempt.completedAt !== undefined) {
      completed.push(attempt);
    }
  }

  // Sort menurun berdasarkan completedAt. Array.prototype.sort di JS
  // modern bersifat stabil, jadi entri dengan completedAt identik
  // mempertahankan urutan masuknya.
  const sorted = completed.slice().sort((a, b) => {
    // Kedua nilai dijamin terdefinisi karena filter di atas.
    const aAt = a.completedAt as string;
    const bAt = b.completedAt as string;
    if (aAt > bAt) return -1;
    if (aAt < bAt) return 1;
    return 0;
  });

  const total = sorted.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / effectiveSize);

  // Clamp page ke [1, max(1, totalPages)]. Saat totalPages === 0 kita
  // tetap kembalikan page 1 agar UI bisa menampilkan state kosong tanpa
  // perlu menebak.
  const requestedPage =
    Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const maxPage = Math.max(1, totalPages);
  const safePage = Math.min(requestedPage, maxPage);

  const start = (safePage - 1) * effectiveSize;
  const end = start + effectiveSize;
  const items = sorted.slice(start, end);

  return {
    items,
    page: safePage,
    size: effectiveSize,
    total,
    totalPages,
  };
}

/**
 * Apakah detail sebuah Attempt boleh ditampilkan di halaman riwayat
 * (Req 9.4, 9.5).
 *
 * Gating dibedakan berdasarkan jenis Attempt:
 *
 * **Writing branch** — Attempt yang memiliki properti `corrections`
 * (writing exercise telah melewati Grammar_Evaluator, sukses atau
 * tanpa error). Detail layak ditampilkan jika seluruh kondisi berikut
 * terpenuhi:
 *   1. Sumber konten tersedia: `transcription` ATAU `text` truthy.
 *      (Sebagian writing exercise — mis. transkripsi audio yang
 *      kemudian dikoreksi grammar — mungkin hanya menyimpan
 *      `transcription`.)
 *   2. `corrections` terdefinisi. Array kosong tetap valid karena
 *      Req 3.8 menyatakan "tidak ada kesalahan" adalah hasil sah.
 *   3. Setiap entri pada `corrections` memiliki `explanation`
 *      terdefinisi. Theory_Explainer dipanggil lazy saat Learner
 *      mengetuk koreksi; selama belum semua koreksi punya penjelasan,
 *      detail belum lengkap (Req 9.5).
 *
 * **Speaking branch** — Attempt tanpa `corrections` (speaking exercise
 * murni: read-aloud, shadowing, monologue). Detail layak ditampilkan
 * jika kedua kondisi berikut terpenuhi:
 *   1. `transcription` truthy.
 *   2. `perWordScores` terdefinisi (Pronunciation_Scorer telah
 *      mengembalikan rincian per-kata; pemetaan trio
 *      transkripsi/koreksi/penjelasan untuk speaking).
 *
 * Komputasi murni: tidak memutasi `attempt`.
 *
 * @param attempt Attempt yang ingin diperiksa.
 * @returns `true` iff detail layak ditampilkan kepada Learner.
 */
export function canShowDetail(attempt: Attempt): boolean {
  // Writing branch: attempt punya array corrections (terdefinisi).
  if (attempt.corrections !== undefined) {
    const hasContent =
      Boolean(attempt.transcription) || Boolean(attempt.text);
    if (!hasContent) return false;

    // Setiap koreksi wajib punya explanation. Array kosong otomatis
    // memenuhi `every()` (vacuous truth), sesuai Req 3.8.
    return attempt.corrections.every(
      (correction) => correction.explanation !== undefined,
    );
  }

  // Speaking branch: tidak ada corrections — perlu transcription dan
  // perWordScores.
  return (
    Boolean(attempt.transcription) && attempt.perWordScores !== undefined
  );
}
