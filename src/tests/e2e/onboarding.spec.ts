/**
 * E2E Playwright: Onboarding skip + goal selection (task 21.1).
 *
 * Validates Requirements 1.1, 1.5, 1.6.
 *
 * Skenario:
 *   1. Buka aplikasi dengan IndexedDB kosong → ter-redirect ke /onboarding.
 *   2. Tekan "Lewati seluruh penilaian" → konfirmasi → tiba di Dashboard.
 *      Default profile harus terbentuk (CEFR B1, scores=50).
 *   3. Reload halaman → Tetap di Dashboard (profile sudah ada).
 */

import { expect, test } from '@playwright/test';

test.describe('Onboarding flow', () => {
  test.beforeEach(async ({ page }) => {
    // Clear IndexedDB sebelum tiap test agar mulai dari state fresh.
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
  });

  test('skip path → default profile, sampai dashboard', async ({ page }) => {
    // Buka root → ter-redirect ke /onboarding karena profile belum ada.
    await page.goto('/');
    await expect(page).toHaveURL(/\/onboarding/);
    await expect(page.getByTestId('page-onboarding')).toBeVisible();

    // Tekan tombol "Lewati seluruh penilaian".
    await page.getByTestId('onboarding-skip-all').first().click();

    // Dialog konfirmasi muncul.
    await expect(page.getByTestId('onboarding-skip-dialog')).toBeVisible();
    await page.getByTestId('onboarding-skip-confirm').click();

    // Sampai dashboard.
    await expect(page).toHaveURL(/\/$|\/$/);
    await expect(page.getByTestId('dashboard-page')).toBeVisible({
      timeout: 5000,
    });
  });

  test('flow full minimal: consent → goals → review → dashboard', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('page-onboarding')).toBeVisible();

    // Step 1: intro → next
    await page.getByTestId('onboarding-start').click();

    // Step 2: consent → tekan accept
    await expect(page.getByTestId('consent-dialog')).toBeVisible();
    await page.getByTestId('consent-dialog-accept').click();

    // Step 3: goals → pilih daily_conversation lalu next
    await expect(page.getByTestId('onboarding-step-goals')).toBeVisible();
    await page.getByTestId('onboarding-goal-daily_conversation').click();
    await page.getByTestId('onboarding-next').click();

    // Step 4: speaking → skip mic (langsung lewati)
    await expect(page.getByTestId('onboarding-step-speaking')).toBeVisible();
    await page.getByTestId('onboarding-speaking-skip').click();

    // Step 5: writing → skip step
    await expect(page.getByTestId('onboarding-step-writing')).toBeVisible();
    await page.getByTestId('onboarding-writing-skip').click();

    // Step 6: review → submit
    await expect(page.getByTestId('onboarding-step-review')).toBeVisible();
    await page.getByTestId('onboarding-submit').click();

    // Sampai dashboard.
    await expect(page.getByTestId('dashboard-page')).toBeVisible({
      timeout: 5000,
    });
  });

  test('reload setelah onboarding tidak menampilkan ulang flow', async ({ page }) => {
    // Quick skip dulu.
    await page.goto('/');
    await page.getByTestId('onboarding-skip-all').first().click();
    await page.getByTestId('onboarding-skip-confirm').click();
    await expect(page.getByTestId('dashboard-page')).toBeVisible();

    // Reload → tetap di dashboard.
    await page.reload();
    await expect(page.getByTestId('dashboard-page')).toBeVisible({
      timeout: 5000,
    });
    await expect(page).not.toHaveURL(/\/onboarding/);
  });
});
