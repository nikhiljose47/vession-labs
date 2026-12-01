import { TextRole } from '@vession/protocol';

/**
 * Role-aware responsive typography (ADR 0040).
 *
 * A semantic text role says what a block of reflowable text *is* — a heading, a key concept, a
 * definition, an equation, a worked step, a label, a caption. From that the runtime derives a
 * size that grows with the board between two fixed bounds, a reading measure, a weight and the
 * space around the block. None of this is authored geometry: the lesson carries the role only,
 * so the same lesson reads at 375, 768 and 1280 CSS px without a second layout being authored.
 *
 * This module is DOM-free and pure. `render/svg.ts` applies what it returns; the numbers are
 * asserted directly in tests, which a CSS `clamp()` would not allow.
 *
 * `TextRole.NONE` has no entry here on purpose. A block without a role keeps the authored
 * font-size token and the plain full-width box it has always had, so every lesson written
 * before ADR 0040 renders exactly as before.
 */

/** The board width at which a fluid size sits at its minimum (the narrow phone of spec 04). */
export const FLUID_MIN_WIDTH = 375;
/** The board width at and above which a fluid size sits at its maximum. */
export const FLUID_MAX_WIDTH = 1280;

/**
 * A size that grows linearly with the board between `FLUID_MIN_WIDTH` and `FLUID_MAX_WIDTH`,
 * and is flat outside them. Bounded at both ends: text can never collapse on a small phone nor
 * run away on a projector. Rounded to a tenth of a pixel so a plan is comparable exactly.
 */
export function fluidSize(minPx: number, maxPx: number, width: number): number {
  if (!Number.isFinite(width)) return minPx;
  const span = FLUID_MAX_WIDTH - FLUID_MIN_WIDTH;
  const t = Math.min(1, Math.max(0, (width - FLUID_MIN_WIDTH) / span));
  return Math.round((minPx + (maxPx - minPx) * t) * 10) / 10;
}

/** Everything a renderer needs for one role, already resolved for a board width. */
export interface RoleMetrics {
  fontSizePx: number;
  fontWeight: number;
  lineHeight: number;
  /** Reading measure in CSS pixels, or null for "as wide as the region". */
  maxWidthPx: number | null;
  spaceBeforePx: number;
  spaceAfterPx: number;
  align: 'start' | 'center';
  /** True when the block is centred horizontally inside its region. */
  centred: boolean;
}

interface RoleSpec {
  minPx: number;
  maxPx: number;
  fontWeight: number;
  lineHeight: number;
  /** Measure in characters; multiplied by an average glyph width to get pixels. */
  measureCh: number;
  spaceBeforeEm: number;
  spaceAfterEm: number;
  align: 'start' | 'center';
  centred: boolean;
}

/**
 * Average glyph advance as a fraction of the font size, for turning a measure in characters
 * into pixels without measuring the DOM. 0.5 is the usual approximation for a proportional
 * Latin face and keeps the plan pure and testable; the box is a maximum, so being a little
 * generous or a little tight only moves the wrap point, never the correctness of the layout.
 */
export const AVERAGE_GLYPH_RATIO = 0.5;

/**
 * The roles. Sizes are the bounds of the fluid ramp in CSS pixels; the measures keep a line
 * near the 45-75 characters that reads comfortably (docs/visual/visual-layout-patterns.md).
 *
 * `EQUATION` is a bounded-size, centred text role and nothing more. Aligned multi-line
 * derivations are a separate decision (HIGH-MODEL-TASKS task 4); when a typesetting engine is
 * chosen it replaces the *content* rendering of this role, not its box, so this table is the
 * seam and does not need to change for it.
 */
const ROLES: Readonly<Record<number, RoleSpec>> = {
  [TextRole.HEADING]: { minPx: 22, maxPx: 34, fontWeight: 700, lineHeight: 1.2, measureCh: 32, spaceBeforeEm: 0, spaceAfterEm: 0.5, align: 'start', centred: false },
  [TextRole.KEY_CONCEPT]: { minPx: 18, maxPx: 24, fontWeight: 600, lineHeight: 1.4, measureCh: 46, spaceBeforeEm: 0.6, spaceAfterEm: 0.6, align: 'start', centred: false },
  [TextRole.DEFINITION]: { minPx: 16, maxPx: 20, fontWeight: 400, lineHeight: 1.5, measureCh: 60, spaceBeforeEm: 0.4, spaceAfterEm: 0.6, align: 'start', centred: false },
  [TextRole.EQUATION]: { minPx: 18, maxPx: 26, fontWeight: 400, lineHeight: 1.4, measureCh: 48, spaceBeforeEm: 0.7, spaceAfterEm: 0.7, align: 'center', centred: true },
  [TextRole.STEP]: { minPx: 16, maxPx: 19, fontWeight: 400, lineHeight: 1.5, measureCh: 60, spaceBeforeEm: 0.35, spaceAfterEm: 0.35, align: 'start', centred: false },
  [TextRole.LABEL]: { minPx: 13, maxPx: 15, fontWeight: 600, lineHeight: 1.3, measureCh: 40, spaceBeforeEm: 0.2, spaceAfterEm: 0.2, align: 'start', centred: false },
  [TextRole.CAPTION]: { minPx: 13, maxPx: 16, fontWeight: 400, lineHeight: 1.4, measureCh: 60, spaceBeforeEm: 0.3, spaceAfterEm: 0, align: 'start', centred: false },
};

/** True for a role this runtime resolves; `TextRole.NONE` and anything unknown is false. */
export const isKnownRole = (role: number): boolean => ROLES[role] !== undefined;

/**
 * Resolve one role for a board width. Returns null for `TextRole.NONE` and for any value this
 * runtime does not know, so the caller falls back to the authored style untouched — an older
 * runtime meeting a newer role degrades to plain reflowed text rather than guessing.
 */
export function roleMetrics(role: number, boardWidth: number): RoleMetrics | null {
  const spec = ROLES[role];
  if (!spec) return null;
  const fontSizePx = fluidSize(spec.minPx, spec.maxPx, boardWidth);
  return {
    fontSizePx,
    fontWeight: spec.fontWeight,
    lineHeight: spec.lineHeight,
    maxWidthPx: Math.round(spec.measureCh * AVERAGE_GLYPH_RATIO * fontSizePx),
    spaceBeforePx: Math.round(spec.spaceBeforeEm * fontSizePx),
    spaceAfterPx: Math.round(spec.spaceAfterEm * fontSizePx),
    align: spec.align,
    centred: spec.centred,
  };
}

export { TextRole };
