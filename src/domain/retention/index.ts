/**
 * Barrel export for the `domain/retention` module.
 *
 * Pure helpers untuk kebijakan retensi 365 hari pada riwayat Attempt
 * (Req 9.6). Modul ini hanya melaporkan keputusan retensi; aksi delete
 * sepenuhnya berada di layer Learner action.
 */

export {
  MS_PER_DAY,
  RETENTION_DAYS,
  selectExpired,
  shouldRetain,
} from './policy';
