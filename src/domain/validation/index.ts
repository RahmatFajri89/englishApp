/**
 * Barrel re-export untuk seluruh validator domain.
 *
 * Lihat `design.md` Section 3.5 untuk daftar lengkap validator.
 */

export {
  countWords,
  enforceTheoryLength,
  truncateHint,
  type EnforceTheoryLengthResult,
} from './text';

export {
  isValidWordCount,
  WRITING_WORD_MIN,
  WRITING_WORD_MAX,
  type WordCountResult,
} from './wordCount';

export {
  isValidAudioDuration,
  isValidAudioActivity,
  clampRecordingDurationMs,
  isValidConversationDuration,
  SPEAKING_MIN_MS,
  SPEAKING_MAX_MS,
  CONVERSATION_MIN_MS,
  CONVERSATION_MAX_MS,
  MIN_ACTIVE_AUDIO_MS,
  DEFAULT_RMS_SAMPLE_INTERVAL_MS,
} from './audio';

export { isValidRatio, type FocusRatio } from './ratio';

export {
  isValidApiKey,
  isValidDailyTarget,
  snapFontScale,
  API_KEY_MIN_LEN,
  API_KEY_MAX_LEN,
  DAILY_TARGETS,
  FONT_SCALES,
  type DailyTarget,
  type FontScale,
} from './config';
