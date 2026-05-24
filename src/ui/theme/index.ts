/**
 * Barrel export untuk modul theme (task 12.2).
 *
 * Mengumpulkan API publik tokens + contrast helpers di satu tempat
 * sehingga konsumen (komponen UI, Tailwind plugin di task 14.x,
 * Property 17 PBT di task 12.3) cukup `import { ... } from '@/ui/theme'`.
 */

export {
  COLOR_TOKENS,
  THEMES,
  designPairs,
  palettes,
  type ColorPalette,
  type ColorToken,
  type ContrastUsage,
  type DesignPair,
  type PalettesByTheme,
  type ThemeName,
} from './tokens';

export {
  WCAG_AA_LARGE_THRESHOLD,
  WCAG_AA_NORMAL_THRESHOLD,
  getContrastRatio,
  isWCAG_AA_LargeText,
  isWCAG_AA_NormalText,
  validatePalettePair,
  type ContrastValidation,
} from './contrast';
