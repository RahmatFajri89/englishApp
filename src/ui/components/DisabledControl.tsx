/**
 * `<DisabledControl>` — wrapper publik untuk kontrol yang dinonaktifkan
 * akibat gate fitur (task 14.3, Req 12.4).
 *
 * Komponen ini adalah re-export tipis dari `<DisabledControlTooltip>`
 * yang sudah dibangun di `useFeatureGate.tsx` (task 11.3). Memisahkan
 * permukaan publik di `ui/components/` agar:
 *  - Konvensi import selaras dengan komponen UI lain
 *    (`InsightCard`, `OfflineBadge`, `CorrectionList`, `TheoryPanel`,
 *    `ConsentDialog`).
 *  - Dokumentasi dan tipe tetap berada bersama core hook untuk
 *    menghindari duplikasi logika ARIA tooltip.
 *
 * Pesan default mengikuti Req 12.4 ("Fitur memerlukan koneksi internet").
 * Pemanggil dapat men-override `message` untuk konteks gate non-online
 * (mis. consent belum diberikan, kunci API LLM belum disetel).
 *
 * _Requirements: 12.4_
 */

export {
  DisabledControlTooltip as DisabledControl,
  DEFAULT_DISABLED_MESSAGE_ID,
  type DisabledControlTooltipProps as DisabledControlProps,
} from '@/core/hooks/useFeatureGate';

import { DisabledControlTooltip } from '@/core/hooks/useFeatureGate';

export default DisabledControlTooltip;
