/**
 * Scheduler antrian penghapusan eksternal (Task 19.4).
 *
 * Memenuhi Req 11.10–11.11 dan design.md > Privacy and Data Lifecycle
 * > 5. Export & Hapus, serta Property 12 (Pending deletion queue
 * backoff).
 *
 * Tugas:
 *   1. Diambil dari `pendingDeletionRepo.dequeueDue(now)` — antrian
 *      berisi permintaan DELETE ke penyedia AI yang gagal saat
 *      `wipeAll()` (Settings menekan "Hapus semua data").
 *   2. Untuk setiap permintaan: kirim DELETE HTTP ke
 *      `https://{providerId-resolved-url}` dengan timeout 10 detik
 *      via `AbortController`.
 *      - Sukses (`response.ok` 2xx) → `markDone(id)` (hapus dari
 *        antrian).
 *      - Gagal (network/timeout/non-2xx) → `reschedule(id, ...)`
 *        dengan backoff `2^attempts * baseMs` dibatasi `capMs`
 *        (default 24 jam).
 *   3. Setelah `attempts >= maxAttempts` (default 10), permintaan
 *      tidak diproses ulang oleh scheduler tapi tetap visible di
 *      Settings (Req 11.11 "menampilkan status pending kepada
 *      Learner"). `dequeueDue` sudah memfilter `attempts < 10`,
 *      jadi cukup tidak menjalankan request baru ketika nilai
 *      tepat di batas.
 *
 * Property 12 invariant yang dijaga:
 *   - `attempts` increment per kegagalan → tidak melebihi
 *     `maxAttempts`.
 *   - Barisan jeda backoff `delay(k) = min(2^k * baseMs, capMs)`
 *     monoton tidak menurun, dan `delay(k) ≤ 86_400_000 ms`.
 *
 * Pemanggil:
 *   - `App Core` saat startup (mirip `scheduleRetention`), memanggil
 *     `runScheduler()` setelah `db.open()` selesai.
 *   - `useOnlineStatus` callback saat status online → hidup kembali,
 *     memanggil `runScheduler()` untuk segera mengejar antrian.
 *   - Pemanggilan idempotent: jika tidak ada due request,
 *     fungsi return cepat dengan counter nol.
 */

import {
  dequeueDue,
  markDone,
  reschedule,
} from '@/storage/repos/pendingDeletionRepo';
import type { PendingDeletion } from '@/domain/entities';

/**
 * Default maksimum percobaan ulang per permintaan.
 *
 * Sumber: Req 11.11 "mencoba ulang sampai 10 kali".
 */
export const DEFAULT_MAX_ATTEMPTS = 10;

/**
 * Default cap backoff: 24 jam dalam millisecond.
 *
 * Sumber: Req 11.11 "interval bertambah maksimum 24 jam" dan
 * Property 12: `nextAttemptAt[i+1] − nextAttemptAt[i] ≤ 86_400_000 ms`.
 */
export const DEFAULT_CAP_MS = 24 * 60 * 60 * 1000;

/**
 * Default base backoff. Pemilihan 1 menit memberi barisan
 * 1m, 2m, 4m, 8m, 16m, 32m, 64m, 128m, 256m, 24h (capped).
 * Test menyuntikkan nilai lebih kecil untuk memverifikasi properti
 * tanpa memori timer nyata.
 */
export const DEFAULT_BASE_MS = 60 * 1000;

/**
 * Default timeout HTTP request DELETE per permintaan: 10 detik.
 *
 * Konsisten dengan adapter ASR cloud (Req 12.1) dan memberi
 * margin sebelum dianggap gagal.
 */
export const DEFAULT_TIMEOUT_MS = 10 * 1000;

/**
 * Hasil eksekusi satu kali `runScheduler`.
 *
 * - `processed`   : jumlah row yang ditarik via `dequeueDue`.
 * - `succeeded`   : sukses DELETE → `markDone` dipanggil.
 * - `rescheduled` : gagal DELETE → `reschedule` dipanggil dengan
 *                   `attempts++` dan `nextAttemptAt` yang baru.
 *
 * Invariant: `processed === succeeded + rescheduled` (kecuali ada
 * kegagalan storage saat update; lihat field `errors`).
 */
