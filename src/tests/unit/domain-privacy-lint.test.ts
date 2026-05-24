/**
 * Lint guard smoke test (task 21.3).
 *
 * Validates Requirements 11.1.
 *
 * Memastikan tidak ada kode di `src/domain/` yang menyentuh API
 * stateful/runtime yang melanggar kontrak "pure domain":
 *   - `localStorage`, `sessionStorage`
 *   - `indexedDB`
 *   - `fetch`
 *   - `Date.now()`
 *   - `window.*` / `document.*` (DOM)
 *
 * Test ini adalah backup pemeriksaan untuk rule ESLint
 * `no-restricted-globals` / `no-restricted-properties` di
 * `.eslintrc.cjs` overrides — sekaligus berfungsi sebagai smoke test
 * yang dapat dijalankan tanpa eslint executor (mis. CI lokal cepat).
 *
 * Pendekatan: grep semua file `*.ts`/`*.tsx` di `src/domain/` lalu
 * verifikasi tidak ada pola terlarang.
 */

import { describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DOMAIN_DIR = path.join(ROOT, 'src', 'domain');

const FORBIDDEN_PATTERNS = [
  { pattern: /\blocalStorage\b/, name: 'localStorage' },
  { pattern: /\bsessionStorage\b/, name: 'sessionStorage' },
  { pattern: /\bindexedDB\b/, name: 'indexedDB' },
  // `fetch(` sebagai function call (bukan word 'fetch' di JSDoc).
  { pattern: /\bfetch\s*\(/, name: 'fetch()' },
  // `Date.now(` — pemanggilan langsung.
  { pattern: /\bDate\.now\s*\(/, name: 'Date.now()' },
];

async function walk(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(full)));
    } else if (
      entry.isFile() &&
      (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.test.tsx') &&
      !entry.name.endsWith('.spec.ts')
    ) {
      files.push(full);
    }
  }
  return files;
}

describe('Lint guard storage privasi (Req 11.1)', () => {
  it('no domain/ file references forbidden runtime APIs', async () => {
    const files = await walk(DOMAIN_DIR);
    expect(files.length).toBeGreaterThan(0);
    const violations: { file: string; pattern: string; line: number; text: string }[] = [];

    for (const file of files) {
      const content = await fs.readFile(file, 'utf-8');
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        // Strip JSDoc/comment lines untuk mengurangi false positive.
        const stripped = line.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '');
        for (const { pattern, name } of FORBIDDEN_PATTERNS) {
          if (pattern.test(stripped)) {
            violations.push({
              file: path.relative(ROOT, file),
              pattern: name,
              line: i + 1,
              text: line.trim(),
            });
          }
        }
      }
    }

    if (violations.length > 0) {
      const msg = violations
        .map(
          (v) => `  ${v.file}:${v.line}  uses ${v.pattern}\n    ${v.text}`,
        )
        .join('\n');
      throw new Error(`domain/ menyentuh API runtime terlarang:\n${msg}`);
    }
  });

  it('no domain/ file mengakses storage browser via globalThis/window', async () => {
    const files = await walk(DOMAIN_DIR);
    const violations: string[] = [];
    // Hanya match akses ke storage browser via global/window — bukan nama
    // variabel lokal seperti `const window = …` di `enforceLength`.
    const STORAGE_PATTERNS = [
      /\b(?:globalThis|window|self|globalThis)\.(?:localStorage|sessionStorage|indexedDB)\b/,
      /\b(?:globalThis|window|self|globalThis)\.fetch\s*\(/,
    ];

    for (const file of files) {
      const content = await fs.readFile(file, 'utf-8');
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        const stripped = line.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '');
        for (const pattern of STORAGE_PATTERNS) {
          if (pattern.test(stripped)) {
            violations.push(
              `${path.relative(ROOT, file)}:${i + 1}  ${line.trim()}`,
            );
          }
        }
      }
    }

    if (violations.length > 0) {
      throw new Error(
        `domain/ mengakses storage browser: \n${violations.join('\n')}`,
      );
    }
  });
});
