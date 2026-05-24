/**
 * Global Vitest setup.
 *
 * Dijalankan oleh setiap test file (lihat `vitest.config.ts > test.setupFiles`).
 *
 * Yang di-setup di sini:
 *   1. `@testing-library/jest-dom/vitest` — menambahkan matcher seperti
 *      `.toBeInTheDocument()`, `.toHaveTextContent()` dan teman-temannya
 *      ke `expect` milik Vitest.
 *   2. `fake-indexeddb/auto` — memasang implementasi in-memory dari
 *      IndexedDB / IDBKeyRange ke `globalThis`. Wajib agar Dexie (digunakan
 *      di lapisan storage, task 9.x) dapat dibuka di environment `jsdom`
 *      yang tidak menyediakan IndexedDB native, sekaligus dipakai oleh
 *      property test berbasis storage (mis. Property 3 SRS sync di task 9.7).
 *      Auto-import varian "/auto" idempotent: aman jika tidak terpakai.
 */

import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