export interface RunSchedulerResult {
  processed: number;
  succeeded: number;
  rescheduled: number;
  /**
   * Jumlah row yang gagal di-update di storage (mis. Dexie
   * `QuotaExceededError`). Tidak menghentikan iterasi; di-log saja.
   */
  errors: number;
}

/**
 * Resolver `providerId` → URL DELETE. Dibutuhkan karena
 * `pendingDeletionRepo.enqueue` hanya menyimpan `providerId` dan
 * `payloadRef`; URL endpoint penyedia dapat berubah dan tidak
 * disimpan di antrian. Caller (Settings/UI) menyuntikkan resolver
 * yang membaca `providerConfig` saat ini.
 *
 * Mengembalikan `null` jika `providerId` tidak dikenali (mis. Learner
 * sudah menghapus konfigurasi penyedia). Dalam kasus tersebut
 * scheduler memperlakukan request sebagai gagal dan reschedule —
 * `dequeueDue` di iterasi berikutnya akan tetap menampilkannya
 * sebagai pending sampai `attempts` mencapai batas.
 */
export type ProviderUrlResolver = (
  providerId: string,
  payloadRef: string,
) => string | null;

/** Sink log opsional. Default: tidak men-log apa pun. */
export type SchedulerLogger = (event: SchedulerLogEvent) => void;

export type SchedulerLogEvent =
  | { kind: 'start'; dueCount: number }
  | { kind: 'success'; id: number; providerId: string }
  | {
      kind: 'failure';
      id: number;
      providerId: string;
      attempts: number;
      reason: string;
    }
  | { kind: 'skipped_max_attempts'; id: number; providerId: string }
  | { kind: 'unresolved_provider'; id: number; providerId: string }
  | { kind: 'storage_error'; id: number; providerId: string; reason: string };

/**
 * Opsi `runScheduler`. Semua field opsional; default sesuai konstanta
 * di atas (Req 11.11 dan Property 12).
 */
export interface RunSchedulerOptions {
  /**
   * Waktu acuan. Default: `new Date()` saat fungsi dipanggil.
   * Test menyuntikkan tanggal tetap untuk determinisme.
   */
  now?: Date;
  /**
   * Implementasi `fetch` yang dipakai. Default: global `fetch`. Test
   * menyuntikkan mock untuk simulasi sukses/gagal.
   */
  fetchImpl?: typeof fetch;
  /**
   * Resolver `providerId` → URL DELETE (lihat
   * {@link ProviderUrlResolver}).
   */
  resolveUrl?: ProviderUrlResolver;
  /**
   * Maksimum percobaan per permintaan. Default
   * {@link DEFAULT_MAX_ATTEMPTS}.
   */
  maxAttempts?: number;
  /**
   * Cap backoff dalam millisecond. Default {@link DEFAULT_CAP_MS}
   * (= 24 jam).
   */
  capMs?: number;
  /**
   * Base backoff dalam millisecond. Default {@link DEFAULT_BASE_MS}
   * (= 60 detik). Backoff = `min(2^attempts * baseMs, capMs)`.
   */
  baseMs?: number;
  /**
   * Timeout HTTP DELETE per request. Default
   * {@link DEFAULT_TIMEOUT_MS} (= 10 detik).
   */
  timeoutMs?: number;
  /**
   * Sink log opsional. Default no-op.
   */
  logger?: SchedulerLogger;
}

