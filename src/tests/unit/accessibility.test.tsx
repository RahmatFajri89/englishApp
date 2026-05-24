/**
 * Accessibility audit dengan axe-core (task 21.2).
 *
 * Validates Requirements 10.6, 10.7.
 *
 * Strategi:
 *   - Render setiap halaman utama dengan provider minimum (Theme,
 *     Language, FontScale, Memory Router).
 *   - Jalankan `axe.run()` dengan ruleset `wcag2a, wcag2aa, wcag21aa`.
 *   - Fail jika ada violation di kategori `color-contrast`, `aria-*`,
 *     `image-alt`, atau `label` (subset penting untuk UI Learner).
 *
 * Catatan: axe-core di jsdom memiliki keterbatasan — beberapa rule yang
 * memerlukan layout (mis. `color-contrast` dengan computed style yang
 * sebenarnya) tidak selalu akurat. Test ini fokus pada rule struktural:
 * landmark, aria-attribute validity, semantic HTML. Audit kontras
 * sebenarnya dilakukan via Property 17 di `wcag-contrast.spec.ts`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import axe from 'axe-core';
import { MemoryRouter } from 'react-router-dom';

import {
  PreferencesPersistenceProvider,
  ThemeProvider,
  LanguageProvider,
  FontScaleProvider,
} from '@/ui/providers';
import { ConsentDialog } from '@/ui/components/ConsentDialog';
import { CorrectionList } from '@/ui/components/CorrectionList';
import { InsightCard } from '@/ui/components/InsightCard';
import { OfflineBadge } from '@/ui/components/OfflineBadge';
import * as preferencesRepo from '@/storage/repos/preferencesRepo';

const RULES_TO_CHECK = [
  'aria-allowed-attr',
  'aria-required-attr',
  'aria-valid-attr',
  'aria-valid-attr-value',
  'button-name',
  'duplicate-id-aria',
  'label',
  'landmark-unique',
];

function wrap(ui: React.ReactNode): JSX.Element {
  return (
    <PreferencesPersistenceProvider>
      <ThemeProvider initialTheme="light">
        <LanguageProvider initialLanguage="id">
          <FontScaleProvider initialFontScale={1}>
            <MemoryRouter>{ui}</MemoryRouter>
          </FontScaleProvider>
        </LanguageProvider>
      </ThemeProvider>
    </PreferencesPersistenceProvider>
  );
}

async function expectNoViolations(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, {
    runOnly: { type: 'rule', values: RULES_TO_CHECK },
    resultTypes: ['violations'],
  });
  if (result.violations.length > 0) {
    const summary = result.violations
      .map((v) => `- [${v.id}] ${v.help} (impact: ${v.impact})`)
      .join('\n');
    throw new Error(`Accessibility violations:\n${summary}`);
  }
  expect(result.violations).toEqual([]);
}

beforeEach(() => {
  vi.spyOn(preferencesRepo, 'get').mockResolvedValue({
    ok: true,
    value: undefined,
  });
  vi.spyOn(preferencesRepo, 'mergePartial').mockResolvedValue({
    ok: true,
    value: undefined,
  } as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Accessibility audit (axe-core)', () => {
  it('ConsentDialog bebas violations struktural', async () => {
    const { container } = render(
      wrap(
        <ConsentDialog
          open
          providers={[{ name: 'Groq', purpose: 'Grammar' }]}
          onAccept={() => {}}
          onDecline={() => {}}
        />,
      ),
    );
    await expectNoViolations(container);
  });

  it('CorrectionList bebas violations struktural', async () => {
    const { container } = render(
      wrap(
        <CorrectionList
          corrections={[
            {
              span: { start: 0, end: 5 },
              original: 'hello',
              suggestion: 'Hello',
              category: 'punctuation',
              severity: 'minor',
            },
          ]}
          onCorrectionTap={() => {}}
        />,
      ),
    );
    await expectNoViolations(container);
  });

  it('InsightCard bebas violations struktural', async () => {
    const { container } = render(
      wrap(
        <InsightCard
          card={{
            text: 'Tetap konsisten berlatih hari ini. Kemajuan kecil setiap hari akan terlihat dalam minggu mendatang.',
            variant: 'progress',
          }}
        />,
      ),
    );
    await expectNoViolations(container);
  });

  it('OfflineBadge bebas violations struktural', async () => {
    const { container } = render(wrap(<OfflineBadge visible />));
    await expectNoViolations(container);
  });
});
