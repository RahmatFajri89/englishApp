/**
 * Unit smoke test untuk `manifest.ts` (task 13.1).
 *
 * Validates Requirements 10.8, 11.1, 12.4.
 *
 * Tujuan test:
 *   1. Memastikan bentuk `APP_MANIFEST` memenuhi field wajib task
 *      13.1: `name`, ikon, `theme_color`, `display: 'standalone'`,
 *      `start_url`.
 *   2. Memastikan manifest dapat di-serialize sebagai JSON yang
 *      valid (kompatibilitas Workbox/vite-plugin-pwa).
 *   3. Memastikan ikon mencakup minimal satu PNG 192x192 dan satu
 *      PNG 512x512 sesuai kriteria install Chromium / Safari.
 *   4. Mencegah regresi privasi: `theme_color` & `background_color`
 *      tetap konsisten dengan `palettes.light` di `theme/tokens.ts`.
 */

import { describe, expect, it } from 'vitest';

import { APP_MANIFEST } from './manifest';
import { palettes } from '@/ui/theme/tokens';

describe('PWA manifest (task 13.1)', () => {
  it('memenuhi field wajib install PWA', () => {
    expect(APP_MANIFEST.name.length).toBeGreaterThan(0);
    expect(APP_MANIFEST.short_name.length).toBeGreaterThan(0);
    expect(APP_MANIFEST.start_url).toBe('/');
    expect(APP_MANIFEST.scope).toBe('/');
    expect(APP_MANIFEST.display).toBe('standalone');
    expect(APP_MANIFEST.lang).toBe('id');
  });

  it('warna theme & background sinkron dengan token tema light', () => {
    expect(APP_MANIFEST.theme_color).toBe(palettes.light.primary);
    expect(APP_MANIFEST.background_color).toBe(palettes.light.background);
  });

  it('mendaftarkan ikon 192 dan 512 untuk install criteria', () => {
    const sizesPresent = APP_MANIFEST.icons.map((i) => i.sizes);
    expect(sizesPresent).toContain('192x192');
    expect(sizesPresent).toContain('512x512');
    // Setiap entri minimal punya `src` dan `type`.
    for (const icon of APP_MANIFEST.icons) {
      expect(icon.src.startsWith('/')).toBe(true);
      expect(icon.type.length).toBeGreaterThan(0);
    }
  });

  it('dapat di-serialize sebagai JSON tanpa kehilangan field', () => {
    const json = JSON.stringify(APP_MANIFEST);
    const round = JSON.parse(json) as Record<string, unknown>;
    expect(round.name).toBe(APP_MANIFEST.name);
    expect(round.start_url).toBe('/');
    expect(round.display).toBe('standalone');
    expect(Array.isArray(round.icons)).toBe(true);
  });
});
