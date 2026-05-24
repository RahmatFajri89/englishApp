/**
 * Helper runtime untuk membangun {@link Orchestrator} dari
 * `providerStore` (task 11.1) + adapter bawaan (Groq, Gemini,
 * ASR cloud, ASR on-device, Pronunciation Scorer).
 *
 * Modul ini menjembatani gap antara halaman UI (yang hanya tahu
 * "ada provider atau tidak") dan {@link createOrchestrator} (yang
 * butuh `LLMSlotBinding`/`ASRAdapter` konkret + plaintext API key).
 *
 * Kontrak:
 *   - Plaintext API key didekripsi pada saat build, tetap di closure
 *     binding, dan tidak pernah ditulis ke storage atau dilog.
 *   - Bila tidak ada provider terkonfigurasi sama sekali → return
 *     `null`. Caller (halaman) memutuskan path heuristic lokal.
 *
 * Modul ini tidak menyentuh DOM dan dapat diuji unit dengan adapter
 * mock + provider state stub.
 */

import { createGroqAdapter } from '@/ai/llm/groqAdapter';
import { createGeminiAdapter } from '@/ai/llm/geminiAdapter';
import { createCloudASRAdapter } from '@/ai/asr/cloudAdapter';
import { createOnDeviceASRAdapter } from '@/ai/asr/onDeviceAdapter';
import { createPronunciationScorer } from '@/ai/pronunciation/scorer';
import { createOrchestrator, type Orchestrator } from '@/ai/orchestrator';
import { decryptApiKey } from '@/storage/repos/providerRepo';
import type { LLMProviderEntry, ProviderConfig } from '@/domain/entities';

export interface RuntimeProviderState {
  llm: {
    primary: LLMProviderEntry | null;
    secondary: LLMProviderEntry | null;
  };
  asrCloud: ProviderConfig['asrCloud'] | null;
}

export interface RuntimeOrchestratorBuild {
  orchestrator: Orchestrator;
  /** `true` jika ada slot LLM yang siap dipakai. */
  hasLLM: boolean;
  /** `true` jika ASR cloud tersedia (selain on-device default). */
  hasCloudASR: boolean;
}

/**
 * Bangun orchestrator dari state penyedia.
 *
 * Mengembalikan `null` saat *tidak* ada LLM **dan** tidak ada ASR cloud
 * yang dapat dipakai — halaman akan memilih jalur heuristic lokal.
 */
export async function buildOrchestratorFromState(
  state: RuntimeProviderState,
): Promise<RuntimeOrchestratorBuild | null> {
  const primary = state.llm.primary;
  const secondary = state.llm.secondary;

  let primaryBinding = null as Awaited<ReturnType<typeof bindLLM>> | null;
  let secondaryBinding = null as Awaited<ReturnType<typeof bindLLM>> | null;
  if (primary) primaryBinding = await bindLLM(primary, 'groq');
  if (secondary) secondaryBinding = await bindLLM(secondary, 'gemini');

  let asrCloud = null as Awaited<ReturnType<typeof bindCloudASR>> | null;
  if (state.asrCloud) asrCloud = await bindCloudASR(state.asrCloud);

  const hasLLM = !!(primaryBinding || secondaryBinding);
  const hasCloudASR = !!asrCloud;

  if (!hasLLM && !hasCloudASR) return null;

  const orchestrator = createOrchestrator({
    asrCloud,
    asrOnDevice: createOnDeviceASRAdapter(),
    scorer: createPronunciationScorer(),
    primaryLLM: primaryBinding,
    secondaryLLM: secondaryBinding,
  });

  return { orchestrator, hasLLM, hasCloudASR };
}

async function bindLLM(
  entry: LLMProviderEntry,
  defaultKind: 'groq' | 'gemini',
): Promise<Awaited<ReturnType<typeof buildLLMBinding>> | null> {
  return buildLLMBinding(entry, defaultKind);
}

async function buildLLMBinding(
  entry: LLMProviderEntry,
  defaultKind: 'groq' | 'gemini',
): Promise<{
  adapter: ReturnType<typeof createGroqAdapter>;
  config: {
    providerId: string;
    baseUrl: string;
    model: string;
    apiKey: string;
  };
} | null> {
  const dec = await decryptApiKey({
    apiKeyCipher: entry.apiKeyCipher,
    ivBase64: entry.ivBase64,
  });
  if (!dec.ok) return null;
  const kind = entry.providerId === 'gemini' ? 'gemini' : defaultKind;
  const adapter = kind === 'gemini' ? createGeminiAdapter() : createGroqAdapter();
  return {
    adapter,
    config: {
      providerId: entry.providerId,
      baseUrl: entry.baseUrl,
      model: entry.model,
      apiKey: dec.value,
    },
  };
}

async function bindCloudASR(
  entry: NonNullable<ProviderConfig['asrCloud']>,
): Promise<ReturnType<typeof createCloudASRAdapter> | null> {
  const dec = await decryptApiKey({
    apiKeyCipher: entry.apiKeyCipher,
    ivBase64: entry.ivBase64,
  });
  if (!dec.ok) return null;
  return createCloudASRAdapter({
    baseUrl: entry.baseUrl,
    apiKey: dec.value,
    model: entry.model ?? 'whisper-large-v3',
  });
}
