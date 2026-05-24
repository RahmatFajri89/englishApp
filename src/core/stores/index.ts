/**
 * Barrel export untuk Zustand stores App Core (task 11.1).
 *
 * Konsumer (UI pages, hooks) sebaiknya hanya meng-import dari
 * `@/core/stores` agar struktur internal modul tetap fleksibel.
 */

export { useUIStore } from './uiStore';
export type { UIState, UIActions, PersistedUIPrefs } from './uiStore';

export {
  buildSkippedDefaultProfile,
  useProfileStore,
} from './profileStore';
export type { ProfileState, ProfileActions } from './profileStore';

export { useSessionStore } from './sessionStore';
export type {
  AttemptDraft,
  SessionState,
  SessionActions,
} from './sessionStore';

export { useSRSStore } from './srsStore';
export type { SRSState, SRSActions } from './srsStore';

export { useConsentStore } from './consentStore';
export type { ConsentState, ConsentActions } from './consentStore';

export { useProviderStore } from './providerStore';
export type {
  ProviderState,
  ProviderActions,
  ASRCloudConfigInput,
  ASRCloudPlaintextInput,
  LLMPlaintextInput,
  LLMSlot,
  TTSCloudConfigInput,
  TTSCloudPlaintextInput,
} from './providerStore';

export {
  DEFAULT_DAILY_GOAL,
  useDailyGoalStore,
} from './dailyGoalStore';
export type { DailyGoalState, DailyGoalActions } from './dailyGoalStore';