/**
 * Hitung jeda backoff untuk percobaan ke-`k` (0-indexed):
 *
 *   `delay(k) = min(2^k * baseMs, capMs)`
 *
 * Properti yang terjaga (Property 12):
 *   - `delay(k+1) >= delay(k)` untuk semua `k >= 0`
 *     (monoton tidak menurun).
 *   - `delay(k) <= capMs` untuk semua `k`.
 *
 * `attempts` adalah jumlah kegagalan yang sudah tercatat **sebelum**
 * percobaan saat ini. Jadi setelah kegagalan pertama (`attempts=0` →
 * 1), backoff = `min(2^0 * base, cap) = base`. Ini cocok dengan
 * "interval bertambah" pada Req 11.11.
 */
export function computeBackoffMs(
  attempts: number,
  baseMs: number = DEFAULT_BASE_MS,
  capMs: number = DEFAULT_CAP_MS,
): number {
  if (attempts < 0) return baseMs > capMs ? capMs : baseMs;
  // 2^k overflow proteksi: jika 2^attempts * baseMs sudah melewati
  // Number.MAX_SAFE_INTEGER, kita anggap saturasi ke capMs.
  // attempts >= 53 akan men-overflow Number → langsung saturate.
  if (attempts >= 53) return capMs;
  const raw = Math.pow(2, attempts) * baseMs;
  return raw > capMs ? capMs : raw;
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Jalankan satu pass scheduler antrian penghapusan.
 *
 * Mengiterasi seluruh permintaan yang `nextAttemptAt <= now` dan
 * `attempts < maxAttempts`, mencoba mengirim DELETE ke penyedia
 * masing-masing, lalu memutuskan `markDone` atau `reschedule`.
 *
 * Tidak melempar — semua kegagalan dipetakan ke counter pada
 * {@link RunSchedulerResult}. Dipanggil di startup dan saat online
 * pulih (Req 12.5 + Req 11.11).
 */
export async function runScheduler(
  opts: RunSchedulerOptions = {},
): Promise<RunSchedulerResult> {
  const now = opts.now ?? new Date();
  const fetchImpl = opts.fetchImpl ?? fetch;
  const resolveUrl = opts.resolveUrl;
  const maxAttempts = opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const capMs = opts.capMs ?? DEFAULT_CAP_MS;
  const baseMs = opts.baseMs ?? DEFAULT_BASE_MS;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const logger = opts.logger ?? (() => {});

  const result: RunSchedulerResult = {
    processed: 0,
    succeeded: 0,
    rescheduled: 0,
    errors: 0,
  };

  const dueRes = await dequeueDue(now);
  if (!dueRes.ok) {
    logger({
      kind: 'storage_error',
      id: -1,
      providerId: '',
      reason: dueRes.error.message,
    });
    result.errors += 1;
    return result;
  }

  const due = dueRes.value;
  logger({ kind: 'start', dueCount: due.length });

  for (const row of due) {
    // Defensive: `dequeueDue` sudah memfilter `attempts < 10` (cap
    // sesuai struktur data lama), tetapi kita verifikasi ulang
    // dengan `maxAttempts` yang dapat berbeda di test.
    if (row.attempts >= maxAttempts) {
      logger({
        kind: 'skipped_max_attempts',
        id: row.id,
        providerId: row.providerId,
      });
      continue;
    }

    result.processed += 1;

    const url = resolveUrl?.(row.providerId, row.payloadRef) ?? null;
    if (!url) {
      logger({
        kind: 'unresolved_provider',
        id: row.id,
        providerId: row.providerId,
      });
      await applyFailure({
        row,
        now,
        baseMs,
        capMs,
        reason: 'provider_unresolved',
        result,
        logger,
      });
      continue;
    }

    const outcome = await attemptDelete({
      url,
      payloadRef: row.payloadRef,
      timeoutMs,
      fetchImpl,
    });

    if (outcome.ok) {
      const done = await markDone(row.id);
      if (!done.ok) {
        result.errors += 1;
        logger({
          kind: 'storage_error',
          id: row.id,
          providerId: row.providerId,
          reason: done.error.message,
        });
        // Best-effort: tetap kita anggap sukses dari sisi network,
        // tapi storage gagal → tidak naikkan succeeded counter agar
        // pemanggil tahu ada drift. Loop berikutnya akan men-coba
        // ulang `markDone` via `dequeueDue` jika row masih ada.
        continue;
      }
      result.succeeded += 1;
      logger({
        kind: 'success',
        id: row.id,
        providerId: row.providerId,
      });
      continue;
    }

    await applyFailure({
      row,
      now,
      baseMs,
      capMs,
      reason: outcome.reason,
      result,
      logger,
    });
  }

  return result;
}

/* ------------------------------------------------------------------ */
/* Internals                                                           */
/* ------------------------------------------------------------------ */

interface AttemptDeleteArgs {
  url: string;
  payloadRef: string;
  timeoutMs: number;
  fetchImpl: typeof fetch;
}

type AttemptDeleteOutcome =
  | { ok: true }
  | { ok: false; reason: string };

/**
 * Kirim satu request DELETE ke `url` dengan timeout `timeoutMs`.
 *
 * - 2xx → `{ ok: true }`.
 * - non-2xx, network error, timeout → `{ ok: false, reason }`.
 *
 * `payloadRef` diteruskan sebagai header `X-Payload-Ref` agar
 * backend penyedia (jika mendukung) dapat memetakan target
 * penghapusan tanpa memerlukan payload body — body DELETE
 * dikosongkan agar request idempotent.
 */
async function attemptDelete(
  args: AttemptDeleteArgs,
): Promise<AttemptDeleteOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), args.timeoutMs);

  try {
    let response: Response;
    try {
      response = await args.fetchImpl(args.url, {
        method: 'DELETE',
        headers: {
          'Cache-Control': 'no-store',
          'X-Payload-Ref': args.payloadRef,
        },
        signal: controller.signal,
      });
    } catch (e) {
      const isAbort =
        e instanceof DOMException
          ? e.name === 'AbortError'
          : (e as { name?: string } | undefined)?.name === 'AbortError';
      return {
        ok: false,
        reason: isAbort ? `timeout_${args.timeoutMs}ms` : 'network_error',
      };
    }

    if (response.ok) return { ok: true };

    return { ok: false, reason: `http_${response.status}` };
  } finally {
    clearTimeout(timer);
  }
}

