/**
 * Unit tests untuk scaffold {@link CloudTTSAdapter}.
 *
 * Adapter ini sengaja dibiarkan stub di task 10.9 (lihat header
 * `cloudAdapter.ts`). Tes memastikan kontrak scaffold-nya stabil:
 *   - `speak()` mengembalikan Err `cloud_tts_not_implemented` (bukan
 *     melempar exception) sehingga orchestrator dapat fall back ke
 *     Web Speech adapter dengan deterministik.
 *   - `cancel()` aman dipanggil dan idempotent.
 *   - Factory mengembalikan implementasi `TTSAdapter`.
 */

import { describe, expect, it } from 'vitest';

import { CloudTTSAdapter, createCloudTTSAdapter } from './cloudAdapter';

describe('CloudTTSAdapter (scaffold)', () => {
  const config = {
    providerId: 'openai_tts',
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-test-key-cukup-panjang-untuk-validator',
  } as const;

  it('speak() mengembalikan Err(cloud_tts_not_implemented)', async () => {
    const adapter = new CloudTTSAdapter(config);
    const result = await adapter.speak('Hello');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('unknown');
      expect(result.error.message).toBe('cloud_tts_not_implemented');
    }
  });

  it('cancel() aman dipanggil dan idempotent', () => {
    const adapter = new CloudTTSAdapter(config);
    expect(() => {
      adapter.cancel();
      adapter.cancel();
    }).not.toThrow();
  });

  it('factory createCloudTTSAdapter mengembalikan TTSAdapter', () => {
    const adapter = createCloudTTSAdapter(config);
    expect(typeof adapter.speak).toBe('function');
    expect(typeof adapter.cancel).toBe('function');
  });
});
