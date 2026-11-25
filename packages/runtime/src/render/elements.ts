import { ObjectType as T, type CborValue, type ResolvedStyle } from '@vession/protocol';
import { diagramFontSize, fontFamily, paintOf } from '../layout/style-css.js';
import type { Point } from '../layout/viewport.js';

/**
 * A declarative description of one SVG element: tag, attributes and optional text or
 * children. Keeping this pure data makes the whole geometry-to-SVG mapping testable without
 * a browser; `svg.ts` only turns these into DOM nodes.
 */
export interface ElementSpec {
  tag: string;
  attrs: Record<string, string | number>;
  text?: string;
  children?: ElementSpec[];
}

const n = (g: CborValue, i: number): number => (Array.isArray(g) && typeof g[i] === 'number' ? g[i] : 0);
const radians = (tenths: number): number => (tenths / 10) * (Math.PI / 180);
/** Trim float noise from computed coordinates while keeping sub-unit precision. */
const round = (v: number): number => Math.round(v * 1000) / 1000;

const TEXT_ANCHORS: readonly string[] = ['start', 'middle', 'end'];

/** Path commands (spec 02 section 4): 0 move, 1 line, 2 quadratic, 3 cubic, 4 close. */
const PATH_LETTERS: Readonly<Record<number, string>> = { 0: 'M', 1: 'L', 2: 'Q', 3: 'C', 4: 'Z' };

export function pathData(commands: CborValue): string {
  if (!Array.isArray(commands)) return '';
  const parts: string[] = [];
  for (const c of commands) {
    if (!Array.isArray(c) || typeof c[0] !== 'number') continue;
    const letter = PATH_LETTERS[c[0]];
    if (letter === undefined) continue;
    parts.push(c.length > 1 ? `${letter}${c.slice(1).map((v) => round(Number(v) || 0)).join(' ')}` : letter);
  }
  return parts.join(' ');
}

/**
 * Path data for an arc or sector (spec 02 section 4, object kind 12). Angles are tenths of a
 * degree, positive clockwise in screen coordinates. A sweep of a full turn or more is drawn
 * as a closed circle, which a single SVG arc cannot express.
 */
export function arcData(cx: number, cy: number, r: number, startTenths: number, sweepTenths: number, sector: boolean): string {
  const a0 = radians(startTenths);
  const a1 = radians(startTenths + sweepTenths);
  const p0 = { x: round(cx + r * Math.cos(a0)), y: round(cy + r * Math.sin(a0)) };
  if (Math.abs(sweepTenths) >= 3600) {
    // Two half turns make a complete circle; a sector of a full turn is the same disc.
    return `M${round(cx - r)} ${round(cy)} A${r} ${r} 0 1 1 ${round(cx + r)} ${round(cy)} A${r} ${r} 0 1 1 ${round(cx - r)} ${round(cy)} Z`;
  }
  const p1 = { x: round(cx + r * Math.cos(a1)), y: round(cy + r * Math.sin(a1)) };
  const largeArc = Math.abs(sweepTenths) > 1800 ? 1 : 0;
  const sweepFlag = sweepTenths >= 0 ? 1 : 0; // screen y grows downward, so positive sweep is clockwise
  const arc = `A${r} ${r} 0 ${largeArc} ${sweepFlag} ${p1.x} ${p1.y}`;
  return sector ? `M${round(cx)} ${round(cy)} L${p0.x} ${p0.y} ${arc} Z` : `M${p0.x} ${p0.y} ${arc}`;
}

/** The three corners of an arrow head of `size`, pointing from `from` towards `to`. */
export function arrowHead(from: Point, to: Point, size: number): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return `${to.x},${to.y}`;
  const ux = dx / length;
  const uy = dy / length;
  const base = { x: to.x - ux * size, y: to.y - uy * size };
  const half = size * 0.4;
  return [
    `${round(to.x)},${round(to.y)}`,
    `${round(base.x - uy * half)},${round(base.y + ux * half)}`,
    `${round(base.x + uy * half)},${round(base.y - ux * half)}`,
  ].join(' ');
}

/**
 * Format a milli-scaled integer to `decimals` places, rounding halves away from zero.
 *
 * The arithmetic is exact and integer-only: the wire value is already a scaled integer, and
 * `toFixed` would route it through a binary float, where 67.55 is just under the half and
 * rounds down. Falls back to `toFixed` only if the scaled value leaves the safe range,
 * which the coordinate and decimal limits make unreachable for authored lessons.
 */
export function formatMilli(milli: number, decimals: number): string {
  const scale = 10 ** decimals;
  const scaled = Math.abs(milli) * scale;
  if (!Number.isSafeInteger(scaled)) return (milli / 1000).toFixed(decimals);
  const rounded = Math.floor((scaled + 500) / 1000);
  const whole = Math.floor(rounded / scale);
  const sign = milli < 0 && rounded !== 0 ? '-' : '';
  return decimals === 0 ? `${sign}${whole}` : `${sign}${whole}.${String(rounded % scale).padStart(decimals, '0')}`;
}

