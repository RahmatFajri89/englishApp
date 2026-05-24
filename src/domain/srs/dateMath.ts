/**
 * Helper aritmatika tanggal murni untuk modul SRS.
 *
 * Layer `domain/` harus murni: tidak ada `Date.now()`, fetch, DOM, atau
 * IndexedDB. Semua fungsi di sini menerima `Date` sebagai parameter dan
 * mengembalikan `Date` baru tanpa memutasi argumen.
 */

const MS_PER_DAY = 86_400_000;

/**
 * Mengembalikan `Date` baru yang merupakan `date + days` hari (24 jam tepat).
 *
 * Karena seluruh `ISODate` di sistem ini direpresentasikan UTC, penambahan
 * berbasis milidetik aman dan konsisten lintas zona waktu / DST.
 *
 * @param date Tanggal acuan (tidak dimutasi).
 * @param days Jumlah hari; boleh negatif maupun pecahan (akan dipertahankan
 *   sebagai pecahan milidetik).
 */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_PER_DAY);
}
