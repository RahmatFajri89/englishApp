/**
 * Property test: Feature availability gate (Property 10, task 7.4).
 *
 * Validates Requirements 11.3, 12.4, 14.3, 14.4.
 *
 * Aturan yang diuji (Property 10):
 *   - `grammarEvaluator ⇔ consent ∧ online ∧ LLM`.
 *   - `theoryExplainer ⇔ consent ∧ online ∧ LLM`.
 *   - `conversation ⇔ consent ∧ online ∧ LLM ∧ (ASR cloud ∨ on-device)`.
 *   - `speakingOnDevice ⇔ consent ∧ ASR on-device siap`.
 *   - `srsReview = true` (selalu).
 *   - `lessonOffline = online ? true : lessonIsCached`.
 *   - `defaultASR` = cloud (online∧cloud) > onDevice > none.
 */

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import { featureGate, type FeatureGateInput } from '@/domain/featureGate/gate';

import { CHEAP_NUM_RUNS } from './_arbitraries';

function arbInput(): fc.Arbitrary<FeatureGateInput> {
  return fc.record({
    consentGranted: fc.boolean(),
    isOnline: fc.boolean(),
    hasLLMConfig: fc.boolean(),
    hasASRCloudConfig: fc.boolean(),
    isOnDeviceASRReady: fc.boolean(),
    lessonIsCached: fc.boolean(),
  });
}

describe('Property 10: Feature gate invariants', () => {
  it('grammarEvaluator ⇔ consent ∧ online ∧ LLM', () => {
    fc.assert(
      fc.property(arbInput(), (i) => {
        const expected = i.consentGranted && i.isOnline && i.hasLLMConfig;
        expect(featureGate(i).grammarEvaluator).toBe(expected);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('theoryExplainer ⇔ consent ∧ online ∧ LLM', () => {
    fc.assert(
      fc.property(arbInput(), (i) => {
        const expected = i.consentGranted && i.isOnline && i.hasLLMConfig;
        expect(featureGate(i).theoryExplainer).toBe(expected);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('conversation ⇔ consent ∧ online ∧ LLM ∧ (ASR cloud ∨ on-device)', () => {
    fc.assert(
      fc.property(arbInput(), (i) => {
        const llm = i.consentGranted && i.isOnline && i.hasLLMConfig;
        const anyASR = i.hasASRCloudConfig || i.isOnDeviceASRReady;
        expect(featureGate(i).conversation).toBe(llm && anyASR);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('speakingOnDevice ⇔ consent ∧ on-device ASR ready', () => {
    fc.assert(
      fc.property(arbInput(), (i) => {
        const expected = i.consentGranted && i.isOnDeviceASRReady;
        expect(featureGate(i).speakingOnDevice).toBe(expected);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('srsReview selalu true', () => {
    fc.assert(
      fc.property(arbInput(), (i) => {
        expect(featureGate(i).srsReview).toBe(true);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('lessonOffline = online || lessonIsCached', () => {
    fc.assert(
      fc.property(arbInput(), (i) => {
        const expected = i.isOnline || i.lessonIsCached;
        expect(featureGate(i).lessonOffline).toBe(expected);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('defaultASR cloud > onDevice > none', () => {
    fc.assert(
      fc.property(arbInput(), (i) => {
        const result = featureGate(i).defaultASR;
        if (i.isOnline && i.hasASRCloudConfig) {
          expect(result).toBe('cloud');
        } else if (i.isOnDeviceASRReady) {
          expect(result).toBe('onDevice');
        } else {
          expect(result).toBe('none');
        }
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });

  it('determinisme: input identik → output identik', () => {
    fc.assert(
      fc.property(arbInput(), (i) => {
        const a = featureGate(i);
        const b = featureGate(i);
        expect(a).toEqual(b);
      }),
      { numRuns: CHEAP_NUM_RUNS },
    );
  });
});
