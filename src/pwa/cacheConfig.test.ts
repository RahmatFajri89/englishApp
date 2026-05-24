/**
 * Unit smoke test untuk `cacheConfig.ts` (task 13.1).
 *
 * Validates Requirements 10.8, 11.1, 12.4.
 *
 * Test ini memverifikasi:
 *   1. URL matchers `isLessonAssetUrl`, `isASRModelUrl`,
 *      `isNeverCacheUrl` mengelompokkan URL ke kategori yang benar.
 *   2. Daftar `NEVER_CACHE_HOSTS` mencakup endpoint AI utama
 *      (`api.groq.com`, `generativelanguage.googleapis.com`).
 *   3. Limit cache positif (mencegah regresi `0` yang akan
 *      membuang seluruh cache segera setelah ditulis).
 */

import { describe, expect, it } from 'vitest';

import {
  ASR_MODEL_CACHE,
  ASR_MODEL_CACHE_LIMITS,
  isASRModelUrl,
  isLessonAssetUrl,
  isNeverCacheUrl,
  LESSONS_CACHE,
  LESSON_CACHE_LIMITS,
  NEVER_CACHE_HOSTS,
} from './cacheConfig';

describe('cacheConfig.NEVER_CACHE_HOSTS', () => {
  it('berisi endpoint LLM provider default (Groq + Gemini)', () => {
    expect(NEVER_CACHE_HOSTS.has('api.groq.com')).toBe(true);
    expect(NEVER_CACHE_HOSTS.has('generativelanguage.googleapis.com')).toBe(true);
  });

  it('isNeverCacheUrl true untuk Groq & Gemini, false untuk same-origin', () => {
    expect(isNeverCacheUrl(new URL('https://api.groq.com/openai/v1/chat'))).toBe(true);
    expect(
      isNeverCacheUrl(
        new URL('https://generativelanguage.googleapis.com/v1beta/models'),
      ),
    ).toBe(true);
    expect(isNeverCacheUrl(new URL('https://example.org/lessons/1.json'))).toBe(false);
  });
});

describe('cacheConfig.isLessonAssetUrl', () => {
  // jsdom mengeset `self.location.origin` ke 'http://localhost' secara
  // default; pakai itu untuk same-origin check.
  const origin = self.location.origin;

  it('true untuk path /lessons/ same-origin', () => {
    expect(isLessonAssetUrl(new URL('/lessons/a1/intro.json', origin))).toBe(true);
    expect(isLessonAssetUrl(new URL('/lessons/index.json', origin))).toBe(true);
  });

  it('false untuk path lain atau cross-origin', () => {
    expect(isLessonAssetUrl(new URL('/api/something', origin))).toBe(false);
    expect(isLessonAssetUrl(new URL('https://example.org/lessons/x.json'))).toBe(false);
  });
});

describe('cacheConfig.isASRModelUrl', () => {
  it('true untuk file model di Hugging Face', () => {
    expect(
      isASRModelUrl(
        new URL(
          'https://huggingface.co/Xenova/whisper-tiny/resolve/main/onnx/encoder_model.onnx',
        ),
      ),
    ).toBe(true);
    expect(
      isASRModelUrl(
        new URL(
          'https://cdn-lfs.huggingface.co/repos/abc/whisper-tiny.bin',
        ),
      ),
    ).toBe(true);
  });

  it('false untuk host non-HF atau path tanpa ekstensi model', () => {
    expect(isASRModelUrl(new URL('https://example.org/Xenova/whisper.bin'))).toBe(false);
    expect(isASRModelUrl(new URL('https://huggingface.co/some/page'))).toBe(false);
  });
});

describe('cacheConfig limits', () => {
  it('cache name mengikuti konvensi v1', () => {
    expect(LESSONS_CACHE).toBe('lessons-v1');
    expect(ASR_MODEL_CACHE).toBe('asr-model-v1');
  });

  it('limit positif (mencegah regresi 0)', () => {
    expect(LESSON_CACHE_LIMITS.maxEntries).toBeGreaterThan(0);
    expect(LESSON_CACHE_LIMITS.maxAgeSeconds).toBeGreaterThan(0);
    expect(ASR_MODEL_CACHE_LIMITS.maxEntries).toBeGreaterThan(0);
    expect(ASR_MODEL_CACHE_LIMITS.maxAgeSeconds).toBeGreaterThan(0);
  });
});