interface ApplyFailureArgs {
  row: PendingDeletion;
  now: Date;
  baseMs: number;
  capMs: number;
  reason: string;
  result: RunSchedulerResult;
  logger: SchedulerLogger;
}

/**
 * Update storage setelah satu kegagalan: increment `attempts`,
 * hitung `nextAttemptAt = now + computeBackoffMs(attempts)`, dan
 * simpan `lastError` untuk ditampilkan di Settings.
 *
 * Catatan: backoff dihitung berdasarkan `row.attempts` **sebelum**
 * increment. Repo `reschedule` yang akan menambah `attempts += 1`.
 * Dengan demikian barisan delay yang terlihat di antara percobaan
 * berikutnya adalah:
 *   - antara percobaan #1 dan #2: `min(2^0 * base, cap)`
 *   - antara percobaan #2 dan #3: `min(2^1 * base, cap)`
 *   - ...
 *   - antara #k dan #k+1: `min(2^(k-1) * base, cap)`
 *
 * yang monoton tidak menurun (Property 12).
 */
async function applyFailure(args: ApplyFailureArgs): Promise<void> {
  const delay = computeBackoffMs(args.row.attempts, args.baseMs, args.capMs);
  const nextAttemptAt = new Date(args.now.getTime() + delay).toISOString();

  const res = await reschedule({
    id: args.row.id,
    nextAttemptAt,
    lastError: args.reason,
  });

  if (!res.ok) {
    args.result.errors += 1;
    args.logger({
      kind: 'storage_error',
      id: args.row.id,
      providerId: args.row.providerId,
      reason: res.error.message,
    });
    return;
  }

  args.result.rescheduled += 1;
  args.logger({
    kind: 'failure',
    id: args.row.id,
    providerId: args.row.providerId,
    attempts: res.value.attempts,
    reason: args.reason,
  });
}