/** The displayed text of a numeric label: prefix, the milli value at its decimals, suffix. */
export function numericLabelText(geom: CborValue, strings: readonly string[]): string {
  const prefix = strings[n(geom, 4)] ?? '';
  const suffix = strings[n(geom, 5)] ?? '';
  return `${prefix}${formatMilli(n(geom, 2), n(geom, 3))}${suffix}`;
}

/** Object types that B02 draws. Images, graphs and 3D arrive with B07 and C04. */
export const DRAWN_TYPES: readonly number[] = [
  T.CIRCLE, T.LINE, T.RECT, T.ELLIPSE, T.PATH, T.POLYGON, T.DIAGRAM_TEXT, T.ARC, T.ARROW, T.NUMERIC_LABEL,
];

/**
 * The SVG element for one diagram object, in its own local coordinates. Returns null for a
 * type this task does not draw yet, and for groups, whose container `plan.ts` builds.
 */
export function elementFor(type: number, geom: CborValue, style: ResolvedStyle, strings: readonly string[]): ElementSpec | null {
  const centre = { x: 0, y: 0 };
  const paint = (c?: Point) => paintOf(style, c ?? null) as unknown as Record<string, string | number>;

  switch (type) {
    case T.CIRCLE:
      return { tag: 'circle', attrs: { cx: n(geom, 0), cy: n(geom, 1), r: n(geom, 2), ...paint({ x: n(geom, 0), y: n(geom, 1) }) } };

    case T.ELLIPSE:
      return { tag: 'ellipse', attrs: { cx: n(geom, 0), cy: n(geom, 1), rx: n(geom, 2), ry: n(geom, 3), ...paint({ x: n(geom, 0), y: n(geom, 1) }) } };

    case T.LINE: {
      const mid = { x: (n(geom, 0) + n(geom, 2)) / 2, y: (n(geom, 1) + n(geom, 3)) / 2 };
      return { tag: 'line', attrs: { x1: n(geom, 0), y1: n(geom, 1), x2: n(geom, 2), y2: n(geom, 3), ...paint(mid), fill: 'none' } };
    }

    case T.RECT: {
      const c = { x: n(geom, 0) + n(geom, 2) / 2, y: n(geom, 1) + n(geom, 3) / 2 };
      const attrs: Record<string, string | number> = { x: n(geom, 0), y: n(geom, 1), width: n(geom, 2), height: n(geom, 3), ...paint(c) };
      if (n(geom, 4) > 0) { attrs['rx'] = n(geom, 4); attrs['ry'] = n(geom, 4); }
      return { tag: 'rect', attrs };
    }

    case T.PATH:
      return { tag: 'path', attrs: { d: pathData(Array.isArray(geom) ? (geom[0] ?? null) : null), ...paint(centre) } };

    case T.POLYGON: {
      const points = (Array.isArray(geom) && Array.isArray(geom[0]) ? geom[0] : [])
        .filter(Array.isArray).map((p) => `${Number(p[0]) || 0},${Number(p[1]) || 0}`).join(' ');
      const closed = Array.isArray(geom) && geom[1] === true;
      return { tag: closed ? 'polygon' : 'polyline', attrs: { points, ...paint(centre), ...(closed ? {} : { fill: 'none' }) } };
    }

    case T.ARC: {
      const sector = Array.isArray(geom) && geom[5] === true;
      const c = { x: n(geom, 0), y: n(geom, 1) };
      return { tag: 'path', attrs: { d: arcData(n(geom, 0), n(geom, 1), n(geom, 2), n(geom, 3), n(geom, 4), sector), ...paint(c) } };
    }

    case T.ARROW: {
      const from = { x: n(geom, 0), y: n(geom, 1) };
      const to = { x: n(geom, 2), y: n(geom, 3) };
      const stroke = paint({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
      return {
        tag: 'g',
        attrs: stroke['transform'] === undefined ? {} : { transform: stroke['transform'] },
        children: [
          { tag: 'line', attrs: { x1: from.x, y1: from.y, x2: to.x, y2: to.y, ...stroke, transform: '', fill: 'none' } },
          { tag: 'polygon', attrs: { points: arrowHead(from, to, n(geom, 4)), ...stroke, transform: '', fill: stroke['stroke']! } },
        ],
      };
    }

    case T.DIAGRAM_TEXT:
    case T.NUMERIC_LABEL: {
      const isLabel = type === T.NUMERIC_LABEL;
      const text = isLabel ? numericLabelText(geom, strings) : (strings[n(geom, 2)] ?? '');
      const anchor = isLabel ? 'start' : (TEXT_ANCHORS[n(geom, 3)] ?? 'start');
      const position = { x: n(geom, 0), y: n(geom, 1) };
      const attrs: Record<string, string | number> = {
        x: position.x, y: position.y,
        'text-anchor': anchor,
        'font-size': diagramFontSize(style.fontSize),
        'font-family': fontFamily(style.fontRole),
        'font-weight': style.fontWeight,
        // Text is painted, not stroked: the style colour is its fill.
        fill: paint()['stroke']!,
        stroke: 'none',
      };
      const opacity = paint()['opacity'];
      if (opacity !== undefined) attrs['opacity'] = opacity;
      const rotation = paintOf(style, position).transform;
      if (rotation) attrs['transform'] = rotation;
      return { tag: 'text', attrs, text };
    }

    default:
      return null; // group containers, and types drawn by later tasks
  }
}
