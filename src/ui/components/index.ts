/**
 * Barrel re-exports untuk komponen UI reusable (task 14.x).
 *
 * Menyatukan permukaan publik komponen agar pemanggil cukup
 * `import { … } from '@/ui/components'` tanpa peduli letak file.
 */

export { AudioRecorder, type AudioRecorderProps } from './AudioRecorder';
export {
  InsightCard,
  INSIGHT_TEXT_MIN,
  INSIGHT_TEXT_MAX,
  type InsightCardProps,
} from './InsightCard';
export { OfflineBadge, type OfflineBadgeProps } from './OfflineBadge';
export {
  DisabledControl,
  DEFAULT_DISABLED_MESSAGE_ID,
  type DisabledControlProps,
} from './DisabledControl';
export { CorrectionList, type CorrectionListProps } from './CorrectionList';
export {
  TheoryPanel,
  type TheoryPanelMode,
  type TheoryPanelProps,
} from './TheoryPanel';
export {
  ConsentDialog,
  type ConsentDialogProps,
  type ConsentProviderInfo,
} from './ConsentDialog';
