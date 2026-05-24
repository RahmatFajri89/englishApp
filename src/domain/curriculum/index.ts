/**
 * Barrel export untuk modul `domain/curriculum`.
 *
 * Lapisan ini bersifat pure: tidak mengakses DOM, fetch, IndexedDB, atau
 * `Date.now()`. Semua waktu/seed harus disuntikkan oleh pemanggil.
 */

export { rankDailyLessons } from './rankDailyLessons';
