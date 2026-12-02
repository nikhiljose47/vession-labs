import { PALETTE, type Color, type ResolvedStyle } from '@vession/protocol';

/** A wire colour as a CSS colour. Palette indices and 3-byte RGB are the only valid forms. */
/** RGB triple for a wire colour (palette index or 3-byte RGB). */
export function colorToRgb(color: Color): [number, number, number] {
  const hex = colorToCss(color).slice(1);
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

export function colorToCss(color: Color): string {
  if (typeof color === 'number') return `#${PALETTE[color] ?? PALETTE[0]}`;
  const hex = Array.from(color, (b) => b.toString(16).padStart(2, '0')).join('');
  return `#${hex.length === 6 ? hex : '000000'}`;
}

/**
 * Font size tokens (spec 02 section 5): 0 body, 1 small, 2 subtitle, 3 title, 4 large,
 * 5 tiny diagram label, 6 equation, 7 emphasis.
 *
 * Diagram sizes are logical units and scale with the diagram; the spec fixes only the body
 * default of 24. Reflow sizes are CSS pixels and do not scale; the spec fixes body >=16 and
 * small >=14. The rest are chosen to keep a readable hierarchy (ADR 0008).
 */
export const DIAGRAM_TOKEN_SIZES: readonly number[] = [24, 20, 30, 40, 34, 16, 26, 24];
export const REFLOW_TOKEN_SIZES_PX: readonly number[] = [16, 14, 20, 26, 22, 14, 18, 16];

/** Logical size for diagram text: a token, or an authored custom size. */
export function diagramFontSize(fontSize: readonly [number, number]): number {
  const [kind, value] = fontSize;
  return kind === 1 ? value : (DIAGRAM_TOKEN_SIZES[value] ?? DIAGRAM_TOKEN_SIZES[0]!);
}

/**
 * CSS pixel size for reflowable text. A custom size is authored in logical units, so it is
 * scaled by the ratio of the reflow body size to the diagram body size.
 */
export function reflowFontSizePx(fontSize: readonly [number, number]): number {
  const [kind, value] = fontSize;
  if (kind !== 1) return REFLOW_TOKEN_SIZES_PX[value] ?? REFLOW_TOKEN_SIZES_PX[0]!;
  return Math.max(12, Math.round((value * REFLOW_TOKEN_SIZES_PX[0]!) / DIAGRAM_TOKEN_SIZES[0]!));
}

/** Font role (spec 02 section 5): 0 sans, 1 serif, 2 mono, 3 handwriting. Bundled fonts come in B07. */
export const FONT_STACKS: readonly string[] = [
  'system-ui, sans-serif',
  'Georgia, "Times New Roman", serif',
  'ui-monospace, "Courier New", monospace',
  '"Comic Sans MS", "Segoe Print", cursive',
];

export const fontFamily = (role: number): string => FONT_STACKS[role] ?? FONT_STACKS[0]!;

/** Line cap (spec 02 section 5): 0 butt, 1 round, 2 square. */
export const LINE_CAPS: readonly string[] = ['butt', 'round', 'square'];
export const LINE_JOINS: readonly string[] = ['miter', 'round', 'bevel'];

/** Stroke and fill attributes shared by every drawn shape. */
export interface PaintAttributes {
  stroke: string;
  'stroke-width': number;
  'stroke-linecap': string;
  fill: string;
  opacity?: number;
  'stroke-opacity'?: number;
  'fill-opacity'?: number;
  'stroke-linejoin'?: string;
  'fill-rule'?: string;
  'stroke-dasharray'?: string;
  transform?: string;
}

/**
 * Paint attributes for a shape. Opacity is permille on the wire; rotation is tenths of a
 * degree, positive clockwise in screen coordinates, about the object's own centre.
 */
export function paintOf(style: ResolvedStyle, centre?: { x: number; y: number } | null): PaintAttributes {
  const attrs: PaintAttributes = {
    stroke: colorToCss(style.color),
    'stroke-width': style.width,
    'stroke-linecap': LINE_CAPS[style.lineCap] ?? 'butt',
    fill: style.fill === null ? 'none' : colorToCss(style.fill),
  };
  if (style.opacity !== 1000) attrs.opacity = style.opacity / 1000;
    if (style.strokeOpacity !== undefined && style.strokeOpacity !== 1000) attrs['stroke-opacity'] = style.strokeOpacity / 1000;
    if (style.fillOpacity !== undefined && style.fillOpacity !== 1000) attrs['fill-opacity'] = style.fillOpacity / 1000;
    if (style.lineJoin !== undefined && style.lineJoin !== 0) attrs['stroke-linejoin'] = LINE_JOINS[style.lineJoin] ?? 'miter';
    if (style.fillRule === 1) attrs['fill-rule'] = 'evenodd';
  if (style.dash.length > 0) attrs['stroke-dasharray'] = style.dash.join(' ');
  if (style.rotation !== 0 && centre) attrs.transform = `rotate(${style.rotation / 10} ${centre.x} ${centre.y})`;
  return attrs;
}
