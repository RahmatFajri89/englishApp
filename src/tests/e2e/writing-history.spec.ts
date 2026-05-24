/**
 * E2E Playwright: Writing + History + Settings smoke (task 21.1).
 *
 * Validates Requirements 3.6, 9.3, 9.8, 10.1, 11.10.
 *
 * Skenario:
 *   1. Setelah skip onboarding, navigasi ke Settings via bottom nav.
 *   2. Toggle tema dark → light → kembali normal.
 *   3. Buka History → tampilkan empty state.
 *   4. Buka Writing via deeplink → form tampil + word counter.
 *   5. Tombol "Hapus semua data" memunculkan dialog konfirmasi.
 */

import { expect, test } from '@playwright/test';

async function skipOnboarding(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/');
  await page.evaluate(async () => {
    const dbs = await indexedDB.databases?.();
    if (dbs) {
      for (const db of dbs) {
        if (db.name) {
          await new Promise<void>((resolve) => {
            const req = indexedDB.deleteDatabase(db.name!);
            req.onsuccess = () => resolve();
            req.onerror = () => resolve();
            req.onblocked = () => resolve();
          });
        }
      }
    }
  });
  await page.reload();
  await page.getByTestId('onboarding-skip-all').first().click();
  await page.getByTestId('onboarding-skip-confirm').click();
  await expect(page.getByTestId('dashboard-page')).toBeVisible({
    timeout: 10_000,
  });
}

test.describe('Post-onboarding smoke', () => {
  test('Settings: toggle tema dan tampilkan dialog hapus semua', async ({ page }) => {
    await skipOnboarding(page);

    // Buka Settings via bottom nav.
    await page.getByTestId('nav-settings').click();
    await expect(page.getByTestId('settings-page')).toBeVisible();

    // Toggle ke dark.
    await page.getByTestId('settings-theme-dark').click();
    // Klas `dark` muncul di html.
    await expect(page.locator('html.dark')).toBeVisible();

    // Tombol Hapus semua → dialog muncul.
    await page.getByTestId('settings-wipe').click();
    await expect(page.getByTestId('settings-wipe-dialog')).toBeVisible();
    await page.getByTestId('settings-wipe-cancel').click();
    await expect(page.getByTestId('settings-wipe-dialog')).not.toBeVisible();
  });

  test('History: tampilkan empty state', async ({ page }) => {
    await skipOnboarding(page);
    await page.getByTestId('nav-history').click();
    await expect(page.getByTestId('history-page')).toBeVisible();
    await expect(page.getByTestId('history-empty')).toBeVisible();
  });

  test('Writing: word counter realtime + range error untuk teks pendek', async ({ page }) => {
    await skipOnboarding(page);
    await page.goto('/exercise/writing/smoke-lesson');
    await expect(page.getByTestId('writing-page')).toBeVisible();

    const textarea = page.getByTestId('writing-textarea');
    await textarea.fill('Halo');
    await expect(page.getByTestId('writing-word-count')).toContainText('1');

    // Submit → range error karena di bawah 20 kata.
    await page.getByTestId('writing-submit').click();
    // Range error muncul (text "di luar rentang")
    await expect(page.getByTestId('writing-range-error')).toBeVisible();
  });

  test('Conversation page: tampilkan pesan disabled saat tanpa provider', async ({ page }) => {
    await skipOnboarding(page);
    await page.getByTestId('nav-conversation').click();
    // Provider belum dikonfigurasi → pesan "needs consent" atau "offline disabled" muncul.
    await expect(page.getByTestId('conversation-disabled')).toBeVisible();
  });
});
